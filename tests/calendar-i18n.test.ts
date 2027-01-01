import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { CalendarView } from "../src/calendar";
import { setLanguage } from "../src/i18n";
import type { Task } from "../src/model";
import { projectForm, type ListLocation, type NewListPreference } from "../src/project-form";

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
    defaultProject: "work", listStatus: { work: "Dida365 · Manual only" },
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
  assert.equal(doc.querySelector(".dc-destination-label")?.textContent, "New in");
  assert.equal(doc.querySelector<HTMLElement>(".dc-destination")?.title, "New tasks go to “Work” · Dida365 · Manual only");
  const lists = find("Filter by list");
  assert.equal(lists.textContent, "All lists");
  lists.click();
  assert.match(doc.querySelector(".dc-filter-help")!.textContent!, /sync settings stay unchanged/);
  assert.equal(doc.querySelector(".dc-filter-status")?.textContent, "Dida365 · Manual only");
  assert.equal(doc.querySelector(".dc-filter-default")?.textContent, "Default");
  assert.equal(doc.querySelector<HTMLElement>(".dc-filter-open")?.title, "1 open task");
  assert.ok(find("Manage lists and sync"));
  find("Show only Work · Dida365").click();
  assert.equal(lists.textContent, "Work · Dida365");
  assert.equal(lists.getAttribute("aria-expanded"), "false");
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

test("New lists respect explicit preferences independently of the default task list", async t => {
  const { window } = new JSDOM("<body></body>");
  t.after(() => { window.close(); setLanguage("zh"); });
  setLanguage("en");
  const saves: boolean[] = [];
  function open(defaultId: string, pref?: NewListPreference, location: ListLocation = "choose") {
    const form = projectForm(window.document.body, undefined, defaultId,
      async draft => { saves.push(draft.local); }, () => {}, false, location, pref);
    form.querySelector<HTMLInputElement>("[name=project-name]")!.value = "Work";
    const select = form.querySelector<HTMLSelectElement>("[name=project-location]");
    const save = () => form.querySelector<HTMLButtonElement>("[type=submit]")!.click();
    return { form, select, save };
  }
  const local = open("inbox", "local");
  assert.equal(local.select?.value, "local");
  local.save();
  const follow = open("local:inbox", "follow");
  assert.equal(follow.select?.value, "dida");
  follow.save();
  const ask = open("inbox", "ask");
  assert.equal(ask.select!.value, "");
  assert.ok(!ask.form.checkValidity());
  ask.save();
  ask.form.dispatchEvent(new window.Event("submit", { cancelable: true }));
  assert.match(ask.form.querySelector('[role="alert"]')!.textContent!, /Choose where/);
  assert.deepEqual(saves, [true, false]);
  ask.select!.value = "local";
  ask.select!.dispatchEvent(new window.Event("change"));
  assert.equal(ask.form.querySelector('[role="alert"]')!.textContent, "");
  assert.match(ask.form.querySelector("p")!.textContent!, /stay on this device/);
  ask.save();
  const forced = open("inbox", "follow", "local");
  assert.equal(forced.select, null);
  forced.save();
  open("local:inbox", "ask", "dida").save();
  assert.equal(open("local:inbox").select!.value, "local");
  assert.equal(open("inbox").select!.value, "dida");
  assert.deepEqual(saves, [true, false, true, true, false]);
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
    assert.match(form.querySelector("p")!.textContent!, en ? /Dida365 and enables sync/ : /立即在滴答创建清单并开启同步/);
  }
});
