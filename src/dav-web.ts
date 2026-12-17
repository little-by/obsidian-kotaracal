import type { ChecklistItem, Task } from "./model";
import { isJsonObject } from "./dav-client";
import { t } from "./i18n";

// One versioned document per task, never a copy of data.json or a vault file.
// Validate and whitelist at both boundaries, including checklist metadata.
const schema = "kotaracal.task.v1";
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
function invalid(): never {
  throw new Error(t("WebDAV 任务格式无效，已停止写入该清单。", "Invalid WebDAV task. Writes to this list stopped."));
}
function date(value: unknown): value is string {
  if (value === "") return true;
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d)?$/.test(value)) return false;
  const stamp = Date.parse(value + (value.length === 10 ? "T00:00Z" : "Z"));
  return !isNaN(stamp) && new Date(stamp).toISOString().startsWith(value);
}
function checklist(item: unknown): ChecklistItem {
  if (!isJsonObject(item) || typeof item.id !== "string" || !item.id || typeof item.title !== "string" ||
      (item.status !== 0 && item.status !== 1)) invalid();
  const { id, title, status } = item;
  return { id, title, status };
}
function taskData(task: unknown) {
  if (!isJsonObject(task)) invalid();
  const { title, content, startDate, dueDate, isAllDay, timeZone, priority, tags, repeatFlag, status, items } = task;
  if (typeof title !== "string" || !title.trim() || /[\r\n]/.test(title) ||
      typeof content !== "string" || !date(startDate) || !date(dueDate) || typeof isAllDay !== "boolean" ||
      [startDate, dueDate].some(d => d && (d.length === 10) !== isAllDay) ||
      (startDate && dueDate && dueDate < startDate) ||
      typeof timeZone !== "string" || typeof priority !== "number" || ![0, 1, 3, 5].includes(priority) ||
      !Array.isArray(tags) || !tags.every((tag: unknown): tag is string => typeof tag === "string" && !!tag.trim()) ||
      typeof repeatFlag !== "string" || typeof status !== "number" || ![0, 2, -1].includes(status) ||
      (items !== undefined && !Array.isArray(items))) invalid();
  return { title, content, startDate, dueDate, isAllDay, timeZone, priority, tags, repeatFlag, status,
    ...(items ? { items: items.map(checklist) } : {}) };
}

export function readWeb(text: string, filename: string) {
  let data: unknown;
  try { data = JSON.parse(text); } catch { invalid(); }
  if (!isJsonObject(data) || data.schema !== schema || typeof data.uid !== "string" || !uuid.test(data.uid) ||
      filename !== "kotaracal-" + data.uid + ".json" ||
      (data.parentUid !== undefined && (typeof data.parentUid !== "string" || !uuid.test(data.parentUid)))) invalid();
  return { uid: data.uid, parentUid: data.parentUid, task: taskData(data.task) };
}

export function writeWeb(task: Task, uid: string, parentUid?: string) {
  if (!uuid.test(uid) || (parentUid !== undefined && !uuid.test(parentUid))) invalid();
  return JSON.stringify({ schema, uid, parentUid, task: taskData(task) }, null, 2);
}
