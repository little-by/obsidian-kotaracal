import assert from "node:assert/strict";
import { test } from "node:test";
import type { App, TFile } from "obsidian";
import { reconcileFiles } from "../src/bridge";
import { LOCAL_INBOX } from "../src/features";
import { localWorkspace } from "../src/local-workspace";
import { draft } from "../src/merge";
import { TaskNotes } from "../src/notes";
import { linkedId, newNote, readNote } from "../src/notes-format";
import { didaScope, didaSelected, workspaceLists } from "../src/routing";
import { pending, SyncEngine, type Entry, type State } from "../src/sync";
import { hasPendingUnlink, unlinkDidaList, unlinkEntries } from "../src/unlink-list";

const noop = async () => {};
function fixture() {
  const workspace = localWorkspace(undefined, true);
  const { state } = workspace;
  state.didaInbox = "account";
  state.notePrefix = "todo-";
  state.defaultProject = "work";
  state.projects.push({ id: "inbox", name: "收集箱" }, { id: "work", name: "工作", color: "#658df9" });
  const parent = { ...draft("work", ""), id: "p", title: "周计划", content: "保留正文" };
  const child = { ...draft("work", ""), id: "c", title: "阅读", parentId: "p", status: 2,
    items: [{ id: "item", title: "读完", status: 2, sortOrder: 8 }] };
  const local = { ...draft(LOCAL_INBOX, ""), title: "其他任务" };
  state.entries = [{ task: child, base: child, path: "阅读.md", written: child, linkOnly: true },
    { task: parent, base: parent, path: "周计划.md", written: parent }, { task: local }];
  const files = new Map([
    ["周计划.md", { path: "周计划.md", extension: "md", text: newNote(parent, "body", state)
      .replace("todo-id:", 'private: true # 保留注释\ntodo-children: ["[[阅读|阅读]]"]\ntodo-id:') }],
    ["阅读.md", { path: "阅读.md", extension: "md", text: newNote(child, "property", { notePrefix: "dida-" }) + "个人笔记" }],
  ]);
  const read = async (f: TFile) => files.get(f.path)!.text;
  const app = {
    metadataCache: { getFileCache: () => null },
    vault: {
      getFileByPath: (path: string) => files.get(path),
      getMarkdownFiles: () => [...files.values()],
      cachedRead: read, read,
      async process(file: TFile, edit: (source: string) => string) {
        const row = files.get(file.path)!;
        row.text = edit(row.text);
      },
    },
  } as unknown as App;
  const saved: State[] = [];
  const persist = async (next: State) => { saved.push(localWorkspace(structuredClone(workspace.cache(next)), true).state); };
  return { state, app, files, saved, persist, parent, child };
}

test("解除关联保留清单和子任务，重建任务与检查项 ID，保持双链、前缀、正文和默认清单", async () => {
  const { state, app, saved, persist, files, parent, child } = fixture();
  state.projects.push({ id: "local:other", name: "工作" });
  const untouched = state.entries[2];
  let backedUp = false;
  const { project, count, pendingNotes } = await unlinkDidaList(app, state, "work", persist, async members => {
    assert.deepEqual(members.map(e => e.task), [child, parent]);
    assert.equal(saved.length, 0);
    backedUp = true;
  });
  assert.equal(backedUp, true);
  assert.equal(count, 2);
  assert.equal(pendingNotes, 0);
  assert.match(project.id, /^local:/);
  assert.equal(project.name, "工作 (2)");
  assert.equal(project.color, "#658df9");
  assert.equal(state.defaultProject, project.id);
  assert.strictEqual(state.entries[2], untouched);
  assert.equal(saved.length, 2);
  assert.ok(hasPendingUnlink(saved[0]));
  assert.ok(!hasPendingUnlink(saved[1]));
  for (const snapshot of [state, ...saved]) {
    assert.equal(snapshot.didaProjectIds, undefined);
    assert.equal(didaSelected(snapshot, "work"), false);
    assert.equal(didaSelected(snapshot, "future"), true);
    assert.ok(!workspaceLists(snapshot).some(p => p.id === "work"));
    assert.equal(didaScope(snapshot).scoped.entries.length, 0);
    assert.ok(snapshot.entries.every(e => !pending(e) && !e.base && e.task.id.startsWith("local-")));
  }
  const [c, p] = state.entries;
  assert.equal(c.task.parentId, p.task.id);
  assert.equal(c.linkOnly, true);
  assert.match(c.task.items![0].id, /^local-/);
  assert.equal(c.task.items![0].sortOrder, 8);
  assert.equal(c.task.status, 2);
  assert.equal(child.parentId, "p");
  assert.equal(child.items[0].id, "item");
  const a = files.get("周计划.md")!.text, b = files.get("阅读.md")!.text;
  assert.deepEqual(readNote(a, p.task, state), p.task);
  assert.equal(linkedId(b), c.task.id);
  assert.ok(a.endsWith(parent.content) && a.includes("# 保留注释") && a.includes("[[阅读|阅读]]"));
  assert.ok(b.endsWith("个人笔记") && b.includes(`dida-project: "${project.id}"`));
  assert.throws(() => unlinkEntries(state, "work"), /变化/);
});

test("空闲或隐藏的本地收件箱可复用，已有本地任务时不自动合并", async () => {
  for (const mode of ["empty", "hidden", "busy"]) {
    const { state, app, persist, saved } = fixture();
    state.didaProjectIds = ["inbox", "work"];
    if (mode !== "busy") state.entries.pop();
    if (mode === "hidden") {
      state.projects = state.projects.filter(p => p.id !== LOCAL_INBOX);
      state.localInboxHidden = true;
    }
    const inbox = { ...draft("inbox", ""), id: "server", title: "远端" };
    state.entries.push({ task: inbox, base: inbox });
    const { project } = await unlinkDidaList(app, state, "inbox", persist, noop);
    assert.equal(project.id === LOCAL_INBOX, mode !== "busy");
    assert.equal(state.defaultProject, "work");
    assert.deepEqual(state.didaProjectIds, ["work"]);
    assert.equal(saved[0].projects.filter(p => p.id === LOCAL_INBOX).length, 1);
    assert.ok(!state.localInboxHidden);
    assert.equal(state.entries.filter(e => e.task.projectId === LOCAL_INBOX).length, 1);
  }
});

test("全选模式重启后不会重新下载已解除的历史任务，也不自动上传本地副本", async () => {
  const { app, state, saved, persist, child } = fixture();
  await unlinkDidaList(app, state, "work", persist, noop);
  const restored = saved.at(-1)!;
  const { scoped, publish } = didaScope(restored);
  const forbidden = async () => assert.fail("No task operations expected");
  const fetched: string[] = [];
  await new SyncEngine(scoped, {
    projects: async () => [...scoped.projects, { id: "new", name: "新清单" }],
    completed: async () => [child],
    tasks: async id => { fetched.push(id); return []; },
    get: forbidden, create: forbidden, update: forbidden, complete: forbidden, move: forbidden,
  }, async () => { publish(); }).sync();
  publish();
  assert.deepEqual(fetched, ["inbox", "new"]);
  assert.equal(restored.entries.length, 3);
  assert.ok(restored.entries.every(e => e.task.id.startsWith("local-")));
  assert.ok(!workspaceLists(restored).some(p => p.id === "work"));
});

test("未确认的修改、异常层级、原生复选框和跨清单绑定均不能直接解除", () => {
  const { state } = fixture();
  for (const patch of [
    { base: undefined }, { sending: "complete" }, { migratingFrom: LOCAL_INBOX }, { noteError: "err" },
    { problem: { missing: true, message: "?" } }, { checkbox: { paused: true } },
  ]) {
    const next = structuredClone(state);
    Object.assign(next.entries[0], patch);
    assert.throws(() => unlinkEntries(next, "work"), /同步|复选框/);
  }
  assert.throws(() => unlinkEntries({ ...state, nativeEnabled: true }, "work"), /复选框/);
  assert.throws(() => unlinkEntries(state, LOCAL_INBOX), /变化/);
  const [child, parent, other] = state.entries;
  assert.throws(() => unlinkEntries({ ...state, entries: [child] }, "work"), /父任务/);
  assert.throws(() => unlinkEntries({ ...state, entries: [parent, parent] }, "work"), /重复/);
  other.task.parentId = parent.task.id;
  assert.throws(() => unlinkEntries(state, "work"), /跨清单/);
  const legacy: Entry = { task: other.task, written: { ...other.task, projectId: "inbox" } };
  assert.equal(hasPendingUnlink({ ...state, entries: [legacy] }), false);
});

test("备份失败、首个检查点失败或笔记待处理时，不改动原清单和任何笔记", async () => {
  for (const phase of ["backup", "checkpoint", "note", "editor"]) {
    const { state, app, files } = fixture();
    if (phase === "note") files.get("周计划.md")!.text += "新增内容";
    if (phase === "editor") {
      app.workspace = { getLeavesOfType: () => [{ view: { file: files.get("周计划.md"),
        getMode: () => "source", editor: { getValue: () => "未保存" } } }] } as unknown as App["workspace"];
    }
    const original = structuredClone({ state, files });
    const fail = async () => { throw new Error("disk full"); };
    await assert.rejects(unlinkDidaList(app, state, "work", phase === "checkpoint" ? fail : noop,
      phase === "backup" ? fail : noop), /disk full|变化|变更/);
    assert.deepEqual({ state, files }, original);
  }
});

test("改写期间笔记变化时不覆盖；重启后凭检查点恢复已写及未写的旧 ID", async () => {
  const { state, app, files, saved, persist } = fixture();
  const { pendingNotes } = await unlinkDidaList(app, state, "work", persist, async () => {
    files.get("周计划.md")!.text += "新编辑";
  });
  assert.equal(pendingNotes, 1);
  assert.equal(linkedId(files.get("周计划.md")!.text, state), "p");
  assert.ok(hasPendingUnlink(state));
  // Even an interruption before the final save is recoverable.
  const resumed = saved[0];
  await reconcileFiles(resumed.entries, new TaskNotes(app, resumed));
  assert.equal(hasPendingUnlink(resumed), false);
  assert.equal(resumed.entries[1].task.content, "保留正文新编辑");
  assert.equal(linkedId(files.get("周计划.md")!.text, resumed), resumed.entries[1].task.id);
  assert.equal(linkedId(files.get("阅读.md")!.text), resumed.entries[0].task.id);
  assert.ok(resumed.entries.every(e => !e.noteError && !pending(e)));
});
