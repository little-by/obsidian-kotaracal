import assert from "node:assert/strict";
import test from "node:test";
import { readTodo } from "../src/dav-ical";
import { prepareDavDeletion, syncDav, type Collection } from "../src/dav-sync";
import { draft } from "../src/merge";
import { davId, didaScope, newTaskIn, type DavList } from "../src/routing";
import { emptyState, pending, resolve, type Entry } from "../src/sync";

// Each operation sees an independent snapshot, like REPORT, GET, PUT and
// DELETE on a server. A stale precondition must never change the resource.
class Calendar implements Collection {
  readonly list: DavList;
  readonly url: string;
  readonly entries: Entry[] = [];
  readonly resources = new Map<string, { etag: string; text: string }>();
  readonly writes: { href: string; etag?: string; text: string }[] = [];
  readonly deletes: string[] = [];
  readonly reads: string[] = [];
  private revision = 0;
  beforePut?: (href: string) => void;
  afterPut?: (href: string) => void;
  constructor(name = "work") {
    this.url = "https://calendar.invalid/" + name + "/";
    this.list = { id: "dav:" + name, kind: "caldav", name, host: "calendar.invalid", identity: name, enabled: true };
  }
  set(href: string, text: string) {
    assert.ok(href.startsWith(this.url));
    this.resources.set(href, { text, etag: '"' + ++this.revision + '"' });
  }
  add(title: string, parent?: Entry): Entry {
    const task = newTaskIn({ ...draft("inbox", "2026-12-15"), title }, this.list.id);
    if (parent) task.parentId = parent.task.id;
    const entry = { task };
    this.entries.push(entry);
    return entry;
  }
  run(entries = this.entries) {
    return syncDav(this.list, this, entries, async () => {});
  }
  readonly client = {
    list: async () => [...this.resources].map(([href, row]) => ({ href, etag: row.etag })),
    get: async (href: string) => {
      this.reads.push(href);
      const row = this.resources.get(href);
      return row ? { ...row } : null;
    },
    put: async (href: string, text: string, etag?: string) => {
      this.beforePut?.(href);
      if (this.resources.get(href)?.etag !== etag) throw new Error("412 Precondition Failed");
      this.set(href, text);
      this.writes.push({ href, text, etag });
      this.afterPut?.(href);
    },
    remove: async (href: string, etag: string) => {
      if (this.resources.get(href)?.etag !== etag) throw new Error("412 Precondition Failed");
      this.resources.delete(href);
      this.deletes.push(href);
    },
  };
}

const uid = "项目/α:001@external.example";
const external = (title: string, ...fields: string[]) => [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Example//Todo//EN", "BEGIN:VTODO",
  "UID:" + uid, "DTSTAMP:20261001T120000Z", "SUMMARY:" + title, "DUE;VALUE=DATE:20261215",
  "X-EXTERNAL-COLOR:violet", ...fields, "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT15M",
  "DESCRIPTION:提醒", "END:VALARM", "END:VTODO", "END:VCALENDAR", "",
].join("\r\n");

test("Editing a cached external VTODO keeps its actual URL, UTF-8 UID, extensions and alarm", async () => {
  const c = new Calendar(), href = c.url + "different-name.ics";
  c.set(href, external("外部任务", "DESCRIPTION:第一行\\n第二行"));
  const old = c.resources.get(href)!;
  await c.run();
  const [entry] = c.entries;
  assert.equal(entry.task.id, davId(c.list.id, uid));
  assert.equal(entry.task.content, "第一行\n第二行");
  await c.run();
  assert.deepEqual(c.reads, [href]);
  entry.task = { ...entry.task, content: "笔记新内容 🌱", status: 2 };
  await c.run();
  assert.equal(c.writes.length, 1);
  const [write] = c.writes;
  assert.equal(write.href, href);
  assert.equal(write.etag, old.etag);
  const updated = readTodo(write.text)!;
  assert.equal(updated.uid, uid);
  assert.equal(updated.task.content, "笔记新内容 🌱");
  assert.equal(updated.task.status, 2);
  assert.match(write.text, /X-EXTERNAL-COLOR:violet/);
  assert.ok(write.text.includes(old.text.slice(old.text.indexOf("BEGIN:VALARM"))));
  assert.equal(entry.dav?.etag, c.resources.get(href)?.etag);
  assert.equal(pending(entry), false);
  await c.run();
  assert.equal(c.writes.length, 1);
});

test("A reversed local subtree is created parent-first and linked again on another device", async () => {
  const c = new Calendar();
  const root = c.add("Root"), child = c.add("Child", root), leaf = c.add("Leaf", child);
  c.entries.reverse();
  await c.run();
  const [a, b, d] = c.writes.map(write => readTodo(write.text)!);
  assert.deepEqual([a.task.title, b.task.title, d.task.title], ["Root", "Child", "Leaf"]);
  assert.equal(b.parentUid, a.uid);
  assert.equal(d.parentUid, b.uid);
  assert.ok(c.writes.every(write => write.etag === undefined));
  const secondDevice: Entry[] = [];
  await c.run(secondDevice);
  assert.deepEqual(secondDevice.map(e => e.task), [root.task, child.task, leaf.task]);
  assert.equal(c.writes.length, 3);
});

test("Equal UIDs in two collections, unsent tasks and Dida365 data stay in separate lists", async () => {
  const a = new Calendar("a"), b = new Calendar("b");
  a.set(a.url + "task.ics", external("A"));
  b.set(b.url + "task.ics", external("B"));
  const dida = { task: { ...draft("inbox", ""), title: "Dida only" } };
  const localA = a.add("A only"), localB = b.add("B only");
  const all: Entry[] = [dida, localA, localB];
  await a.run(all);
  assert.ok(!localB.base && pending(dida));
  await b.run(all);
  assert.deepEqual(a.writes.map(w => readTodo(w.text)?.task.title), ["A only"]);
  assert.deepEqual(b.writes.map(w => readTodo(w.text)?.task.title), ["B only"]);
  assert.equal(all.find(e => e.task.id === davId(a.list.id, uid))?.task.title, "A");
  assert.equal(all.find(e => e.task.id === davId(b.list.id, uid))?.task.title, "B");
  assert.deepEqual(didaScope({ ...emptyState(), entries: all, davLists: [a.list, b.list] }).scoped.entries, [dida]);
  localA.task = { ...localA.task, parentId: localB.task.id };
  await assert.rejects(a.run(all));
  assert.equal(a.writes.length, 1);
});

for (const choice of ["mine", "theirs"] as const) {
  test("Overlapping edits require a choice; independent edits survive choosing " + choice, async () => {
    const c = new Calendar(), href = c.url + "task.ics";
    c.set(href, external("Base"));
    await c.run();
    const [entry] = c.entries;
    entry.task = { ...entry.task, title: "Local", content: "Local description" };
    c.set(href, external("Server", "PRIORITY:1"));
    await c.run();
    await c.run();
    assert.deepEqual(entry.problem?.fields, ["title"]);
    assert.equal(c.writes.length, 0);
    resolve(entry, choice);
    await c.run();
    assert.equal(entry.task.title, choice === "mine" ? "Local" : "Server");
    assert.equal(entry.task.priority, 5);
    assert.equal(entry.task.content, "Local description");
    assert.equal(entry.problem, undefined);
    assert.equal(readTodo(c.resources.get(href)!.text)?.task.title, entry.task.title);
  });
}

test("A concurrent edit between the last GET and PUT cannot be silently overwritten", async () => {
  const c = new Calendar(), href = c.url + "task.ics";
  c.set(href, external("Base"));
  await c.run();
  const [entry] = c.entries;
  const originalEtag = entry.dav?.etag;
  entry.task = { ...entry.task, title: "My edit" };
  c.beforePut = url => c.set(url, external("Concurrent edit"));
  await assert.rejects(c.run(), /412/);
  c.beforePut = undefined;
  assert.equal(entry.base?.title, "Base");
  assert.equal(entry.dav?.etag, originalEtag);
  assert.equal(entry.task.title, "My edit");
  await c.run();
  assert.equal(entry.problem?.remote?.title, "Concurrent edit");
  assert.equal(c.writes.length, 0);
  assert.equal(c.resources.get(href)?.text, external("Concurrent edit"));
});

test("A lost create response does not duplicate a task on retry", async () => {
  const c = new Calendar(), entry = c.add("New");
  c.afterPut = () => { throw new Error("Lost response"); };
  await assert.rejects(c.run(), /Lost response/);
  c.afterPut = undefined;
  assert.equal(entry.base, undefined);
  await c.run();
  assert.equal(c.resources.size, 1);
  assert.equal(c.writes.length, 1);
  assert.equal(pending(entry), false);
  assert.equal(entry.problem, undefined);
});

test("A mismatched create readback stays blocked until the user accepts the actual server version", async () => {
  const c = new Calendar(), entry = c.add("Local version");
  c.afterPut = href => c.set(href, c.resources.get(href)!.text.replace("Local version", "Server version"));
  await assert.rejects(c.run());
  c.afterPut = undefined;
  await c.run();
  assert.equal(entry.problem?.remote?.title, "Server version");
  assert.equal(entry.task.title, "Local version");
  const [href] = c.resources.keys();
  c.set(href, c.resources.get(href)!.text.replace("PRIORITY:0", "PRIORITY:1"));
  await c.run();
  assert.equal(c.writes.length, 1);
  assert.equal(entry.problem?.remote?.priority, 5);
  resolve(entry, "theirs");
  await c.run();
  assert.equal(entry.task.title, "Server version");
  assert.equal(entry.task.priority, 5);
  assert.equal(c.writes.length, 1);
  assert.equal(entry.problem, undefined);
});

test("Remote disappearance preserves a linked note and never recreates the missing task", async () => {
  const c = new Calendar(), entry = c.add("Saved");
  await c.run();
  entry.path = "Tasks/example.md";
  entry.task = { ...entry.task, content: "Not yet sent" };
  c.resources.clear();
  await c.run();
  assert.equal(entry.problem?.missing, true);
  assert.equal(entry.path, "Tasks/example.md");
  assert.equal(entry.task.content, "Not yet sent");
  assert.equal(c.resources.size, 0);
  assert.equal(c.writes.length, 1);
});

test("DAV deletion checks descendants and ETags, then confirms removal of each resource", async () => {
  const c = new Calendar(), parent = c.add("Parent"), child = c.add("Child", parent);
  await c.run();
  await assert.rejects(prepareDavDeletion(c.list, c, [parent]));
  const stale = await prepareDavDeletion(c.list, c, c.entries);
  const href = c.writes[1].href;
  c.set(href, c.resources.get(href)!.text.replace("SUMMARY:Child", "SUMMARY:Changed"));
  await assert.rejects(stale(child), /412/);
  await assert.rejects(prepareDavDeletion(c.list, c, c.entries));
  assert.equal(c.deletes.length, 0);
  await c.run();
  const remove = await prepareDavDeletion(c.list, c, c.entries);
  await remove(child);
  await remove(parent);
  assert.deepEqual(c.deletes, [href, c.writes[0].href]);
  assert.equal(c.resources.size, 0);
});

test("Duplicate UIDs or an unreadable resource abort the inventory before any upload", async () => {
  const c = new Calendar();
  c.add("Still local");
  c.set(c.url + "a.ics", external("A"));
  c.set(c.url + "b.ics", external("Duplicate"));
  await assert.rejects(c.run());
  c.set(c.url + "b.ics", "Unexpected response");
  await assert.rejects(c.run());
  assert.equal(c.writes.length, 0);
  assert.equal(c.entries.length, 1);
  assert.equal(c.list.lastSync, undefined);
});
