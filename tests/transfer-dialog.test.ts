import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import type { App } from "obsidian";
import { LOCAL_INBOX } from "../src/features";
import { localWorkspace } from "../src/local-workspace";
import { draft } from "../src/merge";

const script = buildSync({
  stdin: { contents: 'export * from "./src/transfer-dialog"; export { setLanguage } from "./src/i18n";', resolveDir: process.cwd() },
  bundle: true, write: false, external: ["obsidian"], format: "cjs", platform: "browser",
}).outputFiles[0].text;

function wizard(context: TestContext, language: "zh" | "en" = "zh") {
  const { window } = new JSDOM("<body></body>");
  context.after(() => window.close());
  const doc = window.document;
  Object.assign(window.HTMLElement.prototype, {
    createEl(this: HTMLElement, tag: string, options: Record<string, string> = {}) {
      const child = doc.createElement(tag);
      for (const [key, value] of Object.entries(options)) {
        if (key === "text") child.textContent = value;
        else child.setAttribute(key === "cls" ? "class" : key, value);
      }
      this.append(child);
      return child;
    },
    createDiv(this: HTMLElement, cls: string) { return this.createEl("div", { cls }); },
    createSpan(this: HTMLElement, opts: DomElementInfo | string) { return this.createEl("span", typeof opts === "string" ? { cls: opts } : opts); },
    empty(this: HTMLElement) { this.replaceChildren(); },
    setText(this: HTMLElement, value: string) { this.textContent = value; },
    addClass(this: HTMLElement, cls: string) { this.classList.add(cls); },
  });
  class Modal {
    contentEl = doc.createElement("main");
    setTitle(title: string) { doc.title = title; }
    open() { doc.body.append(this.contentEl); this.onOpen(); }
    close() { this.onClose(); this.contentEl.remove(); }
    onOpen() {}
    onClose() {}
  }
  const mod = { exports: {} as typeof import("../src/transfer-dialog") & typeof import("../src/i18n") };
  new Function("module", "require", script)(mod, () => ({ Modal }));
  mod.exports.setLanguage(language);
  const { state } = localWorkspace(undefined, true);
  state.projects.push({ id: "local:a", name: "Books" }, { id: "local:b", name: "Work" },
    { id: "inbox", name: "Inbox" }, { id: "p1", name: "books" }, { id: "p2", name: "Hidden" });
  state.entries = [{ task: draft("local:a", "") }, { task: draft("local:b", "") }];
  state.didaDetachedIds = ["p2"];
  const result = () => mod.exports.chooseLocalTransfer({} as App, state, true, true);
  const select = (index: number) => doc.querySelectorAll<HTMLSelectElement>(".kc-transfer-map")[index];
  const change = (index: number, value: string) => {
    select(index).value = value;
    select(index).dispatchEvent(new window.Event("change", { bubbles: true }));
  };
  const control = (name: string) => doc.querySelector<HTMLInputElement>(".kc-transfer-" + name)!;
  return { doc, state, result, select, change, control };
}

test("分别指定同步目标默认不上传，勾选才推荐同名清单或收集箱，每次更改需重新确认", async context => {
  const { doc, result, select, change, control } = wizard(context);
  const choice = result();
  assert.equal(control("target").value, ":map");
  assert.equal(control("all").checked, false);
  assert.equal(control("confirm").disabled, true);
  assert.equal(select(0).value, ":local");
  assert.equal(doc.querySelector('option[value="p2"]'), null);
  control("all").click();
  assert.equal(select(0).value, "inbox");
  assert.equal(select(1).value, "p1");
  assert.equal(select(2).value, "");
  assert.match(control("preview").textContent!, /新建 1 份，合并 2 份/);
  control("confirm").click();
  assert.equal(control("submit").disabled, false);
  change(1, ":local");
  assert.equal(control("confirm").checked, false);
  assert.equal(control("submit").disabled, true);
  assert.equal(control("all").indeterminate, true);
  control("confirm").click();
  control("submit").click();
  assert.deepEqual(await choice, { sources: [LOCAL_INBOX, "local:b"], target: null,
    targets: { [LOCAL_INBOX]: "inbox", "local:b": null } });
});

test("重名不自动选择，暂停项不可选，英文模式允许改选或跳过", async context => {
  const { doc, state, result, select, change, control } = wizard(context, "en");
  state.projects.push({ id: "p3", name: "BOOKS" });
  state.didaProjectIds = ["p1", "p3"];
  const choice = result();
  control("all").click();
  assert.equal(doc.querySelector('option[value="inbox"]'), null);
  assert.equal(select(1).value, "");
  assert.ok(select(1).selectedOptions[0].disabled);
  assert.equal(control("confirm").disabled, true);
  assert.match(doc.querySelector('[role="alert"]')!.textContent!, /matches another list/);
  change(1, "p3");
  assert.equal(control("confirm").disabled, false);
  control("skip").click();
  assert.equal(await choice, "skip");
});
