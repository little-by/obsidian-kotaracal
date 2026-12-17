import assert from "node:assert/strict";
import test from "node:test";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import type { Transport } from "../src/api";
import { emptyState } from "../src/sync";

test("An in-flight sync cannot overwrite a newer session after unload", { timeout: 8000 }, async t => {
  const { window } = new JSDOM("<body/>");
  t.after(() => window.close());
  const initial = { ...emptyState(), newNoteMode: "property", interval: 0 };
  let saved = { ...initial, secretId: "kotaracal-token-aaaa", local: {
    ...initial, projects: [{ id: "local:inbox", name: "Local inbox" }], didaInbox: "inbox",
  } };
  const app = {
    secretStorage: { getSecret: () => "mock" },
    vault: { on() {}, getMarkdownFiles: () => [] },
    metadataCache: { on() {} },
    workspace: { on() {}, onLayoutReady: (ready: () => void) => ready(), getLeavesOfType: () => [] },
  };
  class Plugin {
    app = app;
    registerEvent() {} registerView() {} addRibbonIcon() {} addCommand() {} addSettingTab() {}
    loadData() { return structuredClone(saved); }
    saveData(next: typeof saved) { saved = structuredClone(next); }
  }
  let started!: () => void, release!: () => void;
  const pending = new Promise<void>(resolve => { started = resolve; });
  const response = new Promise<void>(resolve => { release = resolve; });
  const requestUrl: Transport = async request => {
    if (!request.url.endsWith("/project/inbox/data")) return { status: 200, text: "[]" };
    started();
    await response;
    return { status: 200, text: '{"tasks":[]}' };
  };
  const js = buildSync({ entryPoints: ["src/main.ts"], bundle: true, minify: true, write: false,
    external: ["obsidian"], platform: "browser", format: "cjs", target: "es2020" }).outputFiles[0].text;
  const mod = { exports: {} };
  new Function("module", "require", "window", js)(mod, () => ({
    Plugin, ItemView: class {}, PluginSettingTab: class {}, FuzzySuggestModal: class {}, Modal: class {},
    getLanguage: () => "en", addIcon() {}, removeIcon() {}, Notice: class {}, requestUrl,
  }), window);
  const Constructor = (mod.exports as { default: new () => import("../src/main").default }).default;
  const plugin = new Constructor();
  const idle = () => (plugin as unknown as { queue: Promise<void> }).queue;
  await plugin.onload();
  await idle();
  plugin.actions.sync();
  await pending;
  plugin.onunload();
  saved.folder = "New session";
  release();
  await idle();
  assert.equal(saved.folder, "New session");
});
