import test from "node:test";
import assert from "node:assert/strict";
import { DidaApiError } from "../src/api";
import type { Task } from "../src/model";
import { emptyState, hasProblem, historyDays, pending, resolve, resolveMoveGroup, SyncEngine, type Entry, type State } from "../src/sync";

const now = new Date("2026-12-12T10:00:00Z");
const task = (patch: Partial<Task> = {}): Task => ({
  id: "t1", projectId: "inbox", title: "写周报", content: "", startDate: "2026-12-12",
  dueDate: "2026-12-13", timeZone: "Asia/Shanghai", isAllDay: true, priority: 1,
  tags: [], repeatFlag: "", status: 0, ...patch,
});

function harness(remote: Task[], ...entries: Entry[]) {
  const state = { ...emptyState(), entries };
  const saved: State[] = [];
  const cloud = new Map(remote.map(item => [item.id, item]));
  const writes: string[] = [];
  const api = {
    async projects() { return [{ id: "inbox", name: "收集箱" }, { id: "p2", name: "工作" }]; },
    async tasks(projectId: string) {
      return [...cloud.values()].filter(item => item.status === 0 && item.projectId === projectId);
    },
    async completed(_start: Date, _end: Date) {
      return [...cloud.values()].filter(item => item.status === 2);
    },
    async get(projectId: string, id: string) {
      const item = cloud.get(id);
      return item?.projectId === projectId ? item : null;
    },
    async create(input: Task) {
      const created = { ...input, id: "from-server", status: 0 };
      writes.push("create");
      cloud.set(created.id, created);
      return created;
    },
    async move(from: string, to: string, id: string) {
      writes.push("move");
      assert.equal(cloud.get(id)?.projectId, from);
      const moved = { ...cloud.get(id)!, projectId: to };
      cloud.set(id, moved);
      return moved;
    },
    async moveMany(from: string, to: string, ids: string[]) {
      writes.push("batch:" + ids.join(","));
      return ids.map(id => {
        const entry = cloud.get(id)!;
        assert.equal(entry.projectId, from);
        const moved = { ...entry, projectId: to };
        cloud.set(id, moved);
        return moved;
      });
    },
    async update(input: Task) {
      writes.push("update");
      const previous = cloud.get(input.id)!;
      assert.equal(input.projectId, previous.projectId);
      // The single-task update endpoint cannot change completion status.
      const updated = { ...input, status: previous.status };
      cloud.set(input.id, updated);
      return updated;
    },
    async complete(projectId: string, id: string) {
      writes.push("complete");
      const item = cloud.get(id)!;
      assert.equal(item.projectId, projectId);
      assert.equal(item.status, 0);
      cloud.set(id, { ...item, status: 2 });
    },
  };
  const engine = new SyncEngine(state, api, async () => { saved.push(structuredClone(state)); });
  return { state, saved, api, cloud, writes, sync: () => engine.sync(now) };
}

test("迁移中返回的 ID 已绑定暂停清单时保留两端关联，重连不会重复上传", async () => {
  for (const partial of [false, true]) {
    const paused = task({ id: "from-server", projectId: "p2" });
    const local: Entry = { task: task({ id: "local-a" }), migratingFrom: "local:inbox" };
    const h = harness([paused], { task: paused, base: paused }, local);
    h.state.didaProjectIds = ["inbox"];
    if (partial) h.api.create = async () => {
      h.writes.push("create");
      throw Object.assign(new Error("Interrupted"), { createdId: paused.id });
    };
    await h.sync();
    assert.equal(local.task.id, "local-a");
    assert.equal(local.base, undefined);
    assert.equal(local.sending, "create");
    assert.ok(local.problem);
    await h.sync();
    assert.deepEqual(h.writes, ["create"]);
    assert.equal(h.state.entries[0].task, paused);
  }
});

function family() {
  const parent = task();
  const child = task({ id: "child", parentId: parent.id, title: "整理" });
  const group = (base: Task): Entry => ({ base, task: { ...base, projectId: "p2" }, moveGroup: "move-1" });
  const root = group(parent), leaf = group(child);
  const h = harness([parent, child], leaf, root);
  return { ...h, root, leaf, group };
}

test("仅同步勾选清单，暂停清单保留默认位置、未上传编辑和草稿，恢复后接着同步", async () => {
  const base = task();
  const open = task({ id: "work", projectId: "p2" });
  const paused: Entry[] = [
    { base, task: { ...base, title: "稍后上传" } },
    { task: task({ id: "local-draft" }) },
    { base: task({ id: "missing" }), task: task({ id: "missing" }) },
  ];
  const original = structuredClone(paused);
  const h = harness([
    base, open, task({ id: "done", status: 2 }), task({ id: "work-done", projectId: "p2", status: 2 }),
  ], ...paused, { base: open, task: { ...open, title: "这次上传" } });
  h.state.didaProjectIds = ["p2"];
  h.state.defaultProject = "inbox";
  const reads: string[] = [];
  const { tasks, get } = h.api;
  h.api.tasks = async id => { reads.push(id); return [...await tasks(id), task({ id: "spill" })]; };
  h.api.get = async (project, id) => { reads.push(project + "/" + id); return get(project, id); };
  await h.sync();
  assert.deepEqual(reads, ["p2", "p2/work"]);
  assert.deepEqual(h.writes, ["update"]);
  assert.equal(h.cloud.get("work")?.title, "这次上传");
  assert.deepEqual(paused, original);
  assert.equal(h.state.defaultProject, "inbox");
  assert.deepEqual(h.state.projects, await h.api.projects());
  assert.deepEqual(h.state.entries.map(e => e.task.id), ["t1", "local-draft", "missing", "work", "work-done"]);

  h.api.tasks = tasks;
  delete h.state.didaProjectIds;
  await h.sync();
  assert.deepEqual(h.writes, ["update", "update", "create"]);
  assert.equal(h.cloud.get("t1")?.title, "稍后上传");
  assert.equal(paused[2].problem?.missing, true);
  assert.deepEqual(h.state.entries.map(e => e.task.id), ["t1", "from-server", "missing", "work", "work-done", "done"]);
});

test("全部暂停仅刷新目录，保留暂停的旧清单名、任务和同步时间", async () => {
  const old = { id: "p3", name: "私人" };
  const h = harness([], { task: task({ id: "local-draft", projectId: old.id }) });
  h.state.didaInbox = "inbox42";
  h.state.didaProjectIds = [];
  h.state.defaultProject = old.id;
  h.state.projects.push(old);
  h.state.lastSync = "2026-11-01T00:00:00Z";
  h.state.historyScan = { at: h.state.lastSync, days: 90 };
  const before = structuredClone(h.state);
  const unexpected = async () => assert.fail("全部暂停时不读取任务、历史或收集箱");
  h.api.tasks = h.api.get = h.api.completed = unexpected;
  Object.assign(h.api, { identifyInbox: unexpected });
  await h.sync();
  assert.deepEqual(h.writes, []);
  assert.deepEqual(h.saved, [{ ...before, projects: [...await h.api.projects(), old] }]);
});

test("全选包括后来新增的清单，显式选择只更新目录，默认清单失效不擅自更换上传位置", async () => {
  for (const selection of [undefined, ["p2"]]) {
    const h = harness([task({ projectId: "new" })]);
    h.state.didaProjectIds = selection;
    h.state.defaultProject = "deleted";
    const { projects } = h.api;
    h.api.projects = async () => [...await projects(), { id: "new", name: "新增" }];
    await h.sync();
    assert.deepEqual(h.state.projects, await h.api.projects());
    assert.equal(h.state.defaultProject, "deleted");
    assert.equal(h.state.entries.length, selection ? 0 : 1);
  }
});

test("暂停收集箱仍须验证绑定的账号，验证失败时不读取历史或写入其他清单", async () => {
  const h = harness([], { task: task({ id: "local-draft", projectId: "p2" }) });
  h.state.didaProjectIds = ["p2"];
  h.state.didaInbox = "inbox42";
  Object.assign(h.api, { async identifyInbox() { throw new Error("账号不符"); } });
  h.api.completed = async () => assert.fail("账号异常时不能读取历史");
  await assert.rejects(h.sync(), /账号不符/);
  assert.deepEqual(h.writes, []);
  assert.deepEqual(h.saved, []);
});

test("本地跨清单移动须两端均开启，整组含目标清单草稿时也不可拆开同步", async () => {
  for (const id of ["inbox", "p2"]) {
    const h = family();
    h.state.didaProjectIds = [id];
    h.state.entries.push(
      { moveGroup: "move-1", task: task({ id: "local-child", projectId: "p2", parentId: "child" }) },
      { base: task({ id: "single" }), task: task({ id: "single", projectId: "p2" }) },
    );
    h.cloud.set("single", task({ id: "single" }));
    const before = structuredClone(h.state.entries);
    h.api.get = async () => assert.fail("暂停中的移动不可回读");
    await h.sync();
    assert.deepEqual(h.state.entries, before);
    assert.deepEqual(h.writes, []);
  }
});

test("云端移动跨越暂停清单时不重复导入、不更新或标缺失，恢复后能合并移动", async () => {
  const cached = task();
  const active = task({ id: "active", projectId: "p2" });
  const moved = task({ id: "other", projectId: "p2" });
  const h = harness([
    { ...cached, projectId: "p2" }, { ...active, projectId: "inbox", status: 2 }, moved,
  ], { task: cached, base: cached }, { task: active, base: active }, { task: { ...moved, status: 2 }, base: moved });
  h.state.didaProjectIds = ["p2"];
  const before = structuredClone(h.state.entries);
  const { get } = h.api;
  h.api.get = async (_project, id) => {
    assert.equal(id, moved.id);
    return { ...moved, projectId: "inbox" };
  };
  await h.sync();
  assert.deepEqual(h.state.entries, before);
  assert.deepEqual(h.writes, []);
  h.api.get = get;
  h.state.didaProjectIds = ["inbox", "p2"];
  await h.sync();
  assert.deepEqual(h.state.entries.map(e => e.task.projectId), ["p2", "inbox", "p2"]);
  assert.deepEqual(h.writes, ["complete"]);
});

test("新建或更新回读发现任务已移到未勾选清单，不追加完成操作或引入该清单描述", async () => {
  for (const creating of [true, false]) {
    const base = task({ projectId: "p2" });
    const local = { ...base, id: creating ? "local-task" : base.id, title: "修改", status: 2 };
    const entry: Entry = creating ? { task: local } : { base, task: local };
    const h = harness(creating ? [] : [base], entry);
    h.state.didaProjectIds = ["p2"];
    const method = creating ? "create" : "update";
    const original = h.api[method];
    h.api[method] = async input => ({ ...await original(input), projectId: "inbox", content: "范围外" });
    await h.sync();
    assert.deepEqual(h.writes, [method]);
    assert.equal(entry.task.id, creating ? "from-server" : base.id);
    assert.equal(entry.task.status, 2);
    assert.equal(entry.task.projectId, "p2");
    assert.ok(entry.problem);
    assert.ok(!JSON.stringify(h.saved).includes("范围外"));
  }
});

test("原清单查不到任务时提醒核对同步范围，重新勾选后识别云端移动", async () => {
  const base = task();
  const moved = { ...base, projectId: "p2" };
  const entry: Entry = { task: base, base, path: "周报.md" };
  const h = harness([moved], entry);
  h.state.didaProjectIds = ["inbox"];
  await h.sync();
  assert.match(entry.problem?.message ?? "", /同步范围|sync selection/);
  assert.equal(entry.path, "周报.md");
  delete h.state.didaProjectIds;
  await h.sync();
  assert.deepEqual(h.state.entries, [{ task: moved, base: moved, path: "周报.md" }]);
  assert.deepEqual(h.writes, []);
});

test("已完成历史默认 90 天，只接受设置列出的天数，旧库升级后首次完整查询", async () => {
  assert.equal(emptyState().historyDays, 90);
  for (const input of [undefined, NaN, Infinity, -1, 0, 29.5, 31, 731, "730" as unknown as number, 7, 30, 90, 180, 365, 730]) {
    const expected = typeof input === "number" && [7, 30, 90, 180, 365, 730].includes(input) ? input : 90;
    assert.equal(historyDays(input), expected);
    const h = harness([]);
    h.state.lastSync = now.toISOString();
    h.state.historyDays = input;
    const windows: Date[][] = [];
    h.api.completed = async (start, end) => { windows.push([start, end]); return []; };
    await h.sync();
    assert.deepEqual(windows, [[new Date(now.valueOf() - expected * 86400000), now]]);
    assert.deepEqual(h.saved.at(-1)?.historyScan, { days: expected, at: now.toISOString() });
  }
});

test("自动同步跨重启复用 7 天增量，手动、满 24 小时、改范围或时钟回拨均全量", async () => {
  const h = harness([]);
  h.state.historyDays = 730;
  const sync = async (offset: number, expected: number, manual = false) => {
    const date = new Date(now.valueOf() + offset);
    const windows: Date[][] = [];
    h.api.completed = async (start, end) => { windows.push([start, end]); return []; };
    const engine = new SyncEngine(h.state, h.api, async () => {});
    await engine.sync(date, manual);
    assert.deepEqual(windows, [[new Date(date.valueOf() - expected * 86400000), date]]);
    assert.equal(h.state.lastSync, date.toISOString());
  };
  await sync(0, 730);
  await sync(300000, 7);
  await sync(86400000 - 1, 7);
  assert.equal(h.state.historyScan?.at, now.toISOString());
  await sync(86400000, 730);
  await sync(86400001, 7);
  await sync(86400002, 730, true);
  h.state.historyDays = 30;
  await sync(86400003, 30);
  await sync(86400004, 7);
  await sync(0, 30);
  h.state.historyScan!.at = "invalid";
  await sync(1, 30);
});

test("增量和缩短范围保留旧完成记录，历史窗口之外的本地编辑依然逐项核对后同步", async () => {
  const done = task({ status: 2, title: "旧任务" });
  const h = harness([done]);
  await h.sync();
  h.api.completed = async () => [];
  await h.sync();
  h.state.historyDays = 7;
  await h.sync();
  assert.equal(h.state.entries.length, 1);
  const entry = h.state.entries[0];
  assert.ok(!hasProblem(entry));
  entry.task = { ...entry.task, title: "更新旧任务" };
  await h.sync();
  assert.deepEqual(h.writes, ["update"]);
  assert.equal(h.cloud.get(done.id)?.title, "更新旧任务");
  assert.equal(h.cloud.get(done.id)?.status, 2);
  assert.ok(!pending(entry) && !hasProblem(entry));
});

test("历史查询、清单读取或持久化失败不推进检查点，重试仍拉取完整范围", async () => {
  for (const step of ["history", "projects", "persist"]) {
    const h = harness([]);
    await h.sync();
    const previousScan = structuredClone(h.state.historyScan);
    h.state.historyDays = 365;
    const next = new Date(now.valueOf() + 300000);
    const windows: number[] = [];
    let fail = true;
    h.api.completed = async (start, end) => {
      windows.push((end.valueOf() - start.valueOf()) / 86400000);
      if (fail && step === "history") throw new Error("历史读取失败");
      return [];
    };
    h.api.tasks = async () => {
      if (fail && step === "projects") throw new Error("清单读取失败");
      return [];
    };
    const engine = new SyncEngine(h.state, h.api, async () => {
      if (fail && step === "persist") throw new Error("保存失败");
    });
    await assert.rejects(engine.sync(next), /读取失败|保存/);
    assert.deepEqual(h.state.historyScan, previousScan);
    assert.equal(h.state.lastSync, now.toISOString());
    fail = false;
    await engine.sync(next);
    assert.deepEqual(windows, [365, 365]);
    assert.deepEqual(h.state.historyScan, { days: 365, at: next.toISOString() });
  }
});

test("父子整组先批量移动，保留彼此独立的本地和云端修改，再按层创建草稿", async () => {
  const h = family();
  const done = task({ id: "done", parentId: "child", status: 2 });
  h.cloud.set(done.id, done);
  h.api.completed = async () => []; // 已完成超过查询时间窗
  h.state.entries.push(h.group(done));
  h.root.task.title = "新标题";
  h.cloud.set("t1", task({ content: "云端新描述" }));
  const draft = (id: string, parentId: string): Entry => ({
    task: task({ id, parentId, projectId: "p2" }), moveGroup: "move-1",
  });
  const first = draft("local-a", "child"), second = draft("local-b", "local-a");
  h.state.entries.unshift(second, first);
  const create = h.api.create;
  h.api.create = async input => {
    const result = await create(input);
    h.cloud.delete(result.id);
    const saved = { ...result, id: "saved-" + input.id };
    h.cloud.set(saved.id, saved);
    return saved;
  };
  await h.sync();
  assert.deepEqual(h.writes, ["batch:t1,child,done", "update", "create", "create"]);
  assert.ok(h.saved[0].entries.every(e => e.moveGroup && e.problem?.groupMove && !e.problem.remote));
  assert.ok(h.state.entries.every(e => !e.moveGroup && !e.problem && e.base?.projectId === "p2" && !pending(e)));
  assert.equal(h.cloud.get("done")?.status, 2);
  assert.equal(h.cloud.get("t1")?.title, "新标题");
  assert.equal(h.cloud.get("t1")?.content, "云端新描述");
  assert.equal(h.cloud.get("saved-local-b")?.parentId, "saved-local-a");
});

test("中断后先核实整组，重试只移动仍在源清单的任务，绝不降级到单条移动", async () => {
  for (const partial of [false, true]) {
    const h = family();
    const move = h.api.moveMany;
    h.api.moveMany = async (from, to, ids) => {
      await move(from, to, partial ? ids.slice(0, 1) : ids);
      throw new DidaApiError("连接中断");
    };
    await assert.rejects(h.sync(), /中断/);
    assert.throws(() => resolveMoveGroup(h.state.entries, h.root, "theirs"), /核实/);
    assert.throws(() => resolve(h.root, "retry"), /整组/);
    h.api.moveMany = move;
    await h.sync();
    assert.equal(h.writes.length, 1);
    if (partial) {
      assert.equal(h.root.problem?.remote?.projectId, "p2");
      assert.equal(h.leaf.problem?.remote?.projectId, "inbox");
      resolveMoveGroup(h.state.entries, h.leaf, "retry");
      await h.sync();
      assert.deepEqual(h.writes, ["batch:t1", "batch:child"]);
    }
    assert.ok(h.state.entries.every(e => !e.moveGroup && !e.problem && e.base?.projectId === "p2"));
  }
});

test("拒绝、缺失回读或层级被拆散都保留整组，采纳云端只变更清单和父子关系", async () => {
  for (const mode of ["denied", "partial", "detached"]) {
    const h = family();
    h.leaf.task.content = "本地仍待同步的笔记";
    const draft: Entry = { moveGroup: "move-1", task: task({ id: "local-1", projectId: "p2", parentId: "child" }) };
    h.state.entries.unshift(draft);
    const move = h.api.moveMany;
    h.api.moveMany = async (from, to, ids) => {
      if (mode === "denied") {
        h.writes.push("denied");
        throw new DidaApiError("拒绝", 403);
      }
      if (mode === "partial") return move(from, to, ids.slice(0, 1));
      const result = await move(from, to, ids);
      const detached = { ...result[1], parentId: undefined };
      h.cloud.set("child", detached);
      return [result[0], detached];
    };
    await h.sync();
    assert.ok(h.state.entries.every(e => e.moveGroup && e.problem?.groupMove && !e.problem.remote));
    await h.sync();
    assert.equal(h.writes.length, 1);
    resolveMoveGroup(h.state.entries, h.root, "theirs");
    assert.ok(h.state.entries.every(e => !e.moveGroup && !e.problem));
    assert.equal(h.leaf.task.parentId, h.cloud.get("child")?.parentId);
    assert.equal(h.leaf.task.projectId, h.cloud.get("child")?.projectId);
    assert.equal(h.leaf.task.content, "本地仍待同步的笔记");
    assert.equal(draft.task.projectId, h.leaf.task.projectId);
  }
});

test("本地组、目标清单、云端新增成员或层级冲突会阻止整组，其余任务照常同步", async () => {
  for (const mode of ["target", "extra", "late", "different", "lost", "outside", "local", "paused", "error"]) {
    const h = family();
    const other = task({ id: "other" });
    h.cloud.set(other.id, other);
    h.state.entries.push({ base: other, task: { ...other, title: "仍然更新" } });
    const extra = task({ id: "extra", parentId: "child" });
    if (mode === "target") h.api.projects = async () => [{ id: "inbox", name: "收集箱" }];
    if (mode === "extra") h.cloud.set(extra.id, extra);
    if (mode === "late") {
      const read = h.api.tasks;
      let count = 0;
      h.api.tasks = async id => {
        if (id === "inbox" && ++count === 2) h.cloud.set(extra.id, extra);
        return read(id);
      };
    }
    if (mode === "different") {
      const projects = h.api.projects;
      h.api.projects = async () => [...await projects(), { id: "p3", name: "家庭" }];
      h.cloud.set("child", { ...h.leaf.base!, projectId: "p3" });
    }
    if (mode === "lost") h.cloud.delete("child");
    if (mode === "outside") {
      h.state.entries.push({ base: extra, task: extra });
      h.cloud.set(extra.id, extra);
    }
    if (mode === "local") h.leaf.task.parentId = undefined;
    if (mode === "paused") h.leaf.checkbox = { paused: true, key: "key", path: "笔记.md", line: 0, last: { title: "", date: "", done: false } };
    if (mode === "error") h.leaf.noteError = "读取失败";
    await h.sync();
    assert.deepEqual(h.writes, ["update"], mode);
    assert.equal(h.cloud.get("other")?.title, "仍然更新");
    assert.ok(h.root.problem?.groupMove && h.leaf.problem?.groupMove, mode);
    if (mode === "lost") {
      resolveMoveGroup(h.state.entries, h.root, "theirs");
      assert.ok(h.leaf.problem?.missing && !h.leaf.moveGroup);
      assert.equal(h.leaf.task.projectId, "inbox");
    }
  }
});

test("移动前本地持久化失败时不投递批量操作", async () => {
  const h = family();
  const engine = new SyncEngine(h.state, h.api, async () => { throw new Error("磁盘不足"); });
  await assert.rejects(engine.sync(now), /保存/);
  assert.deepEqual(h.writes, []);
  assert.ok(h.state.entries.every(e => e.moveGroup && e.problem?.groupMove));
});

test("提交前最后一次复查发现云端子任务已被拆开，中止提交且不采纳过时快照", async () => {
  const h = family();
  const tasks = h.api.tasks;
  let count = 0;
  h.api.tasks = async id => {
    if (id === "inbox" && ++count === 2) h.cloud.set("child", { ...h.leaf.base!, parentId: undefined });
    return tasks(id);
  };
  await h.sync();
  assert.deepEqual(h.writes, []);
  assert.throws(() => resolveMoveGroup(h.state.entries, h.root, "theirs"), /核实/);
  await h.sync();
  resolveMoveGroup(h.state.entries, h.root, "theirs");
  assert.equal(h.leaf.task.parentId, undefined);
  assert.deepEqual(h.writes, []);
});

test("部分成功后只移动尚在原清单的成员，同时回读此前已移动的任务确认父子关系", async () => {
  const h = family();
  h.cloud.set("child", h.leaf.task);
  const move = h.api.moveMany;
  h.api.moveMany = async (from, to, ids) => {
    const result = await move(from, to, ids);
    h.cloud.set("child", { ...h.leaf.task, parentId: undefined });
    return result;
  };
  await h.sync();
  assert.deepEqual(h.writes, ["batch:t1"]);
  assert.ok(h.state.entries.every(e => e.moveGroup && e.problem?.groupMove && !e.problem.remote));
  await h.sync();
  assert.ok(h.root.problem?.groupMove && h.leaf.problem?.groupMove);
  assert.deepEqual(h.writes, ["batch:t1"]);
});

test("清单拉取之后云端被修改，推送前再次读取能避免覆盖", async () => {
  const base = task();
  const h = harness([base], { base, task: task({ title: "本地修改" }) });
  h.api.get = async () => task({ title: "稍后来自云端的修改" });
  await h.sync();
  assert.deepEqual(h.writes, []);
  assert.deepEqual(h.state.entries[0].problem?.fields, ["title"]);
});

test("创建后服务器未采纳描述，保留 ID 和本地原文，重试只会更新", async () => {
  const h = harness([], { task: task({ id: "local-new", content: "本地描述" }) });
  const create = h.api.create;
  h.api.create = input => create({ ...input, content: "" });
  await h.sync();
  await h.sync();
  const [entry] = h.state.entries;
  assert.equal(entry.problem?.canRetry, true);
  assert.equal(entry.task.content, "本地描述");
  assert.equal(entry.task.id, "from-server");
  resolve(entry, "retry");
  await h.sync();
  assert.deepEqual(h.writes, ["create", "update"]);
  assert.equal(entry.base?.content, "本地描述");
});

test("首次同步合并各清单和近期完成记录，保留当前重复任务且重复拉取不产生副本", async () => {
  const active = task({ repeatFlag: "RRULE:FREQ=DAILY" });
  const h = harness([active, task({ id: "t2", projectId: "p2" })]);
  h.api.completed = async () => [
    { ...active, status: 2, startDate: "2026-12-11" },
    task({ id: "t3", status: 2 }), task({ id: "closed", projectId: "removed", status: 2 }),
  ];
  await h.sync();
  await h.sync();
  assert.deepEqual(h.state.entries.map(e => e.task.id).sort(), ["t1", "t2", "t3"]);
  assert.deepEqual(h.state.entries.find(e => e.task.id === active.id)?.task, active);
  assert.ok(h.state.entries.every(e => !pending(e) && !hasProblem(e)));
  assert.equal(h.state.lastSync, now.toISOString());
  assert.deepEqual(h.writes, []);
});

test("两端修改不同属性自动合并，标签顺序变化不造成回写循环", async () => {
  const base = task({ tags: ["a", "b"] });
  const local = { ...base, title: "改标题", tags: ["b", "a"] };
  const remote = { ...base, priority: 5 };
  const h = harness([remote], { task: local, base });
  await h.sync();
  await h.sync();
  assert.deepEqual(h.cloud.get(base.id), { ...remote, title: local.title });
  assert.deepEqual(h.writes, ["update"]);
  assert.equal(pending(h.state.entries[0]), false);
});

for (const choice of ["mine", "theirs"] as const) {
  test(`同一字段冲突暂停写入，选择 ${choice} 后保留两端其他独立修改`, async () => {
    const base = task();
    const local = task({ title: "本地标题", content: "补充内容" });
    const remote = task({ title: "云端标题", priority: 5 });
    const h = harness([remote], { base, task: local });
    const [entry] = h.state.entries;
    await h.sync();
    assert.deepEqual(entry.problem?.fields, ["title"]);
    assert.deepEqual(h.writes, []);
    resolve(entry, choice);
    await h.sync();
    assert.deepEqual(h.cloud.get(base.id), task({
      title: choice === "mine" ? local.title : remote.title, priority: 5, content: local.content,
    }));
    assert.equal(hasProblem(entry), false);
  });
}

test("起止日期在不同设备分别改变时作为一个整体处理冲突", async () => {
  const h = harness([task({ dueDate: "2026-12-18" })], {
    base: task(), task: task({ startDate: "2026-12-09" }),
  });
  await h.sync();
  assert.deepEqual(h.state.entries[0].problem?.fields, ["schedule"]);
  assert.deepEqual(h.writes, []);
});

test("离线新建并勾选先保存云端 ID，再调用完成接口，下一次同步无额外写入", async () => {
  const draft = task({ id: "local-123", status: 2 });
  const h = harness([], { task: draft, path: "周报.md", written: draft });
  await h.sync();
  await h.sync();
  const [entry] = h.state.entries;
  assert.deepEqual(h.writes, ["create", "complete"]);
  assert.ok(h.saved.some(s => s.entries[0].sending === "create" && !s.entries[0].base));
  assert.ok(h.saved.some(s => s.entries[0].base?.id === "from-server" && s.entries[0].sending === "complete"));
  assert.equal(entry.task.id, "from-server");
  assert.equal(entry.path, "周报.md");
  assert.equal(entry.written?.id, "local-123");
  assert.equal(entry.base?.status, 2);
  assert.equal(pending(entry), false);
});

test("创建请求断线后保留待核对标记，自动同步不重复创建，明确重试才提交", async () => {
  const h = harness([], { task: task({ id: "local-new" }) });
  const create = h.api.create;
  h.api.create = async () => { throw new DidaApiError("断线"); };
  await assert.rejects(h.sync(), /断线/);
  h.api.create = create;
  await h.sync();
  const [entry] = h.state.entries;
  assert.equal(entry.sending, "create");
  assert.equal(hasProblem(entry), true);
  assert.deepEqual(h.writes, []);
  resolve(entry, "retry");
  await h.sync();
  assert.deepEqual(h.writes, ["create"]);
  assert.equal(hasProblem(entry), false);
});

test("已完成的重复任务按滴答复查返回的新日期继续，不重复完成下一次", async () => {
  const base = task({ repeatFlag: "RRULE:FREQ=DAILY;INTERVAL=1" });
  const next = { ...base, startDate: "2026-12-13", dueDate: "2026-12-14" };
  const h = harness([base], { task: { ...base, status: 2 }, base });
  const complete = h.api.complete;
  h.api.complete = async (project, id) => {
    await complete(project, id);
    h.cloud.set(id, next);
  };
  await h.sync();
  await h.sync();
  assert.deepEqual(h.writes, ["complete"]);
  assert.deepEqual(h.state.entries[0].task, next);
});

test("离线勾选期间云端已经推进到下一次的重复任务不会被误完成", async () => {
  const base = task({ repeatFlag: "RRULE:FREQ=DAILY" });
  const next = { ...base, startDate: "2026-12-13", dueDate: "2026-12-14" };
  const h = harness([next], { task: { ...base, status: 2 }, base });
  await h.sync();
  assert.equal(hasProblem(h.state.entries[0]), true);
  assert.deepEqual(h.writes, []);
});

for (const concurrentStep of ["update", "move"] as const) {
  test(`${concurrentStep} 请求期间重复任务推进到下一次，当前及后续同步均不误完成`, async () => {
    const base = task({ repeatFlag: "RRULE:FREQ=DAILY" });
    const local = { ...base, status: 2, ...(concurrentStep === "update" ? { title: "修改标题" } : { projectId: "p2" }) };
    const h = harness([base], { task: local, base });
    const advance = (current: Task) => {
      const next = { ...current, startDate: "2026-12-13", dueDate: "2026-12-14" };
      h.cloud.set(next.id, next);
      return next;
    };
    const { update, move } = h.api;
    h.api.update = async input => advance(await update(input));
    h.api.move = async (from, to, id) => advance(await move(from, to, id));
    await h.sync();
    assert.equal(hasProblem(h.state.entries[0]), true);
    await h.sync();
    assert.deepEqual(h.writes, [concurrentStep]);
    assert.equal(h.cloud.get(base.id)?.status, 0);
  });
}

test("上次完成请求断线，服务端已完成则认领结果，不再发送完成请求", async () => {
  const h = harness([task()], { base: task(), task: task({ status: 2 }) });
  const complete = h.api.complete;
  h.api.complete = async (project, id) => {
    await complete(project, id);
    throw new DidaApiError("断线");
  };
  await assert.rejects(h.sync(), /断线/);
  const [entry] = h.state.entries;
  assert.equal(entry.sending, "complete");
  await h.sync();
  assert.equal(entry.base?.status, 2);
  assert.equal(hasProblem(entry), false);
  assert.deepEqual(h.writes, ["complete"]);
});

test("本地改清单和标题并完成，先移动再更新，云端移动后只更新本地映射", async () => {
  const local = task({ title: "周报终稿", projectId: "p2", status: 2 });
  const h = harness([task()], { base: task(), task: local });
  await h.sync();
  assert.deepEqual(h.writes, ["move", "update", "complete"]);
  assert.deepEqual(h.cloud.get(local.id), local);
  h.cloud.set(local.id, { ...local, projectId: "inbox" });
  await h.sync();
  assert.equal(h.state.entries[0].task.projectId, "inbox");
  assert.deepEqual(h.writes, ["move", "update", "complete"]);
});

test("云端记录消失时保留笔记和本地修改，不自动重建，重新出现后继续合并", async () => {
  const local = task({ priority: 5 });
  const h = harness([], { base: task(), task: local, path: "周报.md" });
  await h.sync();
  const [entry] = h.state.entries;
  assert.equal(entry.problem?.missing, true);
  assert.equal(entry.path, "周报.md");
  assert.deepEqual(entry.task, local);
  assert.deepEqual(h.writes, []);
  h.cloud.set(local.id, task());
  await h.sync();
  assert.equal(hasProblem(entry), false);
  assert.deepEqual(h.cloud.get(local.id), local);
});

test("单独可读但已不在清单中的待办可能在回收站，暂停更新", async () => {
  const h = harness([task()], { base: task(), task: task({ priority: 3 }) });
  h.api.tasks = async () => [];
  await h.sync();
  assert.equal(h.state.entries[0].problem?.missing, true);
  assert.deepEqual(h.writes, []);
});

test("已完成记录超出查询时间窗，待办消失后可以通过单任务查询确认完成", async () => {
  const h = harness([task({ status: 2 })], { base: task(), task: task() });
  h.api.completed = async () => [];
  await h.sync();
  assert.equal(h.state.entries[0].task.status, 2);
  assert.equal(hasProblem(h.state.entries[0]), false);
  assert.deepEqual(h.writes, []);
});

test("不把还原和放弃伪装为普通更新，云端恢复、放弃可接收", async () => {
  for (const [from, to] of [[2, 0], [0, -1], [-1, 0]]) {
    const base = task({ status: from });
    const changed = task({ status: to });
    const h = harness([base], { task: changed, base });
    await h.sync();
    assert.equal(hasProblem(h.state.entries[0]), true);
    assert.deepEqual(h.writes, []);
    h.cloud.set(base.id, changed);
    await h.sync();
    assert.equal(hasProblem(h.state.entries[0]), false);
    assert.deepEqual(h.state.entries[0].base, changed);
    assert.deepEqual(h.writes, []);
  }
});

test("云端未采纳修改时保留明确重试入口，避免反复覆盖", async () => {
  const local = task({ title: "本地修改" });
  const h = harness([task()], { task: local, base: task() });
  const update = h.api.update;
  h.api.update = async () => task();
  await h.sync();
  const [entry] = h.state.entries;
  assert.equal(entry.problem?.canRetry, true);
  h.api.update = update;
  await h.sync();
  assert.deepEqual(h.writes, []);
  resolve(entry, "retry");
  await h.sync();
  assert.deepEqual(h.cloud.get(local.id), local);
});

test("拉取不完整、保存失败或关联笔记出错时不向云端写入", async () => {
  const h = harness([], { task: task({ id: "local" }) });
  const tasks = h.api.tasks;
  h.api.tasks = async id => {
    if (id === "p2") throw new DidaApiError("清单读取失败", 503);
    return tasks(id);
  };
  await assert.rejects(h.sync(), /清单读取失败/);
  assert.deepEqual(h.writes, []);
  assert.equal(h.state.lastSync, "");
  h.api.tasks = tasks;
  h.state.entries[0].noteError = "格式错误";
  await h.sync();
  assert.deepEqual(h.writes, []);
  delete h.state.entries[0].noteError;
  const engine = new SyncEngine(h.state, h.api, async () => { throw new Error("写入失败"); });
  await assert.rejects(engine.sync(), /保存/);
  assert.deepEqual(h.writes, []);
});
