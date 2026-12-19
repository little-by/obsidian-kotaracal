import assert from "node:assert/strict";
import test from "node:test";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import type { Plugin } from "obsidian";

const code = buildSync({
  stdin: { contents: 'export * from "./mobile-canvas"; export {setLanguage} from "./i18n";', resolveDir: "src" },
  bundle: true, format: "cjs", external: ["obsidian"], write: false,
}).outputFiles[0].text;

function setup(mobile: boolean) {
  const { window } = new JSDOM('<main><div class="canvas-controls"></div></main>');
  const mod = { exports: {} };
  new Function("module", "require", code)(mod, () => ({
    Platform: { isMobile: mobile },
    setIcon(el: HTMLElement, icon: string) { el.dataset.icon = icon; },
  }));
  const api = mod.exports as typeof import("../src/mobile-canvas") & typeof import("../src/i18n");
  const root = window.document.querySelector("main")!;
  const leaves = [{ isDeferred: false, view: { containerEl: root } }];
  const handlers = new Map<string, () => void>();
  let unload = () => {};
  const plugin = {
    app: { workspace: {
      getLeavesOfType: (type: string) => type === "canvas" ? leaves : [],
      on(name: string, fn: () => void) { handlers.set(name, fn); },
    } },
    registerEvent() {},
    register(fn: () => void) { unload = fn; },
  } as unknown as Plugin;
  let opens = 0;
  api.registerMobileCanvasShortcut(plugin, "kotaracal-calendar", () => { opens++; });
  return { window, root, leaves, handlers, api, unload, opens: () => opens };
}

test("Desktop keeps only the existing ribbon and commands", t => {
  const host = setup(false);
  t.after(() => host.window.close());
  assert.equal(host.root.querySelector("button"), null);
  assert.equal(host.handlers.size, 0);
});

test("Mobile Canvas can open the calendar without passing touches to the board", async t => {
  const host = setup(true);
  t.after(() => host.window.close());
  const { root, window, leaves, handlers } = host;
  const selector = ".canvas-controls > .kc-canvas-calendar > button";
  const button = root.querySelector<HTMLButtonElement>(selector)!;
  assert.equal(button.getAttribute("aria-label"), "打开 KotaraCal 日历");
  assert.equal(button.dataset.icon, "kotaracal-calendar");
  let boardEvents = 0;
  for (const type of ["pointerdown", "touchstart", "mousedown", "click"]) {
    root.addEventListener(type, () => { boardEvents++; });
    button.dispatchEvent(new window.Event(type, { bubbles: true }));
  }
  assert.equal(host.opens(), 1);
  assert.equal(boardEvents, 0);

  // A late-loading second leaf, an embedded preview and a rebuilt toolbar.
  const second = window.document.createElement("article");
  second.innerHTML = '<div class="canvas-node"><div class="canvas-controls"></div></div>';
  leaves.push({ isDeferred: true, view: { containerEl: second } });
  handlers.get("layout-change")!();
  leaves[1].isDeferred = false;
  host.api.setLanguage("en");
  handlers.get("active-leaf-change")!();
  handlers.get("file-open")!();
  assert.equal(root.querySelectorAll(selector).length, 1);
  assert.equal(second.querySelector(selector), null);
  second.insertAdjacentHTML("beforeend", '<section class="canvas-controls"></section>');
  root.innerHTML = '<div class="canvas-wrapper"><div class="canvas-controls"></div></div>';
  await Promise.resolve();
  assert.equal(second.querySelector(selector)?.getAttribute("aria-label"), "Open KotaraCal calendar");
  assert.equal(root.querySelector(selector), button);
  leaves.shift();
  handlers.get("layout-change")!();
  assert.equal(root.querySelector(selector), null);
  button.click();
  assert.equal(host.opens(), 1);
  host.unload();
  await Promise.resolve();
  assert.equal(second.querySelector(selector), null);
});
