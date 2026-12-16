import { t } from "./i18n";

// Obsidian stores floating dates and local minutes. Dida stores instants, even
// for an all-day task whose midnight belongs to a different time zone.
const formatters = new Map<string, Intl.DateTimeFormat>();

function wallTime(date: Date, timeZone: string): string {
  // Imported calendars can carry a fixed GMT offset instead of an IANA name.
  const fixed = /^(?:GMT|UTC)?([+-])(\d{1,2})(?::?([0-5]\d))?$/i.exec(timeZone);
  if (fixed && Number(fixed[2]) < 24) {
    const minutes = (Number(fixed[2]) * 60 + Number(fixed[3] || 0)) * (fixed[1] === "+" ? 1 : -1);
    return new Date(date.getTime() + minutes * 60_000).toISOString().slice(0, 16);
  }
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit",
    });
    formatters.set(timeZone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function fromDidaDate(value: unknown, allDay: boolean, zone: string): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new Error(t("滴答任务日期格式无效", "Invalid date format in a Dida365 task."));
  if (allDay && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  if (Number.isNaN(date.valueOf())) throw new Error(t("无法解析滴答任务时间", "Could not read the task time from Dida365."));
  return allDay ? wallTime(date, zone).slice(0, 10) : wallTime(date, localZone());
}

export function toDidaDate(value: string, allDay: boolean, zone: string): string | null {
  if (!value) return null;
  const local = allDay ? value + "T00:00" : value;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) {
    throw new Error(t("日期格式与全天设置不符", "The date format does not match the all-day setting."));
  }
  // Re-evaluate at the target instant because the offset can change during DST.
  const target = Date.parse(local + "Z");
  let date = new Date(allDay ? target : Date.parse(local));
  const timeZone = allDay ? zone : localZone();
  for (let i = 0; i < 3; i++) {
    const actual = wallTime(date, timeZone);
    if (actual === local) return date.toISOString().slice(0, 19) + "+0000";
    date = new Date(date.valueOf() + target - Date.parse(actual + "Z"));
  }
  throw new Error(t("该时区内不存在这个日期或时间", "This date or time does not exist in the selected time zone."));
}
