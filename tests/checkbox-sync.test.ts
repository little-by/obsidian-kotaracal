import assert from "node:assert/strict";
import test from "node:test";
import type { App, TFile } from "obsidian";
import { NativeTasks } from "../src/native-tasks";
import { checkboxRow, reconcileCheckboxes } from "../src/checkbox-sync";
import { didaScope } from "../src/routing";
import { emptyState, hasProblem, pending, resolve, SyncEngine } from "../src/sync";
import type { Task } from "../src/model";

function fixture(source: string, allowReopen = true) {
  const file = { path: "工作/本周.md", extension: "md", body: source } as TFile & { body: string };
  const app = {
    vault: {
      getMarkdownFiles: () => [file],
      getFileByPath: (path: string) => file.path === path ? file : null,
      cachedRead: async () => file.body,
      read: async () => file.body,
      process: async (_file: TFile, change: (source: string) => string) => (file.body = change(file.body)),
    },
  } as unknown as App;
  const state = emptyState();
  state.nativeEnabled = true;
  state.nativePath = "工作";
  state.nativeProject = "p1";
  const cloud = new Map<string, Task>();
  const writes: string[] = [];
  let sequence = 0;
  const api = {
    async projects() { return [{ id: "inbox", name: "收集箱" }, { id: "p1", name: "工作计划" }]; },
    async tasks(projectId: string) {
      return [...cloud.values()].filter(task => task.projectId === projectId && task.status === 0);
    },
    async completed() { return [...cloud.values()].filter(task => task.status === 2); },
    async get(_project: string, id: string) { return cloud.get(id) ?? null; },
    async create(input: Task) {
      const task = { ...input, id: "server-" + ++sequence, status: 0 };
      writes.push("create " + task.title);
      cloud.set(task.id, task);
      return task;
    },
    async update(input: Task) {
      const task = { ...input, status: cloud.get(input.id)!.status };
      writes.push("update " + task.title);
      cloud.set(task.id, task);
      return task;
    },
    async move(_from: string, to: string, id: string) {
      writes.push("move " + id);
      const next = { ...cloud.get(id)!, projectId: to };
      cloud.set(id, next);
      return next;
    },
    async complete(_project: string, id: string) {
      writes.push("complete " + id);
      cloud.set(id, { ...cloud.get(id)!, status: 2 });
    },
    async reopen(_project: string, id: string) {
      writes.push("reopen " + id);
      if (!allowReopen) return null;
      const current = { ...cloud.get(id)!, status: 0 };
      cloud.set(id, current);
      return current;
    },
  };
  let native = new NativeTasks(app);
  const engine = new SyncEngine(state, api, async () => {});
  const scan = async (accepts?: (id: string) => boolean) => {
    await native.scan(!!state.nativeEnabled, state.nativePath!, state.folder);
    return reconcileCheckboxes(state, native, undefined, [], accepts);
  };
  const sync = async (accepts?: (id: string) => boolean) => {
    await scan(accepts);
    await engine.sync();
    await scan(accepts);
  };
  const restart = () => { native = new NativeTasks(app); };
  return { file, state, cloud, writes, scan, sync, native, restart };
}

test("复选框进入所选 DAV 清单，切换目标后已关联任务及其层级不变", async () => {
  const h = fixture("正文不上传\n- [ ] 项目甲\n  - [ ] 子任务");
  const project = "dav:" + crypto.randomUUID();
  h.state.nativeProject = project;
  await h.scan();
  const [parent, child] = h.state.entries;
  assert.ok(parent.task.id.startsWith(project + ":"));
  assert.equal(child.task.parentId, parent.task.id);
  assert.equal(parent.task.content, "");
  h.state.nativeProject = "p1";
  h.file.body += "\n- [ ] 项目乙";
  await h.scan();
  assert.equal(child.task.projectId, project);
  assert.equal(child.task.parentId, parent.task.id);
  assert.deepEqual(didaScope(h.state).scoped.entries.map(e => e.task.title), ["项目乙"]);
});

test("切换服务时保留原标识和冲突，暂停父项下整条新分支等切回后再按原层级同步", async () => {
  const h = fixture("- [ ] 旧清单父项\n  - [ ] 已绑定子项");
  const dida = (id: string) => id === "p1";
  await h.sync(dida);
  const [parent, child] = h.state.entries;
  const key = parent.checkbox!.key;
  parent.noteError = "待处理";
  h.file.body = h.file.body.replace("旧清单父项", "本机改名") +
    "\n    - [ ] 孙项\n      - [ ] 曾孙项\n  - [ ] 新增子项\n- [ ] 新服务的独立任务";
  const dav = "dav:" + crypto.randomUUID();
  h.state.nativeProject = dav;
  await h.scan(id => id === dav);
  h.restart();
  await h.scan(id => id === dav);
  assert.deepEqual(h.state.entries.map(e => e.task.title), ["旧清单父项", "已绑定子项", "新服务的独立任务"]);
  assert.equal(h.file.body.split("\n").slice(2, 5).join("\n"), "    - [ ] 孙项\n      - [ ] 曾孙项\n  - [ ] 新增子项");
  assert.match(h.file.body, /新服务的独立任务 <!-- kotaracal-task:/);
  assert.ok(parent.checkbox?.paused && child.checkbox?.paused);
  assert.equal(parent.noteError, "待处理");
  assert.equal(parent.checkbox.key, key);
  const independent = h.state.entries[2];
  assert.equal(independent.task.projectId, dav);
  assert.ok(!independent.checkbox?.paused);
  h.state.nativeProject = "p1";
  await h.sync(dida);
  assert.equal(h.cloud.size, 5);
  assert.equal(h.cloud.get(parent.task.id)?.title, "本机改名");
  assert.equal(parent.checkbox.key, key);
  assert.ok(independent.checkbox?.paused);
  const [grandchild, leaf, newChild] = h.state.entries.slice(3);
  assert.equal((h.file.body.match(/kotaracal-task:/g) ?? []).length, 6);
  assert.equal(h.cloud.get(grandchild.task.id)?.parentId, child.task.id);
  assert.equal(h.cloud.get(leaf.task.id)?.parentId, grandchild.task.id);
  assert.equal(h.cloud.get(newChild.task.id)?.parentId, parent.task.id);
  assert.ok([...h.cloud.values()].every(task => task.projectId === "p1"));
});

test("目标清单暂停、缺失时不打新标识、不回退默认清单，已绑定任务不会变成普通任务", async () => {
  const h = fixture("- [ ] 之前已绑定");
  await h.sync();
  const [parent] = h.state.entries;
  const updated = h.file.body.replace("之前已绑定", "暂停期间修改") + "\n  - [ ] 新子任务\n- [ ] 新任务";
  h.file.body = updated;
  for (const target of ["p1", undefined]) {
    h.state.nativeProject = target;
    await h.sync(id => id === "inbox");
    assert.equal(h.state.entries.length, 1);
    assert.ok(parent.checkbox?.paused);
    assert.equal(h.file.body, updated);
    assert.deepEqual(h.writes, ["create 之前已绑定"]);
  }
  h.state.nativeProject = "p1";
  await h.sync(id => id === "p1");
  assert.equal(h.state.entries.length, 3);
  assert.equal(h.cloud.get(parent.task.id)?.title, "暂停期间修改");
  assert.equal(h.cloud.get(h.state.entries[1].task.id)?.parentId, parent.task.id);
});

test("同一服务的旧清单暂停期间不接收新子项，恢复后随父任务进入旧清单", async () => {
  const h = fixture("- [ ] 旧父项");
  const old = "dav:" + crypto.randomUUID(), current = "dav:" + crypto.randomUUID();
  h.state.nativeProject = old;
  await h.scan(id => id === old);
  h.state.nativeProject = current;
  h.file.body += "\n  - [ ] 子项\n    - [ ] 孙项\n- [ ] 新父项";
  await h.scan(id => id === current);
  assert.deepEqual(h.state.entries.map(e => e.task.projectId), [old, current]);
  await h.scan(id => id === old || id === current);
  const [parent, fresh, child, leaf] = h.state.entries;
  assert.equal(fresh.task.projectId, current);
  assert.equal(child.task.projectId, old);
  assert.ok(child.task.id.startsWith(old + ":"));
  assert.equal(child.task.parentId, parent.task.id);
  assert.equal(leaf.task.projectId, old);
  assert.equal(leaf.task.parentId, child.task.id);
});

test("原生复选框取消勾选，滴答确认才算同步成功，失败不会自动重复提交", async () => {
  for (const accepted of [true, false]) {
    const h = fixture("- [x] 复核", accepted);
    await h.sync();
    const [entry] = h.state.entries;
    assert.equal(h.cloud.get(entry.task.id)?.status, 2);
    h.file.body = h.file.body.replace("[x]", "[ ]");
    await h.sync();
    await h.sync();
    assert.equal(h.cloud.get(entry.task.id)?.status, accepted ? 0 : 2);
    assert.equal(entry.task.status, 0);
    assert.equal(!!entry.problem, !accepted);
    assert.deepEqual(h.writes, ["create 复核", "complete server-1", "reopen server-1"]);
    if (!accepted) {
      resolve(entry, "theirs");
      await h.sync();
      assert.ok(h.file.body.includes("[x]"));
    }
  }
});

test("复选框三级导入先建父项，云端 ID 回填后不重复创建，原笔记其他文字不进入任务", async () => {
  const h = fixture([
    "---", "private: 个人字段", "---", "不公开的笔记正文",
    "- [ ] 家庭计划", "  - [ ] 规划路线 #目的地", "    - [ ] 订车票 📅 2026-12-12 ^ticket",
    "- [x] 整理旧账", "```", "- [ ] 代码示例", "```",
  ].join("\r\n"));
  assert.equal(await h.scan(), true);
  const [parent, child, grandchild] = h.state.entries;
  assert.equal(child.task.parentId, parent.task.id);
  assert.equal(grandchild.task.parentId, child.task.id);
  assert.equal(h.state.entries.length, 4);
  const stamped = h.file.body;
  const keys = h.state.entries.map(e => e.checkbox!.key);
  assert.equal(new Set(keys).size, 4);
  assert.equal((stamped.match(/kotaracal-task:/g) ?? []).length, 4);
  await h.sync();
  assert.equal(parent.task.id, "server-1");
  assert.equal(child.task.parentId, parent.task.id);
  assert.equal(grandchild.task.parentId, child.task.id);
  assert.equal(h.cloud.get("server-3")?.startDate, "2026-12-12");
  assert.equal(h.cloud.get("server-4")?.status, 2);
  assert.equal(h.state.entries.some(e => hasProblem(e) || pending(e)), false);
  assert.ok([...h.cloud.values()].every(task => task.projectId === "p1" && !task.content));
  assert.doesNotMatch(JSON.stringify([...h.cloud.values()]), /个人字段|笔记正文|代码示例|dida-task|ticket|目的地/);
  h.restart();
  await h.sync();
  assert.deepEqual(h.state.entries.map(e => e.checkbox!.key), keys);
  assert.equal(h.file.body, stamped);
  assert.deepEqual(h.writes, ["create 家庭计划", "create 规划路线", "create 订车票", "create 整理旧账", "complete server-4"]);
});

test("双向修改保持私有文本、云端描述和时间，完成勾选不重复提交", async () => {
  const h = fixture("这段私有笔记不参与同步\n- [ ] 开会 #工作 📅 2026-12-12 ^meeting");
  await h.sync();
  const [entry] = h.state.entries;
  const key = entry.checkbox!.key;
  const id = entry.task.id;
  h.file.body = h.file.body.replace("开会", "确认议题").replace("2026-12-12", "2026-12-13");
  await h.sync();
  assert.equal(h.cloud.get(id)?.title, "确认议题");
  assert.equal(h.cloud.get(id)?.startDate, "2026-12-13");
  h.cloud.set(id, { ...h.cloud.get(id)!, title: "云端改名", content: "仅限云端的说明", priority: 5,
    isAllDay: false, startDate: "2026-12-15T14:30", dueDate: "2026-12-15T14:50" });
  await h.sync();
  assert.equal(h.file.body, "这段私有笔记不参与同步\n- [ ] 云端改名 #工作 📅 2026-12-15 <!-- kotaracal-task:" + key + " --> ^meeting");
  h.file.body = h.file.body.replace("2026-12-15", "2026-12-16").replace("[ ]", "[x]");
  await h.sync();
  assert.equal(h.cloud.get(id)?.status, 2);
  assert.equal(h.cloud.get(id)?.content, "仅限云端的说明");
  assert.equal(h.cloud.get(id)?.priority, 5);
  assert.equal(h.cloud.get(id)?.startDate, "2026-12-16T14:30");
  assert.equal(h.cloud.get(id)?.dueDate, "2026-12-16T14:50");
  await h.sync();
  assert.equal(h.writes.filter(write => write.startsWith("complete ")).length, 1);
});

test("首次导入已勾选的三级任务，先建完整层级，再从叶节点向上完成，重试不重复写入", async () => {
  const h = fixture("- [x] 祖父\n  - [x] 父项\n    - [x] 子项");
  await h.sync();
  const [root, parent, child] = h.state.entries;
  assert.deepEqual(h.writes, [
    "create 祖父", "create 父项", "create 子项",
    "complete server-3", "complete server-2", "complete server-1",
  ]);
  assert.equal(h.cloud.get(parent.task.id)?.parentId, root.task.id);
  assert.equal(h.cloud.get(child.task.id)?.parentId, parent.task.id);
  assert.ok(h.state.entries.every(entry => entry.task.status === 2 && !hasProblem(entry) && !pending(entry)));
  assert.ok([...h.cloud.values()].every(task => task.status === 2));
  await h.sync();
  assert.equal(h.cloud.size, 3);
  assert.equal(h.writes.length, 6);
});

test("云端完成同步回原行，移动文件及调整缩进后沿用原任务 ID", async () => {
  const h = fixture("- [ ] 甲\n- [ ] 乙\n- [ ] 丙");
  await h.sync();
  const [first, second, third] = h.state.entries;
  h.file.path = "工作/已改名.md";
  h.file.body = "\n" + h.file.body.replace("- [ ] 乙", "  - [ ] 乙");
  h.cloud.set(third.task.id, { ...third.task, status: 2 });
  await h.sync();
  assert.equal(second.checkbox?.path, h.file.path);
  assert.equal(second.checkbox?.line, 2);
  assert.equal(h.cloud.get(second.task.id)?.parentId, first.task.id);
  assert.match(h.file.body, /- \[x\] 丙/);
  h.file.body = h.file.body.replace("  - [ ] 乙", "- [ ] 乙");
  await h.sync();
  assert.equal(h.cloud.get(second.task.id)?.parentId, undefined);
  assert.equal(h.cloud.size, 3);
});

test("误删标识不会生成重复任务，恢复后正常导入同一文件的新行", async () => {
  const h = fixture("- [ ] 开会\n  - [ ] 预约会议室");
  await h.sync();
  const [first, child] = h.state.entries;
  const original = h.file.body;
  h.file.body = original.replace(/ <!--.*?-->/, "") + "\n- [ ] 复盘";
  await h.sync();
  assert.equal(h.cloud.size, 2);
  assert.match(first.noteError!, /找不到原标识/);
  assert.match(child.noteError!, /父任务的标识/);
  h.file.body = original + "\n- [ ] 复盘";
  await h.sync();
  assert.equal(h.cloud.size, 3);
  assert.equal(hasProblem(first) || hasProblem(child), false);
  assert.equal(h.cloud.get(child.task.id)?.parentId, first.task.id);
});

test("重复 key 与删行均暂停该项，恢复原行后不会丢任务或重建副本", async () => {
  const h = fixture("- [ ] 原记录");
  await h.sync();
  const [entry] = h.state.entries;
  const original = h.file.body;
  h.file.body += "\n" + original.replace("原记录", "副本");
  await h.sync();
  assert.match(entry.noteError!, /重复/);
  assert.throws(() => checkboxRow(h.native, entry.checkbox!.key), /重复/);
  assert.equal(h.state.entries.length, 1);
  h.file.body = "";
  await h.sync();
  assert.equal(entry.checkbox?.missing, true);
  assert.ok(entry.noteError);
  assert.equal(h.cloud.size, 1);
  h.file.body = original;
  await h.sync();
  assert.equal(hasProblem(entry), false);
  assert.deepEqual(h.writes, ["create 原记录"]);
});

test("原行与日历同字段冲突可选两端，原行与滴答同字段冲突也不会覆盖", async () => {
  for (const useFile of [true, false]) {
    const h = fixture("- [ ] 初始");
    await h.sync();
    const [entry] = h.state.entries;
    h.file.body = h.file.body.replace("初始", "原行");
    entry.task = { ...entry.task, title: "日历" };
    await h.sync();
    assert.match(entry.noteError!, /同时修改/);
    assert.equal(h.cloud.get(entry.task.id)?.title, "初始");
    await reconcileCheckboxes(h.state, h.native, { entry, useFile, observed: entry.noteConflict! });
    await h.sync();
    const selected = useFile ? "原行" : "日历";
    assert.equal(h.cloud.get(entry.task.id)?.title, selected);
    assert.ok(h.file.body.startsWith("- [ ] " + selected));
    h.file.body = h.file.body.replace(selected, "本地改名");
    h.cloud.set(entry.task.id, { ...entry.task, title: "云端改名" });
    await h.sync();
    assert.deepEqual(entry.problem?.fields, ["title"]);
    assert.ok(h.file.body.startsWith("- [ ] 本地改名"));
    resolve(entry, "theirs");
    await h.sync();
    assert.ok(h.file.body.startsWith("- [ ] 云端改名"));
  }
});

test("关闭或切换范围时暂停原生任务，未同步的本地编辑不上传，恢复后再次合并", async () => {
  const h = fixture("- [ ] 第一条");
  await h.sync();
  const [entry] = h.state.entries;
  h.file.body = h.file.body.replace("第一条", "离线编辑");
  await h.scan();
  assert.ok(pending(entry));
  h.state.nativeEnabled = false;
  await h.sync();
  assert.ok(entry.checkbox?.paused);
  assert.equal(h.cloud.get(entry.task.id)?.title, "第一条");
  assert.equal(h.state.entries.length, 1);
  h.state.nativeEnabled = true;
  h.state.nativePath = "其他";
  await h.sync();
  assert.ok(entry.checkbox?.paused);
  assert.deepEqual(h.writes, ["create 第一条"]);
  h.state.nativePath = "工作";
  await h.sync();
  assert.equal(h.cloud.get(entry.task.id)?.title, "离线编辑");
  assert.equal(h.state.entries.length, 1);
});
