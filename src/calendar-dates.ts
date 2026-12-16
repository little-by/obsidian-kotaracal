import type { Task } from "./model";
import { locale } from "./i18n";

// Calendar arithmetic on civil dates must not depend on the offset of the host
// time zone. Only "today" and the clock are read from the local Date.
export function localDay(now: Date): string {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")].join("-");
}

function civil(day: string): Date {
  return new Date(day + "T00:00:00Z");
}

function key(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const date = civil(day);
  date.setUTCDate(date.getUTCDate() + n);
  return key(date);
}

function firstOfMonth(day: string): string {
  return day.slice(0, 7) + "-01";
}

export function addMonths(day: string, n: number): string {
  const first = civil(firstOfMonth(day));
  first.setUTCMonth(first.getUTCMonth() + n + 1, 0);
  first.setUTCDate(Math.min(first.getUTCDate(), Number(day.slice(-2))));
  return key(first);
}

export function weekday(day: string): number {
  return (civil(day).getUTCDay() + 6) % 7;
}

export function weekDays(day: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(day, i - weekday(day)));
}

export function monthDays(day: string, includeNeighbours: boolean): string[] {
  const first = firstOfMonth(day);
  const total = Number(addDays(addMonths(first, 1), -1).slice(-2));
  const offset = includeNeighbours ? weekday(first) : 0;
  const count = includeNeighbours ? Math.ceil((offset + total) / 7) * 7 : total;
  return Array.from({ length: count }, (_, i) => addDays(first, i - offset));
}

export interface Span {
  task: Task;
  /** Calendar placement only. An unscheduled task keeps its own empty dates. */
  dateSource?: Task;
  first: string;
  last: string;
  startTime: string;
  endTime: string;
}

export function taskSpan(task: Task): Span {
  const start = task.startDate || task.dueDate;
  const first = start.slice(0, 10);
  let last = task.dueDate.slice(0, 10) || first;
  const startTime = task.isAllDay ? "" : start.slice(11, 16);
  const endTime = task.isAllDay ? "" : task.dueDate.slice(11, 16);
  if (last > first && (task.isAllDay || endTime === "00:00")) last = addDays(last, -1);
  return { task, first, last: last < first ? first : last, startTime, endTime };
}

const byTitle = {
  "zh-CN": new Intl.Collator("zh-CN"),
  "en-US": new Intl.Collator("en-US"),
};

function byTime(a: Span, b: Span): number {
  return Number(!!a.task.status) - Number(!!b.task.status) ||
    a.startTime.localeCompare(b.startTime) || b.task.priority - a.task.priority ||
    byTitle[locale()].compare(a.task.title, b.task.title);
}

export function spansByDay(events: Span[], days: string[]): Map<string, Span[]> {
  const spans = events.filter(e => e.first <= days[days.length - 1] && e.last >= days[0]).sort(byTime);
  // Bound expansion by visible dates, even when a task spans several years.
  return new Map(days.map(day => [day, spans.filter(span => day >= span.first && day <= span.last)]));
}

export function todayAgenda(events: Span[], now: Date) {
  const today = localDay(now);
  const clock = today + "T" + String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  const overdue: Span[] = [];
  const current: Span[] = [];
  for (const span of events) {
    const { first, last } = span;
    const task = span.dateSource ?? span.task;
    if (!first || first > today) continue;
    const deadline = task.dueDate || task.startDate;
    if (!task.status && (last < today || (!task.isAllDay && deadline < clock))) {
      overdue.push(span);
    } else if (last >= today) {
      current.push(span);
    }
  }
  overdue.sort((a, b) => a.last.localeCompare(b.last) || byTime(a, b));
  return { overdue, current: current.sort(byTime) };
}

export function draggedStart(first: string, grabbedDay: string, targetDay: string): string {
  const shift = (civil(targetDay).getTime() - civil(grabbedDay).getTime()) / 86400000;
  return addDays(first, shift);
}
