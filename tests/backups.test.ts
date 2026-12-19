import assert from "node:assert/strict";
import test from "node:test";
import type { App } from "obsidian";
import { backupBatch } from "../src/backups";
import { setLanguage } from "../src/i18n";
import type { Task } from "../src/model";
import { linkedId, newNote } from "../src/notes-format";
import { migrateNotePrefixes, scanNotePrefixes } from "../src/note-migration";
import type { Entry } from "../src/sync";

const task: Task = {
  id: "one", projectId: "list", title: "Review", content: "Body", priority: 3, tags: ["work"],
  isAllDay: true, startDate: "2026-12-13", dueDate: "", timeZone: "Asia/Shanghai", repeatFlag: "",
  status: 0, items: [{ id: "child", title: "Step", status: 1, sortOrder: -5 }],
};
type File = { path: string; extension: string; text: string };
const root = ".personal/plugins/kotaracal/backups";
function fixture() {
  const notes = new Map<string, File>();
  const data = new Map<string, string>();
  const folders = new Set<string>();
  const reads: string[] = [];
  function add(path: string, text: string) {
    const file = { path, extension: "md", text };
    notes.set(path, file);
    return file;
  }
  const adapter = {
    exists: async (path: string) => folders.has(path) || data.has(path),
    mkdir: async (path: string) => { assert.equal(path, root); folders.add(path); },
    list: async (path: string) => {
      assert.ok(folders.has(path));
      return { files: [...data.keys()].reverse(), folders: [] };
    },
    write: async (path: string, text: string) => {
      assert.ok(path.startsWith(root + "/") && !data.has(path));
      data.set(path, text);
    },
    read: async (path: string) => {
      assert.ok(data.has(path));
      return data.get(path)!;
    },
    remove: async (path: string) => { data.delete(path); },
  };
  const vault = {
    configDir: ".personal", adapter,
    getFileByPath: (path: string) => notes.get(path),
    getMarkdownFiles: () => [...notes.values()],
    cachedRead: async (file: File) => file.text,
    read: async (file: File) => { reads.push(file.path); return file.text; },
    process: async (file: File, update: (text: string) => string) => { file.text = update(file.text); },
  };
  const metadataCache = { getFileCache: (file: File) => ({ frontmatter: { "kotaracal-id": linkedId(file.text) } }) };
  const app = { vault, metadataCache } as unknown as App;
  return { app, vault, adapter, data, folders, reads, add, snapshots: () => [...data.values()].map(s => JSON.parse(s)) };
}

test("Backups preserve renamed notes, Markdown line endings and before-images without arbitrary credentials", async () => {
  const f = fixture();
  const text = "\uFEFF" + newNote(task).replaceAll("\n", "\r\n") + "## 私人笔记\r\n";
  f.add("old.md", "Unrelated file");
  f.add("renamed.md", text);
  const entry = {
    path: "old.md", secretId: "private-key",
    task: { ...task, accessToken: "private-key", items: [{ ...task.items![0], token: "private-key" }] },
    base: { ...task, title: "Earlier" }, problem: { message: "private-key" },
  };
  await backupBatch(f.app, "move", [entry]);
  const [backup] = f.snapshots();
  assert.equal(backup.schema, "kotaracal.backup.v1");
  assert.equal(backup.reason, "move");
  assert.ok(Date.parse(backup.createdAt));
  assert.deepEqual(backup.entries, [{ task, base: entry.base, path: "renamed.md" }]);
  assert.deepEqual(backup.files, [{ path: "renamed.md", source: text }]);
  assert.deepEqual(f.reads, ["renamed.md"]);
  assert.doesNotMatch(JSON.stringify(backup), /private-key|Unrelated/);
});

test("The local ID remains locatable across the first successful remote save", async () => {
  const f = fixture();
  const written = { ...task, id: "local-one" };
  const note = f.add("linked.md", newNote(written));
  await backupBatch(f.app, "links", [{ task, written }]);
  assert.equal(f.snapshots()[0].files[0].source, note.text);
  note.text = newNote(task);
  await backupBatch(f.app, "links", [{ task, written }]);
  assert.equal(f.snapshots()[1].files[0].source, note.text);
});

test("Backups still capture linked files under previous custom prefixes", async () => {
  const f = fixture();
  const note = f.add("was-renamed.md", newNote(task, "body", { notePrefix: "work-" }));
  f.app.metadataCache.getFileCache = () => ({ frontmatter: { "work-id": task.id } });
  await backupBatch(f.app, "sync", [{ task }], undefined, { notePrefix: "k-", notePrefixHistory: ["work-"] });
  assert.deepEqual(f.snapshots()[0].files, [{ path: note.path, source: note.text }]);
});

test("Native snapshots cover unstamped rows once per file and omit paused files", async () => {
  const f = fixture();
  const source = "Original paragraph\n- [ ] First <!-- dida-task:abc -->\n- [x] Second\n";
  f.add("journal/day.md", source);
  f.add("elsewhere.md", "Outside scope");
  const entry: Entry = {
    task, checkbox: { key: "abc", line: 1, path: "journal/day.md", last: { title: "First", date: "", done: false } },
  };
  const paused: Entry = {
    task: { ...task, id: "two" }, checkbox: { ...entry.checkbox!, path: "elsewhere.md", paused: true },
  };
  await backupBatch(f.app, "native", [entry, paused], ["journal/day.md", "journal/day.md"]);
  assert.deepEqual(f.reads, ["journal/day.md"]);
  assert.deepEqual(f.snapshots()[0].files, [{ path: "journal/day.md", source }]);
  assert.equal(f.snapshots()[0].entries[0].checkbox.key, "abc");
  await backupBatch(f.app, "native", [], ["journal/day.md"]);
  assert.equal(f.snapshots()[1].files[0].source, source);
  await backupBatch(f.app, "move", [entry]);
  assert.equal(f.snapshots()[2].files[0].source, source);
  f.add("journal/day.md", "Private replacement with no marker");
  await backupBatch(f.app, "move", [entry]);
  assert.deepEqual(f.snapshots()[3].files, []);
  const current = source.replace("dida-task:", "kotaracal-task:");
  f.add("journal/day.md", current);
  await backupBatch(f.app, "move", [entry]);
  assert.equal(f.snapshots()[4].files[0].source, current);
});

test("Empty batches skip I/O, missing known notes still preserve tasks and changed note content forces a new backup", async () => {
  const f = fixture();
  await backupBatch(f.app, "native", [], ["missing.md"]);
  assert.equal(f.folders.size, 0);
  const entry = { task, path: "missing.md" };
  await backupBatch(f.app, "delete", [entry]);
  assert.deepEqual(f.snapshots()[0].entries, [{ task }]);
  const note = f.add("missing.md", newNote(task));
  await backupBatch(f.app, "delete", [entry]);
  await backupBatch(f.app, "delete", [entry]);
  note.text += "another paragraph";
  await backupBatch(f.app, "delete", [entry]);
  assert.equal(f.data.size, 3);
  assert.equal(f.snapshots()[2].files[0].source, note.text);
});

test("Retain five per operation, skip identical repeats and leave unrelated files alone", async () => {
  const f = fixture();
  const foreign = [
    root + "/notes.json", root + "/kotaracal-v1-sync-123.json", root + "/kotaracal-v1-sync-../other.json",
    ".obsidian/kotaracal-v1-sync-1764123000000-00000000-0000-0000-0000-000000000000.json",
  ];
  for (const name of foreign) f.data.set(name, "{}");
  await backupBatch(f.app, "delete", [{ task }]);
  for (let i = 0; i < 9; i++) {
    const entry = { task: { ...task, title: "Version " + i } };
    await backupBatch(f.app, "sync", [entry]);
    await backupBatch(f.app, "sync", [entry]);
  }
  for (const name of foreign) assert.equal(f.data.get(name), "{}");
  const backups = f.snapshots().filter(s => s.schema);
  assert.equal(backups.filter(s => s.reason === "delete").length, 1);
  assert.deepEqual(backups.filter(s => s.reason === "sync").map(s => s.entries[0].task.title),
    [4, 5, 6, 7, 8].map(i => "Version " + i));
});

test("KotaraCal recognizes previous backup names and retains the latest five across both formats", async () => {
  const f = fixture();
  await backupBatch(f.app, "sync", [{ task }]);
  const [[path, content]] = [...f.data];
  assert.ok(path.startsWith(root + "/kotaracal-v1-sync-"));
  f.data.delete(path);
  const legacy = path.replace("/kotaracal-", "/koracal-");
  const oldContents = content.replace("kotaracal.backup.v1", "koracal.backup.v1");
  f.data.set(legacy, oldContents);
  await backupBatch(f.app, "sync", [{ task }]);
  assert.deepEqual([...f.data], [[legacy, oldContents]]);
  for (let i = 1; i <= 5; i++) {
    await backupBatch(f.app, "sync", [{ task: { ...task, title: String(i) } }]);
  }
  assert.equal(f.data.size, 5);
  assert.equal(f.data.has(legacy), false);
  assert.ok([...f.data.keys()].every(filename => filename.includes("/kotaracal-v1-sync-")));
});

test("A partial or unverified write aborts before pruning the last good snapshot", async context => {
  const f = fixture();
  for (let i = 0; i < 5; i++) await backupBatch(f.app, "sync", [{ task: { ...task, title: String(i) } }]);
  const before = new Map(f.data);
  f.adapter.write = async (path, text) => { f.data.set(path, text.slice(0, -3)); };
  await assert.rejects(backupBatch(f.app, "sync", [{ task }]), /备份/);
  assert.deepEqual(f.data, before);
  context.after(() => setLanguage("zh"));
  setLanguage("en");
  f.adapter.write = async () => { throw new Error("private text"); };
  await assert.rejects(backupBatch(f.app, "sync", [{ task }]), error =>
    error instanceof Error && /backup/.test(error.message) && !error.message.includes("private text"));
  assert.deepEqual(f.data, before);
});

test("A failed retention cleanup is retried even if the latest snapshot is identical", async () => {
  const f = fixture();
  for (let i = 0; i < 5; i++) await backupBatch(f.app, "sync", [{ task: { ...task, title: String(i) } }]);
  const remove = f.adapter.remove;
  f.adapter.remove = async () => { throw new Error(); };
  await assert.rejects(backupBatch(f.app, "sync", [{ task }]), /备份/);
  assert.equal(f.data.size, 6);
  f.adapter.remove = remove;
  await backupBatch(f.app, "sync", [{ task }]);
  assert.equal(f.data.size, 5);
  assert.equal(f.snapshots()[0].entries[0].task.title, "1");
});

test("Duplicate IDs, raced replacements and unreadable notes stop the operation", async () => {
  for (const mode of ["duplicate", "replaced", "unreadable"]) {
    const f = fixture();
    f.add("note.md", newNote(task));
    if (mode === "duplicate") f.add("other.md", newNote(task));
    if (mode === "replaced") f.vault.read = async file => {
      f.add("note.md", "Replacement");
      return file.text;
    };
    if (mode === "unreadable") f.vault.read = async () => { throw new Error(); };
    await assert.rejects(backupBatch(f.app, "delete", [{ task }]), /备份/);
    assert.equal(f.data.size, 0);
  }
});

test("Reject paths outside the vault and never read plugin settings as a note", async () => {
  const f = fixture();
  await assert.rejects(backupBatch(f.app, "native", [], ["../private.md"]), /备份/);
  await assert.rejects(backupBatch(f.app, "native", [], [".obsidian/plugins/kotaracal/data.json"]), /备份/);
  for (const path of ["../other", ".obsi\u007fdian", "abc\u001fxyz"]) {
    f.vault.configDir = path;
    await assert.rejects(backupBatch(f.app, "sync", [{ task }]), /备份/);
  }
  assert.equal(f.data.size, 0);
  assert.deepEqual(f.reads, []);
});

test("Upgrade uses a verified private snapshot and skips ambiguous, archived and changed files", async () => {
  const f = fixture();
  const old = (id: string) => newNote({ ...task, id }, "body", { notePrefix: "kotaracal-" });
  const saved = f.add("a.md", old("a"));
  const changed = f.add("b.md", old("b"));
  f.add("duplicate.md", old("c"));
  f.add("duplicate-new.md", newNote({ ...task, id: "c" }));
  f.add("mixed.md", old("d").replace("kotaracal-title:", "k-title: Another\nkotaracal-title:"));
  f.add("invalid.md", old("e").replace("kotaracal-status: 0", "kotaracal-status: ["));
  f.add("Archived/old.md", old("archived"));
  f.add("已归档/old.md", old("archived2"));
  f.add("current.md", newNote(task));
  f.add("body.md", "Journal\n" + old("hidden"));
  f.app.metadataCache.getFileCache = () => null;
  const scan = await scanNotePrefixes(f.app);
  assert.deepEqual(scan.notes.map(item => item.path), ["a.md", "b.md"]);
  changed.text += " personal edit";
  // Simulate the metadata cache becoming ready before confirmation.
  f.app.metadataCache.getFileCache = file => ({
    frontmatter: { [file.path === "duplicate-new.md" ? "k-id" : "kotaracal-id"]:
      (file as unknown as File).text.match(/(?:k|kotaracal)-id: "(.+)"/)?.[1] },
  });
  assert.deepEqual(await migrateNotePrefixes(f.app, scan.notes), { changed: 1, skipped: 1 });
  assert.equal(saved.text, newNote({ ...task, id: "a" }, "body"));
  assert.equal(changed.text, old("b") + " personal edit");
  const [snapshot] = f.snapshots();
  assert.equal(snapshot.reason, "prefix");
  assert.deepEqual(snapshot.files, [{ path: "a.md", source: old("a") }]);
  assert.deepEqual(snapshot.entries, []);
});

test("Migration stops on failed backup, unload, a replacement, a changed editor or an edit during process", async () => {
  for (const reason of ["backup", "closed", "replaced", "editor", "edited"]) {
    const f = fixture();
    const original = newNote(task, "body", { notePrefix: "kotaracal-" });
    const file = f.add("task.md", original);
    const scan = await scanNotePrefixes(f.app);
    assert.equal(scan.notes.length, 1);
    const write = f.adapter.write;
    let closed = false;
    f.adapter.write = async (path, value) => {
      if (reason === "backup") throw new Error();
      await write(path, value);
      if (reason === "closed") closed = true;
      if (reason === "replaced") f.add(file.path, "Replacement");
      if (reason === "editor") Object.assign(f.app, {
        workspace: { getLeavesOfType: () => [{ view: { file, getMode: () => "source", editor: { getValue: () => "draft" } } }] },
      });
      if (reason === "edited") file.text += " newer";
    };
    const result = migrateNotePrefixes(f.app, scan.notes, {}, () => closed);
    if (reason === "backup") await assert.rejects(result, /备份/);
    else assert.deepEqual(await result, { changed: 0, skipped: 1 });
    assert.equal(file.text, reason === "edited" ? original + " newer" : original);
  }
});
