import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { DavAccounts } from "../src/dav-account";
import type { DavRequest } from "../src/dav-client";
import { draft } from "../src/merge";
import { emptyState } from "../src/sync";
import { canMove, didaScope, newTaskIn } from "../src/routing";

const input = { kind: "caldav" as const, name: "客户", username: "fixture-user", password: "fixture-secret",
  url: "https://calendar.example.org/private-collection/" };

function fixture() {
  const state = emptyState();
  const secrets = new Map<string, string>();
  const requests: Parameters<DavRequest>[0][] = [];
  let fail = false;
  const accounts = new DavAccounts(state, {
    getSecret: key => secrets.get(key), setSecret: (key, value) => { secrets.set(key, value); },
  }, async req => {
    requests.push(req);
    return { status: 207, text: '<d:multistatus xmlns:d="DAV:"/>', headers: {} };
  }, async () => { if (fail) throw new Error("disk full"); });
  return { state, accounts, requests, secrets, block: () => { fail = true; } };
}

const env = new JSDOM();
Object.assign(globalThis, { DOMParser: env.window.DOMParser });
test.after(() => env.window.close());

test("DAV credentials are scoped, never stored in settings, and forgotten without erasing tasks", async () => {
  const { state, accounts, requests, secrets } = fixture();
  assert.equal(await accounts.test(input), 0);
  assert.equal(secrets.size, 0);
  assert.equal(state.projects.length, 1);
  const list = await accounts.add(input);
  assert.ok(requests.every(r => r.method === "REPORT" && r.url === input.url && r.headers.Authorization.startsWith("Basic ")));
  assert.doesNotMatch(JSON.stringify(state), /fixture-user|fixture-secret|private-collection/);
  const row = { task: newTaskIn(draft("inbox", ""), list.id) };
  state.entries.push(row);
  await assert.rejects(accounts.add({ ...input, url: input.url.slice(0, -1) }));
  await accounts.setEnabled(list.id, false);
  await assert.rejects(accounts.open(state.davLists![0]));
  await accounts.setEnabled(list.id, true);
  assert.equal((await accounts.open(state.davLists![0])).url, input.url);
  await accounts.setEnabled(list.id, false, true);
  assert.ok([...secrets.values()].every(value => !value));
  assert.equal(state.entries[0], row);
  const count = requests.length;
  await assert.rejects(accounts.test({ ...input, reconnectId: list.id, url: "https://other.example.org/" }));
  await assert.rejects(accounts.add({ ...input, reconnectId: list.id, username: "other" }));
  assert.equal(requests.length, count);
  const next = await accounts.add({ ...input, reconnectId: list.id, password: "new-fixture-pass" });
  assert.equal(next.id, list.id);
  assert.equal(state.projects.length, 2);
  await assert.rejects(accounts.open({ ...next, host: "other.example.org" }));
  await assert.rejects(accounts.open({ ...next, kind: "webdav" }));
});

test("DAV setup rolls back on save error and keeps Dida credentials unchanged", async () => {
  const { state, accounts, secrets, block } = fixture();
  secrets.set("fixture", "unchanged");
  block();
  await assert.rejects(accounts.add(input), /disk full/);
  assert.equal(secrets.get("fixture"), "unchanged");
  assert.equal([...secrets.values()].filter(Boolean).length, 1);
  assert.equal(state.projects.length, 1);
  assert.equal(state.davLists, undefined);
});

test("Inactive DAV dialogs cannot test, reconnect, open or change retained lists", async () => {
  const { state, accounts, secrets, requests } = fixture();
  state.syncMethod = "caldav";
  const list = await accounts.add(input);
  const saved = new Map(secrets);
  for (const method of ["webdav", "dida", "local"] as const) {
    state.syncMethod = method;
    await assert.rejects(accounts.test(input), /未启用/);
    await assert.rejects(accounts.add(input), /未启用/);
    await assert.rejects(accounts.open(list), /未启用/);
    await assert.rejects(accounts.setEnabled(list.id, false, true), /未启用/);
  }
  assert.equal(requests.length, 1);
  assert.deepEqual(secrets, saved);
  assert.equal(state.davLists![0].enabled, true);
  state.syncMethod = "caldav";
  assert.equal((await accounts.open(list)).url, input.url);
});

test("Malformed DAV credentials never reach the transport", async () => {
  const { accounts, secrets, requests } = fixture();
  const list = await accounts.add(input);
  const [key] = secrets.keys();
  const count = requests.length;
  for (const value of [null, [], 5, { ...input, id: list.id, password: [] }, { ...input, id: list.id, url: null }]) {
    secrets.set(key, JSON.stringify(value));
    await assert.rejects(accounts.open(list), error => error instanceof Error && !error.message.includes(input.password));
  }
  assert.equal(requests.length, count);
});

test("Dida checkpoints cannot absorb a DAV list or reset a DAV default", async () => {
  const { state, accounts } = fixture();
  const list = await accounts.add(input);
  const row = { task: newTaskIn(draft("inbox", ""), list.id) };
  state.entries.push(row, { task: draft("inbox", "") });
  state.defaultProject = list.id;
  const { scoped, publish } = didaScope(state);
  assert.deepEqual(scoped.entries.map(e => e.task.projectId), ["inbox"]);
  assert.deepEqual(scoped.projects.map(p => p.id), ["inbox"]);
  scoped.defaultProject = "inbox";
  scoped.entries.push({ task: draft("inbox", "") });
  scoped.projects.push({ id: "p1", name: "Work" });
  publish();
  publish();
  assert.equal(state.defaultProject, list.id);
  assert.equal(state.entries.length, 3);
  assert.equal(state.entries[0], row);
  assert.deepEqual(state.projects.map(p => p.id), ["inbox", "p1", list.id]);
  assert.equal(canMove("inbox", list.id), false);
  assert.equal(canMove(list.id, "p1"), false);
  assert.equal(canMove("inbox", "p1"), true);
  row.task.projectId = "inbox";
  assert.throws(() => didaScope(state));
});
