import { localZone } from "./api-dates";
import { isJsonObject } from "./dav-client";
import { t } from "./i18n";
import type { ChecklistItem, Task } from "./model";

type Todo = { uid: string; parentUid?: string; task: Omit<Task, "id" | "projectId" | "parentId"> };
type Property = { raw: string; name: string; params: Map<string, string>; value: string };
type Document = { before: string[]; fields: Property[]; after: string[] };

const checklist = "X-KOTARACAL-CHECKLIST";
const zoneHint = "X-KOTARACAL-TIMEZONE";
const noDateTime = "X-KOTARACAL-UNDATED-TIMED";

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error(t("CalDAV 任务格式无效或暂不支持，已暂停同步此清单。",
    "Invalid or unsupported CalDAV task. Stopped syncing this list."));
}

const escapeText = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\r\n?|\n/g, "\\n");
const unescapeText = (s: string) => s.replace(/\\([\\;,nN])/g, (_, c: string) => /[nN]/.test(c) ? "\n" : c);

// Fold by UTF-8 bytes, including the space that introduces a continuation.
function fold(line: string) {
  check(!/[\0\r\n]/.test(line));
  const parts: string[] = [];
  let start = 0, offset = 0, bytes = 0;
  for (const c of line) {
    const n = c.codePointAt(0)!;
    const width = n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4;
    if (bytes + width > 75) {
      parts.push(line.slice(start, offset));
      start = offset;
      bytes = 1;
    }
    offset += c.length;
    bytes += width;
  }
  parts.push(line.slice(start));
  return parts.join("\r\n ");
}

// Delimiters inside quoted parameters (e.g. ALTREP="cid:...") are literal.
function property(raw: string): Property {
  const params = new Map<string, string>();
  let start = 0, name = "", quoted = false;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '"') quoted = !quoted;
    if (quoted || (raw[i] !== ":" && raw[i] !== ";")) continue;
    const piece = raw.slice(start, i);
    if (!start) {
      check(/^[\w-]+$/.test(piece));
      name = piece.toUpperCase();
    } else {
      const pos = piece.indexOf("="), key = piece.slice(0, pos).toUpperCase();
      check(pos > 0 && !params.has(key));
      params.set(key, piece.slice(pos + 1).replace(/^"(.*)"$/, "$1"));
    }
    if (raw[i] === ":") return { raw, name, params, value: raw.slice(i + 1) };
    start = i + 1;
  }
  check(false);
}

// Only the direct properties of the single VTODO are editable. VTIMEZONE,
// VALARM and unrelated extension components must survive the PUT intact.
function parse(source: string): Document | null {
  check(!/\0|\r(?!\n)/.test(source));
  const lines = source.replace(/^\uFEFF/, "").replace(/\r?\n[ \t]/g, "").split(/\r?\n/).filter(Boolean);
  check(lines[0]?.toUpperCase() === "BEGIN:VCALENDAR" && lines.at(-1)?.toUpperCase() === "END:VCALENDAR");
  const stack: string[] = [], fields: Property[] = [];
  let begin = -1, suffix = -1, incompatible = false;
  for (const [i, raw] of lines.entries()) {
    const prop = property(raw);
    if (prop.name === "BEGIN" || prop.name === "END") {
      check(!prop.params.size && /^[\w-]+$/.test(prop.value));
      const type = prop.value.toUpperCase();
      if (prop.name === "END") {
        check(stack.pop() === type && (stack.length || i === lines.length - 1));
        if (type === "VTODO" && suffix < 0) suffix = i;
        continue;
      }
      if (type === "VCALENDAR") check(i === 0);
      if (["VEVENT", "VFREEBUSY", "VJOURNAL", "VTIMEZONE"].includes(type)) check(stack.length === 1);
      if (type === "VTODO") {
        check(stack.length === 1 && begin < 0);
        begin = i;
      } else if (stack.length === 1 && type !== "VTIMEZONE") incompatible = true;
      if (stack.at(-1) === "VTODO" && suffix < 0) suffix = i;
      stack.push(type);
    } else if (stack.at(-1) === "VTODO") {
      check(suffix < 0 && prop.name !== "RECURRENCE-ID");
      fields.push(prop);
    } else if (stack.length === 1 && (prop.name === "METHOD" ||
        (prop.name === "VERSION" && prop.value !== "2.0"))) incompatible = true;
  }
  check(!stack.length);
  if (begin < 0) return null;
  check(!incompatible && suffix > begin);
  return { before: lines.slice(0, begin + 1), fields, after: lines.slice(suffix) };
}

const parentLink = (p: Property) => p.name === "RELATED-TO" &&
  (p.params.get("RELTYPE") || "PARENT").toUpperCase() === "PARENT";
function single(fields: Property[], key: string) {
  const matches = fields.filter(p => key === "RELATED-TO" ? parentLink(p) : p.name === key);
  check(matches.length <= 1 && !matches[0]?.params.has("ENCODING"));
  return matches[0] as Property | undefined;
}

function categories(value: string) {
  const result: string[] = [];
  let start = 0;
  for (let i = 0; i <= value.length; i++) {
    if (value[i] === "\\") { check(++i < value.length); continue; }
    if (i === value.length || value[i] === ",") {
      if (i > start) result.push(unescapeText(value.slice(start, i)));
      start = i + 1;
    }
  }
  return result;
}

function items(value: string): ChecklistItem[] {
  let rows: unknown;
  try { rows = JSON.parse(value); } catch { check(false); }
  check(Array.isArray(rows));
  const ids = new Set<string>();
  return rows.map((row: unknown) => {
    check(isJsonObject(row));
    const { id, title, status } = row;
    check(typeof id === "string" && /^[\w-]+$/.test(id) && !ids.has(id));
    ids.add(id);
    check(typeof title === "string" && title.trim() && (status === 0 || status === 1));
    for (const [key, item] of Object.entries(row)) {
      if (key === "id" || key === "title" || key === "status") continue;
      if (key === "sortOrder") check(Number.isFinite(item));
      else if (key === "isAllDay") check(typeof item === "boolean");
      else check(["timeZone", "startDate", "completedTime"].includes(key) && typeof item === "string");
    }
    return { ...row, id, title, status };
  });
}

const formats = new Map<string, Intl.DateTimeFormat>();
function wall(date: Date, zone: string) {
  if (zone === "UTC") return date.toISOString().slice(0, 16);
  try {
    let format = formats.get(zone);
    if (!format) {
      format = new Intl.DateTimeFormat("en-CA", { timeZone: zone, hourCycle: "h23",
        year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      if (formats.size >= 64) formats.clear();
      formats.set(zone, format);
    }
    const fields = Object.fromEntries(format.formatToParts(date).map(p => [p.type, p.value]));
    return fields.year + "-" + fields.month + "-" + fields.day + "T" + fields.hour + ":" + fields.minute;
  } catch { check(false); }
}

// Task times are local civil minutes. Map a named-zone wall time to an instant
// without assuming its current UTC offset also applies on the scheduled day.
function zoned(civil: string, zone: string) {
  const target = Date.parse(civil + "Z");
  let instant = target;
  for (let i = 0; i < 4; i++) {
    const projected = wall(new Date(instant), zone);
    if (projected === civil) return new Date(instant);
    instant += target - Date.parse(projected + "Z");
  }
  check(false); // Nonexistent minute during a spring-forward transition.
}

function readDate(p?: Property) {
  if (!p) return "";
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})([0-5]\d)(Z)?)?$/i.exec(p.value);
  check(match);
  const [, y, m, d, h, min, , utc] = match, zone = p.params.get("TZID");
  const kind = p.params.get("VALUE")?.toUpperCase();
  check(!kind || kind === (h ? "DATE-TIME" : "DATE"));
  check(!zone || (h && !utc));
  const day = y + "-" + m + "-" + d;
  const civil = day + "T" + (h ? h + ":" + min : "00:00");
  const date = new Date(civil + "Z");
  check(Number.isFinite(date.valueOf()) && wall(date, "UTC") === civil);
  if (!h) return day;
  if (!zone && !utc) return civil;
  return wall(zone ? zoned(civil, zone) : date, localZone());
}

function dateLine(name: string, value: string, allDay: boolean, prior?: Property) {
  const day = value.slice(0, 10).replace(/-/g, "");
  if (allDay) {
    check(/^\d{4}-\d{2}-\d{2}$/.test(value) && readDate(property(name + ";VALUE=DATE:" + day)) === value);
    return name + ";VALUE=DATE:" + day;
  }
  check(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value));
  const instant = new Date(value);
  check(Number.isFinite(instant.valueOf()) && wall(instant, localZone()) === value);
  const zone = prior?.params.get("TZID");
  const floating = prior?.value.includes("T") && !prior.value.endsWith("Z") && !zone;
  const local = floating ? value : wall(instant, zone || "UTC");
  return name + (zone ? ";TZID=" + zone : "") + ":" + local.replace(/[-:]/g, "") + "00" + (zone || floating ? "" : "Z");
}

function rule(value: string) {
  const keys = new Set<string>();
  for (const part of value.split(";")) {
    const match = /^([\w-]+)=([\w,+-]+)$/.exec(part);
    check(match);
    const key = match[1].toUpperCase();
    check(!keys.has(key));
    if (key === "FREQ") check(/^(SECONDLY|MINUTELY|HOURLY|DAILY|WEEKLY|MONTHLY|YEARLY)$/i.test(match[2]));
    keys.add(key);
  }
  check(keys.has("FREQ") && !(keys.has("COUNT") && keys.has("UNTIL")));
  return "RRULE:" + value;
}

function decode({ fields }: Document): Todo {
  const get = (key: string) => single(fields, key);
  const text = (key: string) => unescapeText(get(key)?.value ?? "");
  const uid = text("UID"), parentUid = text("RELATED-TO");
  check(uid.trim() && !/[\r\n]/.test(uid + parentUid) && uid !== parentUid);
  const start = get("DTSTART"), due = get("DUE");
  const startDate = readDate(start), dueDate = readDate(due), date = startDate || dueDate;
  check(!startDate || !dueDate || (startDate.length === dueDate.length && dueDate >= startDate));
  check(!get("DURATION") || (start && !due));
  const first = start ?? due;
  const timeZone = text(zoneHint) || first?.params.get("TZID") || (first?.value.endsWith("Z") ? "UTC" : localZone());
  const priority = text("PRIORITY") || "0";
  check(/^[0-9]$/.test(priority));
  const status = text("STATUS").toUpperCase();
  check(["", "NEEDS-ACTION", "IN-PROCESS", "COMPLETED", "CANCELLED"].includes(status));
  const completed = status === "COMPLETED" || (!status && (get("COMPLETED") || text("PERCENT-COMPLETE") === "100"));
  const rr = get("RRULE"), title = text("SUMMARY");
  return {
    uid, ...(parentUid && { parentUid }),
    task: {
      title: title.trim() ? title : uid, content: text("DESCRIPTION"), startDate, dueDate, timeZone,
      isAllDay: date ? date.length === 10 : text(noDateTime) !== "TRUE",
      priority: priority === "0" ? 0 : +priority < 5 ? 5 : +priority === 5 ? 3 : 1,
      status: status === "CANCELLED" ? -1 : completed ? 2 : 0, repeatFlag: rr ? rule(rr.value) : "",
      tags: fields.filter(p => p.name === "CATEGORIES").flatMap(p => categories(p.value)),
      ...(get(checklist) && { items: items(text(checklist)) }),
    },
  };
}

export function readTodo(text: string): Todo | null {
  const doc = parse(text);
  return doc ? decode(doc) : null;
}

export function writeTodo(task: Task, uid: string, parentUid?: string, previous?: string): string {
  const original = previous === undefined ? null : parse(previous);
  check(previous === undefined || original);
  const old = original && decode(original);
  check((!old || old.uid === uid) && uid.trim() && uid !== parentUid && !/[\0\r\n]/.test(uid + (parentUid || "")));
  check(task.title.trim() && [0, 1, 3, 5].includes(task.priority) && [-1, 0, 2].includes(task.status));
  const prior = old?.task, fields = original?.fields ?? [];
  const changed = new Set<string>(), output: string[] = [];
  const replace = (key: string, line?: string) => { changed.add(key); if (line) output.push(line); };
  const now = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
  replace("DTSTAMP", "DTSTAMP:" + now);
  replace("LAST-MODIFIED", "LAST-MODIFIED:" + now);
  if (!old) replace("UID", "UID:" + escapeText(uid));
  if (parentUid !== old?.parentUid) replace("RELATED-TO", parentUid && "RELATED-TO;RELTYPE=PARENT:" + escapeText(parentUid));
  if (task.title !== prior?.title) replace("SUMMARY", "SUMMARY:" + escapeText(task.title));
  if (task.content !== prior?.content) replace("DESCRIPTION", task.content && "DESCRIPTION:" + escapeText(task.content));
  if (task.priority !== prior?.priority) {
    const priority = task.priority === 5 ? 1 : task.priority === 3 ? 5 : task.priority === 1 ? 9 : 0;
    replace("PRIORITY", "PRIORITY:" + priority);
  }
  if (task.status !== prior?.status) {
    replace("STATUS", "STATUS:" + (task.status === 2 ? "COMPLETED" : task.status === -1 ? "CANCELLED" : "NEEDS-ACTION"));
    replace("COMPLETED", task.status === 2 ? "COMPLETED:" + now : "");
    replace("PERCENT-COMPLETE", task.status === 2 ? "PERCENT-COMPLETE:100" : "PERCENT-COMPLETE:0");
  }
  if (JSON.stringify(task.tags) !== JSON.stringify(prior?.tags)) {
    check(task.tags.every(tag => tag.trim()));
    replace("CATEGORIES", task.tags.length ? "CATEGORIES:" + task.tags.map(escapeText).join(",") : "");
  }
  if (JSON.stringify(task.items) !== JSON.stringify(prior?.items)) {
    const json = JSON.stringify(task.items ?? []);
    replace(checklist, items(json).length ? checklist + ":" + escapeText(json) : "");
  }
  if (task.repeatFlag !== prior?.repeatFlag) {
    check(!task.repeatFlag || task.repeatFlag.startsWith("RRULE:"));
    replace("RRULE", task.repeatFlag && rule(task.repeatFlag.slice(6)));
  }
  if (task.startDate !== prior?.startDate || task.dueDate !== prior?.dueDate || task.timeZone !== prior?.timeZone ||
      task.isAllDay !== prior?.isAllDay) {
    check(!fields.some(p => ["DURATION", "RDATE", "EXDATE"].includes(p.name)));
    check(!task.startDate || !task.dueDate || task.startDate <= task.dueDate);
    check(!task.repeatFlag || task.startDate || task.dueDate);
    for (const [key, field] of [["DTSTART", "startDate"], ["DUE", "dueDate"]] as const) {
      if (task[field] === prior?.[field] && task.isAllDay === prior.isAllDay) continue;
      replace(key, task[field] && dateLine(key, task[field], task.isAllDay, single(fields, key)));
    }
    replace(zoneHint, task.timeZone && zoneHint + ":" + escapeText(task.timeZone));
    replace(noDateTime, !task.startDate && !task.dueDate && !task.isAllDay ? noDateTime + ":TRUE" : "");
  }
  const before = original?.before ?? ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KotaraCal//Tasks//EN", "BEGIN:VTODO"];
  const kept = fields.filter(p => !changed.has(p.name) || (p.name === "RELATED-TO" && !parentLink(p)));
  return [...before, ...kept.map(p => p.raw), ...output, ...(original?.after ?? ["END:VTODO", "END:VCALENDAR"])]
    .map(fold).join("\r\n") + "\r\n";
}
