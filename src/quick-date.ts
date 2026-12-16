import { addDays, weekday } from "./calendar-dates";
import { t } from "./i18n";
import { reschedule } from "./merge";
import type { Task } from "./model";

/** An inline editor for the task's own dates, independent of its placement
 * under a scheduled ancestor. The caller owns saving and closing the panel. */
export function quickDate(
  container: HTMLElement, task: Task, today: string, save: (next: Task) => void, cancel: () => void,
): void {
  const doc = container.ownerDocument;
  container.classList.add("dc-quick-date");
  const form = doc.createElement("form");
  form.setAttribute("aria-label", t("调整任务日期", "Change task date"));
  form.noValidate = true;
  container.replaceChildren(form);

  function row(className: string) {
    const el = doc.createElement("div");
    el.className = className;
    form.append(el);
    return el;
  }
  function button(parent: HTMLElement, text: string, run?: () => void) {
    const el = doc.createElement("button");
    el.type = run ? "button" : "submit";
    el.textContent = text;
    el.setAttribute("aria-label", text);
    if (run) el.onclick = run;
    parent.append(el);
    return el;
  }
  function input(parent: HTMLElement, name: string, type: string, title: string) {
    const el = doc.createElement("input");
    el.name = name;
    el.type = type;
    el.setAttribute("aria-label", title);
    parent.append(el);
    return el;
  }

  const presets = row("dc-quick-presets");
  const choose = (name: string, day: string) => {
    button(presets, name, () => save(reschedule(task, day))).title = day;
  };
  choose(t("今天", "Today"), today);
  choose(t("明天", "Tomorrow"), addDays(today, 1));
  choose(t("下周一", "Next Monday"), addDays(today, 7 - weekday(today)));
  const label = doc.createElement("label");
  const all = input(label, "allDay", "checkbox", t("全天", "All day"));
  all.checked = task.isAllDay || !(task.startDate || task.dueDate);
  label.append(t("全天", "All day"));
  presets.append(label);

  function fields(name: string, title: string, value: string, time: string) {
    const group = row("dc-quick-fields");
    const caption = doc.createElement("span");
    caption.textContent = title;
    group.append(caption);
    const day = input(group, name, "date", title + t("日期", " date"));
    day.value = value.slice(0, 10);
    const clock = input(group, name + "Time", "time", title + t("时间", " time"));
    clock.value = value.slice(11, 16) || time;
    return { caption, day, clock };
  }
  const start = fields("start", t("开始", "Start"), task.startDate, "09:00");
  const end = fields("end", t("结束", "End"), task.dueDate, "10:00");
  const first = start.day.value;
  // Dida usually sends the exclusive next day for all-day ranges. It can
  // also send identical endpoints for a single day, or only a deadline.
  const sameDay = task.isAllDay && !!first && task.startDate === task.dueDate;
  if (all.checked && first && end.day.value > first) end.day.value = addDays(end.day.value, -1);

  const error = row("dc-quick-error");
  error.setAttribute("role", "alert");
  const actions = row("dc-quick-actions");
  const clear = button(actions, t("清除日期", "Clear date"), () => {
    if (!task.repeatFlag) save(reschedule(task, ""));
  });
  clear.disabled = !!task.repeatFlag;
  if (clear.disabled) clear.title = t("重复任务需要日期", "Recurring tasks need a date");
  button(actions, t("取消", "Cancel"), cancel);
  button(actions, t("应用", "Apply")).className = "dc-quick-apply";

  // Changing only the start date moves the entire range. An explicitly
  // edited end (including a blank end) takes precedence over that default.
  const last = end.day.value;
  let expected = last;
  let edited = false;
  let midnight = false;
  const shiftEnd = () => {
    if (!first || !last || !start.day.value || edited || end.day.value !== expected) return;
    const shifted = reschedule({ ...task, startDate: first, dueDate: last }, start.day.value);
    end.day.value = expected = midnight ? addDays(shifted.dueDate, -1) : shifted.dueDate;
  };
  const display = () => {
    form.classList.toggle("dc-quick-all", all.checked);
    start.clock.hidden = end.clock.hidden = all.checked;
    start.clock.disabled = !start.day.value;
    end.clock.disabled = !end.day.value;
    end.caption.textContent = all.checked ? t("结束（含当天）", "End (inclusive)") : t("结束", "End");
  };
  display();
  start.day.oninput = start.day.onchange = () => { shiftEnd(); display(); };
  end.day.oninput = end.day.onchange = () => { edited = true; display(); };
  all.onchange = () => {
    // A timed range ending at midnight occupies the preceding day.
    const until = end.day.value;
    if (all.checked && start.day.value && until > start.day.value && end.clock.value === "00:00") {
      end.day.value = expected = addDays(until, -1);
      midnight = true;
    } else if (!all.checked && midnight) {
      if (until && start.day.value) end.day.value = expected = addDays(until, 1);
      midnight = false;
    }
    display();
  };
  form.oninput = () => { error.textContent = ""; };
  form.onkeydown = event => {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  };
  form.onsubmit = event => {
    event.preventDefault();
    shiftEnd();
    const from = start.day.value, to = end.day.value;
    for (const { day, clock } of [start, end]) {
      if (!day.validity.valid || (day.value && day.value.length !== 10)) {
        error.textContent = t("请填写有效日期。", "Enter a valid date.");
        return;
      }
      if (day.value && !all.checked && (!clock.value || !clock.validity.valid)) {
        error.textContent = t("请填写有效时间。", "Enter a valid time.");
        return;
      }
    }
    if (!from && !to) {
      if (task.repeatFlag) error.textContent = t("重复任务需要日期。", "Recurring tasks need a date.");
      else save(reschedule(task, ""));
      return;
    }
    const startDate = from && (all.checked ? from : from + "T" + start.clock.value);
    let dueDate = to && (all.checked ? to : to + "T" + end.clock.value);
    if (startDate && dueDate && dueDate < startDate) {
      error.textContent = t("结束时间不能早于开始时间。", "The end can’t be earlier than the start.");
      return;
    }
    if (all.checked && from && to && !(sameDay && from === to)) dueDate = addDays(to, 1);
    save({ ...task, startDate, dueDate, isAllDay: all.checked });
  };
}
