import assert from "node:assert/strict";
import test from "node:test";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import type { App, TFile } from "obsidian";
import { reconcileFile } from "../src/bridge";
import { reconcileCheckboxes } from "../src/checkbox-sync";
import { syncDav } from "../src/dav-sync";
import { LOCAL_INBOX } from "../src/features";
import { localWorkspace, preservedEntries } from "../src/local-workspace";
import { draft } from "../src/merge";
import { NativeTasks } from "../src/native-tasks";
import { linkedId, newNote, readNote, updateNote } from "../src/notes-format";
import { canMove, didaScope, type DavList } from "../src/routing";
import { emptyState, pending, type State } from "../src/sync";

function oldAccount(): State {
  const task = { ...draft("inbox", ""), id: "old123", title: "Dormant", content: "Private" };
  const checkbox = { key: "already-linked", path: "work/plan.md", line: 0, last: { title: "Protected", date: "", done: false } };
  return {
    ...emptyState(), secretId: "dida-calendar-" + crypto.randomUUID(), lastSync: "2026-12-01", syncMethod: "dida",
    nativeEnabled: true, nativePath: "work", uploads: { native: "previous scope", body: true },
    entries: [
      { task, base: task, written: task, path: "private.md", problem: { message: "Previous conflict" } },
      { task: { ...task, id: "old456", title: checkbox.last.title }, checkbox },
      { task: { ...draft("inbox", ""), title: "Unsent draft" } },
    ],
  };
}

test("Changing builds keeps local and suspended queues, scopes and approvals apart", () => {
  const old = oldAccount();
  const previous = structuredClone(old);
  const active = localWorkspace(old);
  assert.equal(active.state.secretId, undefined);
  assert.equal(active.state.lastSync, "");
  assert.equal(active.state.nativeEnabled, false);
  assert.equal(active.state.uploads, undefined);
  assert.deepEqual(active.state.projects.map(p => p.id), [LOCAL_INBOX]);
  assert.equal(active.state.entries.length, 0);
  const local = { task: { ...draft(LOCAL_INBOX, ""), title: "Only here" } };
  active.state.entries.push(local);
  active.state.interval = 0;
  assert.equal(pending(local), false);
  assert.ok(canMove(LOCAL_INBOX, "local:other"));
  assert.ok(!canMove(LOCAL_INBOX, "inbox") && !canMove(LOCAL_INBOX, "dav:remote"));
  const cache = structuredClone(active.cache());
  assert.deepEqual(old, previous);
  assert.deepEqual(cache.entries, previous.entries);
  assert.deepEqual(cache.uploads, previous.uploads);
  assert.equal(cache.secretId, previous.secretId);
  assert.deepEqual(cache.ignoredCheckboxes, previous.ignoredCheckboxes);
  assert.equal(cache.interval, previous.interval);
  assert.deepEqual(preservedEntries(cache), [local]);
  const legacy = didaScope(cache);
  assert.deepEqual(legacy.scoped.entries, previous.entries);
  legacy.publish();
  const reopened = localWorkspace(cache);
  assert.deepEqual(reopened.state.entries, [local]);
  assert.equal(reopened.state.interval, 0);
  assert.deepEqual(reopened.dormant, previous.entries);
  // Neither a manually reassigned UID nor a corrupt file baseline can claim
  // a suspended note.
  cache.local!.entries[0].written = old.entries[0].task;
  assert.throws(() => localWorkspace(cache));
});

test("Pure offline inbox upgrades leave existing YAML untouched and allow later edits", async () => {
  const task = { ...draft("inbox", ""), title: "Offline", content: "Details" };
  const source = newNote(task, "body");
  const active = localWorkspace({ ...emptyState(), entries: [{ task, path: "offline.md", written: task }] });
  const entry = active.state.entries[0];
  assert.equal(entry.task.projectId, LOCAL_INBOX);
  const file = { path: "offline.md" } as TFile;
  let writes = 0;
  await reconcileFile(entry, {
    locate: async () => file, read: async (_file, current) => readNote(source, current),
    write: async () => { writes++; },
  });
  assert.equal(writes, 0);
  assert.equal(entry.noteError, undefined);
  const next = { ...entry.task, title: "Renamed" };
  const edited = updateNote(source, entry.task, next);
  assert.equal(readNote(edited, next).title, "Renamed");
  assert.equal(active.cache().entries.length, 0);
  assert.deepEqual(localWorkspace(active.cache()).state.entries, [entry]);
});

test("A DAV checkbox scope excludes suspended markers and never uploads local or account entries", async () => {
  const list: DavList = { id: "dav:" + crypto.randomUUID(), name: "Web", host: "example.invalid",
    kind: "webdav", identity: "test", enabled: true };
  const active = localWorkspace({ ...oldAccount(), davLists: [list] });
  const { state } = active;
  state.nativeEnabled = true;
  state.nativeProject = list.id;
  state.nativePath = "work";
  state.entries.push({ task: { ...draft(LOCAL_INBOX, ""), title: "Local only" } });
  const file = { path: "work/plan.md", extension: "md" } as TFile;
  let text = "- [ ] Protected";
  const app = { vault: {
    getMarkdownFiles: () => [file], getFileByPath: () => file, cachedRead: async () => text,
    process: async (_file: TFile, edit: (before: string) => string) => { text = edit(text); },
  } } as unknown as App;
  const index = new NativeTasks(app);
  async function scan() {
    await index.scan(true, state.nativePath!, state.folder);
    await reconcileCheckboxes(state, index, undefined, active.dormant);
  }
  await scan();
  assert.equal(state.entries.length, 1, "A missing previous marker must not turn into an upload.");
  assert.equal(text, "- [ ] Protected");
  text += " <!-- dida-task:already-linked -->\n- [ ] New task";
  await scan();
  assert.equal(state.entries.length, 2);
  assert.equal(state.entries[1].task.title, "New task");
  const writes = new Map<string, string>();
  await syncDav(list, { url: "https://example.invalid/work/", client: {
    list: async () => [], remove: async () => assert.fail(),
    put: async (key, body) => { writes.set(key, body); },
    get: async key => ({ etag: '"1"', text: writes.get(key)! }),
  } }, state.entries, async () => {});
  assert.equal(writes.size, 1);
  const [body] = writes.values();
  assert.equal(JSON.parse(body).task.title, "New task");
  assert.doesNotMatch(body, /Local only|Protected|Dormant|Private|Unsent|secretId/);
  const saved = active.cache();
  assert.equal(saved.entries.length, 4);
  assert.equal(didaScope(saved).scoped.entries.length, 3);
  assert.equal(localWorkspace(saved).state.entries.length, 2);
});

// Exercise the entry point with the connector compiled out as well. The
// production-enabled path and explicit opt-in are covered in plugin.test.ts.
test("A connector-free build never reads the old secret, changes its notes or contacts the old service", async t => {
  const { window } = new JSDOM("<body></body>");
  t.after(() => window.close());
  const doc = window.document;
  Object.assign(window.HTMLElement.prototype, {
    createEl(this: HTMLElement, name: string, options: Record<string, string> = {}) {
      const el = doc.createElement(name);
      for (const [key, value] of Object.entries(options)) {
        if (key === "text") el.textContent = value;
        else if (key === "cls") el.className = value;
        else el.setAttribute(key, value);
      }
      this.append(el);
      return el;
    },
    createDiv(this: HTMLElement, opts?: DomElementInfo | string) { return this.createEl("div", typeof opts === "string" ? { cls: opts } : opts); },
    createSpan(this: HTMLElement, opts?: DomElementInfo | string) { return this.createEl("span", typeof opts === "string" ? { cls: opts } : opts); },
    empty(this: HTMLElement) { this.replaceChildren(); },
    addClass(this: HTMLElement, name: string) { this.classList.add(name); },
    appendText(this: HTMLElement, text: string) { this.append(text); },
    setText(this: HTMLElement, text: string) { this.textContent = text; },
  });
  const original = oldAccount();
  let saved = structuredClone(original);
  const file = { path: "private.md", body: newNote(original.entries[0].task, "body"), extension: "md" };
  const calls: string[] = [];
  const app = {
    workspace: { on() {}, onLayoutReady: (callback: () => void) => callback(), getLeavesOfType: () => [] },
    metadataCache: { on() {}, getFileCache: () => ({ frontmatter: { "kotaracal-id": linkedId(file.body) } }) },
    secretStorage: { getSecret: () => calls.push("read"), setSecret: () => calls.push("write") },
    vault: { on() {}, getMarkdownFiles: () => [file], getFileByPath: () => file,
      process: () => calls.push("edit"), cachedRead: () => calls.push("note") },
  };
  class Plugin {
    app = app;
    registerView() {} addRibbonIcon() {} addCommand() {} addSettingTab() {} registerEvent() {}
    loadData() { return structuredClone(saved); }
    saveData(value: State) { saved = structuredClone(value); }
  }
  class Modal {
    contentEl = doc.createElement("section");
    setTitle() {} onOpen() {} onClose() {}
    open() { doc.body.append(this.contentEl); this.onOpen(); }
    close() { this.onClose(); this.contentEl.remove(); }
  }
  const js = buildSync({ entryPoints: ["src/main.ts"], external: ["obsidian"], bundle: true, write: false,
    define: { __KOTARACAL_DIDA__: "false" }, format: "cjs", platform: "browser", target: "es2020" }).outputFiles[0].text;
  const mod = { exports: {} };
  new Function("module", "require", "window", js)(mod, () => ({
    Plugin, Modal, ItemView: class {}, PluginSettingTab: class {}, FuzzySuggestModal: class {},
    getLanguage: () => "en", addIcon() {}, removeIcon() {}, Notice: class {},
    requestUrl: () => calls.push("network"),
  }), window);
  const Constructor = (mod.exports as { default: new () => import("../src/main").default }).default;
  const plugin = new Constructor();
  t.after(() => plugin.onunload());
  const idle = async () => { await (plugin as unknown as { queue: Promise<void> }).queue; };
  await plugin.onload();
  await idle();
  assert.equal(plugin.snapshot().connected, false);
  assert.equal(plugin.snapshot().issues, 0);
  assert.deepEqual(plugin.snapshot().tasks, []);
  await assert.rejects(plugin.preferences().configure({ interval: 0, folder: "", defaultProject: LOCAL_INBOX }, "unexpected"));
  const input = (selector: string) => doc.querySelector<HTMLInputElement>(selector)!;
  plugin.actions.createProject!();
  input("[name=project-name]").value = "Personal";
  input(".dida-project-default input").click();
  input(".dida-project-actions button[type=submit]").click();
  await idle();
  const id = plugin.preferences().state.defaultProject;
  assert.notEqual(id, LOCAL_INBOX);
  plugin.actions.create("2026-12-15");
  input(".dida-name").value = "Just here";
  input("form button[type=submit]").click();
  await idle();
  const task = plugin.snapshot().tasks[0];
  assert.equal(task.projectId, id);
  assert.equal(plugin.snapshot().pending, 0);
  plugin.actions.toggle(task.id);
  await idle();
  assert.equal(plugin.snapshot().tasks[0].status, 2);
  plugin.actions.toggle(task.id);
  await idle();
  assert.deepEqual(saved.entries, original.entries);
  assert.deepEqual(preservedEntries(saved).map(e => e.task.title), ["Just here"]);
  assert.equal(preservedEntries(saved)[0].task.status, 0);
  assert.equal(saved.secretId, original.secretId);
  assert.deepEqual(calls, []);
});
