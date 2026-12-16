import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import { CalendarView, type CalendarData } from "../src/calendar";
import type { Task } from "../src/model";

function task(id: string, startDate: string, dueDate = ""): Task {
  return {
    id, title: id, projectId: "work", content: "", startDate, dueDate, isAllDay: true,
    timeZone: "Asia/Shanghai", status: 0, priority: 0, repeatFlag: "", tags: [],
  };
}

function setup(t: TestContext, width = 960, height = 700, contentHeight = 200) {
  const { window } = new JSDOM("<body></body>", { pretendToBeVisual: true });
  const doc = window.document;
  const opened: string[] = [];
  const view = new CalendarView(doc.body, {
    open: id => opened.push(id), edit() {}, toggle() {}, move() {}, create() {}, sync() {}, settings() {}, issues() {},
  });
  t.after(() => { view.destroy(); window.close(); });
  const data: CalendarData = {
    tasks: [task("a", "2026-12-07", "2026-12-09"), task("b", "2026-12-14"), task("c", "2026-12-20")],
    projects: [{ id: "work", name: "工作" }], pending: 0, issues: 0, error: "", connected: true, syncing: false, lastSync: "",
  };
  const pane = doc.querySelector<HTMLElement>(".dida-cal")!;
  const board = doc.querySelector<HTMLElement>(".dc-board")!;
  const detail = doc.querySelector<HTMLElement>(".dc-detail")!;
  const body = detail.querySelector<HTMLElement>(".dc-detail-body")!;
  // jsdom has no layout. Offset the pane from the viewport to catch coordinate mix-ups.
  const rect = (x: number, y: number, w: number, h: number) => new window.DOMRect(137 + x, 51 + y, w, h);
  const positions: Record<string, { x: number; y: number; w: number }> = {
    a: { x: 10, y: 190, w: 118 }, b: { x: 10, y: 300, w: 118 }, c: { x: 832, y: 540, w: 118 },
    continuation: { x: 148, y: 190, w: 118 },
  };
  const proto = window.HTMLElement.prototype;
  proto.getBoundingClientRect = function () {
    if (this === pane) return rect(0, 0, width, height);
    if (this === board) return rect(0, 90, width, height - 130);
    if ((this === detail || this === body) && !detail.hidden) {
      const { left, top, maxHeight } = detail.style;
      return rect(parseFloat(left) || 0, parseFloat(top) || 0,
        Math.min(350, width - 16), Math.min(contentHeight, parseFloat(maxHeight) || contentHeight));
    }
    const row = this.closest<HTMLElement>(".dc-task");
    if (!row) return new window.DOMRect();
    const key = row.closest('[data-day="2026-12-08"]') ? "continuation" : row.dataset.task!;
    const { x, y, w } = positions[key];
    return rect(x, y - board.scrollTop, w, 24);
  };
  for (const prefix of ["offset", "client"]) {
    Object.defineProperties(proto, {
      [prefix + "Width"]: { get() { return this.getBoundingClientRect().width; } },
      [prefix + "Height"]: { get() { return this.getBoundingClientRect().height; } },
    });
  }
  Object.defineProperty(body, "scrollHeight", { value: contentHeight });
  view.render(data);
  const jump = doc.querySelector<HTMLInputElement>('[aria-label="跳转到日期"]')!;
  jump.value = "2026-12-07";
  jump.dispatchEvent(new window.Event("change"));

  function button(id: string) {
    const selector = id === "continuation" ? '[data-day="2026-12-08"]' : '[data-task="' + id + '"]';
    return board.querySelector<HTMLElement>(selector + " .dc-open")!;
  }
  function click(target: HTMLElement, { fraction = 0.5, count = 1, type = "click" } = {}) {
    const row = target.getBoundingClientRect();
    target.dispatchEvent(new window.MouseEvent(type, {
      bubbles: true, detail: count, clientX: row.left + row.width * fraction, clientY: row.top + row.height / 2,
    }));
    return row;
  }
  function popup() {
    assert.equal(detail.hidden, false);
    assert.match(detail.style.left, /px$/);
    assert.match(detail.style.top, /px$/);
    const box = detail.getBoundingClientRect();
    const bounds = pane.getBoundingClientRect();
    assert.ok(box.left >= bounds.left && box.right <= bounds.right);
    assert.ok(box.top >= bounds.top && box.bottom <= bounds.bottom);
    return box;
  }
  function arrow(key: "ArrowUp" | "ArrowDown", modifiers: KeyboardEventInit = {}) {
    const event = new window.KeyboardEvent("keydown", { key, ...modifiers, bubbles: true, cancelable: true });
    doc.activeElement!.dispatchEvent(event);
    return event;
  }
  const frame = () => new Promise(resolve => window.requestAnimationFrame(resolve));
  return { window, button, click, arrow, popup, data, view, positions, board, detail, frame, opened };
}

function adjacent(gap: number) {
  assert.ok(gap >= 0 && gap <= 24, "浮层与任务的间距为 " + gap + "px");
}

test("月视图详情随同一列的不同行移动，靠近右下角时向左避让", t => {
  const { click, button, popup } = setup(t);
  const first = click(button("a"));
  const a = popup();
  adjacent(a.left - first.right);
  const second = click(button("b"));
  const b = popup();
  adjacent(b.left - second.right);
  assert.equal(b.top - a.top, second.top - first.top);
  const last = click(button("c"));
  const c = popup();
  adjacent(last.left - c.right);
  assert.ok(c.top < last.bottom && c.bottom > last.top);
});

test("宽清单的详情靠近整行中实际点击的位置", t => {
  const { window, click, button, popup, positions } = setup(t);
  window.document.querySelector<HTMLElement>('[aria-label="清单"]')!.click();
  positions.a = { x: 10, y: 140, w: 940 };
  positions.b = { x: 10, y: 600, w: 940 };
  const first = click(button("a"), { fraction: 0.1 });
  const a = popup();
  adjacent(a.top - first.bottom);
  assert.ok(a.left <= first.left + first.width * 0.1);
  const second = click(button("b"), { fraction: 0.9 });
  const b = popup();
  adjacent(second.top - b.bottom);
  assert.ok(b.right >= second.left + second.width * 0.9);
});

test("窄窗中的长详情限制高度，在任务上方或下方打开", t => {
  const { window, click, button, popup, positions, detail } = setup(t, 320, 480, 900);
  window.document.querySelector<HTMLElement>('[aria-label="清单"]')!.click();
  positions.a = { x: 10, y: 140, w: 300 };
  positions.b = { x: 10, y: 390, w: 300 };
  const first = click(button("a"));
  adjacent(popup().top - first.bottom);
  assert.ok(parseFloat(detail.style.maxHeight) > 0);
  const second = click(button("b"));
  adjacent(second.top - popup().bottom);
  assert.ok(parseFloat(detail.style.maxHeight) > 0);
});

test("同步重绘后仍跟随跨日任务所点的日期，滚出可见区域后收起", async t => {
  const { view, data, positions, click, button, board, popup, detail, frame, window } = setup(t);
  click(button("continuation"));
  const initial = popup();
  positions.continuation.y += 40;
  view.render({ ...data, tasks: data.tasks.map(item => ({ ...item, content: "同步后的描述" })) });
  await frame();
  assert.match(detail.textContent!, /同步后的描述/);
  adjacent(popup().left - button("continuation").getBoundingClientRect().right);
  assert.equal(popup().top, initial.top + 40);
  board.scrollTop = 32;
  board.dispatchEvent(new window.Event("scroll"));
  await frame();
  assert.equal(popup().top, initial.top + 8);
  board.scrollTop = 180;
  board.dispatchEvent(new window.Event("scroll"));
  await frame();
  assert.equal(detail.hidden, true);
  assert.equal(button("continuation").getAttribute("aria-expanded"), "false");
});

test("同一跨日任务可切换到另一日的记录，点击浮层内部保持，点击窗格外收起", t => {
  const { button, click, popup, detail, window } = setup(t);
  const first = button("a");
  const next = button("continuation");
  click(first);
  const initial = popup();
  const row = click(next);
  assert.equal(first.getAttribute("aria-expanded"), "false");
  assert.equal(next.getAttribute("aria-expanded"), "true");
  assert.ok(popup().left > initial.left);
  adjacent(popup().left - row.right);
  detail.querySelector(".dc-detail-head")!.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
  assert.equal(detail.hidden, false);
  window.document.body.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
  assert.equal(detail.hidden, true);
  assert.equal(next.getAttribute("aria-expanded"), "false");
});

test("Tab 进入详情，Escape 收起并将焦点还给原任务", t => {
  const { button, window, detail } = setup(t);
  const target = button("b");
  target.focus();
  target.click();
  target.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, key: "Tab" }));
  const focused = window.document.activeElement;
  assert.ok(focused && detail.contains(focused));
  focused.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, key: "Escape" }));
  assert.equal(detail.hidden, true);
  assert.equal(window.document.activeElement, target);
});

test("方向键按显示顺序移动焦点，首尾不循环，详情关闭时保持关闭", t => {
  const { window, button, arrow, detail, opened } = setup(t);
  const doc = window.document;
  button("a").focus();
  arrow("ArrowUp");
  assert.equal(doc.activeElement, button("a"));
  for (const id of ["continuation", "b", "c"]) {
    assert.equal(arrow("ArrowDown").defaultPrevented, true);
    assert.equal(doc.activeElement, button(id));
    assert.equal(detail.hidden, true);
  }
  arrow("ArrowDown");
  assert.equal(doc.activeElement, button("c"));
  arrow("ArrowUp");
  assert.equal(doc.activeElement, button("b"));
  assert.equal(detail.hidden, true);
  assert.deepEqual(opened, []);
});

test("方向键移动已打开的详情，跨日时跟随对应记录，修饰键组合仍交由宿主处理", t => {
  const { window, button, arrow, click, popup, detail, opened } = setup(t);
  const doc = window.document;
  button("a").focus();
  click(button("a"));
  arrow("ArrowDown");
  const next = button("continuation");
  assert.equal(doc.activeElement, next);
  assert.equal(button("a").getAttribute("aria-expanded"), "false");
  assert.equal(next.getAttribute("aria-expanded"), "true");
  adjacent(popup().left - next.getBoundingClientRect().right);
  for (const modifier of ["ctrlKey", "metaKey", "altKey", "shiftKey"]) {
    assert.equal(arrow("ArrowDown", { [modifier]: true }).defaultPrevented, false);
    assert.equal(doc.activeElement, next);
    assert.equal(next.getAttribute("aria-expanded"), "true");
  }
  arrow("ArrowDown");
  assert.equal(doc.activeElement, button("b"));
  assert.equal(detail.querySelector(".dc-detail-head strong")!.textContent, "b");
  arrow("ArrowUp");
  assert.equal(doc.activeElement, next);
  assert.equal(detail.querySelector(".dc-detail-head strong")!.textContent, "a");
  adjacent(popup().left - next.getBoundingClientRect().right);
  assert.deepEqual(opened, []);
});

test("再点原任务可收起，原位双击只打开一次笔记", t => {
  const { button, click, detail, opened } = setup(t);
  const target = button("b");
  click(target);
  assert.equal(target.getAttribute("aria-expanded"), "true");
  click(target);
  assert.equal(detail.hidden, true);
  assert.equal(target.getAttribute("aria-expanded"), "false");
  click(target);
  assert.equal(detail.hidden, false);
  click(target, { count: 2 });
  assert.equal(button("b"), target);
  assert.deepEqual(opened, []);
  click(target, { count: 2, type: "dblclick" });
  assert.deepEqual(opened, ["b"]);
  assert.equal(detail.hidden, true);
});
