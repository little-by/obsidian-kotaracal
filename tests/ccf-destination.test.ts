import assert from "node:assert/strict";
import { test } from "node:test";
import { ccfDestination } from "../src/ccf-destination";
import { setLanguage } from "../src/i18n";
import { withDav, type DavList } from "../src/routing";
import { emptyState, type State, type SyncMethod } from "../src/sync";

function setup(syncMethod: SyncMethod): State {
  const davLists: DavList[] = (["webdav", "caldav"] as const).map(kind => ({
    id: "dav:" + kind, kind, name: "CCF", host: "test.invalid", enabled: true, identity: kind,
  }));
  return {
    ...emptyState(), syncMethod, didaInbox: "inbox", defaultProject: "team", davLists,
    projects: withDav([
      { id: "local:ccf", name: "CCF" }, { id: "team", name: "Team" },
      { id: "papers", name: " CcF " }, { id: "inbox", name: "Inbox" },
    ], davLists),
  };
}

function unused(): never {
  throw new Error("Unrelated DAV credentials were requested");
}

test("CCF chooses only an exact local list offline and never changes the default", () => {
  const state = setup("local");
  const before = structuredClone(state);
  assert.deepEqual(ccfDestination(state, true, unused), { method: "local", project: state.projects[0] });
  assert.deepEqual(state, before);
  state.projects.push({ id: "local:other", name: "CCF" });
  assert.ok(ccfDestination(state, false, unused).error);
  state.projects.pop();
  state.projects[0].name = "ccf";
  delete state.syncMethod;
  assert.deepEqual(ccfDestination(state, true, unused), { method: "local", create: true });
});

test("Dida365 reuses a single selected CCF list or proposes creation only for a connected account", () => {
  const state = setup("dida");
  const before = structuredClone(state);
  assert.ok(ccfDestination(state, false, unused).error);
  assert.deepEqual(ccfDestination(state, true, unused), { method: "dida", project: state.projects[2] });
  assert.deepEqual(state, before);
  state.didaProjectIds = ["papers"];
  assert.equal(ccfDestination(state, true, unused).project?.id, "papers");
  state.projects = state.projects.filter(p => p.id !== "papers");
  assert.deepEqual(ccfDestination(state, true, unused), { method: "dida", create: true });
  assert.ok(ccfDestination(state, false, unused).error);
});

test("Paused, detached or duplicate Dida365 destinations cannot trigger a fallback or another creation", () => {
  const state = setup("dida");
  const blocked = () => {
    const result = ccfDestination(state, true, unused);
    assert.ok(result.error);
    assert.equal(result.project, undefined);
    assert.equal(result.create, undefined);
  };
  state.didaProjectIds = ["team"];
  blocked();
  state.didaDetachedIds = ["papers"];
  state.didaProjectIds = undefined;
  blocked();
  state.projects.push({ id: "another", name: "CCF" });
  blocked();
  state.didaDetachedIds = [];
  blocked();
});

for (const method of ["webdav", "caldav"] as const) {
  test(method + " requires one enabled and authenticated CCF collection of the current service", () => {
    const state = setup(method);
    const list = state.davLists!.find(l => l.kind === method)!;
    const connected = (id: string) => {
      assert.equal(id, list.id);
      return true;
    };
    const before = structuredClone(state);
    const project = state.projects.find(p => p.id === list.id)!;
    assert.notEqual(project.name, "CCF");
    assert.deepEqual(ccfDestination(state, true, connected), { method, project });
    assert.deepEqual(state, before);
    assert.ok(ccfDestination(state, true, () => false).error);
    list.enabled = false;
    assert.ok(ccfDestination(state, true, connected).error);
    list.enabled = true;
    state.davLists!.push({ ...list, id: "dav:duplicate" });
    assert.ok(ccfDestination(state, true, unused).error);
  });

  test(method + " gives setup guidance in both languages and never creates a collection", () => {
    const state = setup(method);
    state.davLists = state.davLists!.filter(l => l.kind !== method);
    try {
      for (const lang of ["zh", "en"] as const) {
        setLanguage(lang);
        const result = ccfDestination(state, true, unused);
        assert.match(result.error!, lang === "en" ? /Add list/ : /添加清单/);
        assert.match(result.error!, method === "caldav" ? /VTODO/ : /文件夹|folder/);
        assert.equal(result.create, undefined);
        assert.equal(result.project, undefined);
      }
    } finally { setLanguage("zh"); }
  });
}
