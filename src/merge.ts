import { t } from "./i18n";
import type { ChecklistItem, Task } from "./model";
import { addDays } from "./calendar-dates";

// Dates form one unit. Combining one device's start and the other's end can
// turn a valid date range into an impossible one.
const groups = {
  title: ["title"], content: ["content"], project: ["projectId"],
  schedule: ["startDate", "dueDate", "isAllDay", "timeZone", "repeatFlag"],
  priority: ["priority"], tags: ["tags"], status: ["status"],
  parent: ["parentId"], items: ["items"],
} as const;
export type Field = keyof typeof groups;
export const labels: Record<Field, string> = {
  get title() { return t("标题", "Title"); },
  get content() { return t("描述", "Description"); },
  get project() { return t("清单", "List"); },
  get schedule() { return t("日期与重复规则", "Dates and recurrence"); },
  get priority() { return t("优先级", "Priority"); },
  get tags() { return t("标签", "Tags"); },
  get status() { return t("状态", "Status"); },
  get parent() { return t("父任务", "Parent task"); },
  get items() { return t("检查项", "Checklist items"); },
};

function equalItems(a: ChecklistItem[] = [], b: ChecklistItem[] = []) {
  return a.length === b.length && a.every((item, i) => {
    const other = b[i];
    return (item.id === other.id || item.id.startsWith("local-") || other.id.startsWith("local-"))
      && item.title === other.title && item.status === other.status;
  });
}

// Merge independent checklist edits by server ID without losing any of
// Dida's per-item date, sort order or completion metadata.
function mergeItems(base: ChecklistItem[], local: ChecklistItem[], remote: ChecklistItem[]) {
  const old = new Map(base.map(item => [item.id, item]));
  const ours = new Map(local.map(item => [item.id, item]));
  const merged: ChecklistItem[] = [];
  for (const item of remote) {
    const prior = old.get(item.id);
    const edit = ours.get(item.id);
    ours.delete(item.id);
    if (!prior) {
      if (edit && !equalItems([edit], [item])) return null;
      merged.push(item);
    } else if (!edit) {
      if (!equalItems([item], [prior])) return null;
    } else {
      if (edit.title !== prior.title && item.title !== prior.title && edit.title !== item.title) return null;
      merged.push({ ...item, title: edit.title === prior.title ? item.title : edit.title,
        status: edit.status === prior.status ? item.status : edit.status });
    }
  }
  for (const item of ours.values()) {
    const prior = old.get(item.id);
    if (prior && !equalItems([item], [prior])) return null;
    if (!prior) merged.push(item);
  }
  return merged;
}

const fields = Object.keys(groups) as Field[];
const equal = (a: Task, b: Task, field: Field) => groups[field].every(key => {
  if (key === "parentId") return (a.parentId || "") === (b.parentId || "");
  if (key === "items") return equalItems(a.items, b.items);
  if (key === "content") return a.content.replace(/\r\n/g, "\n") === b.content.replace(/\r\n/g, "\n");
  if (key === "tags") {
    return JSON.stringify([...a.tags].sort()) === JSON.stringify([...b.tags].sort());
  }
  return a[key] === b[key];
});
export function differences(a: Task, b: Task): Field[] {
  return fields.filter(field => !equal(a, b, field));
}
export function same(a: Task, b: Task): boolean {
  return a.id === b.id && fields.every(field => equal(a, b, field));
}

export function merge(base: Task, local: Task, remote: Task) {
  const conflicts: Field[] = [];
  const mine = { ...remote };
  const theirs = { ...remote };
  for (const field of fields) {
    if (equal(base, local, field) || equal(local, remote, field)) continue;
    const conflict = !equal(base, remote, field);
    if (conflict && field === "items") {
      const list = mergeItems(base.items ?? [], local.items ?? [], remote.items ?? []);
      if (list) {
        mine.items = theirs.items = list;
        continue;
      }
    }
    if (conflict) conflicts.push(field);
    for (const key of groups[field]) {
      Object.assign(mine, { [key]: local[key] });
      if (!conflict) Object.assign(theirs, { [key]: local[key] });
    }
  }
  return { mine, theirs, conflicts };
}

export function reschedule(task: Task, date: string): Task {
  const start = (task.startDate || task.dueDate).slice(0, 10);
  if (!date) return { ...task, startDate: "", dueDate: "", isAllDay: true };
  if (!start) return { ...task, startDate: date, isAllDay: true };
  const days = (Date.parse(date) - Date.parse(start)) / 86400000;
  const shift = (value: string) => value && addDays(value.slice(0, 10), days) + value.slice(10);
  return { ...task, startDate: shift(task.startDate), dueDate: shift(task.dueDate) };
}

export function draft(projectId: string, date: string): Task {
  return {
    id: "local-" + crypto.randomUUID(), projectId, title: "", content: "",
    startDate: date, dueDate: "", isAllDay: true,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    priority: 0, tags: [], repeatFlag: "", status: 0,
  };
}
