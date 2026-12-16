import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { locale, setLanguage, t } from "../src/i18n";

test("Language selection honors Obsidian locales, explicit overrides and fallback", context => {
  context.after(() => setLanguage("zh"));
  for (const host of ["zh", "zh-CN", "zh-TW", "zh_Hant", "ZH-hk"]) {
    setLanguage("auto", host);
    assert.equal(locale(), "zh-CN");
    assert.equal(t("今天", "Today"), "今天");
  }
  for (const host of ["en", "en-GB", "ja", "de", ""]) {
    setLanguage("auto", host);
    assert.equal(locale(), "en-US");
    assert.equal(t("今天", "Today"), "Today");
  }
  setLanguage("zh", "en");
  assert.equal(locale(), "zh-CN");
  setLanguage("en", "zh");
  assert.equal(locale(), "en-US");
});

// Exercise the same preview entry point even when npm test runs before a build.
const script = buildSync({ entryPoints: ["preview/preview.ts"], write: false, bundle: true,
  platform: "browser", target: "es2020" }).outputFiles[0].text;
for (const lang of ["zh", "en"]) {
  test("Offline demo renders localized forms, hints and sample data in " + lang, context => {
    const { window } = new JSDOM(readFileSync("preview/preview.html", "utf8"), {
      url: "https://example.invalid/preview.html#" + lang, runScripts: "outside-only",
    });
    context.after(() => window.close());
    window.eval(script);
    const doc = window.document;
    const english = lang === "en";
    assert.equal(doc.documentElement.lang, english ? "en-US" : "zh-CN");
    assert.equal(doc.querySelector(".language")?.textContent, english ? "简体中文" : "English");
    assert.equal(doc.querySelector(".dc-weekday")?.textContent, english ? "Mon" : "周一");
    assert.equal(doc.querySelector("#editor [name=all]")?.parentElement?.textContent, english ? "All day" : "全天");
    assert.equal(doc.querySelector("#editor [name=title]")?.getAttribute("placeholder"), english ? "Task title" : "任务标题");
    assert.ok(doc.querySelector("#calendar")?.textContent?.includes(english ? "Plan the month" : "月度计划"));
    assert.equal(doc.querySelector("#editor [name=project] option")?.textContent, english ? "Inbox" : "收集箱");
    if (english) {
      doc.querySelector(".language")?.remove();
      assert.doesNotMatch(doc.body.textContent ?? "", /\p{Script=Han}/u);
      for (const element of doc.querySelectorAll("[title], [aria-label], [placeholder]")) {
        for (const name of ["title", "aria-label", "placeholder"]) {
          assert.doesNotMatch(element.getAttribute(name) ?? "", /\p{Script=Han}/u);
        }
      }
    }
  });
}
