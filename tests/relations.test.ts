import test from "node:test";
import assert from "node:assert/strict";
import { DidaApiError } from "../src/api";
import { parentFirst, parentProblem } from "../src/hierarchy";
import { merge, same } from "../src/merge";
import type { Task } from "../src/model";
import { emptyState, hasProblem, pending, resolve, SyncEngine, type Entry, type State } from "../src/sync";

function task(id: string, props: Partial<Task> = {}): Task {
  return { id, projectId: "p1", title: id, content: "", priority: 0, status: 0,
    tags: [], isAllDay: true, timeZone: "Asia/Shanghai", startDate: "", dueDate: "",
    repeatFlag: "", ...props };
}

function session(remote: Task[], ...entries: Entry[]) {
  const state: State = { ...emptyState(), entries };
  const saved: State[] = [];
  const cloud = new Map(remote.map(t => [t.id, t]));
  const writes: string[] = [];
  let ids = 0;
  function store(input: Task): Task {
    const value = { ...input };
    if (value.items) {
      value.items = value.items.map(item => item.id.startsWith("local-")
        ? { ...item, id: "item-" + (++ids) } : { ...item });
    }
    cloud.set(value.id, value);
    return value;
  }
  const api = {
    async projects() { return [{ id: "p1", name: "工作" }, { id: "p2", name: "生活" }]; },
    async tasks(projectId: string) {
      return [...cloud.values()].filter(t => t.projectId === projectId && t.status === 0);
    },
    async completed() { return [...cloud.values()].filter(t => t.status === 2); },
    async get(projectId: string, id: string) {
      const item = cloud.get(id);
      return item?.projectId === projectId ? item : null;
    },
    async create(input: Task) {
      writes.push("create:" + input.title);
      return store({ ...input, id: "server-" + (++ids), status: 0 });
    },
    async move(from: string, to: string, id: string) {
      assert.equal(cloud.get(id)?.projectId, from);
      writes.push("move:" + id);
      return store({ ...cloud.get(id)!, projectId: to });
    },
    async update(input: Task) {
      writes.push("update:" + input.id);
      return store({ ...input, status: cloud.get(input.id)!.status });
    },
    async complete(_projectId: string, id: string) {
      writes.push("complete:" + id);
      store({ ...cloud.get(id)!, status: 2 });
    },
  };
  const engine = new SyncEngine(state, api, async () => { saved.push(structuredClone(state)); });
  return { state, saved, cloud, api, writes, sync: () => engine.sync() };
}

test("逆序离线三级任务与同级任务在同一轮依次创建，保存真实父级 ID，保持原条目顺序", async () => {
  const root = task("local-root");
  const branch = task("local-branch", { parentId: root.id });
  const leaf = task("local-leaf", { parentId: branch.id });
  const sibling = task("local-sibling", { parentId: root.id });
  const drafts = [leaf, sibling, root, branch].map(task => ({ task, written: task }));
  const h = session([], ...drafts);
  await h.sync();
  assert.deepEqual(h.writes, ["create:local-root", "create:local-branch", "create:local-leaf", "create:local-sibling"]);
  const [l, s, r, b] = h.state.entries;
  assert.deepEqual([l.task.parentId, s.task.parentId, b.task.parentId], [b.task.id, r.task.id, r.task.id]);
  assert.ok(h.state.entries.every(e => e.task.id.startsWith("server-") && !hasProblem(e) && !pending(e)));
  assert.equal(b.written?.parentId, root.id);
  assert.ok(h.saved.some(data => data.entries[2].base?.id === r.task.id &&
    data.entries[3].task.parentId === r.task.id && data.entries[1].task.parentId === r.task.id && !data.entries[3].base));
  await h.sync();
  assert.equal(h.writes.length, 4);
});

test("父任务上传失败且结果不明，不提交子任务、不重复创建", async () => {
  const root = task("local-root");
  const child = task("local-child", { parentId: root.id });
  const h = session([], { task: child }, { task: root });
  const create = h.api.create;
  h.api.create = async input => {
    await create(input);
    throw new DidaApiError("连接中断");
  };
  await assert.rejects(h.sync(), /连接中断/);
  h.api.create = create;
  await h.sync();
  await h.sync();
  assert.deepEqual(h.writes, ["create:local-root"]);
  assert.equal(h.state.entries[1].sending, "create");
  assert.ok(hasProblem(h.state.entries[0]));
  assert.equal(h.state.entries[0].task.parentId, root.id);
});

test("已分配 createdId 后断线，先保存父子映射，再次同步只提交剩余子任务", async () => {
  const root = task("local-root");
  const child = task("local-child", { parentId: root.id });
  const h = session([], { task: child }, { task: root });
  const create = h.api.create;
  h.api.create = async input => {
    const created = await create(input);
    throw new DidaApiError("未能复查", 0, created.id);
  };
  await assert.rejects(h.sync(), /未能复查/);
  const [c, r] = h.saved.at(-1)!.entries;
  assert.equal(r.task.id, "server-1");
  assert.equal(c.task.parentId, r.task.id);
  assert.equal(r.sending, undefined);
  h.api.create = create;
  await h.sync();
  await h.sync();
  assert.deepEqual(h.writes, ["create:local-root", "create:local-child"]);
  assert.equal(h.cloud.get("server-2")?.parentId, r.task.id);
  assert.ok(h.state.entries.every(e => !hasProblem(e) && !pending(e)));
});

test("仅收到新 ID 后断线，再次读取发现描述或父级未采纳，保留本地内容等待核对", async () => {
  const parent = task("parent");
  const draft = task("local-child", { parentId: parent.id, content: "会议纪要" });
  const h = session([parent], { task: draft });
  const create = h.api.create;
  h.api.create = async input => {
    const created = await create({ ...input, parentId: undefined, content: "" });
    throw new DidaApiError("单条创建复查失败", 0, created.id);
  };
  await assert.rejects(h.sync(), /复查失败/);
  await h.sync();
  await h.sync();
  const [child] = h.state.entries;
  assert.equal(child.task.id, "server-1");
  assert.equal(child.task.content, draft.content);
  assert.equal(child.task.parentId, parent.id);
  assert.ok(child.problem?.canRetry);
  assert.deepEqual(h.writes, ["create:local-child"]);
  resolve(child, "retry");
  await h.sync();
  assert.deepEqual(h.writes, ["create:local-child", "update:server-1"]);
});

test("新建时父级未被服务端采纳，核对后对同一 ID 补写关系", async () => {
  const parent = task("parent");
  const h = session([parent], { task: task("local-child", { parentId: parent.id }) });
  const create = h.api.create;
  h.api.create = input => create({ ...input, parentId: undefined });
  await h.sync();
  await h.sync();
  const [child] = h.state.entries;
  assert.ok(child.problem?.canRetry);
  assert.equal(child.task.parentId, parent.id);
  assert.equal(child.base?.parentId, undefined);
  resolve(child, "retry");
  await h.sync();
  assert.deepEqual(h.writes, ["create:local-child", "update:server-1"]);
  assert.equal(h.cloud.get(child.task.id)?.parentId, parent.id);
});

test("本地移动父级、解除父级、跨清单后设置新父级，云端再调整时只拉取", async () => {
  const a = task("a"), b = task("b"), other = task("other", { projectId: "p2" });
  const base = task("child", { parentId: a.id });
  const h = session([a, b, other, base], { base, task: { ...base, parentId: b.id } });
  const [child] = h.state.entries;
  await h.sync();
  assert.equal(h.cloud.get(base.id)?.parentId, b.id);
  child.task = { ...child.task, parentId: "" };
  await h.sync();
  assert.ok(!h.cloud.get(base.id)?.parentId);
  child.task = { ...child.task, parentId: other.id, projectId: other.projectId };
  await h.sync();
  assert.equal(h.cloud.get(base.id)?.parentId, other.id);
  h.cloud.set(base.id, base);
  await h.sync();
  assert.equal(child.task.parentId, a.id);
  assert.equal(child.task.projectId, a.projectId);
  assert.deepEqual(h.writes, ["update:child", "update:child", "move:child", "update:child"]);
});

test("云端父级关系改变时保留独立标题修改，双方同时重设父级则待核对", async () => {
  const base = task("child", { parentId: "a" });
  const local = { ...base, title: "新标题" };
  const remote = { ...base, parentId: "b" };
  const combined = merge(base, local, remote);
  assert.deepEqual(combined.conflicts, []);
  assert.deepEqual(combined.mine, { ...remote, title: local.title });
  const h = session([task("a"), task("b"), task("c"), remote],
    { base, task: { ...local, parentId: "c" } });
  await h.sync();
  assert.deepEqual(h.writes, []);
  assert.deepEqual(h.state.entries[0].problem?.fields, ["parent"]);
  resolve(h.state.entries[0], "theirs");
  await h.sync();
  assert.deepEqual(h.cloud.get("child"), combined.mine);
});

test("临时循环、缺失、已完成和跨清单父级不会导致循环或错误写入", async () => {
  const a = task("local-a", { parentId: "local-b" });
  const b = task("local-b", { parentId: a.id });
  const entries = [a, b].map(task => ({ task }));
  assert.equal(new Set(parentFirst(entries)).size, 2);
  assert.match(parentProblem(a, new Map([[a.id, a], [b.id, b]])), /自己/);
  const done = task("done", { status: 2 }), other = task("other", { projectId: "p2" });
  const h = session([done, other], ...entries,
    { task: task("local-1", { parentId: done.id }) },
    { task: task("local-2", { parentId: other.id }) },
    { task: task("local-3", { parentId: "missing" }) });
  await h.sync();
  assert.deepEqual(h.writes, []);
  assert.ok(h.state.entries.slice(0, 5).every(hasProblem));
});

test("检查项按 ID 合并本地勾选、远端改名、双方新增，保留时间和排序信息", async () => {
  const first = { id: "one", title: "检查", status: 0, sortOrder: 17 };
  const second = { id: "two", title: "寄出", status: 0 };
  const base = task("list", { items: [first, second] });
  const local = { ...base, items: [{ ...first, status: 1 }, second, { id: "local-new", title: "查收", status: 0 }] };
  const updated = { ...first, title: "核对清单", timeZone: "Asia/Hong_Kong", startDate: "2026-12-15T10:00:00+0800" };
  const third = { id: "three", title: "跟进", status: 0 };
  const remote = { ...base, items: [updated, { ...second, status: 1 }, third] };
  const h = session([remote], { task: local, base });
  await h.sync();
  await h.sync();
  assert.deepEqual(h.writes, ["update:list"]);
  const [entry] = h.state.entries;
  assert.deepEqual(entry.task.items, [{ ...updated, status: 1 }, { ...second, status: 1 }, third,
    { id: "item-1", title: "查收", status: 0 }]);
  assert.equal(hasProblem(entry), false);
  assert.equal(pending(entry), false);
});

test("检查项删除与编辑碰撞、同项标题的并发编辑都需人工核对", () => {
  const item = { id: "one", title: "检查", status: 0 };
  const base = task("list", { items: [item] });
  const edited = { ...base, items: [{ ...item, title: "编辑" }] };
  const removed = { ...base, items: [] };
  assert.deepEqual(merge(base, edited, removed).conflicts, ["items"]);
  assert.deepEqual(merge(base, removed, edited).conflicts, ["items"]);
  assert.deepEqual(merge(base, edited, { ...base, items: [{ ...item, title: "另一编辑" }] }).conflicts, ["items"]);
  assert.ok(same(task("list"), { ...removed, parentId: "" }));
});
