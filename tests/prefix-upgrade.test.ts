import assert from "node:assert/strict";
import test from "node:test";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { fromPrefixRelease, localWorkspace } from "../src/local-workspace";
import { emptyState } from "../src/sync";
import { draft } from "../src/merge";
import { newNote } from "../src/notes-format";

type Cache = ReturnType<ReturnType<typeof localWorkspace>["cache"]>;
function released(): Cache {
  // The published 0.10.0 wrote a local profile but no plugin version.
  const cache = localWorkspace(null, true).cache();
  delete cache.pluginVersion;
  delete cache.notePrefix;
  delete cache.notePrefixHistory;
  return cache;
}

test("Only 0.10.0 or an identifiable 0.10.0 workspace qualifies for the automatic review", () => {
  const cache = released();
  assert.ok(fromPrefixRelease(cache));
  assert.ok(fromPrefixRelease({ ...cache, pluginVersion: "0.10.00" }));
  assert.ok(fromPrefixRelease({ ...cache, pluginVersion: "0.10.0" }));
  for (const pluginVersion of ["0.9.0", "0.10.1", "0.11.0", "0.10.0-dev", "1.0.0"]) {
    assert.ok(!fromPrefixRelease({ ...cache, pluginVersion }));
  }
  assert.ok(!fromPrefixRelease(null));
  assert.ok(!fromPrefixRelease(emptyState()));
  const legacy = { ...cache, folder: "KotaraCal", nativeProject: "", local: { ...cache.local!, syncMethod: "webdav" as const } };
  assert.ok(!fromPrefixRelease(legacy));
  assert.ok(fromPrefixRelease({ ...legacy, local: { ...legacy.local, didaInbox: "inbox" } }));
});

test("Version and custom prefix history survive local, DAV-only and connected profiles", () => {
  for (const dida of [false, true]) {
    const workspace = localWorkspace(null, true);
    Object.assign(workspace.state, {
      pluginVersion: "0.11.0", notePrefix: "todo-", notePrefixHistory: ["plan_"],
      didaInbox: dida ? "inbox" : undefined,
    });
    const cache = structuredClone(workspace.cache());
    assert.ok(!fromPrefixRelease(cache));
    const state = localWorkspace(cache, true).state;
    assert.equal(state.pluginVersion, "0.11.0");
    assert.equal(state.notePrefix, "todo-");
    assert.deepEqual(state.notePrefixHistory, ["plan_"]);
  }
});

test("Upgrade prompts once, keeps names on dismissal and supports a later explicit conversion", async t => {
  const { window } = new JSDOM("<body/>");
  t.after(() => window.close());
  const doc = window.document;
  Object.assign(window.HTMLElement.prototype, {
    empty(this: HTMLElement) { this.replaceChildren(); },
    createEl(this: HTMLElement, tag: string, opts: {text?:string;cls?:string} = {}) {
      const child = doc.createElement(tag);
      child.textContent = opts.text ?? "";
      child.className = opts.cls ?? "";
      this.appendChild(child);
      return child;
    },
    createDiv(this: HTMLElement, cls: string) { return this.createEl("div", { cls }); },
  });
  const jar = new Map<string, string>();
  const old = newNote({ ...draft("local:inbox", ""), title: "Example", id: "local-a" }, "body",
    { notePrefix: "kotaracal-" }) + "kotaracal-id: body text\n";
  const file = { path: "Example.md", extension: "md", source: old };
  const commands = new Map<string, () => void>();
  let cache: Cache | null = released(), scans = 0;
  const app = {
    secretStorage: { getSecret() { assert.fail("Unexpected secret access"); } },
    workspace: { on() {}, onLayoutReady: (callback: () => void) => callback(), getLeavesOfType: () => [] },
    metadataCache: { on() {}, getFileCache: () => ({ frontmatter: { "kotaracal-id": "local-a" } }) },
    vault: {
      on() {}, getMarkdownFiles() { scans++; return [file]; },
      getFileByPath: () => file, getAbstractFileByPath: (path: string) => path === file.path ? file : null,
      cachedRead: async () => file.source, read: async () => file.source,
      process: async (_f: unknown, change: (source: string) => string) => file.source = change(file.source),
      configDir: ".obsidian", adapter: {
        exists: async (name: string) => jar.has(name), mkdir() {}, list: () => ({files:[...jar.keys()]}),
        read: (name: string) => jar.get(name), write: (name: string, data: string) => jar.set(name,data),
      },
    },
  };
  class Plugin {
    app = app;
    manifest = { version: "0.11.0" };
    registerView() {} addRibbonIcon() {} addSettingTab() {} registerEvent() {}
    addCommand({ id, callback }: { id: string; callback?: () => void }) { if (callback) commands.set(id, callback); }
    loadData() { return structuredClone(cache); }
    saveData(value: Cache) { cache = structuredClone(value); }
  }
  class Modal {
    contentEl = doc.createElement("section");
    setTitle() {}
    onOpen() {} onClose() {}
    open() { doc.body.append(this.contentEl); this.onOpen(); }
    close() { this.onClose(); this.contentEl.remove(); }
  }
  const js = buildSync({ entryPoints: ["src/main.ts"], bundle: true, write: false, external: ["obsidian"],
    platform: "browser", format: "cjs", target: "es2020" }).outputFiles[0].text;
  const mod = { exports: {} };
  new Function("module", "require", "window", js)(mod, () => ({
    Plugin, Modal, ItemView: class {}, PluginSettingTab: class {}, FuzzySuggestModal: class {},
    getLanguage: () => "en", addIcon() {}, removeIcon() {}, Notice: class {}, TFile: class {},
  }), window);
  const Constructor = (mod.exports as { default: new () => import("../src/main").default }).default;
  let plugin = new Constructor();
  const idle = () => (plugin as unknown as { queue: Promise<void> }).queue;
  const tick = () => new Promise(resolve => setImmediate(resolve));
  await plugin.onload();
  await tick();
  assert.match(doc.body.textContent!, /kotaracal-id.*k-id/);
  assert.equal(file.source, old);
  doc.querySelector("button")!.click();
  await idle();
  assert.equal(file.source, old);
  assert.equal(jar.size, 0);
  assert.equal(cache.pluginVersion, "0.11.0");
  plugin.onunload();
  plugin = new Constructor();
  scans = 0;
  await plugin.onload();
  await tick();
  assert.equal(doc.querySelector("section"), null);
  await idle();
  assert.equal(scans, 0);
  commands.get("review-note-prefixes")!();
  await tick();
  doc.querySelector<HTMLButtonElement>(".mod-cta")!.click();
  await idle();
  assert.equal(file.source, old.replace(/^kotaracal-/gm, "k-").replace("k-id: body text", "kotaracal-id: body text"));
  assert.equal(JSON.parse([...jar.values()][0]).files[0].source, old);
  const { configure, state } = plugin.preferences();
  await assert.rejects(configure({ notePrefix: "#oops" }));
  assert.equal(state.notePrefix, "k-");
  await configure({ notePrefix: "plan" });
  await configure({ notePrefix: "next_" });
  assert.equal(cache.notePrefix, "next_");
  assert.deepEqual(cache.notePrefixHistory, ["plan-"]);
  await assert.rejects(configure({ nativeEnabled: true, nativePath: file.path, nativeProject: "" }),
    { field: "nativeProject" });
  await configure({ theme: "midnight" });
  assert.equal(cache.theme, "midnight");
  assert.equal(cache.local?.nativeEnabled, false);
  plugin.onunload();

  // This profile qualifies for a one-off scan but the only note now uses k-.
  cache = released();
  scans = 0;
  plugin = new Constructor();
  await plugin.onload();
  await tick();
  assert.equal(doc.querySelector("section"), null);
  await idle();
  assert.equal(scans, 1);
  plugin.onunload();

  // Neither a new vault nor a different release should run a prefix scan,
  // even when an older note was copied into the vault.
  file.source = old;
  for (const prior of [null, { ...released(), pluginVersion: "0.9.0" }]) {
    cache = prior;
    scans = 0;
    plugin = new Constructor();
    await plugin.onload();
    await tick();
    assert.equal(doc.querySelector("section"), null);
    await idle();
    assert.equal(scans, 0);
    plugin.onunload();
  }
});
