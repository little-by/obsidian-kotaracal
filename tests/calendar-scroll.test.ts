import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import { CalendarView, type CalendarData } from "../src/calendar";
import { addDays, monthDays } from "../src/calendar-dates";

function calendar(t: TestContext, continuous = true) {
  const { window } = new JSDOM("<body></body>");
  const doc = window.document;
  const values: boolean[] = [], created: string[] = [], opened: string[] = [];
  const view = new CalendarView(doc.body, {
    setContinuous: value => values.push(value), create: day => created.push(day), open: id => opened.push(id),
    edit() {}, sync() {}, settings() {}, issues() {}, toggle() {}, move() {},
  });
  t.after(() => { view.destroy(); window.close(); });
  const board = doc.querySelector<HTMLElement>(".dc-board")!;
  Object.defineProperty(board, "clientHeight", { value: 632 });
  const data: CalendarData = {
    tasks: [{ id: "task", projectId: "a", title: "闰日", isAllDay: true, startDate: "2024-02-29",
      dueDate: "", content: "", timeZone: "Asia/Shanghai", status: 0, tags: [], priority: 0, repeatFlag: "" }],
    projects: [], connected: false, pending: 0, issues: 0, error: "", lastSync: "", syncing: false, continuous,
  };
  view.render(data);
  const get = (label: string) => doc.querySelector<HTMLElement>('[aria-label="' + label + '"]')!;
  const cell = (date: string) => board.querySelector<HTMLElement>('[data-day="' + date + '"]')!;
  const navigate = (day: string) => {
    const input = get("跳转到日期") as HTMLInputElement;
    input.value = day;
    input.dispatchEvent(new window.Event("change"));
  };
  const scroll = (delta: number) => {
    board.scrollTop += delta;
    board.dispatchEvent(new window.Event("scroll"));
  };
  const days = () => [...board.querySelectorAll<HTMLElement>(".dc-cell")].map(day => day.dataset.day!);
  const rowHeight = () => parseFloat(board.querySelector<HTMLElement>(".dc-stream")!.style.getPropertyValue("--dc-row"));
  navigate("2024-02-29");
  return { window, doc, view, board, get, cell, navigate, scroll, days, rowHeight, data, values, created, opened };
}

test("月周共用滚动切换，分页可恢复，日期导航和其他视图维持原操作", t => {
  const { view, board, get, days, values, cell, rowHeight, scroll } = calendar(t, false);
  assert.equal(days().length, 35);
  get("连续滚动").click();
  assert.equal(get("连续滚动").getAttribute("aria-pressed"), "true");
  assert.ok(days().length > 42);
  get("周").click();
  const focus = () => [...board.querySelectorAll<HTMLElement>(".dc-cell:not(.dc-outside)")].map(day => day.dataset.day);
  assert.equal(focus().length, 7);
  assert.ok(focus().includes("2024-02-29"));
  assert.ok(cell("2024-02-26").classList.contains("dc-line-left"));
  assert.ok(cell("2024-03-03").classList.contains("dc-line-right"));
  scroll(rowHeight());
  assert.equal(focus()[0], "2024-03-04");
  get("下一周").click();
  assert.equal(focus()[0], "2024-03-11");
  get("日程").click();
  assert.equal(board.scrollTop, 0);
  assert.equal(get("连续滚动"), null);
  view.goTo("month");
  get("连续滚动").click();
  assert.ok(days().length <= 42);
  assert.deepEqual(values, [true, false]);
});

test("浅色实线只标出焦点月真实外缘，含闰月、跨年、四周和六周月份", t => {
  const { board, navigate, cell } = calendar(t);
  for (const date of ["2024-02-01", "2021-02-05", "2024-09-30", "2025-01-01", "2026-12-31"]) {
    navigate(date);
    const month = monthDays(date, false);
    const active = Array.from(board.querySelectorAll<HTMLElement>(".dc-cell:not(.dc-outside)"));
    assert.deepEqual(active.map(item => item.dataset.day), month);
    for (const day of month) {
      const classes = cell(day).classList;
      assert.equal(classes.contains("dc-line-top"), !month.includes(addDays(day, -7)));
      assert.equal(classes.contains("dc-line-bottom"), !month.includes(addDays(day, 7)));
      assert.equal(classes.contains("dc-line-left"), !cell(day).previousElementSibling || day === month[0]);
      assert.equal(classes.contains("dc-line-right"), !cell(day).nextElementSibling || day === month.at(-1));
    }
  }
});

test("跨月时标题随滚动变化，缓冲区可双向延伸，刷新保留像素偏移和焦点日", t => {
  const { view, doc, days, scroll, board, rowHeight, cell, data } = calendar(t);
  const row = rowHeight();
  const original = cell("2024-02-29");
  scroll(row);
  assert.equal(cell("2024-02-29"), original);
  scroll(row * 3 + 18);
  assert.equal(doc.querySelector(".dc-jump")!.textContent, "2024年3月");
  const previous = days();
  view.render({ ...data, syncing: true });
  assert.deepEqual(days(), previous);
  assert.equal(Math.round(board.scrollTop % row), 18);
  for (const offset of [54, 55, -57, -59, -57, 59]) {
    const before = days();
    scroll(row * offset);
    assert.deepEqual(days(), before.map(date => addDays(date, offset * 7)));
    assert.ok(days().length <= 98);
    assert.equal(Math.round(board.scrollTop % row), 18);
  }
});

test("滚轮和鼠标拖动空白处平移，任务自身可正常双击且不会触发平移", t => {
  const { board, window, cell, created, opened, get } = calendar(t);
  const top = board.scrollTop;
  const wheel = (ctrlKey: boolean) => board.dispatchEvent(new window.WheelEvent("wheel",
    { deltaY: 100, ctrlKey, cancelable: true, bubbles: true }));
  assert.equal(wheel(true), true);
  assert.equal(board.scrollTop, top);
  assert.equal(wheel(false), false);
  assert.equal(board.scrollTop, top + 100);
  const pointer = (target: HTMLElement, type: string, y: number) => {
    const event = new window.MouseEvent(type, { clientY: y, buttons: 1, bubbles: true });
    Object.assign(event, { pointerType: "mouse", pointerId: 1 });
    target.dispatchEvent(event);
  };
  const empty = cell("2024-02-27");
  pointer(empty, "pointerdown", 300);
  pointer(board, "pointermove", 215);
  assert.equal(board.scrollTop, top + 185);
  assert.ok(board.classList.contains("dc-panning"));
  pointer(board, "pointerup", 215);
  assert.ok(!board.classList.contains("dc-panning"));
  const task = get("查看任务 闰日");
  pointer(task, "pointerdown", 300);
  pointer(board, "pointermove", 410);
  assert.equal(board.scrollTop, top + 185);
  task.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
  assert.deepEqual(opened, ["task"]);
  assert.deepEqual(created, []);
  empty.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
  assert.deepEqual(created, ["2024-02-27"]);
});

test("滚轮大步进分帧移动，反向滚动立即响应，离开视图取消动画且不拦截触控板", t => {
  const { board, window, get } = calendar(t);
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = token => { frames.delete(token); };
  const wheel = (deltaY: number) => board.dispatchEvent(new window.WheelEvent("wheel",
    { deltaY, cancelable: true, bubbles: true }));
  let now = window.performance.now();
  const step = () => {
    now += 16;
    assert.equal(frames.size, 1);
    const callback = frames.get(id)!;
    frames.clear();
    callback(now);
  };
  const top = board.scrollTop;
  assert.equal(wheel(4), true);
  assert.equal(frames.size, 0);
  assert.equal(wheel(100), false);
  step();
  const intermediate = board.scrollTop;
  assert.ok(intermediate > top && intermediate < top + 100);
  wheel(100);
  for (let i = 0; i < 60 && frames.size; i++) step();
  assert.equal(Math.round(board.scrollTop - top), 200);
  wheel(100);
  wheel(-100);
  step();
  assert.ok(board.scrollTop < top + 200);
  get("日").click();
  assert.equal(frames.size, 0);
  assert.equal(board.scrollTop, 0);
  assert.equal(wheel(100), true);
});
