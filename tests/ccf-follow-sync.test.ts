import assert from "node:assert/strict";
import test from "node:test";
import { toDidaDate } from "../src/api-dates";
import { recordsFor, type Venue } from "../src/ccf";
import { createFollow, redateFollow } from "../src/ccf-follow";
import { syncDav, type Collection } from "../src/dav-sync";
import { readTodo } from "../src/dav-ical";
import { readWeb } from "../src/dav-web";
import type { Task } from "../src/model";
import type { DavList } from "../src/routing";
import { emptyState, pending, SyncEngine, type Entry, type State } from "../src/sync";

const venue: Venue = {
  id: "conf/test", name: "Test conference", short: "TEST", kind: "conference",
  area: "计算机网络", rank: "C", url: "https://example.org/test",
};
const previous = "2027-03-05";
const revised = "2027-03-18";
function schedule(deadline: string) {
  const common = { id: venue.id, year: 2027, zone: "", link: venue.url };
  return recordsFor([venue], [
    { ...common, deadline, round: "Round 1" },
    { ...common, deadline: "2027-05-11", round: "Round 2" },
  ], {}, "2027-01-01");
}
function follow(project: string) {
  const [record] = schedule(previous);
  return createFollow(record, record.slots[0], project);
}
function reschedule(entry: Entry) {
  assert.equal(redateFollow(entry, schedule(previous)), undefined);
  const edit = redateFollow(entry, schedule(revised));
  assert.ok(edit);
  assert.equal(edit.task.id, entry.task.id);
  assert.equal(edit.base?.startDate, previous);
  assert.equal(edit.task.startDate, revised);
  assert.equal(edit.ccfFollow?.target.deadline, revised);
  assert.ok(pending(edit));
  return edit;
}

test("A timed submission keeps the correct instant on Dida365 when an AoE deadline moves", () => {
  const records = (date: string) => recordsFor([venue], [{
    id: venue.id, year: 2027, zone: "AoE", link: venue.url, deadline: date + " 23:59:00",
  }], {}, "2027-01-01");
  const [record] = records(previous);
  const entry = createFollow(record, record.slots[0], "p1");
  const updated = redateFollow(entry, records(revised))!;
  assert.equal(updated.task.isAllDay, false);
  assert.equal(toDidaDate(updated.task.startDate, updated.task.isAllDay, updated.task.timeZone), "2027-03-19T11:59:00+0000");
  assert.equal(redateFollow(updated, records(revised)), undefined);
});

test("A one-day exclusive end moves with the deadline, but a custom range stays put", () => {
  const entry = follow("p1");
  entry.task.dueDate = "2027-03-06";
  const next = redateFollow(entry, schedule(revised));
  assert.equal(next?.task.startDate, revised);
  assert.equal(next?.task.dueDate, "2027-03-19");
  entry.task.dueDate = "2027-03-12";
  assert.equal(redateFollow(entry, schedule(revised)), undefined);
});

test("A followed round keeps its Dida365 server ID across reloads and a date change", async () => {
  const list = { id: "ccf-project", name: "CCF" };
  const id = "remote-ccf-task";
  const writes: string[] = [];
  const cloud = new Map<string, Task>();
  const api = {
    async projects() { return [list]; },
    async tasks(project: string) { return [...cloud.values()].filter(t => t.projectId === project); },
    async completed() { return []; },
    async get(project: string, key: string) {
      const row = cloud.get(key);
      return row?.projectId === project ? row : null;
    },
    async create(task: Task) {
      writes.push("create");
      assert.equal(task.projectId, list.id);
      cloud.set(id, { ...task, id });
      return cloud.get(id)!;
    },
    async update(task: Task) {
      writes.push("update:" + task.id);
      assert.ok(cloud.has(task.id));
      cloud.set(task.id, structuredClone(task));
      return task;
    },
    async move(): Promise<never> { throw new Error("Unexpected move"); },
    async complete(): Promise<never> { throw new Error("Unexpected completion"); },
  };
  const draft = follow(list.id);
  const localId = draft.task.id;
  let state: State = { ...emptyState(), syncMethod: "dida", projects: [list], entries: [draft], ccfEnabled: true };
  const run = async () => {
    let saved: State | undefined;
    await new SyncEngine(state, api, async () => { saved = structuredClone(state); }).sync(new Date("2027-01-01"));
    assert.ok(saved);
    state = saved;
    assert.equal(state.entries.length, 1);
    assert.equal(state.entries[0].task.id, id);
    assert.equal(state.entries[0].problem, undefined);
    assert.ok(!pending(state.entries[0]));
  };
  await run();
  assert.notEqual(localId, id);
  assert.equal(state.entries[0].ccfFollow?.target.deadline, previous);
  assert.equal(cloud.get(id)?.startDate, previous);
  const paused = structuredClone(state.entries[0]);
  paused.ccfFollow!.paused = true;
  assert.equal(redateFollow(paused, schedule(revised)), undefined);
  // A user editing the phone task title while the source deadline changes
  // must not lose that edit to the automatic reschedule.
  cloud.set(id, { ...cloud.get(id)!, title: "Edited on phone" });
  state.entries[0] = reschedule(state.entries[0]);
  await run();
  assert.equal(cloud.get(id)?.startDate, revised);
  assert.equal(cloud.get(id)?.title, "Edited on phone");
  assert.equal(redateFollow(state.entries[0], schedule(revised)), undefined);
  await run();
  cloud.set(id, { ...cloud.get(id)!, startDate: "2027-03-12" });
  await run();
  assert.equal(state.entries[0].task.startDate, "2027-03-12");
  assert.equal(redateFollow(state.entries[0], schedule("2027-03-31")), undefined);
  assert.deepEqual(writes, ["create", "update:" + id]);
});

for (const kind of ["webdav", "caldav"] as const) {
  test("Rescheduling a followed round reuses the same " + kind + " document, UID and ETag", async () => {
    const list: DavList = { id: "dav:ccf", kind, host: "example.org", name: "CCF", identity: "ccf", enabled: true };
    const entries = [follow(list.id)];
    const docs = new Map<string, { text: string; etag: string }>();
    const writes: { href: string; etag?: string }[] = [];
    const connection: Collection = {
      url: "https://example.org/ccf/",
      client: {
        async list() { return [...docs].map(([href, row]) => ({ href, etag: row.etag })); },
        async get(href) { return docs.get(href) ?? null; },
        async put(href, text, etag) {
          assert.equal(docs.get(href)?.etag, etag);
          writes.push({ href, etag });
          docs.set(href, { text, etag: '"' + writes.length + '"' });
        },
        async remove() { throw new Error("Unexpected deletion"); },
      },
    };
    const run = () => syncDav(list, connection, entries, async () => {});
    await run();
    const href = writes[0].href;
    const read = () => {
      const text = docs.get(href)!.text;
      return kind === "caldav" ? readTodo(text)! : readWeb(text, href.split("/").at(-1)!);
    };
    const original = read();
    assert.equal(original.task.startDate, previous);
    entries[0] = reschedule(structuredClone(entries[0]));
    await run();
    await run();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].problem, undefined);
    assert.equal(entries[0].ccfFollow?.target.deadline, revised);
    assert.equal(read().uid, original.uid);
    assert.equal(read().task.startDate, revised);
    assert.equal(docs.size, 1);
    assert.deepEqual(writes, [{ href, etag: undefined }, { href, etag: '"1"' }]);
  });
}
