import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { TFile } from "obsidian";
import { JSDOM } from "jsdom";
import { applyTheme, isBackgroundFile, resolveBackground, themeNames } from "../src/themes";

const path = "附件/日历 背景 (1).svg";
const file = { path } as TFile;
const resource = "app://local/F:/Vault/" + encodeURIComponent(path) + "?v=1";
const vault = {
  getFileByPath(value: string) { return value === path ? file : null; },
  getResourcePath(value: TFile) { assert.equal(value, file); return resource; },
};

test("主题单独作用于当前窗格，未知或默认主题恢复宿主颜色", t => {
  const { window } = new JSDOM("<body><main></main><aside></aside></body>");
  t.after(() => window.close());
  const main = window.document.querySelector("main")!;
  const other = window.document.querySelector("aside")!;
  for (const theme of Object.keys(themeNames)) {
    applyTheme(main, { theme });
    assert.equal(main.dataset.dcTheme, theme === "default" ? undefined : theme);
    assert.equal(other.dataset.dcTheme, undefined);
  }
  for (const theme of ["default", "unknown", "constructor", "__proto__"]) {
    applyTheme(main, { theme: "iris" });
    applyTheme(main, { theme });
    assert.equal(main.dataset.dcTheme, undefined);
  }
});

test("银灰主题在深色宿主内保持浅色，图片替换底纹并可随时切回默认", t => {
  const css = readFileSync(new URL("../src/themes.css", import.meta.url), "utf8");
  const { window } = new JSDOM('<style>' + css + '</style><body class="theme-dark dark"><main class="dida-cal"><div class="dc-board"></div></main></body>');
  t.after(() => window.close());
  const pane = window.document.querySelector("main")!;
  const board = pane.querySelector(".dc-board")!;
  assert.equal(themeNames.silver, "银灰");
  assert.equal(Object.keys(themeNames)[0], "default");
  applyTheme(pane, { theme: "silver" });
  const style = window.getComputedStyle(pane);
  assert.equal(style.getPropertyValue("color-scheme"), "light");
  assert.match(style.getPropertyValue("--dc-paper"), /linear-gradient/);
  const gridSize = window.getComputedStyle(board).backgroundSize;
  assert.ok(gridSize && gridSize !== "cover");
  applyTheme(pane, { theme: "silver", backgroundUrl: resource, backgroundOpacity: 45 });
  assert.equal(window.getComputedStyle(board).backgroundSize, "cover");
  assert.equal(pane.style.getPropertyValue("--dc-visibility"), "45%");
  applyTheme(pane, { theme: "silver", backgroundUrl: resource, backgroundOpacity: 0 });
  assert.equal(window.getComputedStyle(board).backgroundSize, gridSize);
  applyTheme(pane, { theme: "default" });
  assert.equal(pane.dataset.dcTheme, undefined);
  assert.notEqual(window.getComputedStyle(pane).getPropertyValue("color-scheme"), "light");
});

test("本库图片和矢量图按实际文件解析，不能把任意地址作为附件读取", () => {
  for (const suffix of ["png", "JPG", "jpeg", "WebP", "gif", "avif", "SVG"]) {
    assert.ok(isBackgroundFile("附件/背景 1." + suffix));
  }
  assert.equal(resolveBackground(vault, ""), "");
  assert.equal(resolveBackground(vault, path.replace("/", "\\")), resource);
  assert.throws(() => resolveBackground(vault, "附件/不存在.svg"), /找不到/);
  for (const bad of ["../wall.svg", "附件/../wall.svg", "/wall.png", "wall.svg.md", "wall.md", "x\u007f.svg",
    "http://site/wall.jpg", "//site/wall.png", "data:text/html,foo.svg", ".obsidian/test.png", "C:\\foo.jpg"]) {
    assert.equal(isBackgroundFile(bad), false);
    assert.throws(() => resolveBackground(vault, bad), /库内/);
  }
  assert.throws(() => resolveBackground({ ...vault, getResourcePath: () => "https://example.org/a.png" }, path), /无法读取/);
  const mobile = "capacitor://localhost/_capacitor_file_/vault/image.png";
  assert.equal(resolveBackground({ ...vault, getResourcePath: () => mobile }, path), mobile);
});

test("背景可见度有默认值和边界，切换图片或关闭后清空旧样式", t => {
  const { window } = new JSDOM("<main></main>");
  t.after(() => window.close());
  const main = window.document.querySelector("main")!;
  applyTheme(main, { backgroundUrl: resource });
  assert.equal(main.dataset.dcWallpaper, "true");
  assert.equal(main.style.getPropertyValue("--dc-wallpaper"), 'url("' + resource + '")');
  assert.equal(main.style.getPropertyValue("--dc-visibility"), "30%");
  applyTheme(main, { theme: "lagoon", backgroundUrl: "blob:null/local-image", backgroundOpacity: 126 });
  assert.equal(main.style.getPropertyValue("--dc-wallpaper"), 'url("blob:null/local-image")');
  assert.equal(main.style.getPropertyValue("--dc-visibility"), "100%");
  for (const backgroundOpacity of [0, -20]) {
    applyTheme(main, { theme: "sand", backgroundUrl: resource, backgroundOpacity });
    assert.equal(main.dataset.dcWallpaper, undefined);
    assert.equal(main.style.getPropertyValue("--dc-wallpaper"), "");
    assert.equal(main.style.getPropertyValue("--dc-visibility"), "");
    assert.equal(main.dataset.dcTheme, "sand");
  }
  applyTheme(main, { backgroundUrl: resource, backgroundOpacity: 60 });
  applyTheme(main);
  assert.equal(main.dataset.dcWallpaper, undefined);
  assert.equal(main.style.getPropertyValue("--dc-wallpaper"), "");
});

test("拒绝非本地 URI 和夹带 CSS 的背景参数，保留所选主题", t => {
  const { window } = new JSDOM("<main></main>");
  t.after(() => window.close());
  const main = window.document.querySelector("main")!;
  for (const backgroundUrl of ["https://example.org/a.svg", "javascript:alert(1)", "data:image/svg+xml,<svg/>",
    "file:///tmp/image.jpg", "app://local/a.jpg\"); color: red; /*", "app://local/a.jpg\ninvalid", "app://local/a\u007f.jpg"]) {
    applyTheme(main, { theme: "midnight", backgroundUrl });
    assert.equal(main.dataset.dcTheme, "midnight");
    assert.equal(main.dataset.dcWallpaper, undefined);
    assert.equal(main.style.getPropertyValue("--dc-wallpaper"), "");
    assert.equal(main.style.color, "");
  }
});
