import assert from "node:assert/strict";
import { test } from "node:test";
import { DidaApi } from "../src/api";
import { convertToLocalOnly } from "../src/local-only";
import { draft } from "../src/merge";
import type { Task } from "../src/model";
import { emptyState, type State } from "../src/sync";

function task(id: string, parentId?: string, status = 0): Task {
  return { ...draft("work", ""), id, title: id, parentId, status };
}

function fixture() {
  const members = [task("parent"), task("leaf", "child", 2), task("child", "parent")];
  const other = { ...task("other"), projectId: "inbox" };
  const state: State = {
    ...emptyState(), didaInbox: "inbox123", defaultProject: "work", historyDays: 90,
    projects: [{ id: "inbox", name: "收集箱" }, { id: "work", name: "工作" }],
    entries: [...members, other].map(t => ({ task: t, base: structuredClone(t) })),
  };
  // The archive is outside this device's history window. No client has
  // approved deleting it, even though it lives in the selected list.
  const archive = task("archive", undefined, 2);
  const remote = new Map([...members, archive, other].map(t => [t.id, structuredClone(t)]));
  const calls: string[] = [];
  const api = {
    async identifyInbox() { calls.push("account"); return "inbox123"; },
    async projects() { calls.push("projects"); return structuredClone(state.projects); },
    async tasks(project: string) {
      calls.push("tasks");
      return structuredClone([...remote.values()].filter(t => t.projectId === project && !t.status));
    },
    async completed() {
      calls.push("completed");
      return structuredClone([...remote.values()].filter(t => t.status === 2 && t.id !== archive.id));
    },
    async get(project: string, id: string) {
      calls.push("get-" + id);
      const found = remote.get(id);
      return found?.projectId === project ? structuredClone(found) : null;
    },
    verifyChildren(_task: Task, _allowed: ReadonlySet<string>) {},
    verifyLocalCopy(_task: Task) {},
    async remove(project: string, id: string) {
      calls.push("delete-" + id);
      assert.equal(project, "work");
      assert.ok(remote.delete(id));
    },
  };
  const run = (save = async () => {}, stopped = () => false) =>
    convertToLocalOnly(state, "work", api, async () => { calls.push("save"); await save(); }, stopped);
  const writes = () => calls.filter(call => call.startsWith("delete-"));
  return { state, api, calls, remote, run, writes };
}

test("仅本地先核对原任务并保存副本，按原 ID 从子到父逐条删除和回读，保留未下载历史和其他清单", async () => {
  const { state, calls, remote, run, writes } = fixture();
  const before = structuredClone(state);
  const count = await run(async () => {
    // Simulate unlinkDidaList replacing objects and remapping the local IDs.
    state.entries = state.entries.map(({ task: t, base }) => t.projectId === "work"
      ? { task: { ...t, id: "local-" + t.id, projectId: "local:work", parentId: t.parentId && "local-" + t.parentId } }
      : { task: t, base });
    state.didaDetachedIds = ["work"];
  });
  assert.equal(count, 3);
  assert.deepEqual(writes(), ["delete-leaf", "delete-child", "delete-parent"]);
  const preflight = calls.slice(0, calls.indexOf("save"));
  for (const read of ["account", "projects", "tasks", "completed", "get-parent", "get-child", "get-leaf"]) {
    assert.ok(preflight.includes(read), read);
  }
  for (const id of ["leaf", "child", "parent"]) {
    const pos = calls.indexOf("delete-" + id);
    assert.ok(pos > calls.indexOf("save"));
    assert.ok(calls.slice(calls.indexOf("save"), pos).includes("get-" + id));
    assert.ok(calls.slice(pos + 1).includes("get-" + id));
  }
  assert.deepEqual([...remote.keys()], ["archive", "other"]);
  assert.equal(state.entries[1].task.parentId, "local-child");
  assert.deepEqual(state.entries[3], before.entries[3]);
  assert.equal(calls.filter(c => c === "save").length, 1);
  await assert.rejects(run());
  assert.equal(writes().length, 3, "已转本地的旧清单不可重复删除");
});

test("未同步的本地修改、草稿、冲突和原生复选框阻止云端删除", async () => {
  for (const change of [
    (s: State) => { s.entries[1].task.title = "未同步的修改"; },
    (s: State) => { s.entries[1].base!.id = "别的任务"; },
    (s: State) => { delete s.entries[1].base; },
    (s: State) => { s.entries[1].problem = { message: "冲突" }; },
    (s: State) => { s.nativeEnabled = true; s.nativeProject = "work"; },
  ]) {
    const { state, run, calls } = fixture();
    change(state);
    await assert.rejects(run());
    assert.deepEqual(calls, [], "本地检查未通过时不访问云端");
  }
});

test("仅本地转换核对列表、历史及逐条详情，写盘后新增提醒也会在 DELETE 前拦截", async () => {
  for (const at of ["list", "history", "detail", "after-save"]) {
    const { state } = fixture();
    const only = task("saved", undefined, at === "history" ? 2 : 0);
    state.entries = [{ task: only, base: structuredClone(only) }];
    let saved = false, deletes = 0;
    const item = (step: string) => ({
      ...only, childIds: [], reminders: at === step ? ["TRIGGER:PT0S"] : [],
    });
    const api = new DidaApi("test-token", async ({ method, url }) => {
      const reply = (body: unknown) => ({ status: 200, text: JSON.stringify(body) });
      if (method === "DELETE") { deletes++; throw new Error("Unexpected deletion"); }
      if (url.endsWith("/project/inbox/data")) return reply({ project: { id: "inbox123" }, tasks: [] });
      if (url.endsWith("/project")) return reply([{ id: "work", name: "工作" }]);
      if (url.endsWith("/project/work/data")) return reply({ tasks: only.status ? [] : [item("list")] });
      if (url.endsWith("/task/completed")) return reply(only.status ? [item("history")] : []);
      if (url.endsWith("/project/work/task/saved")) return reply(item(saved ? "after-save" : "detail"));
      throw new Error("Unexpected request");
    });
    const run = convertToLocalOnly(state, "work", api, async () => { saved = true; }, () => false);
    await assert.rejects(run, /提醒/, at);
    assert.equal(saved, at === "after-save", at);
    assert.equal(deletes, 0, at);
  }
});

test("云端清单或任务增删改、额外子任务和预检读失败，均在保存和删除前中止", async () => {
  type Fixture = ReturnType<typeof fixture>;
  const changes: ((f: Fixture) => void)[] = [
    f => { f.remote.set("new", task("new")); },
    f => { f.remote.set("new", task("new", "parent", 2)); },
    f => { f.remote.delete("child"); },
    f => { f.remote.get("leaf")!.content = "来自另一设备"; },
    f => { f.remote.get("child")!.projectId = "inbox"; },
    f => { f.api.identifyInbox = async () => "inbox999"; },
    f => { f.api.projects = async () => [{ id: "work", name: "另一设备已改名" }]; },
    f => { f.api.get = async () => { throw new Error("预检中断"); }; },
    f => { f.api.verifyChildren = (t, allowed) => {
      if (t.id === "parent" && !allowed.has("hidden")) throw new Error("未核对子任务");
    }; },
  ];
  for (const change of changes) {
    const f = fixture();
    change(f);
    const before = structuredClone(f.state);
    await assert.rejects(f.run(), String(change));
    assert.deepEqual(f.state, before);
    assert.ok(!f.calls.includes("save"), String(change));
    assert.deepEqual(f.writes(), [], String(change));
  }
});

test("本地保存失败、停用或保存期间有其他设备修改，均不发出删除请求", async () => {
  for (const scenario of ["save", "stop", "edit"]) {
    const { run, calls, remote, writes } = fixture();
    let stopped = false;
    await assert.rejects(run(async () => {
      if (scenario === "save") throw new Error("磁盘已满");
      if (scenario === "stop") stopped = true;
      if (scenario === "edit") remote.get("leaf")!.title = "已修改";
    }, () => stopped), scenario);
    assert.ok(calls.includes("save"));
    assert.deepEqual(writes(), [], scenario);
  }
});

test("删除请求中断、未生效或回读失败时不重试，也不继续删除父任务", async () => {
  for (const scenario of ["lost", "ignored", "read"]) {
    const { api, run, calls, remote, writes } = fixture();
    const remove = api.remove, get = api.get;
    api.remove = async (project, id) => {
      if (scenario === "ignored") { calls.push("delete-" + id); return; }
      await remove(project, id);
      if (scenario === "lost") throw new Error("删除响应丢失");
    };
    api.get = async (project, id) => {
      if (scenario === "read" && writes().length) throw new Error("回读失败");
      return get(project, id);
    };
    await assert.rejects(run(), /0\/3/, scenario);
    assert.deepEqual(writes(), ["delete-leaf"], scenario);
    assert.ok(remote.has("child") && remote.has("parent") && remote.has("archive"));
  }
});

test("删除第一项后另一设备变更父任务或新增子任务，立即停止并保留尚未删除的任务", async () => {
  for (const scenario of ["edited", "new-child"]) {
    const { api, run, remote, writes } = fixture();
    const remove = api.remove;
    api.remove = async (project, id) => {
      await remove(project, id);
      if (id !== "leaf") return;
      if (scenario === "edited") remote.get("child")!.title = "已变更";
      else remote.set("late", task("late", "child"));
    };
    api.verifyChildren = (t, allowed) => {
      for (const item of remote.values()) {
        if (item.parentId === t.id && !allowed.has(item.id)) throw new Error("新增了子任务");
      }
    };
    await assert.rejects(run(), /1\/3/, scenario);
    assert.deepEqual(writes(), ["delete-leaf"], scenario);
    assert.ok(remote.has("parent") && remote.has("child"));
    if (scenario === "new-child") assert.ok(remote.has("late"));
  }
});
