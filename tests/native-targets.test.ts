import assert from "node:assert/strict";
import { test } from "node:test";
import { localWorkspace } from "../src/local-workspace";
import { nativeApproved, nativeScope, switchNativeTarget } from "../src/native-targets";
import { withDav } from "../src/routing";
import type { State, SyncMethod } from "../src/sync";

function setup() {
  const workspace = localWorkspace(undefined, true);
  const { state } = workspace;
  state.didaInbox = "inbox";
  state.nativePath = "Work";
  state.uploads = { body: true };
  state.davLists = (["webdav", "caldav", "webdav"] as const).map((kind, i) => ({
    id: "dav:" + i, kind, name: "Team", host: "fixture.example", identity: String(i), enabled: true,
  }));
  state.projects = withDav([...state.projects, { id: "inbox", name: "Inbox" },
    { id: "team", name: "Team" }], state.davLists);
  return workspace;
}

function change(state: State, syncMethod: SyncMethod) {
  const next = { ...state, syncMethod };
  const review = switchNativeTarget(state, next);
  Object.assign(state, next);
  return review;
}

function enable(state: State, project: string) {
  state.nativeProject = project;
  state.nativeEnabled = true;
  state.uploads = { ...state.uploads, native: nativeScope(state) };
  assert.equal(nativeApproved(state), true);
}

test("Each service restores only its own checkbox grant after a local restart", () => {
  const workspace = setup();
  const { state } = workspace;
  const ids = { dida: "team", webdav: "dav:2", caldav: "dav:1" };
  for (const method of ["dida", "webdav", "caldav"] as const) {
    change(state, method);
    assert.equal(state.nativeProject, "");
    assert.equal(state.nativeEnabled, false);
    enable(state, ids[method]);
  }
  change(state, "local");
  assert.equal(state.nativeProject, "");
  assert.equal(state.nativeEnabled, false);
  assert.deepEqual(state.uploads, { body: true });
  const cache = structuredClone(workspace.cache());
  assert.equal(cache.nativeTargets, undefined);
  const loaded = localWorkspace(cache, true).state;
  for (const method of ["caldav", "dida", "webdav"] as const) {
    assert.equal(change(loaded, method), false);
    assert.equal(loaded.nativeProject, ids[method]);
    assert.equal(nativeApproved(loaded), true);
    assert.equal(loaded.uploads?.body, true);
    assert.equal(nativeApproved({ ...loaded, syncMethod: "local" }), false);
  }
  const dormant = localWorkspace(cache, false).state;
  assert.equal(dormant.nativeTargets?.dida, undefined);
  assert.equal(dormant.uploads?.body, undefined);
});

test("A changed scan path or excluded folder requires review and never picks another list", () => {
  for (const key of ["nativePath", "folder"] as const) {
    const { state } = setup();
    change(state, "dida");
    enable(state, "team");
    change(state, "local");
    state[key] = "New";
    assert.equal(change(state, "dida"), true);
    assert.equal(state.nativeProject, "team");
    assert.equal(state.nativeEnabled, false);
    assert.deepEqual(state.uploads, { body: true });
    change(state, "webdav");
    state[key] = key === "nativePath" ? "Work" : "KotaraCal";
    change(state, "dida");
    assert.equal(nativeApproved(state), false);
  }
});

test("The old shared checkbox target migrates by provider even if another method is active", () => {
  const workspace = setup();
  const { state } = workspace;
  state.syncMethod = "dida";
  enable(state, "team");
  const cache = structuredClone(workspace.cache());
  delete cache.local!.nativeTargets;
  cache.local!.syncMethod = cache.syncMethod = "caldav";
  const loaded = localWorkspace(cache, true).state;
  assert.equal(loaded.nativeProject, "");
  assert.equal(loaded.nativeEnabled, false);
  assert.equal(loaded.uploads?.native, undefined);
  change(loaded, "dida");
  assert.equal(loaded.nativeProject, "team");
  assert.equal(nativeApproved(loaded), true);
});

test("Invalid cross-provider and mismatched grants never activate a target", () => {
  const workspace = setup();
  const { state } = workspace;
  state.syncMethod = "webdav";
  enable(state, "dav:0");
  const cache = structuredClone(workspace.cache());
  cache.local!.nativeTargets!.webdav!.project = "dav:1";
  const loaded = localWorkspace(cache, true).state;
  assert.equal(loaded.nativeProject, "");
  assert.equal(loaded.nativeEnabled, false);
  cache.local!.nativeTargets!.webdav!.project = "dav:2";
  const changed = localWorkspace(cache, true).state;
  assert.equal(changed.nativeProject, "dav:2");
  assert.equal(changed.nativeEnabled, false);
  assert.equal(changed.uploads?.native, undefined);
});
