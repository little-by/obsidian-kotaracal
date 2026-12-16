import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { CalendarView } from "../src/calendar";
import { setLanguage } from "../src/i18n";
import type { Task } from "../src/model";
import { projectForm } from "../src/project-form";

test("English calendar, date labels and quick edits preserve the task’s own data", async t => {
  setLanguage("en");
  const { window } = new JSDOM("<body></body>");
  const doc = window.document;
  const saved: Task[] = [];
  const view = new CalendarView(doc.body, {
    create() {}, open() {}, edit() {}, sync() {}, settings() {}, issues() {}, toggle() {}, move() {},
    remove() {}, description() {}, quickEdit(_before, next) { saved.push(next); },
  });
  t.after(() => { view.destroy(); window.close(); setLanguage("zh"); });
  const task: Task = {
    id: "one", title: "项目 review", content: "", projectId: "work", isAllDay: true,
    startDate: "2024-02-29", dueDate: "", timeZone: "Asia/Shanghai", status: 0,
    priority: 3, repeatFlag: "", tags: ["工作", "design"],
  };
  view.render({
    tasks: [task], projects: [{ id: "work", name: "Work" }, { id: "other", name: "Other" }],
    pending: 2, issues: 1, error: "", connected: true, syncing: false, lastSync: "", linkedIds: [task.id],
  });
  function find(label: string) {
    const el = doc.querySelector<HTMLElement>('[aria-label="' + label + '"]');
    assert.ok(el, label);
    return el;
  }
  const jump = find("Go to date") as HTMLInputElement;
  jump.value = task.startDate;
  jump.dispatchEvent(new window.Event("change"));
  assert.equal(doc.querySelector(".dc-jump")?.textContent, "February 2024");
  assert.equal(doc.querySelector(".dc-weekday")?.textContent, "Mon");
  assert.equal(find("Review sync issues").textContent, "Review (1)");
  find("View task 项目 review").click();
  assert.match(find("Change date").textContent!, /^Thu, Feb 29/);
  assert.equal(find("Change priority").textContent, "Medium priority");
  assert.equal(find("Configure note sync").textContent, "Note sync");
  find("Change date").click();
  assert.equal((find("Start date") as HTMLInputElement).value, "2024-02-29");
  assert.ok(find("Next Monday"));
  find("Change tags").click();
  assert.equal((find("Tags, separated by commas") as HTMLInputElement).value, "工作, design");
  find("Change list").click();
  find("Move to Other").click();
  await Promise.resolve();
  assert.deepEqual(saved, [{ ...task, projectId: "other" }]);
  find("Close details").click();
  find("View 2024-02-29").click();
  assert.equal(doc.querySelector(".dc-jump")?.textContent, "Feb 29, 2024");
});

test("List forms use the current language, including palette names and save warnings", t => {
  const { window } = new JSDOM("<body></body>");
  t.after(() => { window.close(); setLanguage("zh"); });
  for (const language of ["en", "zh"] as const) {
    setLanguage(language);
    const form = projectForm(window.document.body, undefined, "inbox", async () => {}, () => {});
    const en = language === "en";
    assert.equal(form.querySelector("legend")?.textContent, en ? "List color" : "清单颜色");
    assert.equal(form.querySelector("button")?.title, en ? "Ocean blue" : "海蓝");
    assert.match(form.querySelector("p")!.textContent!, en ? /Dida365 immediately/ : /立即写入滴答清单/);
  }
});
