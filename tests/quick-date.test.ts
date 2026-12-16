import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import type { Task } from "../src/model";
import { quickDate } from "../src/quick-date";

function setup(t: TestContext, patch: Partial<Task> = {}, today = "2024-02-28") {
  const { window } = new JSDOM("<aside><div></div></aside>");
  t.after(() => window.close());
  const panel = window.document.querySelector("div")!;
  const task: Task = Object.freeze({
    title: "评审", id: "review", projectId: "project", parentId: "parent", status: 0,
    priority: 5, content: "保留", tags: ["设计"], repeatFlag: "", timeZone: "Asia/Shanghai",
    startDate: "2024-02-10", dueDate: "2024-02-13", isAllDay: true, ...patch,
  });
  const saved: Task[] = [], cancelled: boolean[] = [];
  quickDate(panel, task, today, next => saved.push(next), () => cancelled.push(true));
  const button = (label: string) => panel.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')!;
  const input = (name: string) => panel.querySelector<HTMLInputElement>('input[name="' + name + '"]')!;
  const set = (name: string, value: string) => {
    input(name).value = value;
    input(name).dispatchEvent(new window.Event("input", { bubbles: true }));
    input(name).dispatchEvent(new window.Event("change", { bubbles: true }));
  };
  const error = () => panel.querySelector('[role="alert"]')!.textContent;
  const apply = () => button("应用").click();
  return { window, panel, task, button, input, set, error, apply, saved, cancelled };
}

test("快捷按钮平移带时刻的完整跨度，明天可落在闰日，下周一不会选到今天", t => {
  const { button, saved, task } = setup(t, {
    isAllDay: false, startDate: "2023-12-31T23:15", dueDate: "2024-01-02T00:00",
    repeatFlag: "RRULE:FREQ=WEEKLY",
  });
  button("今天").click();
  button("明天").click();
  button("下周一").click();
  assert.deepEqual(saved, [
    { ...task, startDate: "2024-02-28T23:15", dueDate: "2024-03-01T00:00" },
    { ...task, startDate: "2024-02-29T23:15", dueDate: "2024-03-02T00:00" },
    { ...task, startDate: "2024-03-04T23:15", dueDate: "2024-03-06T00:00" },
  ]);
  for (const today of ["2024-12-29", "2024-12-30"]) {
    const week = setup(t, { startDate: "", dueDate: "" }, today);
    week.button("下周一").click();
    assert.equal(week.saved[0].startDate, today.endsWith("29") ? "2024-12-30" : "2025-01-06");
    assert.equal(week.saved[0].dueDate, "");
  }
});

test("全天日期显示含结束当天，平移跨月保留天数，手动指定的结束日期优先", t => {
  const { input, set, apply, saved, task } = setup(t);
  assert.equal(input("end").value, "2024-02-12");
  assert.ok(input("allDay").checked && input("startTime").hidden);
  apply();
  set("start", "2024-02-28");
  assert.equal(input("end").value, "2024-03-01");
  apply();
  set("end", "2024-03-06");
  set("start", "2024-03-03");
  apply();
  set("end", "");
  set("start", "2024-04-04");
  apply();
  assert.deepEqual(saved, [
    task,
    { ...task, startDate: "2024-02-28", dueDate: "2024-03-02" },
    { ...task, startDate: "2024-03-03", dueDate: "2024-03-07" },
    { ...task, startDate: "2024-04-04", dueDate: "" },
  ]);
});

test("滴答两种单日表示法均可无损保存，截止日独立于开始日期", t => {
  for (const dueDate of ["2024-02-10", "2024-02-11"]) {
    const { input, saved, task, set, apply } = setup(t, { dueDate });
    assert.equal(input("end").value, "2024-02-10");
    apply();
    assert.deepEqual(saved[0], task);
    set("start", "2024-02-29");
    apply();
    assert.equal(saved[1].dueDate, dueDate === task.startDate ? "2024-02-29" : "2024-03-01");
  }
  for (const suffix of ["", "T18:15"]) {
    const { button, input, set, saved, task, apply } = setup(t, {
      startDate: "", dueDate: "2024-02-10" + suffix, isAllDay: !suffix,
    });
    assert.equal(input("start").value, "");
    assert.equal(input("end").value, "2024-02-10");
    assert.ok(input("startTime").disabled && !input("endTime").disabled);
    button("明天").click();
    set("end", "2024-04-30");
    apply();
    assert.deepEqual(saved, [
      { ...task, dueDate: "2024-02-29" + suffix },
      { ...task, dueDate: "2024-04-30" + suffix },
    ]);
  }
});

test("跨午夜范围切换全天再切回，保留原时刻与实际结束日", t => {
  const { input, task, set, saved, apply } = setup(t, {
    isAllDay: false, startDate: "2024-02-29T20:00", dueDate: "2024-03-01T00:00",
  });
  input("allDay").click();
  assert.equal(input("end").value, "2024-02-29");
  apply();
  assert.deepEqual(saved[0], { ...task, startDate: "2024-02-29", dueDate: "2024-03-01", isAllDay: true });
  input("allDay").click();
  apply();
  assert.deepEqual(saved[1], task);
  set("start", "2024-12-31");
  apply();
  assert.deepEqual(saved[2], { ...task, startDate: "2024-12-31T20:00", dueDate: "2025-01-01T00:00" });
});

test("无日期任务可指定起止时刻，拦截倒置范围和缺失时刻，修正后可保存", t => {
  const { input, task, set, saved, error, apply } = setup(t, { startDate: "", dueDate: "" });
  set("start", "2024-04-03");
  set("end", "2024-04-02");
  apply();
  assert.match(error()!, /不能早于/);
  input("allDay").click();
  assert.ok(!input("startTime").hidden && !input("endTime").hidden);
  assert.ok(!input("startTime").disabled && !input("endTime").disabled);
  set("end", "2024-04-03");
  set("startTime", "16:00");
  set("endTime", "15:00");
  apply();
  assert.match(error()!, /不能早于/);
  set("endTime", "");
  apply();
  assert.match(error()!, /时间/);
  assert.equal(saved.length, 0);
  set("endTime", "16:30");
  assert.equal(error(), "");
  apply();
  assert.deepEqual(saved, [
    { ...task, startDate: "2024-04-03T16:00", dueDate: "2024-04-03T16:30", isAllDay: false },
  ]);
});

test("可清除普通任务日期，重复任务禁止通过按钮或清空输入移除日期", t => {
  const plain = setup(t);
  plain.button("清除日期").click();
  assert.deepEqual(plain.saved, [{ ...plain.task, startDate: "", dueDate: "" }]);
  const repeat = setup(t, { repeatFlag: "RRULE:FREQ=DAILY" });
  assert.ok(repeat.button("清除日期").disabled);
  repeat.button("清除日期").click();
  repeat.set("start", "");
  repeat.set("end", "");
  repeat.apply();
  assert.match(repeat.error()!, /重复任务/);
  assert.equal(repeat.saved.length, 0);
});

test("取消及面板内的 Escape 只退出日期编辑，不触发保存或关闭外层详情", t => {
  const { window, panel, saved, cancelled, set, input, button } = setup(t);
  let outer = false;
  panel.parentElement!.onkeydown = () => { outer = true; };
  set("start", "2025-01-01");
  button("取消").click();
  input("start").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(outer, false);
  assert.equal(cancelled.length, 2);
  assert.equal(saved.length, 0);
});
