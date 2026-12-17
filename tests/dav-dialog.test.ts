import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import type { App } from "obsidian";
import type { DavActions, DavInput } from "../src/dav-dialog";

const script = buildSync({
  stdin: { contents: 'export * from "./src/dav-dialog"; export { setLanguage } from "./src/i18n";', resolveDir: process.cwd() },
  bundle: true, write: false, external: ["obsidian"], format: "cjs", platform: "browser",
}).outputFiles[0].text;
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

function fixture(context: TestContext, kind: DavInput["kind"], lang: "zh" | "en") {
  const { window } = new JSDOM("<body></body>");
  context.after(() => window.close());
  const doc = window.document;
  Object.assign(window.HTMLElement.prototype, {
    createEl(this: HTMLElement, tag: string, options: { text?: string; cls?: string; attr?: Record<string, string> } = {}) {
      const el = doc.createElement(tag);
      if (options.text) el.textContent = options.text;
      if (options.cls) el.className = options.cls;
      for (const [key, value] of Object.entries(options.attr ?? {})) el.setAttribute(key, value);
      for (const key of ["type", "name", "value"]) if (key in options) el.setAttribute(key, Reflect.get(options, key));
      this.append(el);
      return el;
    },
    createDiv(this: HTMLElement, opts?: DomElementInfo | string) { return this.createEl("div", typeof opts === "string" ? { cls: opts } : opts); },
    createSpan(this: HTMLElement, opts?: DomElementInfo | string) { return this.createEl("span", typeof opts === "string" ? { cls: opts } : opts); },
    empty(this: HTMLElement) { this.replaceChildren(); },
    setText(this: HTMLElement, value: string) { this.textContent = value; },
  });
  let modal: Modal;
  class Modal {
    contentEl = doc.createElement("article");
    setTitle(value: string) { doc.title = value; }
    onOpen() {}
    onClose() {}
    open() { modal = this; doc.body.append(this.contentEl); this.onOpen(); }
    close() { this.onClose(); this.contentEl.remove(); }
  }
  const mod = { exports: {} as typeof import("../src/dav-dialog") & typeof import("../src/i18n") };
  new Function("module", "require", script)(mod, (id: string) => {
    assert.equal(id, "obsidian");
    return { Modal };
  });
  mod.exports.setLanguage(lang);
  const lists: ReturnType<DavActions["lists"]> = [
    { id: "list-1", name: "Existing list", host: "calendar.example.org", kind: "caldav", enabled: true, connected: true, count: 5 },
  ];
  const tests: DavInput[] = [], saves: DavInput[] = [];
  let closed = 0;
  const actions: DavActions = {
    lists: () => lists,
    test: async input => { tests.push(input); await tick(); return 12; },
    save: async input => { saves.push(input); },
    toggle: async (id, enabled) => { lists.find(l => l.id === id)!.enabled = enabled; },
    disconnect: async id => { lists.find(l => l.id === id)!.connected = false; },
  };
  mod.exports.manageDav({} as App, actions, kind, () => closed++);
  const button = (label: string) => {
    const el = [...doc.querySelectorAll("button")].find(btn => btn.textContent === label);
    assert.ok(el, label);
    return el;
  };
  function fill() {
    const [name, url, user, password, consent] = doc.querySelectorAll("input");
    if (!name.value) name.value = "Work";
    url.value = "https://calendar.example.org/work/";
    user.value = "tester";
    password.value = "example";
    return { url, password, consent };
  }
  return { window, doc, lists, actions, button, fill, tests, saves, close: () => modal.close(), closed: () => closed };
}

test("A failed async DAV read reports the error, releases the controls and keeps consent disabled", async context => {
  const f = fixture(context, "webdav", "en");
  const { consent } = f.fill();
  const read = f.button("Test read access");
  const retry = f.actions.test;
  f.actions.test = async () => { await tick(); throw new Error("Read failed"); };
  read.click();
  assert.ok(read.disabled);
  await tick();
  assert.equal(f.doc.querySelector('[role="alert"]')!.textContent, "Read failed");
  assert.equal(read.disabled, false);
  assert.equal(consent.checked, false);
  assert.ok(f.button("Save and enable").hidden);
  f.actions.test = retry;
  read.click();
  await tick();
  assert.equal(f.doc.querySelector('[role="alert"]')!.textContent, "");
  assert.ok(f.button("Save and enable").disabled);
  assert.equal(f.saves.length, 0);
  f.close();
});

test("WebDAV ignores other protocols and invalidates approval when the tested details change", async context => {
  const f = fixture(context, "webdav", "en");
  assert.match(f.doc.title, /WebDAV/);
  assert.doesNotMatch(f.doc.body.textContent!, /Existing list|CalDAV|VTODO|\p{Script=Han}/u);
  const { url, password, consent } = f.fill();
  const check = f.button("Test read access"), save = f.button("Save and enable");
  assert.ok(save.disabled);
  check.click();
  check.click();
  await tick();
  assert.equal(f.tests.length, 1);
  assert.match(f.doc.querySelector('[role="status"]')!.textContent!, /12 tasks/);
  assert.ok(save.disabled);
  consent.click();
  assert.ok(!save.disabled);
  url.value += "changed/";
  url.dispatchEvent(new f.window.Event("input"));
  assert.ok(save.disabled && !consent.checked);
  check.click();
  await tick();
  consent.click();
  password.value = "changed"; // Autofill may change a value without an input event.
  save.click();
  assert.equal(f.saves.length, 0);
  check.click();
  await tick();
  consent.click();
  save.click();
  await tick();
  assert.equal(f.saves.length, 1);
  assert.equal(f.saves[0].kind, "webdav");
  assert.equal(f.saves[0].reconnectId, undefined);
  assert.equal(password.value, "");
  f.close();
  assert.equal(f.closed(), 1);
});

test("CalDAV pause, confirmed disconnect and reconnect target the original list", async context => {
  const f = fixture(context, "caldav", "zh");
  assert.match(f.doc.title, /CalDAV/);
  f.button("暂停同步").click();
  await tick();
  assert.equal(f.lists[0].enabled, false);
  f.button("恢复同步").click();
  await tick();
  assert.equal(f.lists[0].enabled, true);
  f.button("断开连接").click();
  f.button("取消").click();
  assert.ok(f.lists[0].connected);
  f.button("断开连接").click();
  f.button("断开连接").click();
  await tick();
  assert.ok(!f.lists[0].connected);
  f.button("重新连接").click();
  assert.match(f.doc.body.textContent!, /VTODO/);
  const { consent } = f.fill();
  f.button("只读测试").click();
  await tick();
  assert.equal(f.tests[0].reconnectId, "list-1");
  consent.click();
  f.button("保存并启用").click();
  await tick();
  assert.equal(f.saves[0].reconnectId, "list-1");
  assert.equal(f.saves[0].kind, "caldav");
  f.close();
  assert.equal(f.closed(), 1);
});

test("Closing during a DAV read clears the password and never advances to save", async context => {
  const f = fixture(context, "webdav", "zh");
  const { password } = f.fill();
  f.button("只读测试").click();
  f.close();
  await tick();
  assert.equal(password.value, "");
  assert.equal(f.saves.length, 0);
  assert.equal(f.doc.body.textContent, "");
  assert.equal(f.closed(), 1);
});
