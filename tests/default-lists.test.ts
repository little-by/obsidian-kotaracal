import assert from "node:assert/strict";
import { test } from "node:test";
import { switchDefault } from "../src/default-lists";
import { LOCAL_INBOX } from "../src/features";
import { localWorkspace } from "../src/local-workspace";
import { draft } from "../src/merge";
import { switchNativeTarget } from "../src/native-targets";
import { withDav } from "../src/routing";
import type { State, SyncMethod } from "../src/sync";

function setup() {
  const workspace = localWorkspace(undefined, true);
  const { state } = workspace;
  state.didaInbox = "inbox";
  state.davLists = (["webdav", "caldav", "webdav"] as const).map((kind, index) => ({
    id: "dav:" + index, kind, name: "Work", host: "fixture.example", identity: String(index), enabled: true,
  }));
  state.projects = withDav([...state.projects, { id: "local:work", name: "Work" },
    { id: "inbox", name: "Inbox" }, { id: "team", name: "Work" }], state.davLists);
  return workspace;
}

function change(state: State, syncMethod: SyncMethod) {
  const next = { ...state, syncMethod };
  const invalid = switchDefault(state, next);
  switchNativeTarget(state, next);
  Object.assign(state, next);
  return invalid;
}

test("Four defaults survive reload by ID, including two same-name WebDAV lists and a custom local list", () => {
  const workspace = setup();
  const { state } = workspace;
  const choices = { local: "local:work", dida: "team", webdav: "dav:2", caldav: "dav:1" } as const;
  state.defaultProject = choices.local;
  for (const method of ["dida", "webdav", "caldav"] as const) {
    change(state, method);
    assert.equal(state.defaultProject, choices.local);
    assert.equal(state.syncDefaultPrompted, false);
    state.defaultProject = choices[method];
    state.syncDefaultPrompted = true;
  }
  const cache = structuredClone(workspace.cache());
  assert.deepEqual(cache.local?.defaultProjects, choices);
  const loaded = localWorkspace(cache, true).state;
  loaded.didaProjectIds = ["inbox"];
  loaded.davLists![2].enabled = false;
  for (const method of ["local", "webdav", "dida", "caldav"] as const) {
    assert.equal(change(loaded, method), false);
    assert.equal(loaded.defaultProject, choices[method]);
    assert.equal(loaded.syncDefaultPrompted, method !== "local");
  }
  assert.equal(loaded.davLists![2].enabled, false);
  assert.deepEqual(loaded.didaProjectIds, ["inbox"]);
});

test("No missing, detached or wrong-provider default silently redirects tasks to a different cloud list", () => {
  const { state } = setup();
  state.didaDetachedIds = ["team"];
  state.defaultProjects = { dida: "team", caldav: "dav:gone", webdav: "dav:1" };
  for (const method of ["dida", "caldav", "webdav"] as const) {
    assert.ok(change(state, method));
    assert.equal(state.defaultProject, LOCAL_INBOX);
    assert.equal(state.syncDefaultPrompted, false);
  }
});

test("Switching never retargets legacy checkbox imports or hides an inbox with a new local task", () => {
  const workspace = setup();
  const { state } = workspace;
  state.syncMethod = "dida";
  state.defaultProject = "team";
  state.nativeEnabled = true;
  state.nativeProject = "";
  state.localInboxHidden = true;
  state.projects = state.projects.filter(p => p.id !== LOCAL_INBOX);
  change(state, "local");
  assert.equal(state.nativeProject, "");
  assert.equal(state.nativeTargets?.dida?.project, "team");
  assert.equal(state.nativeEnabled, false);
  assert.equal(state.defaultProject, LOCAL_INBOX);
  state.entries.push({ task: draft(LOCAL_INBOX, "") });
  const loaded = localWorkspace(structuredClone(workspace.cache()), true).state;
  change(loaded, "dida");
  assert.equal(loaded.defaultProject, "team");
  assert.equal(loaded.nativeProject, "team");
  assert.equal(loaded.projects.filter(p => p.id === LOCAL_INBOX).length, 1);
  assert.equal(loaded.entries[0].task.projectId, LOCAL_INBOX);
});
