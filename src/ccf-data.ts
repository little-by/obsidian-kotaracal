import catalog from "./ccf-catalog.json";
import conferenceData from "./ccf-dates.json";
import official from "./ccf-official.json";
import journalData from "./ccf-journals.json";
import otherReviews from "./ccf-b-reviews.json";
import { CCF_DATES_URL, hasConferenceCoverage, parseCcfDates } from "../scripts/ccf-dates";
import { localDay } from "./calendar-dates";
import { calendarLayer, recordsFor, validDate, webLink, type CcfOptions, type Deadline, type Venue } from "./ccf";
import { t } from "./i18n";

export const conferenceURL = CCF_DATES_URL;
export const edition = catalog.edition;
export const directoryURL = catalog.source;
export const venues = catalog.venues as Venue[];
const byID = new Map(venues.map(v => [v.id, v]));
const journals = journalData as NonNullable<CcfOptions["journals"]>;
export const officialAsOf = official.asOf;

const decisions = [
  ...otherReviews,
  { id: "conf/eccv", deadline: "2026-03-05", notification: "2026-06-17", link: "https://eccv.ecva.net/Conferences/2026/Dates" },
  { id: "conf/mm", deadline: "2026-04-01", notification: "2026-07-07", link: "https://2026.acmmm.org/site/cfp-guidelines.html" },
  { id: "conf/emnlp", deadline: "2026-05-25", notification: "2026-08-20", link: "https://2026.emnlp.org/calls/main_conference_papers/" },
  { id: "conf/emnlp", deadline: "2026-08-02", notification: "2026-08-20", link: "https://2026.emnlp.org/calls/main_conference_papers/" },
  { id: "conf/siggraph", deadline: "2026-01-22", notification: "2026-03-30", link: "https://s2026.siggraph.org/program/technical-papers/" },
  { id: "conf/siggraph", deadline: "2027-01-28", notification: "2027-04-05", link: "https://s2027.siggraph.org/program/technical-papers/" },
];
function withDecision(row: Deadline): Deadline {
  if (row.notification) return row;
  const call = extra.get(row.id + ":" + row.year)?.find(d =>
    d.notification && d.deadline.slice(0, 10) === row.deadline.slice(0, 10));
  if (call) return { ...row, notification: call.notification, link: call.link };
  const found = decisions.find(d => d.id === row.id && row.deadline.slice(0, 10) === d.deadline);
  return found ? { ...row, notification: found.notification, link: found.link } : row;
}

function clean(value: unknown, length = 350): value is string {
  return typeof value === "string" && value.length <= length && !/[\r\n\t]/.test(value);
}
function validRow(row: Deadline, kind: Venue["kind"]) {
  return !!row && byID.get(row.id)?.kind === kind && Number.isInteger(row.year) && row.year > 1990 && row.year < 2200 &&
    clean(row.deadline) && validDate(row.deadline) && clean(row.zone, 40) && webLink(row.link) &&
    row.joint === undefined && (row.round === undefined || clean(row.round)) &&
    [row.abstract, row.notification].every(s => s === undefined || (clean(s) && validDate(s)));
}
function invalid() {
  return new Error(t("更新文件不完整或格式不符，已保留原数据。", "Invalid or incomplete update. Previous data kept."));
}
function group(rows: Deadline[]) {
  const result = new Map<string, Deadline[]>();
  for (const row of rows) {
    const key = row.id + ":" + row.year;
    if (!result.has(key)) result.set(key, []);
    result.get(key)!.push(row);
  }
  return result;
}

export function updateFeed(raw: unknown, fetched = Date.now()): NonNullable<CcfOptions["feed"]> {
  if (!Array.isArray(raw) || raw.length > 5000) throw invalid();
  const undated = new Set<string>();
  const events = parseCcfDates(raw, venues, undated).filter(d => validRow(d, "conference"));
  if (!hasConferenceCoverage(events, conferenceData.events, venues)) throw invalid();
  // Normal task edits also save the plugin settings. Keep the public cache
  // small by storing only editions that differ from the bundled snapshot.
  const snapshot = group(conferenceData.events);
  const changed: Deadline[] = [];
  for (const [key, groupRows] of group(events)) {
    undated.delete(key);
    if (JSON.stringify(snapshot.get(key)) !== JSON.stringify(groupRows)) changed.push(...groupRows);
  }
  return { fetched, events: changed, undated: [...undated].filter(key => snapshot.has(key)) };
}

export function importJournals(raw: unknown): NonNullable<CcfOptions["journals"]> {
  const data = raw as NonNullable<CcfOptions["journals"]>;
  if (!data || !clean(data.asOf, 10) || !validDate(data.asOf) || !Array.isArray(data.events) ||
      data.events.length > 5000 || !data.events.every(d => validRow(d, "journal")) ||
      !data.info || typeof data.info !== "object" || Array.isArray(data.info)) throw invalid();
  for (const [id, info] of Object.entries(data.info)) {
    if (byID.get(id)?.kind !== "journal" || !info || !webLink(info.link) ||
      (info.submissionLink !== undefined && !webLink(info.submissionLink)) ||
      (info.closed && info.rolling) ||
      [info.closed, info.rolling].some(value => value !== undefined && typeof value !== "boolean") ||
      [info.review, info.reviewEn].some(s => s !== undefined && !clean(s, 1000))) throw invalid();
  }
  if (!data.events.length && !Object.keys(data.info).length) throw invalid();
  return { asOf: data.asOf, events: data.events, info: data.info };
}

export function ccfSources(o: CcfOptions) {
  const feed = o.feed && Number.isFinite(o.feed.fetched) && Array.isArray(o.feed.events) &&
    localDay(new Date(o.feed.fetched)) >= conferenceData.asOf ? o.feed : undefined;
  const journal = o.journals && o.journals.asOf >= journals.asOf ? o.journals : journals;
  const feedAsOf = feed ? localDay(new Date(feed.fetched)) : conferenceData.asOf;
  return { asOf: feedAsOf > official.asOf ? feedAsOf : official.asOf, feedAsOf, feed, journal };
}

// Joint editions share one set of rounds. Expand each source before merging
// so a rescheduled round under either name replaces both calendar entries.
function editions(rows: Deadline[]) {
  const grouped = group(rows);
  for (const { name, ids, years } of official.joint) {
    for (const year of years) {
      const rounds = ids.map(id => grouped.get(id + ":" + year)).find(Boolean);
      if (!rounds) continue;
      for (const id of ids) {
        grouped.set(id + ":" + year, rounds.map(d => ({ ...d, id, joint: name })));
      }
    }
  }
  return grouped;
}

const bundled = editions(conferenceData.events);
const extra = editions(official.events);
function conferenceRounds(feed: CcfOptions["feed"]) {
  // A placeholder can withdraw a feed date, but cannot erase an organizer's
  // dated call. A newer dated source replaces the whole edition.
  const rows = new Map(bundled);
  for (const key of feed?.undated ?? []) rows.delete(key);
  for (const [key, rounds] of extra) {
    if (!rows.has(key) || conferenceData.asOf <= official.asOf) rows.set(key, rounds);
  }
  if (feed) {
    const recent = localDay(new Date(feed.fetched)) >= official.asOf;
    for (const [key, rounds] of editions(feed.events.filter(d => validRow(d, "conference")))) {
      if (recent || !extra.has(key)) rows.set(key, rounds);
    }
  }
  return [...rows.values()].flat().map(withDecision);
}
export function buildCcf(o: CcfOptions, today: string) {
  const { feed, journal } = ccfSources(o);
  const records = recordsFor(venues, [...conferenceRounds(feed), ...journal.events], journal.info, today);
  return { records, layer: calendarLayer(records, o, today) };
}
