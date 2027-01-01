import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { addDays, addMonths, draggedStart, localDay, monthDays, spansByDay, taskSpan, todayAgenda, weekDays } from "../src/calendar-dates";
import { CalendarView, type CalendarActions, type CalendarData } from "../src/calendar";
import { outline } from "../src/calendar-tree";
import type { Task } from "../src/model";

function task(patch: Partial<Task> = {}): Task {
  return {
    id: "a", title: "设计评审", content: "", projectId: "work", isAllDay: true, startDate: "2024-02-28",
    dueDate: "2024-03-01", timeZone: "Asia/Shanghai", status: 0, priority: 3, repeatFlag: "", tags: ["会议"],
    ...patch,
  };
}

test("month grid starts Monday, includes leap day and covers six-week months", () => {
  const leap = monthDays("2024-02-10", true);
  assert.equal(leap[0], "2024-01-29");
  assert.equal(leap.at(-1), "2024-03-03");
  assert.equal(monthDays("2024-02-10", false).length, 29);
  assert.equal(monthDays("2024-09-01", true).length, 42);
  assert.equal(addMonths("2024-01-31", 1), "2024-02-29");
  assert.equal(addMonths("2024-01-31", -1), "2023-12-31");
  assert.equal(weekDays("2025-01-05")[0], "2024-12-30");
  assert.equal(addDays("2024-03-10", 1), "2024-03-11");
  assert.equal(draggedStart("2024-03-09", "2024-03-10", "2024-03-12"), "2024-03-11");
});

test("exclusive all-day and midnight ends, timed spans, due only, no date and sort order", () => {
  const midnight = task({ isAllDay: false, startDate: "2024-02-28T20:00", dueDate: "2024-03-01T00:00" });
  assert.equal(taskSpan(midnight).last, "2024-02-29");
  assert.equal(taskSpan({ ...midnight, dueDate: "2024-03-01T00:01" }).last, "2024-03-01");
  const items = [
    task({ id: "done", status: 2 }), task({ id: "lo", priority: 1 }), task(),
    task({ id: "due", startDate: "" }), task({ id: "none", startDate: "", dueDate: "" }),
  ];
  const groups = spansByDay(items.map(taskSpan), ["", "2024-02-29", "2024-03-01"]);
  assert.deepEqual(groups.get("2024-02-29")?.map(s => s.task.id), ["a", "lo", "done"]);
  assert.deepEqual(groups.get("2024-03-01")?.map(s => s.task.id), ["due"]);
  assert.deepEqual(groups.get("")?.map(s => s.task.id), ["none"]);
});

test("today separates overdue tasks from active ranges, all-day tasks and completed items", () => {
  const items = [
    task(), task({ id: "done", status: 2 }), task({ id: "later", dueDate: "2024-03-03" }),
    task({ id: "today", startDate: "2024-03-01", dueDate: "" }),
    task({ id: "late", isAllDay: false, startDate: "2024-03-01T08:00", dueDate: "" }),
    task({ id: "ongoing", isAllDay: false, startDate: "2024-03-01T08:00", dueDate: "2024-03-01T11:30" }),
    task({ id: "future", startDate: "2024-03-02", dueDate: "" }), task({ id: "none", startDate: "", dueDate: "" }),
  ];
  const agenda = todayAgenda(items.map(taskSpan), new Date(2024, 2, 1, 9, 15));
  assert.deepEqual(agenda.overdue.map(span => span.task.id), ["a", "late"]);
  assert.deepEqual(agenda.current.map(span => span.task.id), ["later", "today", "ongoing"]);
});

test("工具栏开关支持点按、横滑和取消手势，滑动后不会重复触发点击", t => {
  const { window, doc, view, get } = setup([task({ status: 2 })]);
  t.after(() => { view.destroy(); window.close(); });
  const done = get("显示已完成") as HTMLInputElement;
  const stream = get("连续滚动");
  const swipe = (control: HTMLElement, to: number, cancel = false) => {
    const fire = (type: string, x: number) => control.dispatchEvent(new window.MouseEvent(type,
      { clientX: x, bubbles: true, cancelable: true, detail: 1 }));
    fire("pointerdown", 20);
    fire("pointermove", to);
    fire(cancel ? "pointercancel" : "pointerup", to);
    if (!cancel) fire("click", to);
  };
  assert.equal(doc.querySelector(".dc-task"), null);
  swipe(done, 40, true);
  assert.equal(done.checked, false);
  swipe(done, 40);
  assert.ok(doc.querySelector(".dc-task"));
  assert.ok(doc.querySelector(".dc-done .dc-track.is-on"));
  assert.equal(done.checked, true);
  swipe(done, 40);
  assert.equal(done.checked, true);
  done.click();
  assert.equal(doc.querySelector(".dc-task"), null);
  assert.equal(doc.querySelector(".dc-done .dc-track.is-on"), null);
  swipe(stream, 40);
  assert.ok(stream.querySelector(".dc-track.is-on"));
  assert.equal(stream.getAttribute("aria-pressed"), "true");
  swipe(stream, 0);
  assert.equal(stream.getAttribute("aria-pressed"), "false");
  assert.equal(done.checked, false);
});

test("月周滚动开关只在底栏，快捷切换、筛选和同步刷新保留开关状态与焦点", t => {
  const { window, doc, view, data, actions, get, input } = setup([task()]);
  t.after(() => { view.destroy(); window.close(); });
  view.render({ ...data, continuous: false });
  const toggle = get("连续滚动");
  const tools = doc.querySelector(".dc-footer .dc-footer-tools")!;
  assert.deepEqual([...tools.querySelectorAll("button")], [toggle, get("立即同步"), get("同步设置")]);
  assert.equal(doc.querySelector(".dc-header .dc-stream-switch"), null);
  assert.equal(toggle.getAttribute("aria-pressed"), "false");
  toggle.focus();
  toggle.click();
  assert.equal(doc.activeElement, toggle);
  assert.equal(toggle.getAttribute("aria-pressed"), "true");
  input("搜索任务或标签", "评审", "input");
  view.render({ ...data, continuous: true, syncing: true });
  assert.equal(doc.activeElement, toggle);
  assert.ok(doc.querySelector(".dc-stream"));
  assert.ok((get("立即同步") as HTMLButtonElement).disabled);
  for (const label of ["日", "日程", "无日期", "今日待办", "清单"]) {
    get(label).click();
    assert.equal(doc.querySelector(".dc-stream-switch"), null);
    assert.ok(tools.contains(get("同步设置")));
  }
  view.goTo("week");
  assert.equal(get("连续滚动"), toggle);
  assert.equal(toggle.getAttribute("aria-pressed"), "true");
  view.render({ ...data, continuous: false });
  assert.equal(doc.querySelectorAll(".dc-footer .dc-stream-switch").length, 1);
  assert.equal(toggle.getAttribute("aria-pressed"), "false");
  assert.equal(doc.querySelector(".dc-stream"), null);
  get("查看待处理项").click();
  get("立即同步").click();
  get("同步设置").click();
  assert.deepEqual(actions, [["issues"], ["sync"], ["settings"]]);
});

test("按浮动状态栏与当前分栏的实际重叠高度留白，不影响其他分栏和预览", t => {
  const { window } = new JSDOM('<body><div class="dida-pane"></div><div class="status-bar"></div></body>');
  t.after(() => window.close());
  const { document: doc } = window;
  const pane = doc.querySelector<HTMLElement>(".dida-pane")!;
  const bar = doc.querySelector<HTMLElement>(".status-bar")!;
  const watchers = new Map<Element, ResizeObserverCallback>();
  window.ResizeObserver = class implements ResizeObserver {
    constructor(private callback: ResizeObserverCallback) {}
    observe(target: Element) { watchers.set(target, this.callback); }
    unobserve(target: Element) { watchers.delete(target); }
    disconnect() {
      for (const [target, callback] of watchers) if (callback === this.callback) this.unobserve(target);
    }
  };
  const actions = {
    create() {}, open() {}, edit() {}, sync() {}, settings() {}, issues() {}, toggle() {}, move() {},
  };
  const view = new CalendarView(pane, actions);
  const preview = new CalendarView(doc.body, actions);
  t.after(() => preview.destroy());
  const update = (target: Element) => watchers.get(target)!([], {} as ResizeObserver);
  const inset = () => pane.style.getPropertyValue("--dc-status-overlap");
  pane.getBoundingClientRect = () => new window.DOMRect(0, 70, 1000, 700);
  bar.getBoundingClientRect = () => new window.DOMRect(600, 742.5, 400, 28);
  update(bar);
  assert.equal(inset(), "28px");
  assert.equal(doc.body.style.getPropertyValue("--dc-status-overlap"), "");
  pane.getBoundingClientRect = () => new window.DOMRect(0, 70, 1000, 680);
  update(pane);
  assert.equal(inset(), "8px");
  pane.getBoundingClientRect = () => new window.DOMRect(0, 70, 600, 700);
  update(pane);
  assert.equal(inset(), "");
  bar.getBoundingClientRect = () => new window.DOMRect(200, 734, 800, 36);
  update(bar);
  assert.equal(inset(), "36px");
  bar.getBoundingClientRect = () => new window.DOMRect();
  update(bar);
  assert.equal(inset(), "");
  bar.getBoundingClientRect = () => new window.DOMRect(200, 742, 800, 28);
  update(bar);
  view.destroy();
  assert.equal(inset(), "");
  assert.equal(watchers.has(pane) || watchers.has(bar), false);
});

function setup(tasks: Task[], quickEdit?: CalendarActions["quickEdit"]) {
  const { window } = new JSDOM("<!doctype html><body></body>");
  const doc = window.document;
  const actions: string[][] = [];
  const invoke = (name: string) => (...args: string[]) => { actions.push([name, ...args]); };
  const handlers: CalendarActions = {
    quickEdit,
    open: invoke("open"), edit: invoke("edit"), toggle: invoke("toggle"), move: invoke("move"),
    create: (day, projectId) => actions.push(["create", day, projectId || ""]),
    sync: invoke("sync"), settings: invoke("settings"), issues: invoke("issues"),
    createChild: invoke("child"), toggleItem: invoke("item"), description: invoke("description"),
    createProject: invoke("createProject"), editProject: invoke("editProject"),
  };
  const view = new CalendarView(doc.body, handlers);
  const data: CalendarData = {
    tasks, projects: [{ id: "work", name: "工作" }, { id: "home", name: "家" }],
    pending: 2, issues: 1, error: "", connected: true, syncing: false, lastSync: "",
  };
  view.render(data);
  function get(label: string) {
    const el = doc.querySelector<HTMLElement>('[aria-label="' + label + '"]');
    assert.ok(el, label);
    return el;
  }
  function input(label: string, value: string, event = "change") {
    const el = get(label) as HTMLInputElement;
    el.value = value;
    el.dispatchEvent(new window.Event(event));
  }
  function showLists(id?: string) {
    get("按清单筛选").click();
    if (id) doc.querySelector<HTMLButtonElement>(`[data-only="${id}"]`)!.click();
    else {
      const all = doc.querySelector<HTMLInputElement>(".dc-filter-all")!;
      if (!all.checked) all.click();
      get("收起清单筛选").click();
    }
  }
  input("跳转到日期", "2024-02-28");
  return { doc, view, data, actions, get, input, showLists, window };
}

test("详情可直接编辑标题和标签，刷新保留草稿，Esc 只收起编辑区", async t => {
  const saved: Task[] = [];
  const { doc, view, data, get, input, window } = setup([task()], (_before, after) => { saved.push(after); });
  t.after(() => { view.destroy(); window.close(); });
  get("查看任务 设计评审").click();
  get("修改标题").click();
  input("任务标题", "整理报告");
  view.render({ ...data, syncing: true });
  assert.equal((get("任务标题") as HTMLInputElement).value, "整理报告");
  get("任务标题").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await Promise.resolve();
  assert.equal(saved[0].title, "整理报告");
  get("修改日期").click();
  get("开始日期").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(doc.querySelector(".dc-quick-date"), null);
  assert.equal(doc.querySelector<HTMLElement>(".dc-detail")!.hidden, false);
  get("修改标签").click();
  input("标签，用逗号分隔", "#完成，出行,完成");
  get("应用").click();
  await Promise.resolve();
  assert.deepEqual(saved[1].tags, ["完成", "出行"]);
  assert.equal(saved.length, 2);
});

test("快速编辑只提交一次，拒绝后保留面板，切换字段或取消不会写入", async t => {
  let calls = 0;
  let reject!: (error: Error) => void;
  const { doc, view, get, window } = setup([task()], () => {
    calls++;
    return new Promise<void>((_ok, fail) => { reject = fail; });
  });
  t.after(() => { view.destroy(); window.close(); });
  get("查看任务 设计评审").click();
  get("修改清单").click();
  get("移至 工作").click();
  get("修改优先级").click();
  get("高优先级").click();
  get("高优先级").click();
  reject(new Error("测试写入失败"));
  await Promise.resolve();
  assert.match(doc.querySelector(".dc-save-error")!.textContent!, /测试写入失败/);
  get("修改日期").click();
  get("取消").click();
  assert.equal(calls, 1);
  assert.equal(doc.querySelector(".dc-quick-panel"), null);
});

test("改期后跟随可见的新日期，并保留原选中任务", async t => {
  const { doc, view, get, input, data, window } = setup([task({ dueDate: "" })], (_before, next) => {
    view.render({ ...data, tasks: [next] });
  });
  t.after(() => { view.destroy(); window.close(); });
  get("查看任务 设计评审").click();
  get("修改日期").click();
  input("开始日期", "2024-02-29");
  get("应用").click();
  await Promise.resolve();
  assert.ok(doc.querySelector('[data-day="2024-02-29"] .dc-selected'));
  assert.equal(doc.querySelector<HTMLElement>(".dc-detail")!.hidden, false);
  assert.match(get("修改日期").textContent!, /2月29日/);
});

test("单击详情，双击或 Enter 打开笔记，勾选、编辑和拖动不打开文件", t => {
  const { doc, view, actions, get, showLists, window } = setup([task()]);
  t.after(() => window.close());
  assert.equal(doc.querySelectorAll(".dc-task").length, 2);
  const button = get("查看任务 设计评审");
  button.click();
  assert.deepEqual(actions, []);
  assert.equal(doc.querySelector<HTMLElement>(".dc-detail")!.hidden, false);
  assert.equal(button, get("查看任务 设计评审"));
  button.click();
  button.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
  assert.deepEqual(actions, [["open", "a"]]);
  assert.equal(doc.querySelector<HTMLElement>(".dc-detail")!.hidden, true);
  get("编辑 设计评审").click();
  get("编辑 设计评审").dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
  get("完成 设计评审").click();
  get("完成 设计评审").dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
  doc.querySelector<HTMLElement>(".dc-task")!.click();
  button.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  const source = doc.querySelector('[data-day="2024-02-29"] .dc-task')!;
  source.dispatchEvent(new window.Event("dragstart"));
  source.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
  doc.querySelector('[data-day="2024-03-02"]')!.dispatchEvent(new window.Event("drop"));
  showLists("home");
  assert.equal(doc.querySelectorAll(".dc-task").length, 0);
  doc.querySelector<HTMLElement>('[data-day="2024-02-26"]')!
    .dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true, detail: 2 }));
  assert.deepEqual(actions, [["open", "a"], ["edit", "a"], ["toggle", "a"], ["open", "a"], ["move", "a", "2024-03-01"],
    ["create", "2024-02-26", "home"]]);
  view.destroy();
  assert.equal(doc.body.childElementCount, 0);
});

test("月历和周历双击空白处才创建，关闭浮层、日期按钮及加号的双击不会误建", t => {
  const { doc, actions, window, get, showLists } = setup([task()]);
  t.after(() => window.close());
  const mouse = (element: Element, type: string, detail = 2) => {
    element.dispatchEvent(new window.MouseEvent(type, { bubbles: true, detail }));
  };
  const twice = (element: Element) => {
    mouse(element, "click", 1);
    mouse(element, "click");
    mouse(element, "dblclick");
  };
  const cell = doc.querySelector<HTMLElement>('[data-day="2024-02-26"]')!;
  cell.click();
  mouse(cell.querySelector(".dc-number")!, "dblclick");
  mouse(cell.querySelector(".dc-add")!, "dblclick");
  get("查看任务 设计评审").click();
  twice(cell);
  assert.deepEqual(actions, []);
  assert.equal(doc.querySelector<HTMLElement>(".dc-detail")!.hidden, true);
  twice(cell);
  twice(cell.querySelector(".dc-add")!);
  showLists("home");
  get("周").click();
  const week = doc.querySelector<HTMLElement>('[data-day="2024-02-29"] .dc-date')!;
  week.click();
  assert.equal(actions.length, 2);
  twice(week);
  assert.deepEqual(actions, [
    ["create", "2024-02-26", ""], ["create", "2024-02-26", ""], ["create", "2024-02-29", "home"],
  ]);
});

test("新建去向跟随筛选，全部清单时提示默认清单与同步状态", t => {
  const { doc, view, data, actions, window, showLists } = setup([]);
  t.after(() => { view.destroy(); window.close(); });
  const hint = doc.querySelector<HTMLElement>(".dc-filters .dc-destination")!;
  assert.ok(hint.hidden);
  const config = {
    ...data, defaultProject: "local:inbox",
    projects: [...data.projects, { id: "local:inbox", name: "本地收件箱" },
      { id: "dav:one", name: "工作 · 资料 · CalDAV（暂停）" }],
    listStatus: { "local:inbox": "仅本地", work: "滴答 · 自动同步", "dav:one": "CalDAV · 已暂停" },
  };
  const expectHint = (name: string, status: string) => {
    assert.equal(hint.hidden, false);
    assert.equal(hint.querySelector(".dc-destination-name")?.textContent, name);
    assert.equal(hint.querySelector(".dc-destination-status")?.textContent, status);
    assert.ok(hint.title.includes(name) && hint.title.includes(status));
  };
  const create = () => doc.querySelector('[data-day="2024-02-26"]')!
    .dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true, detail: 2 }));
  view.render(config);
  expectHint("本地收件箱", "仅本地");
  create();
  showLists("work");
  expectHint("工作", "滴答 · 自动同步");
  create();
  view.render({ ...config, listStatus: { ...config.listStatus, work: "滴答 · 已暂停" } });
  expectHint("工作", "滴答 · 已暂停");
  showLists("dav:one");
  expectHint("工作 · 资料", "CalDAV · 已暂停");
  create();
  view.render({ ...config, defaultProject: "work" });
  expectHint("工作 · 资料", "CalDAV · 已暂停");
  showLists();
  expectHint("工作", "滴答 · 自动同步");
  showLists("home");
  assert.ok(hint.hidden);
  assert.equal(hint.textContent, "");
  assert.deepEqual(actions, [
    ["create", "2024-02-26", ""], ["create", "2024-02-26", "work"], ["create", "2024-02-26", "dav:one"],
  ]);
});

test("切换服务时清除覆盖新默认值的旧单选，普通刷新继续保留用户单选", t => {
  const { doc, view, data, actions, window, showLists } = setup([]);
  t.after(() => { view.destroy(); window.close(); });
  const config = { ...data, projects: [...data.projects, { id: "local:inbox", name: "本地收件箱" }],
    listStatus: { "local:inbox": "仅本地", work: "滴答 · 自动同步" } };
  const create = () => doc.querySelector('[data-day="2024-02-26"]')!
    .dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true, detail: 2 }));
  view.render({ ...config, syncMethod: "dida", defaultProject: "work" });
  showLists("work");
  view.render({ ...config, syncMethod: "local", defaultProject: "local:inbox" });
  assert.equal(doc.querySelector(".dc-destination-name")?.textContent, "本地收件箱");
  create();
  showLists("work");
  view.render({ ...config, syncMethod: "local", defaultProject: "local:inbox" });
  create();
  assert.deepEqual(actions, [["create", "2024-02-26", ""], ["create", "2024-02-26", "work"]]);
});

test("全选、单选、多选清单只筛选显示，各视图与新建入口共用同一选择", t => {
  const projects = [{ id: "local:inbox", name: "本地收件箱" }, { id: "work", name: "工作" },
    { id: "dav:one", name: "日程 · WebDAV" }];
  const tasks = projects.flatMap(({ id }, i) => ["2024-02-28", ""].map((date, n) =>
    task({ id: `task-${i}-${n}`, title: `项目 ${i}`, projectId: id, startDate: date, dueDate: "" })));
  const { doc, view, data, actions, window, get, input } = setup(tasks);
  t.after(() => { view.destroy(); window.close(); });
  const config = { ...data, projects, defaultProject: "local:inbox",
    listStatus: { "local:inbox": "仅本地", work: "滴答 · 已暂停", "dav:one": "WebDAV · 自动同步" } };
  view.render(config);
  const toggle = get("按清单筛选");
  const box = (id: string) => doc.querySelector<HTMLInputElement>(`.dc-filter-row input[value="${id}"]`)!;
  const destination = () => doc.querySelector(".dc-destination-name")?.textContent;
  assert.equal(toggle.textContent, "全部清单");
  toggle.click();
  const all = doc.querySelector<HTMLInputElement>(".dc-filter-all")!;
  assert.equal(doc.activeElement, all);
  assert.ok(all.checked && projects.every(p => box(p.id).checked));
  assert.match(doc.querySelector(".dc-filter-help")!.textContent!, /不改变同步范围/);
  all.click();
  assert.equal(toggle.textContent, "未选清单");
  assert.equal(doc.querySelectorAll(".dc-task").length, 0);
  box("work").click();
  assert.equal(destination(), "工作");
  box("dav:one").click();
  assert.equal(all.indeterminate, true);
  assert.equal(toggle.textContent, "已选 2/3 个清单");
  assert.equal(destination(), "本地收件箱");
  assert.equal(doc.querySelector(".dc-destination-hidden")?.textContent, "未显示");
  assert.deepEqual(actions, []);
  box("dav:one").focus();
  view.render({ ...config, syncing: true });
  assert.equal(doc.activeElement, box("dav:one"));
  box("dav:one").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(doc.activeElement, toggle);
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  doc.querySelector('[data-day="2024-02-26"]')!.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
  for (const mode of ["月", "周", "日", "日程", "无日期", "清单"]) {
    get(mode).click();
    const shown = [...doc.querySelectorAll(".dc-board .dc-title")].map(el => el.textContent);
    assert.ok(shown.includes("项目 1") && shown.includes("项目 2") && !shown.includes("项目 0"), mode);
  }
  assert.equal(doc.querySelectorAll(".dc-project-group").length, 2);
  get("添加到工作").click();
  assert.deepEqual(actions, [["create", "2024-02-26", ""], ["create", "", "work"]]);
  input("搜索任务或标签", "项目 0", "input");
  assert.equal(doc.querySelectorAll(".dc-task").length, 0);
  toggle.click();
  doc.querySelector<HTMLInputElement>(".dc-filter-all")!.click();
  assert.equal(doc.querySelector(".dc-destination-hidden"), null);
  get("搜索任务或标签").focus();
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(doc.querySelectorAll(".dc-task").length, 2);
  view.render({ ...config, projects: [...projects, { id: "new", name: "新清单" }] });
  toggle.click();
  assert.ok(box("new").checked);
  get("收起清单筛选").click();
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
});

test("清单筛选按任务计数，展示各自的同步状态和默认位置，管理入口不改筛选", t => {
  const { doc, view, data, window, actions, get, input } = setup([
    task(), task({ id: "done", status: 2 }), task({ id: "b", startDate: "", dueDate: "" }),
  ]);
  t.after(() => { view.destroy(); window.close(); });
  const config = {
    ...data, defaultProject: "work", listStatus: { work: "滴答 · 已断开", home: "滴答 · 已暂停", "dav:one": "WebDAV · 已暂停" },
    projects: [...data.projects, { id: "dav:one", name: "文档 · WebDAV（暂停）" }],
  };
  view.render(config);
  input("搜索任务或标签", "无此任务", "input");
  doc.querySelector<HTMLInputElement>(".dc-done input")!.click();
  const toggle = get("按清单筛选");
  toggle.click();
  const row = (id: string) => doc.querySelector(`.dc-filter-row input[value="${id}"]`)!.closest(".dc-filter-row")!;
  assert.equal(row("work").querySelector(".dc-filter-default")!.textContent, "默认");
  assert.equal(row("work").querySelector(".dc-filter-open")!.textContent, "2");
  assert.equal(row("home").querySelector(".dc-filter-open")!.textContent, "0");
  assert.equal(row("dav:one").querySelector(".dc-filter-name")!.textContent, "文档");
  for (const [id, status] of Object.entries(config.listStatus)) {
    assert.equal(row(id).querySelector(".dc-filter-status")!.textContent, status);
  }
  row("home").querySelector("input")!.click();
  const manage = () => get("管理清单与同步");
  manage().focus();
  view.render({ ...config, tasks: [task()] });
  assert.equal(doc.activeElement, manage());
  assert.equal(row("work").querySelector(".dc-filter-open")!.textContent, "1");
  manage().click();
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(toggle.textContent, "已选 2/3 个清单");
  toggle.click();
  doc.querySelector<HTMLButtonElement>('.dc-filter-actions [data-action="new"]')!.click();
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.deepEqual(actions, [["settings"], ["createProject"]]);
});

test("默认清单失效后提示重新选择，单选清单和清单内新建仍可用", t => {
  const { doc, view, data, window, actions, get, showLists } = setup([]);
  t.after(() => { view.destroy(); window.close(); });
  const config = { ...data, defaultProject: "removed", listStatus: { work: "滴答 · 自动同步" } };
  view.render(config);
  get("默认清单不可用，请重新选择").click();
  get("新建任务").click();
  get("清单").click();
  get("添加到家").click();
  showLists("work");
  assert.equal(doc.querySelector(".dc-destination .dc-warning"), null);
  get("新建任务").click();
  assert.deepEqual(actions, [["settings"], ["settings"], ["create", "", "home"], ["create", "", "work"]]);
  const oneList = { ...config, projects: [data.projects[0]] };
  view.render(oneList);
  assert.equal(get("按清单筛选").textContent, "工作 · 滴答清单");
  showLists();
  assert.ok(doc.querySelector(".dc-destination .dc-warning"));
  showLists("work");
  view.render(config);
  get("新建任务").click();
  assert.deepEqual(actions.at(-1), ["create", "", "work"]);
  assert.equal(get("按清单筛选").textContent, "工作 · 滴答清单");
});

test("清单支持新建、编辑、空清单添加任务和折叠，筛选或搜索后只显示相关清单", t => {
  const { doc, view, data, actions, window, get, input, showLists } = setup([task()]);
  t.after(() => window.close());
  view.render({ ...data, projects: [...data.projects, { id: "inbox123", name: "收集箱" }] });
  get("新建清单").click();
  showLists("home");
  get("编辑清单 家").click();
  get("清单").click();
  const groups = () => Array.from(doc.querySelectorAll(".dc-project-name")).map(el => el.textContent);
  assert.deepEqual(groups(), ["家"]);
  assert.equal(doc.querySelector(".dc-count")!.textContent, "0");
  get("添加到家").click();
  showLists();
  assert.deepEqual(groups(), ["工作", "家", "收集箱"]);
  get("新建清单").click();
  get("编辑清单 工作").click();
  assert.equal(doc.querySelector('[aria-label="编辑清单 收集箱"]'), null);
  get("折叠清单 工作").click();
  assert.equal(doc.querySelector(".dc-task"), null);
  input("搜索任务或标签", "评审", "input");
  assert.deepEqual(groups(), ["工作"]);
  assert.ok(get("查看任务 设计评审"));
  input("搜索任务或标签", "无此任务", "input");
  assert.deepEqual(groups(), []);
  input("搜索任务或标签", "", "input");
  get("展开清单 工作").click();
  assert.ok(get("查看任务 设计评审"));
  showLists("inbox123");
  assert.equal(doc.querySelector(".dc-project-edit"), null);
  get("添加到收集箱").click();
  assert.deepEqual(actions, [
    ["createProject"], ["editProject", "home"], ["create", "", "home"], ["createProject"],
    ["editProject", "work"], ["create", "", "inbox123"],
  ]);
});

test("day overflow, week navigation, agenda, undated tasks, completion and sync controls", t => {
  const { doc, view, actions, data, get, input, window } = setup([
    task(), task({ id: "b", title: "B" }), task({ id: "c", title: "C" }),
    task({ id: "d", status: 2, title: "完成的任务" }), task({ id: "e", title: "<img>", startDate: "", dueDate: "" }),
  ]);
  t.after(() => window.close());
  get("另有 1 项，查看当天全部任务").click();
  assert.equal(doc.querySelectorAll(".dc-task").length, 3);
  doc.querySelector<HTMLInputElement>(".dc-done input")!.click();
  assert.equal(doc.querySelectorAll(".dc-task").length, 4);
  assert.ok((get("请在滴答清单中恢复") as HTMLInputElement).disabled);
  get("周").click();
  assert.equal(doc.querySelectorAll(".dc-cell").length, 7);
  get("下一周").click();
  assert.equal(doc.querySelectorAll(".dc-task").length, 0);
  get("上一周").click();
  get("日程").click();
  assert.equal(doc.querySelectorAll(".dc-list-date").length, 2);
  get("无日期").click();
  assert.equal(doc.querySelectorAll(".dc-task").length, 1);
  assert.equal(doc.querySelector("img"), null);
  input("搜索任务或标签", "#会议", "input");
  view.render(data);
  get("查看任务 <img>").click();
  get("打开笔记").click();
  get("新建任务").click();
  get("立即同步").click();
  get("同步设置").click();
  get("查看待处理项").click();
  input("搜索任务或标签", "不存在", "input");
  assert.equal(doc.querySelectorAll(".dc-task").length, 0);
  view.render({ ...data, connected: false });
  get("连接滴答清单或 DAV").click();
  assert.deepEqual(actions, [["open", "e"], ["create", "", ""], ["sync"], ["settings"], ["issues"], ["settings"]]);
  view.destroy();
});

test("清单按层级分组，跨日期、折叠、搜索子任务与过滤已完成父任务均不丢失可见记录", t => {
  const { doc, view, actions, data, get, input, window } = setup([
    task({ id: "a1", parentId: "a", title: "子任务甲", startDate: "", dueDate: "" }),
    task({ id: "a11", parentId: "a1", title: "孙任务", startDate: "2024-04-05", dueDate: "" }),
    task({ id: "a2", parentId: "a", title: "完成项", status: 2 }),
    task({ content: "详情 <em>仅文本</em>" }),
    task({ id: "a21", parentId: "a2", title: "父任务不可见" }),
  ]);
  t.after(() => window.close());
  const titles = () => [...doc.querySelectorAll(".dc-list .dc-title")].map(x => x.textContent);
  get("清单").click();
  assert.deepEqual(titles(), ["设计评审", "子任务甲", "孙任务", "父任务不可见"]);
  assert.equal(doc.querySelector(".dc-progress")!.textContent, "1/2");
  get("折叠 设计评审").click();
  assert.deepEqual(titles(), ["设计评审", "父任务不可见"]);
  input("搜索任务或标签", "孙任务", "input");
  assert.deepEqual(titles(), ["孙任务"]);
  get("查看任务 孙任务").click();
  get("查看父任务 子任务甲").click();
  get("查看父任务 设计评审").click();
  assert.equal(doc.querySelector(".dc-content")!.textContent, "详情 <em>仅文本</em>");
  assert.equal(doc.querySelector("em"), null);
  get("添加子任务").click();
  get("完成子任务 子任务甲").click();
  get("查看子任务 子任务甲").click();
  get("打开笔记").click();
  assert.deepEqual(actions, [["child", "a"], ["toggle", "a1"], ["open", "a1"]]);
  input("搜索任务或标签", "", "input");
  get("展开 设计评审").click();
  assert.equal(titles().length, 4);
  view.render({ ...data, tasks: [data.tasks[3]] });
  assert.deepEqual(titles(), ["设计评审"]);
});

test("清单默认展开层级可切换，手动展开与折叠跨同步保留，搜索绕过层数限制", t => {
  const { doc, view, data, get, input, window } = setup([
    task(), task({ id: "b", parentId: "a", title: "分会场" }),
    task({ id: "c", parentId: "b", title: "确认投影仪" }),
  ]);
  t.after(() => { view.destroy(); window.close(); });
  const rows = () => [...doc.querySelectorAll<HTMLElement>(".dc-task")].map(row => row.dataset.task);
  const levels = (levels: number) => view.render({ ...data, levels });
  get("清单").click();
  levels(1);
  assert.deepEqual(rows(), ["a"]);
  assert.equal(get("展开 设计评审").getAttribute("aria-expanded"), "false");
  get("展开 设计评审").click();
  assert.deepEqual(rows(), ["a", "b"]);
  get("展开 分会场").click();
  view.render({ ...data, levels: 1, syncing: true });
  assert.deepEqual(rows(), ["a", "b", "c"]);
  get("折叠 设计评审").click();
  assert.deepEqual(rows(), ["a"]);
  input("搜索任务或标签", "投影仪", "input");
  assert.deepEqual(rows(), ["c"]);
  input("搜索任务或标签", "", "input");
  assert.deepEqual(rows(), ["a"]);
  levels(2);
  assert.deepEqual(rows(), ["a", "b"]);
  assert.equal(get("折叠 设计评审").getAttribute("aria-expanded"), "true");
  get("展开 分会场").click();
  assert.deepEqual(rows(), ["a", "b", "c"]);
  get("折叠 分会场").click();
  assert.deepEqual(rows(), ["a", "b"]);
  levels(0);
  assert.deepEqual(rows(), ["a", "b", "c"]);
  get("折叠 设计评审").click();
  levels(0);
  assert.deepEqual(rows(), ["a"]);
  get("展开 设计评审").click();
  assert.deepEqual(rows(), ["a", "b", "c"]);
});

test("分页和连续月周按当天层级过滤，同日隐藏项可进入日视图展开，跨日子项仍可见", t => {
  const { doc, view, data, get, input, window } = setup([
    task({ dueDate: "" }), task({ id: "b", title: "跨天子项", parentId: "a" }),
    task({ id: "c", title: "隔日孙项", parentId: "b", startDate: "2024-03-01", dueDate: "" }),
  ]);
  t.after(() => { view.destroy(); window.close(); });
  const day = (date: string) => doc.querySelector<HTMLElement>('[data-day="' + date + '"]')!;
  const tasks = (date: string) => [...day(date).querySelectorAll<HTMLElement>(".dc-task")].map(row => row.dataset.task);
  for (const continuous of [false, true]) {
    view.render({ ...data, levels: 1, continuous });
    for (const mode of ["月", "周"]) {
      get(mode).click();
      assert.deepEqual(tasks("2024-02-28"), ["a"]);
      assert.equal(day("2024-02-28").querySelector(".dc-more")!.textContent, "+1");
      assert.deepEqual(tasks("2024-02-29"), ["b"]);
      assert.deepEqual(tasks("2024-03-01"), ["c"]);
      input("搜索任务或标签", "#会议", "input");
      assert.ok(tasks("2024-02-28").includes("b"));
      input("搜索任务或标签", "", "input");
    }
  }
  day("2024-02-28").querySelector<HTMLButtonElement>(".dc-more")!.click();
  assert.equal(get("日").getAttribute("aria-pressed"), "true");
  get("展开 设计评审").click();
  assert.ok(get("查看任务 跨天子项"));
});

function mixedDateTree(day = "2024-02-28") {
  return [
    task({ id: "root", title: "整理作品集", startDate: day, dueDate: "", priority: 0 }),
    task({ id: "child", parentId: "root", title: "筛选项目照片", startDate: "", dueDate: "", priority: 5 }),
    task({ id: "leaf", parentId: "child", title: "挑选封面", startDate: "", dueDate: "" }),
    task({ id: "later", parentId: "root", title: "预约打印", startDate: addDays(day, 1), dueDate: "" }),
  ];
}

test("分页和连续月周按父任务日期排列无日期子项，可按层级收展或搜索孙项，另日子项留在自己的日期", t => {
  const { doc, view, data, get, input, window } = setup(mixedDateTree());
  t.after(() => { view.destroy(); window.close(); });
  const rows = (day: string) => Array.from(doc.querySelectorAll<HTMLElement>('[data-day="' + day + '"] .dc-task'),
    row => row.dataset.task);
  for (const continuous of [false, true]) {
    for (const mode of ["月", "周"]) {
      get(mode).click();
      view.render({ ...data, continuous, levels: 1 });
      assert.deepEqual(rows("2024-02-28"), ["root"]);
      assert.deepEqual(rows("2024-02-29"), ["later"]);
      input("搜索任务或标签", "挑选封面", "input");
      assert.deepEqual(rows("2024-02-28"), ["leaf"]);
      input("搜索任务或标签", "", "input");
      view.render({ ...data, continuous, levels: 2 });
      assert.deepEqual(rows("2024-02-28"), ["root", "child"]);
      get("折叠 整理作品集").click();
      assert.deepEqual(rows("2024-02-28"), ["root"]);
      assert.deepEqual(rows("2024-02-29"), ["later"]);
      get("展开 整理作品集").click();
      assert.deepEqual(rows("2024-02-28"), ["root", "child"]);
      view.render({ ...data, continuous, levels: 0 });
      if (mode === "周") assert.deepEqual(rows("2024-02-28"), ["root", "child", "leaf"]);
      else assert.deepEqual(rows("2024-02-28").slice(0, 2), ["root", "child"]);
    }
  }
  assert.deepEqual(data.tasks, mixedDateTree());
});

test("日与日程继承最近祖先的日期，无日期仍保留原任务，切换层级不会写入日期", t => {
  const tasks = mixedDateTree();
  tasks.push(task({ id: "laterChild", parentId: "later", title: "确认纸张", startDate: "", dueDate: "" }));
  const original = structuredClone(tasks);
  const { doc, view, data, get, input, window, actions } = setup(tasks);
  t.after(() => { view.destroy(); window.close(); });
  const rows = () => [...doc.querySelectorAll<HTMLElement>(".dc-list .dc-task")].map(row => row.dataset.task);
  get("日").click();
  view.render({ ...data, levels: 1 });
  assert.deepEqual(rows(), ["root"]);
  view.render({ ...data, levels: 2 });
  assert.deepEqual(rows(), ["root", "child"]);
  view.render({ ...data, levels: 0 });
  assert.deepEqual(rows(), ["root", "child", "leaf"]);
  get("下一天").click();
  assert.deepEqual(rows(), ["later", "laterChild"]);
  get("日程").click();
  assert.deepEqual(rows(), ["root", "child", "leaf", "later", "laterChild"]);
  input("搜索任务或标签", "确认纸张", "input");
  assert.deepEqual(rows(), ["laterChild"]);
  input("搜索任务或标签", "", "input");
  get("无日期").click();
  assert.deepEqual(rows().sort(), ["child", "laterChild", "leaf"]);
  assert.deepEqual(data.tasks, original);
  assert.deepEqual(actions, []);
});

test("今日待办包含当日任务的未排期后代，明日子项不会提前出现", t => {
  const { doc, view, data, get, window } = setup(mixedDateTree(localDay(new Date())));
  t.after(() => { view.destroy(); window.close(); });
  get("今日待办").click();
  for (const [levels, ids] of [[1, ["root"]], [2, ["root", "child"]], [0, ["root", "child", "leaf"]]] as const) {
    view.render({ ...data, levels });
    assert.deepEqual([...doc.querySelectorAll<HTMLElement>(".dc-task")].map(row => row.dataset.task), ids);
    assert.equal(doc.querySelector(".dc-overdue"), null);
  }
});

test("继承日期的子任务双击、完成和拖动改期只操作子任务自身", t => {
  const { doc, view, data, get, window, actions } = setup(mixedDateTree());
  t.after(() => { view.destroy(); window.close(); });
  view.render({ ...data, levels: 2 });
  const child = get("查看任务 筛选项目照片");
  child.click();
  assert.equal(doc.querySelector(".dc-detail-head strong")?.textContent, "筛选项目照片");
  child.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true, detail: 2 }));
  get("完成 筛选项目照片").click();
  child.closest(".dc-task")!.dispatchEvent(new window.Event("dragstart"));
  doc.querySelector('[data-day="2024-03-02"]')!.dispatchEvent(new window.Event("drop"));
  assert.deepEqual(actions, [["open", "child"], ["toggle", "child"], ["move", "child", "2024-03-02"]]);
  assert.deepEqual(data.tasks, mixedDateTree());
});

test("日期格末行的展开按钮打开当天并展开下一级，剩余空间足够时原地展开", t => {
  const { doc, view, data, get, window } = setup(mixedDateTree());
  t.after(() => { view.destroy(); window.close(); });
  view.render({ ...data, levels: 1 });
  get("展开 整理作品集").click();
  assert.equal(get("月").getAttribute("aria-pressed"), "true");
  get("展开 筛选项目照片").click();
  assert.equal(get("日").getAttribute("aria-pressed"), "true");
  assert.deepEqual([...doc.querySelectorAll(".dc-title")].map(el => el.textContent), ["整理作品集", "筛选项目照片", "挑选封面"]);
});

test("跨天父任务的未排期子项从第二天拖走，直接排在落点，父任务改期后跟随显示", t => {
  const [root, child] = mixedDateTree();
  const tasks = [child, { ...root, dueDate: "2024-03-01" }];
  const { doc, view, data, window, actions } = setup(tasks);
  t.after(() => { view.destroy(); window.close(); });
  view.render({ ...data, levels: 2 });
  const occurrence = (day: string) => doc.querySelector('[data-day="' + day + '"] [data-task="child"]');
  assert.ok(occurrence("2024-02-28"));
  assert.ok(!occurrence("2024-03-01"));
  occurrence("2024-02-29")!.dispatchEvent(new window.Event("dragstart"));
  doc.querySelector('[data-day="2024-03-02"]')!.dispatchEvent(new window.Event("drop"));
  assert.deepEqual(actions, [["move", "child", "2024-03-02"]]);
  view.render({ ...data, levels: 2, tasks: [child, { ...root, startDate: "2024-03-01" }] });
  assert.equal(occurrence("2024-02-28"), null);
  assert.ok(occurrence("2024-03-01"));
  assert.equal(child.startDate, "");
});

test("未排期子任务随逾期父项分组，不凭空产生新的截止时间或逾期数", t => {
  const yesterday = addDays(localDay(new Date()), -1);
  const [root, child, leaf] = mixedDateTree(yesterday);
  const { doc, view, data, window, get } = setup([child, leaf, root]);
  t.after(() => { view.destroy(); window.close(); });
  view.render({ ...data, levels: 2 });
  get("今日待办").click();
  assert.equal(doc.querySelector(".dc-late-count")?.textContent, "1");
  assert.equal(doc.querySelector(".dc-overdue .dc-list-date")?.textContent, "已逾期 · 1");
  assert.deepEqual([...doc.querySelectorAll(".dc-overdue .dc-title")].map(el => el.textContent), ["整理作品集", "筛选项目照片"]);
  assert.equal(doc.querySelector('.dc-overdue [data-task="child"] .dc-time'), null);
  get("查看任务 筛选项目照片").click();
  assert.match(doc.querySelector(".dc-when")!.textContent!, /无日期/);
});

test("原生任务显示来源与定位入口，双击按 ID 定位，同名任务笔记仍可打开和设置正文同步", t => {
  const { doc, view, data, get, window, actions } = setup([task(), task({ id: "check" })]);
  t.after(() => { view.destroy(); window.close(); });
  const source = "每日记录/周三.md · 第 17 行";
  view.render({ ...data, linkedIds: ["a"], nativeSources: new Map([["check", source]]) });
  get("清单").click();
  const open = (id: string) => doc.querySelector<HTMLButtonElement>('[data-task="' + id + '"] .dc-open')!;
  assert.match(open("check").title, /双击定位复选框/);
  assert.ok(open("check").title.includes(source));
  assert.ok(open("check").querySelector(".dc-icon"));
  open("check").click();
  assert.equal(doc.querySelector(".dc-source")?.textContent, source);
  assert.equal(doc.querySelector(".dc-child"), null);
  assert.equal(doc.querySelector('[aria-label="配置笔记正文同步"]'), null);
  get("定位复选框").click();
  open("check").dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
  open("a").click();
  assert.equal(doc.querySelector(".dc-source"), null);
  get("配置笔记正文同步").click();
  get("打开笔记").click();
  assert.deepEqual(actions, [["open", "check"], ["open", "check"], ["description", "a"], ["open", "a"]]);
});

test("仅已完成且不重复的原生任务允许在行、详情和子任务区取消完成", t => {
  const { doc, view, data, get, window, actions } = setup([
    task(), task({ id: "one", title: "单次", status: 2, parentId: "a" }),
    task({ id: "daily", title: "每日", status: 2, repeatFlag: "RRULE:FREQ=DAILY" }),
    task({ id: "stopped", title: "已放弃", status: -1 }),
    task({ id: "note", title: "普通笔记", status: 2 }),
  ]);
  t.after(() => { view.destroy(); window.close(); });
  view.render({ ...data, nativeSources: new Map(["one", "daily", "stopped"].map(id => [id, "日记.md"])) });
  get("清单").click();
  doc.querySelector<HTMLInputElement>(".dc-done input")!.click();
  for (const id of ["daily", "stopped", "note"]) {
    const box = doc.querySelector<HTMLInputElement>('[data-task="' + id + '"] input')!;
    assert.equal(box.disabled, true);
    box.click();
  }
  assert.deepEqual(actions, []);
  const checkbox = get("取消完成 单次") as HTMLInputElement;
  assert.ok(checkbox.checked && !checkbox.disabled);
  checkbox.click();
  assert.equal(checkbox.checked, true, "等待宿主确认后再切换勾选状态");
  get("查看任务 设计评审").click();
  get("取消完成子任务 单次").click();
  get("查看子任务 单次").click();
  get("取消完成当前任务").click();
  assert.deepEqual(actions, [["toggle", "one"], ["toggle", "one"], ["toggle", "one"]]);
});

test("详情中检查项独立操作，已绑定笔记支持正文同步，关闭详情不误建任务", t => {
  const items = [{ title: "预订", id: "i1", status: 1 }, { title: "登记", id: "i2", status: 0 }];
  const { doc, view, actions, data, get, input, window } = setup([task({ items })]);
  t.after(() => window.close());
  view.render({ ...data, linkedIds: ["a"] });
  input("搜索任务或标签", "登记", "input");
  get("查看任务 设计评审").click();
  assert.equal((get("检查项 预订") as HTMLInputElement).checked, true);
  get("检查项 登记").click();
  get("配置笔记正文同步").click();
  assert.deepEqual(actions, [["item", "a", "i2"], ["description", "a"]]);
  view.render({ ...data, tasks: [task({ items: items.map(i => ({ ...i, status: 1 })) })] });
  assert.equal((get("检查项 登记") as HTMLInputElement).checked, true);
  assert.equal(doc.querySelector(".dc-heading")!.textContent, "检查项  2/2");
  assert.equal(doc.querySelector<HTMLElement>(".dc-heading")!.style.getPropertyValue("--dc-progress"), "100%");
  const cell = doc.querySelector<HTMLElement>(".dc-cell")!;
  cell.click();
  assert.equal(actions.length, 2);
  assert.equal(doc.querySelector<HTMLElement>(".dc-detail")!.hidden, true);
  get("查看任务 设计评审").click();
  get("查看任务 设计评审").dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, key: "Escape" }));
  assert.equal(doc.querySelector<HTMLElement>(".dc-detail")!.hidden, true);
});

test("详情显示清单、标签和日期，全天结束日不多算一天，定时任务保留跨日零点", t => {
  const { doc, view, data, get, window } = setup([task()]);
  t.after(() => window.close());
  get("查看任务 设计评审").click();
  const when = () => doc.querySelector(".dc-when")!.textContent!;
  assert.match(when(), /2月28日 至 (?:2024年)?2月29日/);
  assert.equal(doc.querySelector(".dc-detail-project")!.textContent, "工作");
  assert.equal(doc.querySelector(".dc-priority")!.textContent, "中优先级");
  assert.equal(doc.querySelector(".dc-detail-tag")!.textContent, "#会议");
  const startDate = "2024-02-28T23:00";
  view.render({ ...data, tasks: [task({ startDate, dueDate: "2024-02-29T00:00", isAllDay: false })] });
  assert.match(when(), /2月28日 23:00 至 (?:2024年)?2月29日 00:00/);
  view.render({ ...data, tasks: [task({ startDate, dueDate: "2024-02-28T23:30", isAllDay: false })] });
  assert.match(when(), /2月28日 周三\s+23:00–23:30/);
});

test("损坏的父任务环和自身引用不阻塞列表或重复渲染", () => {
  const spans = [
    task({ id: "a", parentId: "b" }), task({ id: "b", parentId: "a" }), task({ id: "c", parentId: "c" }),
  ].map(taskSpan);
  const result = outline(spans, new Set());
  assert.deepEqual(result.map(r => r.span.task.id).sort(), ["a", "b", "c"]);
});

test("today view offers overdue actions and uses today's date when a different month was selected", () => {
  const today = localDay(new Date());
  const { doc, view, actions, data, get, window } = setup([
    task({ startDate: addDays(today, -1), dueDate: "" }),
    task({ id: "today", title: "整理记录", startDate: today, dueDate: "" }),
  ]);
  try {
    get("今日待办").click();
    assert.equal(doc.querySelector(".dc-late-count")?.textContent, "1");
    assert.equal(doc.querySelector(".dc-overdue .dc-title")?.textContent, "设计评审");
    assert.equal(doc.querySelectorAll(".dc-task").length, 2);
    get("新建任务").click();
    assert.deepEqual(actions, [["create", today, ""]]);
    get("月").click();
    view.render({ ...data, connected: false, tasks: [] });
    assert.match(doc.querySelector(".dc-status")!.textContent!, /连接滴答清单/);
  } finally {
    view.destroy();
    window.close();
  }
});
