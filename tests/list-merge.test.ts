import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCAL_INBOX } from "../src/features";
import { listChoices, planSnapshot, prepareCloudMerge } from "../src/list-merge";
import { draft } from "../src/merge";
import { didaList } from "../src/routing";
import { emptyState, type State } from "../src/sync";

const local = "local:paper";
const mixed = { sources: [local, "work"], target: "inbox" };

function fixture(): State {
  const note = { ...draft(local, ""), title: "一篇笔记" };
  const root = { ...draft("work", ""), id: "root", title: "准备报告" };
  const done = { ...root, id: "old", parentId: root.id, status: 2, title: "完成调研" };
  const dest = { ...draft("inbox", ""), id: "dest", title: root.title };
  return {
    ...emptyState(), defaultProject: local, didaInbox: "inbox", historyDays: 180,
    projects: [
      { id: LOCAL_INBOX, name: "本地收件箱" }, { id: local, name: "Drafts" },
      { id: "paused", name: "暂停" }, { id: "work", name: "Work" },
      { id: "inbox", name: "收集箱" }, { id: "detached", name: "已解除" }, { id: "dav:x", name: "DAV" },
    ],
    didaProjectIds: ["work", "inbox", "detached"], didaDetachedIds: ["detached"],
    entries: [
      { task: note, written: { ...note }, path: "纸稿.md" },
      { task: root, base: { ...root }, written: { ...root }, path: "报告.md" },
      { task: done, base: { ...done } }, { task: dest, base: { ...dest } },
    ],
  };
}

function server(state: State) {
  const catalog = structuredClone(state.projects.filter(p => didaList(p.id)));
  const rows = state.entries.flatMap(e => e.base ? [structuredClone(e.base)] : []);
  const calls: string[] = [];
  return {
    catalog, rows, calls,
    async identifyInbox() { calls.push("identify"); return "inbox"; },
    async projects() { calls.push("projects"); return catalog; },
    async tasks(id: string) { calls.push("tasks/" + id); return rows.filter(t => t.projectId === id && !t.status); },
    async completed(start: Date, end: Date) {
      calls.push("completed/" + ((+end - +start) / 86400000));
      return rows.filter(t => t.status === 2 && t.id !== "old");
    },
    async get(list: string, id: string) {
      calls.push("get/" + list + "/" + id);
      return rows.find(t => t.projectId === list && t.id === id) ?? null;
    },
  };
}

test("默认首个可同步的滴答清单，单选排除自身，多选保留已选目标，断开时可在本地合并", () => {
  const s = fixture();
  const targets = (ids: string[], connected = true) => listChoices(s, connected, ids, false).targets.map(p => p?.id);
  assert.deepEqual(targets([local]), ["work", "inbox", LOCAL_INBOX]);
  assert.deepEqual(targets([local, LOCAL_INBOX]), ["work", "inbox", LOCAL_INBOX, local]);
  assert.deepEqual(targets(["work"]), ["inbox"]);
  assert.deepEqual(targets(["work", local]), ["work", "inbox"]);
  assert.deepEqual(targets(["inbox", "work"]), ["work", "inbox"]);
  assert.deepEqual(targets([local], false), [LOCAL_INBOX]);
  assert.throws(() => targets(["work", local], false));
  for (const ids of [[], [local, local], ["paused"], ["detached"], ["dav:x"], ["unknown"]]) {
    assert.throws(() => targets(ids));
  }
  s.entries[0].migratingFrom = local;
  assert.throws(() => targets([local]));
  assert.deepEqual(targets([LOCAL_INBOX]), ["work", "inbox"]);
});

test("单独开启本地清单同步时优先匹配收件箱或同名清单，重名或暂停不自动选择", () => {
  const s = fixture();
  const enable = (id: string) => listChoices(s, true, [id], true).targets.map(p => p?.id ?? null);
  assert.deepEqual(enable(local), [null, "work", "inbox"]);
  assert.equal(enable(LOCAL_INBOX)[0], "inbox");
  assert.throws(() => enable("work"));
  assert.throws(() => listChoices(s, false, [local], true));
  assert.throws(() => listChoices(s, true, [local, LOCAL_INBOX], true));
  s.projects.find(p => p.id === "inbox")!.name = " drafts ";
  assert.deepEqual(enable(local), ["inbox", "work"]);
  s.projects.find(p => p.id === "paused")!.name = "DRAFTS";
  assert.throws(() => enable(local));
  s.projects.find(p => p.id === "inbox")!.name = "收集箱";
  assert.throws(() => enable(local));
});

test("确认后复核范围，来源内容、关联文件、清单、同步范围或账号变化会使快照失效", () => {
  const s = fixture();
  const before = planSnapshot(s, mixed);
  const edits: ((state: State) => void)[] = [
    s => { s.entries[0].task.content = "新增正文"; }, s => { s.entries[1].path = "改名.md"; },
    s => { s.entries[2].task.status = 0; }, s => { s.entries.push({ task: draft(local, "") }); },
    s => { s.projects.find(p => p.id === "inbox")!.name = "New"; },
    s => { s.didaProjectIds = ["inbox"]; }, s => { s.defaultProject = "inbox"; },
    s => { s.didaInbox = "other"; }, s => { s.secretId = "other"; },
  ];
  for (const edit of edits) {
    const updated = structuredClone(s);
    edit(updated);
    assert.notEqual(planSnapshot(updated, mixed), before, String(edit));
  }
  s.entries[3].task.title = "目标中无需移动的任务";
  s.projects.find(p => p.id === "paused")!.name = "其他";
  assert.equal(planSnapshot(s, mixed), before);
});

test("本地与滴答混合合并，按配置查历史并单独回查更早的已完成子任务，保留目标同名任务", async () => {
  const s = fixture();
  const api = server(s);
  const before = structuredClone(s);
  const next = await prepareCloudMerge(s, mixed, api);
  assert.deepEqual(s, before);
  assert.deepEqual(api.calls, ["identify", "projects", "completed/180", "tasks/work", "get/work/old"]);
  assert.deepEqual(next.projects, before.projects);
  assert.equal(next.defaultProject, local);
  assert.equal(next.entries.length, 4);
  assert.ok(next.entries.every(e => e.task.projectId === "inbox"));
  const [note, root, child, dest] = next.entries;
  assert.deepEqual(note, { ...before.entries[0], task: { ...before.entries[0].task, projectId: "inbox" }, migratingFrom: local });
  assert.ok(root.moveGroup);
  assert.equal(root.moveGroup, child.moveGroup);
  assert.equal(root.base?.projectId, "work");
  assert.equal(child.task.parentId, root.task.id);
  assert.equal(child.task.status, 2);
  assert.deepEqual(dest, before.entries[3]);
});

test("纯本地来源无需拉取云端任务，空本地收件箱可立即隐藏，有任务的来源等待上传完成", async () => {
  const s = fixture();
  s.defaultProject = LOCAL_INBOX;
  const api = server(s);
  const next = await prepareCloudMerge(s, { sources: [LOCAL_INBOX, local], target: "work" }, api);
  assert.deepEqual(api.calls, ["identify", "projects"]);
  assert.equal(next.defaultProject, "work");
  assert.equal(next.localInboxHidden, true);
  assert.ok(!next.projects.some(p => p.id === LOCAL_INBOX));
  assert.ok(next.projects.some(p => p.id === local));
  assert.equal(next.entries[0].migratingFrom, local);
  assert.deepEqual(next.entries.slice(1), s.entries.slice(1));
  assert.equal(s.defaultProject, LOCAL_INBOX);
});

test("预检发现来源新增、变更、移走或删除任务，或清单变动时停止整个合并", async () => {
  const changes: ((api: ReturnType<typeof server>) => void)[] = [
    api => { api.rows.push({ ...api.rows[0], id: "new" }); },
    api => { api.rows.push({ ...api.rows[0] }); },
    api => { api.rows.push({ ...api.rows[1], id: "new-completed" }); },
    api => { api.rows[0].title = "另一设备编辑"; },
    api => { api.rows[1].content = "已完成任务的新正文"; },
    api => { api.rows[0].projectId = "inbox"; }, api => { api.rows.splice(1, 1); },
    api => { api.catalog.find(p => p.id === "work")!.name = "Renamed"; },
    api => { api.catalog.splice(api.catalog.findIndex(p => p.id === "inbox"), 1); },
  ];
  const s = fixture();
  const before = structuredClone(s);
  for (const change of changes) {
    const api = server(s);
    change(api);
    await assert.rejects(prepareCloudMerge(s, mixed, api), String(change));
    assert.deepEqual(s, before);
  }
});

test("目标不可再作为来源，重复来源或无效目标在任何请求前拒绝", async () => {
  const s = fixture();
  const api = server(s);
  for (const sources of [[], [local, local], ["work", "inbox"], [local, "dav:x"], ["paused"], ["detached"]]) {
    await assert.rejects(prepareCloudMerge(s, { sources, target: "inbox" }, api));
  }
  for (const target of [null, "paused", "detached", LOCAL_INBOX, "dav:x"]) {
    await assert.rejects(prepareCloudMerge(s, { sources: [local], target }, api));
  }
  assert.deepEqual(api.calls, []);
});
