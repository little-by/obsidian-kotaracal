import assert from "node:assert/strict";
import { test } from "node:test";
import { reconcileFiles } from "../src/bridge";
import { LOCAL_INBOX } from "../src/features";
import { localWorkspace } from "../src/local-workspace";
import { draft } from "../src/merge";
import { mergeLocalLists } from "../src/merge-local-lists";
import type { State } from "../src/sync";

const one = "local:one", two = "local:two";
function setup() {
  const workspace = localWorkspace(undefined, true);
  const { state } = workspace;
  state.projects.push({ id: one, name: "阅读" }, { id: two, name: "笔记" });
  const parent = { ...draft(one, "2027-01-02"), title: "Study", status: 2, items: [{ id: "local-x", title: "X", status: 1 }] };
  const child = { ...draft(one, ""), title: "Write", parentId: parent.id, tags: ["topic"] };
  state.entries = [
    { task: child, written: child, path: "Write.md" }, { task: parent },
    { task: { ...draft(LOCAL_INBOX, ""), status: -1 } }, { task: draft(two, "") },
  ];
  return workspace;
}

test("local merge saves a single checkpoint, preserves identity and old note baseline, and keeps an offline inbox", async () => {
  const workspace = setup();
  const { state } = workspace;
  const before = structuredClone(state);
  const oldEntries = state.entries;
  const saved: State[] = [];
  await mergeLocalLists(state, [LOCAL_INBOX, one], two, async next => {
    assert.deepEqual(state, before);
    saved.push(structuredClone(workspace.cache(next)));
  });
  assert.equal(saved.length, 1);
  assert.notEqual(state.entries, oldEntries);
  assert.deepEqual(oldEntries, before.entries);
  assert.deepEqual(state.entries, before.entries.map(e => ({ ...e, task: { ...e.task, projectId: two } })));
  assert.equal(state.defaultProject, two);
  assert.deepEqual(state.projects.map(p => p.id), [LOCAL_INBOX, two]);
  const resumed = localWorkspace(saved[0], true).state;
  assert.equal(resumed.defaultProject, two);
  assert.deepEqual(resumed.entries, state.entries);
  const note = resumed.entries[0];
  const fake = { path: "Write.md" } as import("obsidian").TFile;
  let writes = 0;
  await reconcileFiles([note], {
    locate: async () => fake,
    read: async () => before.entries[0].task,
    write: async (file, old, current) => {
      assert.equal(file.path, "Write.md");
      assert.equal(old.projectId, one);
      assert.equal(current.projectId, two);
      writes++;
    },
  });
  assert.equal(note.noteError, undefined);
  assert.equal(writes, 1);
  assert.equal(note.written?.projectId, two);
});

test("active workspaces hide the emptied local inbox and keep unrelated sync choices intact after reload", async () => {
  const workspace = setup();
  const { state } = workspace;
  state.didaInbox = "inbox";
  state.syncMethod = "dida";
  state.projects.push({ id: "inbox", name: "Inbox" });
  state.didaProjectIds = [];
  state.defaultProject = "inbox";
  state.defaultProjects = { local: LOCAL_INBOX, webdav: one };
  const remote = { ...draft("inbox", ""), id: "cloud" };
  state.entries.push({ task: remote, base: remote });
  await mergeLocalLists(state, [LOCAL_INBOX], two, async () => {});
  const resumed = localWorkspace(structuredClone(workspace.cache()), true).state;
  assert.equal(resumed.defaultProject, "inbox");
  assert.equal(resumed.defaultProjects?.local, two);
  assert.equal(resumed.defaultProjects?.webdav, one);
  assert.deepEqual(resumed.didaProjectIds, []);
  assert.equal(resumed.localInboxHidden, true);
  assert.deepEqual(resumed.projects.map(p => p.id), [one, two, "inbox"]);
  assert.deepEqual(resumed.entries.at(-1), { task: remote, base: remote });
});

test("merge into the local inbox can retire empty lists and never publishes a failed save", async () => {
  const { state } = setup();
  state.defaultProject = one;
  state.entries = [];
  const before = structuredClone(state);
  await assert.rejects(mergeLocalLists(state, [one, two], LOCAL_INBOX, async () => { throw new Error("full"); }), /full/);
  assert.deepEqual(state, before);
  await mergeLocalLists(state, [one, two], LOCAL_INBOX, async () => {});
  assert.equal(state.defaultProject, LOCAL_INBOX);
  assert.deepEqual(state.projects.map(p => p.id), [LOCAL_INBOX]);
  assert.ok(!state.localInboxHidden);
});

test("local merge rejects invalid lists, unresolved transfers, duplicate links and broken families before persistence", async () => {
  const noSave = async () => assert.fail("Unexpected save");
  const invalid: [string[], string][] = [
    [[], two], [[one, one], two], [[one], one], [[one], "local:missing"], [["local:missing"], two],
    [["inbox"], two], [[one], "inbox"], [[one], "dav:test"], [["dav:test"], two],
  ];
  const { state } = setup();
  state.projects.push({ id: "inbox", name: "Inbox" }, { id: "dav:test", name: "DAV" });
  for (const [sources, target] of invalid) {
    await assert.rejects(mergeLocalLists(state, sources, target, noSave), /本地清单/);
  }
  const corrupt: ((s: State) => void)[] = [
    s => s.projects.push({ id: one, name: "Duplicate" }),
    s => { s.entries[2].migratingFrom = one; },
    s => { s.entries[2].migratingFrom = two; },
    s => { s.entries[1].migratingFrom = LOCAL_INBOX; },
    s => { s.entries[1].moveGroup = "busy"; },
    s => { s.entries[1].verifyCreate = true; },
    s => { s.entries[1].noteError = "blocked"; },
    s => { s.entries[0].written = draft("cloud", ""); },
    s => { s.entries[1].base = s.entries[1].task; },
    s => { s.entries[3].cleanup = "archive"; },
    s => { s.entries[2].path = "Write.md"; },
    s => { s.entries[3].path = "Write.md"; },
    s => { s.entries[2].task.id = s.entries[0].task.id; },
    s => { s.entries[1].task.id = s.entries[0].task.id; },
    s => { s.entries[2].task.parentId = s.entries[0].task.id; },
    s => { s.entries[0].task.parentId = s.entries[3].task.id; },
    s => { s.entries[0].task.parentId = "missing"; },
    s => { s.entries[1].task.parentId = s.entries[0].task.id; },
  ];
  for (const mutate of corrupt) {
    const changed = structuredClone(state);
    mutate(changed);
    const before = structuredClone(changed);
    await assert.rejects(mergeLocalLists(changed, [one], two, noSave), error => {
      assert.ok(error instanceof Error && error.message !== "Unexpected save");
      return true;
    });
    assert.deepEqual(changed, before);
  }
});
