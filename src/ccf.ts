import { localDay } from "./calendar-dates";
import { ccfSlotKey } from "./ccf-match";
import { isEnglish, t } from "./i18n";
import type { Task } from "./model";

export interface Venue {
  id: string;
  kind: "conference" | "journal";
  rank: "A" | "B" | "C";
  short: string;
  name: string;
  area: string;
  otherAreas?: string[];
  url: string;
}
export interface Deadline {
  id: string;
  year: number;
  deadline: string;
  zone: string;
  link: string;
  joint?: string;
  round?: string;
  abstract?: string;
  notification?: string;
}
export interface JournalInfo {
  link: string;
  submissionLink?: string;
  review?: string;
  reviewEn?: string;
  rolling?: boolean;
  closed?: boolean;
}
export interface CcfOptions {
  // Older subscriptions were defined over the A/B catalogue only.
  catalog?: "ABC";
  // By default newly listed venues are shown and exceptions are hidden.
  // In opt-in mode exceptions are the venues the user has selected.
  includeNew?: boolean;
  exceptions?: string[];
  history?: boolean;
  // Toolbar visibility is independent of subscriptions and weekly refresh.
  hidden?: boolean;
  weekly?: boolean;
  feed?: { fetched: number; events: Deadline[]; undated?: string[] };
  journals?: { asOf: string; events: Deadline[]; info: Record<string, JournalInfo> };
}
export interface CcfSlot {
  row: Deadline;
  day: string;
  time: string;
  past: boolean;
  review: string;
}
export interface CcfRecord {
  venue: Venue;
  slots: CcfSlot[];
  info?: JournalInfo;
}
export interface CcfOccurrence {
  record: CcfRecord;
  slot: CcfSlot;
  task: Task;
}
export type CcfLayer = ReadonlyMap<string, CcfOccurrence>;
const names: Record<string, string> = {
  "计算机体系结构/并行与分布计算/存储系统": "Architecture, parallel computing & storage",
  "计算机网络": "Computer networks", "网络与信息安全": "Network & information security",
  "软件工程/系统软件/程序设计语言": "Software engineering, systems & programming languages",
  "数据库/数据挖掘/内容检索": "Databases, data mining & retrieval", "计算机科学理论": "Computer science theory",
  "计算机图形学与多媒体": "Graphics & multimedia", "人工智能": "Artificial intelligence",
  "人机交互与普适计算": "HCI & ubiquitous computing", "交叉/综合/新兴": "Interdisciplinary & emerging fields",
};
export const areaName = (area: string) => isEnglish() ? names[area] ?? area : area;
export const areas = (v: Venue) => [v.area, ...(v.otherAreas ?? [])];
export const kindName = (v: Venue) => v.kind === "journal" ? t("期刊", "Journal") : t("会议", "Conference");
export const venueLinkLabel = (v: Venue) => v.url.startsWith("https://dblp.org/") ? "DBLP" : t("出版方", "Publisher");
export function seriesNote(id: string) {
  switch (id) {
    case "conf/apweb": case "conf/waim": return [t("APWeb 与 WAIM 在 2026、2027 年联合征稿。勾选任意一项即可，同时勾选只显示一次。", "APWeb and WAIM share the 2026 and 2027 calls. Select either or both to show each round once."), "https://conferences.sigappfr.org/apweb2027/call-for-papers/"];
    case "conf/asru": case "conf/slt": return [t("ASRU 和 SLT 的后续征稿请查 ASLI 2027。", "For the successor to ASRU and SLT, see ASLI 2027."), "https://2027.ieeeasli.org/call-for-papers/"];
    case "conf/icsr": return [t("ICSR 已并入 VARIABILITY，旧日期仅供参考。", "ICSR joined VARIABILITY. Previous dates are historical."), "https://conf.researchr.org/home/variability-2027"];
    case "conf/p2p": return [t("仅核实到 2013 年的征稿存档，之后还有其他届次。", "Only the 2013 call was verified. Later editions took place."), "https://dblp.org/db/conf/p2p/index.html"];
    case "conf/lisa": return [t("LISA 已停办，保留历史资料。", "LISA ended. Historical dates only."), "https://www.usenix.org/publications/loginonline/thirty-five-years-lisa"];
    case "conf/vee": return [t("VEE 目前停办。", "VEE is inactive."), "https://www.sigplan.org/Conferences/"];
    case "conf/ipsn": return [t("IPSN 已并入 SenSys，请查 SenSys 征稿。", "IPSN merged into SenSys. See the SenSys call."), "https://sensys.acm.org/2027/cfp.html"];
    case "conf/cscw": return [t("CSCW 2027 改由期刊接收，旧轮次不能推算新截稿日。", "CSCW 2027 uses journal acceptance. Previous rounds do not predict a new deadline."), "https://cscw.acm.org/2027/submit/"];
  }
}
export const classification = (v: Venue) => ["CCF " + v.rank, kindName(v), areas(v).map(areaName).join(" · ")].join(" · ");
export const selected = (o: CcfOptions, id: string) => (o.includeNew !== false) !== !!o.exceptions?.includes(id);
export function venueSelection(o: CcfOptions) {
  const exceptions = new Set(o.exceptions);
  return (id: string) => (o.includeNew !== false) !== exceptions.has(id);
}

export function initialCcfOptions(o: CcfOptions, venues: Venue[]): CcfOptions {
  if (o.catalog === "ABC") return o;
  // Opt into the additional rank without silently filling an existing
  // calendar. Preserve both the old exclusions and explicit subscriptions.
  const extra = venues.filter(v => v.rank === "C").map(v => v.id);
  return { ...o, catalog: "ABC", exceptions: selectVenues(o, extra, false) };
}
export function selectVenues(o: CcfOptions, ids: string[], checked: boolean) {
  const exceptions = new Set(o.exceptions);
  for (const id of ids) {
    if (checked === (o.includeNew !== false)) exceptions.delete(id);
    else exceptions.add(id);
  }
  return [...exceptions];
}
export function webLink(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1200 || /[\s<>]/.test(value)) return false;
  try {
    const u = new URL(value);
    return ["https:", "http:"].includes(u.protocol) && !u.username && !u.password;
  } catch { return false; }
}

export function validDate(value: string) {
  if (!/^\d{4}-\d\d-\d\d(?:[ T]\d\d:\d\d(?::\d\d)?)?$/.test(value)) return false;
  const iso = (value.length === 10 ? value + "T00:00:00" : value.replace(" ", "T"));
  const date = new Date(iso + "Z");
  return Number.isFinite(+date) && date.toISOString().startsWith(iso);
}

const pacific = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "2-digit", hourCycle: "h23" });
// Calendar placement uses device time. Date-only or unspecified zones remain
// civil dates. PT uses the offset on the actual deadline, including DST.
export function localDeadline(value: string, zone: string) {
  const day = value.slice(0, 10);
  if (value.length === 10) return { day, time: "" };
  const wall = Date.parse(value.replace(" ", "T") + "Z");
  const fixed = /^UTC([+-])(\d{1,2})(?::(\d{2}))?$/i.exec(zone);
  let minutes: number;
  if (fixed) minutes = (Number(fixed[2]) * 60 + Number(fixed[3] || 0)) * (fixed[1] === "-" ? -1 : 1);
  else if (/^aoe$/i.test(zone)) minutes = -720;
  else if (zone === "UTC") minutes = 0;
  else if (zone === "PT") {
    const hour = new Date(wall).getUTCHours();
    const standard = Number(pacific.format(wall + 8 * 3600000)) === hour;
    minutes = standard ? -480 : -420;
  } else return { day, time: "" };
  const date = new Date(wall - minutes * 60000);
  return { day: localDay(date), time: date.toTimeString().slice(0, 5) };
}
export const sourceTime = (d: Deadline) => [d.deadline, d.zone].filter(Boolean).join(" ");
export const localLabel = (slot: CcfSlot) => slot.day + (slot.time ? " " + slot.time : "");
export function roundLabel(d: Deadline) {
  let label = d.round?.replace(/^SI · /, t("专刊 · ", "Special issue · "));
  if (!isEnglish() && label) {
    label = label.replace("(invited)", "（限受邀稿）").replace("(selected papers)", "（精选论文）")
      .replace("(extensions)", "（扩展稿）").replace(", invited)", "，限受邀稿)");
    const month = /^Monthly cycle · (0[1-9]|1[0-2])$/.exec(label);
    if (month) label = Number(month[1]) + " 月审稿批次";
  }
  return [d.year, label].filter(Boolean).join(" · ");
}
export const pastLabel = (slot: CcfSlot) => slot.past ? t("历史参考", "Historical") : t("投稿截止", "Submission deadline");
export const unknownReview = () => t("未查到可核实的审稿周期", "No verified review interval available");
export function journalReview(info?: JournalInfo) {
  return (isEnglish() ? info?.reviewEn || info?.review : info?.review || info?.reviewEn) || unknownReview();
}
export function noDate(record: CcfRecord) {
  if (record.venue.kind === "conference") return t("暂未收录截稿日", "No deadline on file");
  if (record.info?.closed) return t("原刊已停止收稿", "No longer accepting submissions under this title");
  return record.info?.rolling ? t("常规稿滚动投稿", "Rolling submissions") :
    t("未收录固定期限，请查投稿指南", "No fixed deadline on file. Check the author guide.");
}

function daysToDecision(d: Deadline) {
  if (!d.notification || !validDate(d.notification)) return;
  const days = (Date.parse(d.notification.slice(0, 10)) - Date.parse(d.deadline.slice(0, 10))) / 86400000;
  return days > 0 && days <= 730 ? days : undefined;
}
function reviewText(d: Deadline, all: Deadline[], info?: JournalInfo) {
  const days = daysToDecision(d);
  if (days) {
    const label = info || d.id.startsWith("journals/") ? t("首轮反馈或通知", "First response or decision") : t("结果通知", "Decision");
    return label + " " + d.notification!.slice(0, 10) + t(" · 截稿后约 " + days + " 天", " · ~" + days + " days after submission closes");
  }
  if (d.id.startsWith("journals/")) {
    if (!info?.review && !info?.reviewEn) return unknownReview();
    if (d.round?.startsWith("SI · ")) return t("本期通知时间待核实。期刊参考 · ", "No verified decision date for this issue. Journal reference · ") + journalReview(info);
    return journalReview(info);
  }
  // Month-only decisions are never rounded to a fabricated day.
  switch (d.id + "/" + d.deadline.slice(0, 10)) {
    case "conf/hotchips/2027-03-23": return t("预计 2027 年 5 月上旬通知", "Decision expected in early May 2027");
    case "conf/sdm/2026-04-17": return t("预计 2026 年 7 月通知", "Decision expected in July 2026");
    case "conf/soda/2026-07-09": return t("预计 2026 年 10 月通知", "Decision expected in October 2026");
    case "conf/cogsci/2026-02-02": return t("预计 2026 年 4 月上旬通知", "Decision expected in early April 2026");
  }
  const prior = [...all].reverse().find(row => row.year < d.year && !!daysToDecision(row));
  return prior ? t("本轮通知待核实 · 参考 " + prior.deadline.slice(0, 10) + " 轮次约 " + daysToDecision(prior) + " 天",
    "Decision pending · " + prior.deadline.slice(0, 10) + " round took ~" + daysToDecision(prior) + " days (reference only)") : unknownReview();
}

export function recordsFor(venues: Venue[], deadlines: Deadline[], info: Record<string, JournalInfo>, today: string) {
  const grouped = new Map<string, Deadline[]>();
  for (const d of deadlines) {
    if (!validDate(d.deadline)) continue;
    if (!grouped.has(d.id)) grouped.set(d.id, []);
    grouped.get(d.id)!.push(d);
  }
  return venues.map(venue => {
    const rows = (grouped.get(venue.id) ?? []).sort((a, b) => a.deadline.localeCompare(b.deadline));
    const slots = rows.map(row => {
      const at = localDeadline(row.deadline, row.zone);
      return { row, ...at, past: at.day < today, review: reviewText(row, rows, info[venue.id]) };
    });
    return { venue, slots, info: info[venue.id] };
  });
}

// Never place last year's date in the current year. Keep the last published
// edition even for biennial events and series that have since stopped.
export function visibleSlots(record: CcfRecord, o: CcfOptions, today: string) {
  const past = record.slots.filter(s => s.past);
  const last = past[past.length - 1];
  return record.slots.filter(s => !s.past || (o.history !== false &&
    (s.day.slice(0, 4) === today.slice(0, 4) || s.row.year === last?.row.year)));
}

export function calendarLayer(records: CcfRecord[], options: CcfOptions, today: string): CcfLayer {
  const layer = new Map<string, CcfOccurrence>();
  const included = venueSelection(options);
  for (const record of records) {
    const v = record.venue;
    if (!included(v.id)) continue;
    for (const slot of visibleSlots(record, options, today)) {
      const d = slot.row;
      const id = ccfSlotKey(slot);
      if (layer.has(id)) continue;
      const title = (d.joint || v.short) + " " + roundLabel(d);
      // A display-only task. It is never appended to State.entries.
      const task: Task = { id, projectId: "ccf", title, content: v.name + " " + classification(v),
        startDate: slot.day + (slot.time ? "T" + slot.time + ":00" : ""), dueDate: "", isAllDay: !slot.time,
        timeZone: "", status: 0, priority: 0, tags: ["CCF", "CCF/" + v.rank, "DDL"], repeatFlag: "" };
      layer.set(id, { record, slot, task });
    }
  }
  return layer;
}
