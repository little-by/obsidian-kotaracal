import assert from "node:assert/strict";
import test from "node:test";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import type { UploadReview } from "../src/dialogs";
import type { App } from "obsidian";
import { reviewUploads, nativeApproved } from "../src/upload-review";
import { draft } from "../src/merge";
import { newNote } from "../src/notes-format";
import { emptyState } from "../src/sync";

test("Review checks existing body sources during ID changes and leaves property-only notes alone", async () => {
  const state = emptyState();
  state.newNoteMode = "property";
  const original = { ...draft("inbox", ""), id: "old", title: "Test" };
  const path = "Notes/Example.md";
  const file = { path, extension: "md" };
  let contents = newNote(original, "property") + "private";
  const app = { vault: {
    getMarkdownFiles: () => [file], getFileByPath: () => file,
    cachedRead: async () => contents, read: async () => contents,
  }, metadataCache: { getFileCache: () => ({}) } } as unknown as App;
  state.entries = [{ path, written: original, task: { ...original, id: "remote" } }];
  const noPrompt = await reviewUploads(app, state, async () => assert.fail("Unexpected consent dialog"));
  assert.equal(noPrompt.permissions.body, undefined);
  contents = newNote(original, "body") + "private";
  const updated = await reviewUploads(app, state, async review => !!review.body);
  assert.equal(updated.permissions.body, true);
  state.notePrefix = "work-";
  state.notePrefixHistory = ["old_"];
  contents = newNote(original, "body", { notePrefix: "old_" }) + "private";
  const historical = await reviewUploads(app, state, async review => review.notes?.count === 1);
  assert.equal(historical.permissions.body, true);
  assert.equal(state.uploads, undefined);
});

test("The count covers linked Dida body notes only and distinguishes drafts from future defaults", async () => {
  const state = { ...emptyState(), interval: 0 };
  const task = { ...draft("inbox", ""), title: "Example" };
  const file = { path: "sample.md", extension: "md" };
  const app = { vault: {
    getMarkdownFiles: () => [file], getFileByPath: (path: string) => path === file.path ? file : null,
    cachedRead: async () => newNote(task, "body"), read: async () => newNote(task, "body"),
  }, metadataCache: { getFileCache: () => ({}) } } as unknown as App;
  await reviewUploads(app, state, async r => {
    assert.deepEqual(r.notes, { count: 0, pending: 0, future: true });
    assert.equal(r.when, "manual");
    return true;
  }, true, "settings");
  state.newNoteMode = "property";
  state.entries = [{ task, path: file.path }, { task: { ...task, projectId: "dav:demo" }, path: file.path },
    { task: { ...task, projectId: "local:inbox" }, path: file.path },
    { task: { ...task, id: "removed", content: "kept locally" }, noteRemoved: true }];
  await reviewUploads(app, state, async r => {
    assert.deepEqual(r.notes, { count: 1, pending: 1, future: false });
    assert.equal(r.when, "sync");
    assert.doesNotMatch(JSON.stringify(r), /kept locally|sample.md/);
    return true;
  });
  await reviewUploads(app, state, async () => assert.fail("DAV has separate per-list consent"), false);
});

test("Checkbox approval is specific to the folder, excluded notes directory and destination", async () => {
  const state = { ...emptyState(), newNoteMode: "property" as const, nativeEnabled: true, nativePath: "Work" };
  const app = { vault: { getMarkdownFiles: () => [] } } as unknown as App;
  const { permissions } = await reviewUploads(app, state, async review => !!review.native);
  state.uploads = permissions;
  assert.equal(nativeApproved(state), true);
  assert.equal(nativeApproved({ ...state, nativePath: "Personal" }), false);
  assert.equal(nativeApproved({ ...state, folder: "Work/Excluded" }), false);
  assert.equal(nativeApproved({ ...state, nativeProject: "shared" }), false);
  await assert.rejects(reviewUploads(app, { ...state, nativeProject: "missing" },
    async () => assert.fail("Destination must exist before approval")), /目标清单/);
  await assert.rejects(reviewUploads(app, { ...state, projects: [{ id: "local:inbox", name: "Local" }], nativeProject: "local:inbox" },
    async () => assert.fail("Local lists are never checkbox upload targets")), /目标清单/);
});

test("Switching providers defers checkbox approval for the inactive destination and keeps its scope", async () => {
  const state = emptyState();
  state.nativeEnabled = true;
  state.nativePath = "Work";
  state.newNoteMode = "property";
  state.uploads = { native: "older scope" };
  const app = { vault: { getMarkdownFiles: () => [] } } as unknown as App;
  for (const mode of ["local", "caldav", "webdav"] as const) {
    state.syncMethod = mode;
    const result = await reviewUploads(app, state, async () => assert.fail("Inactive list"), false);
    assert.deepEqual(result.permissions, state.uploads);
    assert.equal(result.index, undefined);
  }
  state.syncMethod = "dida";
  const result = await reviewUploads(app, state, async review => !!review.native);
  assert.ok(nativeApproved({ ...state, uploads: result.permissions }));
});

const source = buildSync({
  stdin: {
    contents: 'export { confirmUploads } from "./src/dialogs"; export { setLanguage } from "./src/i18n";',
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, external: ["obsidian"], format: "cjs", platform: "browser",
}).outputFiles[0].text;

function host(language: "zh" | "en") {
  const { window } = new JSDOM("<body/>");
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
    createDiv(this: HTMLElement, opts?: DomElementInfo | string) { return this.createEl("div", typeof opts === "string" ? { cls: opts } : opts); },
    createSpan(this: HTMLElement, opts?: DomElementInfo | string) { return this.createEl("span", typeof opts === "string" ? { cls: opts } : opts); },
    empty(this: HTMLElement) { this.replaceChildren(); },
    addClass(this: HTMLElement, cls: string) { this.classList.add(cls); },
  });
  let current: Modal;
  class Modal {
    contentEl = doc.createElement("main");
    setTitle(title: string) { doc.title = title; }
    open() { current = this; doc.body.append(this.contentEl); this.onOpen(); }
    close() { this.onClose(); this.contentEl.remove(); }
    onOpen() {}
    onClose() {}
  }
  const mod = { exports: {} };
  new Function("module", "require", source)(mod, (module: string) => {
    assert.equal(module, "obsidian");
    return { Modal };
  });
  const api = mod.exports as {
    setLanguage(language: string): void;
    confirmUploads(app: object, review: UploadReview): Promise<boolean>;
  };
  api.setLanguage(language);
  return {
    doc, window, open: (review: UploadReview) => api.confirmUploads({}, review),
    dismiss: () => current.close(),
    check: (scope: string) => doc.querySelector<HTMLInputElement>(`[data-upload="${scope}"]`)!,
    confirm: () => doc.querySelector<HTMLButtonElement>("button.mod-cta")!,
  };
}

test("Each requested upload scope requires explicit consent to the displayed selection", async t => {
  const ui = host("en");
  t.after(() => ui.window.close());
  const native = { path: "Work/<em>private</em>", list: "Project <em>A</em>", summary: "4 tasks, 3 new" };
  const result = ui.open({ body: true, native });
  assert.equal(ui.doc.title, "Review sync scope");
  assert.match(ui.doc.body.textContent!, /Dida365/);
  assert.deepEqual([...ui.doc.querySelectorAll("dd")].map(item => item.textContent), [native.path, native.list]);
  assert.equal(ui.doc.querySelector("em"), null);
  assert.equal(ui.doc.querySelector(".dida-upload-count")?.textContent, native.summary);
  assert.match(ui.doc.body.textContent!, /full body/);
  assert.match(ui.doc.body.textContent!, /backups/);
  assert.equal(ui.confirm().disabled, true);
  ui.check("body").click();
  assert.equal(ui.confirm().disabled, true);
  ui.check("native").click();
  assert.equal(ui.confirm().disabled, false);
  ui.check("body").click();
  assert.equal(ui.confirm().disabled, true);
  ui.check("body").click();
  ui.confirm().click();
  assert.equal(await result, true);
  assert.equal(ui.doc.querySelector("main"), null);
});

test("Closing the dialog or cancelling never grants consent, even with all boxes checked", async t => {
  const ui = host("zh");
  t.after(() => ui.window.close());
  const first = ui.open({ body: true });
  assert.equal(ui.check("native"), null);
  assert.match(ui.doc.body.textContent!, /共享清单/);
  ui.check("body").click();
  ui.dismiss();
  assert.equal(await first, false);
  const again = ui.open({ body: true });
  assert.equal(ui.check("body").checked, false);
  ui.check("body").click();
  ui.doc.querySelector<HTMLButtonElement>("button:not(.mod-cta)")!.click();
  assert.equal(await again, false);
  const onlyCheckboxes = ui.open({ native: { path: "文稿", list: "收集箱", summary: "预计新增 0 条任务" } });
  assert.equal(ui.check("body"), null);
  assert.match(ui.doc.body.textContent!, /今后新增/);
  ui.check("native").click();
  ui.confirm().click();
  assert.equal(await onlyCheckboxes, true);
});

test("Local tutorial opens above consent and switching examples cannot grant permission", async t => {
  for (const language of ["zh", "en"] as const) {
    const ui = host(language);
    t.after(() => ui.window.close());
    const zh = language === "zh";
    const button = (title: string) => {
      const match = [...ui.doc.querySelectorAll("button")].find(b => b.textContent === title);
      assert.ok(match, title);
      match.click();
    };
    const result = ui.open({ body: true, notes: { count: 0, pending: 0, future: true }, when: "manual" });
    const check = ui.check("body");
    assert.match(ui.doc.querySelector(".kc-review-summary")!.textContent!, zh ? /目前没有/ : /No linked notes/);
    assert.match(ui.doc.body.textContent!, zh ? /原设置/ : /current settings/);
    button(zh ? "使用教程" : "User guide");
    const tutorial = ui.doc.querySelector(".kc-guide")!;
    assert.ok(tutorial && ui.confirm().disabled);
    assert.equal(tutorial.querySelectorAll("a,form,input").length, 0);
    const rights = tutorial.querySelector<HTMLDetailsElement>(".kc-guide-rights")!;
    assert.ok(rights && !rights.open);
    rights.querySelector("summary")!.click();
    assert.ok(rights.open && ui.confirm().disabled && !check.checked);
    assert.match(rights.textContent!, zh ? /权利反馈.*Issues.*请勿公开.*下架/ : /rights reports.*Issues.*private.*withdraw/);
    rights.querySelector("summary")!.click();
    if (!zh) assert.doesNotMatch(tutorial.textContent!, /\p{Script=Han}/u);
    const output = tutorial.querySelector(".kc-guide-output")!;
    const first = output.textContent;
    button(zh ? "属性模式" : "Property");
    assert.notEqual(output.textContent, first);
    assert.match(output.textContent!, /k-content/);
    button(zh ? "连接清单" : "Connections");
    assert.match(tutorial.textContent!, /VTODO/);
    button(zh ? "暂停与恢复" : "Controls");
    assert.match(tutorial.textContent!, /backups/);
    button(zh ? "关闭教程" : "Close guide");
    assert.equal(ui.doc.querySelector(".kc-guide"), null);
    assert.ok(!check.checked && ui.confirm().disabled);
    check.click();
    button(zh ? "使用教程" : "User guide");
    button(zh ? "关闭教程" : "Close guide");
    assert.ok(check.checked && !ui.confirm().disabled);
    button(zh ? "取消" : "Cancel");
    assert.equal(await result, false);
  }
});
