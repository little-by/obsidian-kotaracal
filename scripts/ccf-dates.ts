// Shared by the offline snapshot builder and the opt-in, read-only refresh.
// CCFDDL (MIT, Copyright (c) 2021 CCFDDL) provides conference calendars.
// The CCF catalogue determines eligibility. Never infer the rank from a feed.
import type { Deadline } from "../src/ccf";
export type { Deadline };
export const CCF_DATES_URL = "https://ccfddl.com/conference/allconf.json";

// Use only conferences with known dates as the baseline. The catalogue also
// contains venues absent from CCFDDL. New matches in one rank must not mask
// a truncated feed in another, or inflate the count with additional rounds.
export function hasConferenceCoverage(
  events: readonly Pick<Deadline, "id">[],
  baseline: readonly Pick<Deadline, "id">[],
  catalogue: readonly { id: string; kind: string; rank: string }[],
) {
  if (!events.length || events.length > 10000) return false;
  const known = new Set(baseline.map(e => e.id));
  const incoming = new Set(events.map(e => e.id));
  const ranks = new Map<string, { known: number; retained: number; covered: number }>();
  for (const venue of catalogue) {
    if (venue.kind !== "conference") continue;
    const rank = ranks.get(venue.rank) ?? { known: 0, retained: 0, covered: 0 };
    if (incoming.has(venue.id)) rank.covered++;
    if (known.has(venue.id)) {
      rank.known++;
      if (incoming.has(venue.id)) rank.retained++;
    }
    ranks.set(venue.rank, rank);
  }
  return ranks.size > 0 && [...ranks.values()].every(r => r.covered > 0 && r.retained >= r.known * 0.9);
}

type Venue = { id: string; kind: string; short: string };
type Row = Record<string, unknown>;
const record = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
// These conference keys differ between CCF's DBLP references and CCFDDL.
const aliases = new Map([
  ["codes", "codesisss"], ["pact", "IEEEpact"], ["icpc", "iwpc"],
  ["pkdd", "ecml"], ["icme", "icmcs"], ["i3d", "si3d"],
  ["fg", "fgr"], ["pacificvis", "apvis"], ["fscd", "rta"], ["sigspatial", "gis"],
]);
const shortNames = new Map([
  ["usenix", ["sigopsatc", "usenixatc"]], ["cgo", ["ieeeacmcgo"]],
  ["siggraph", ["acmsiggraph"]], ["vr", ["ieeevr"]], ["huc", ["ubicompiswc"]],
  ["ca", ["casa"]], ["haptics", ["whc"]], ["bigdataconf", ["bigdata"]], ["IEEEcloud", ["cloud"]],
]);

// Generic placeholders and ambiguous DBLP keys require the exact CCFDDL
// series as well as the catalogue title. For example, WISA also names a
// security conference, unrelated to Web Information Systems and Applications.
const series = new Map([
  ["DS/jcc", ["N", "jcc"]], ["SC/ifip119", ["NO DBLP", "ifip11-9"]],
  ["SC/hotsec", ["events", "hotsec"]], ["DB/wisa", ["wisa", "IEEEwisa"]],
]);

// Check both names. AsiaCCS shares the feed's "ccs" key with CCS, whereas
// SEC and FSE each identify two distinct venues with different DBLP IDs.
function matches(row: Row, byId: ReadonlyMap<string, Venue>) {
  if (typeof row.dblp !== "string" || typeof row.title !== "string") return;
  const title = key(row.title);
  const special = typeof row.conference_key === "string" && series.get(row.conference_key);
  const suffix = special && special[0] === row.dblp ? special[1] :
    row.dblp === "ccs" && title === "asiaccs" ? "asiaccs" : aliases.get(row.dblp) ?? row.dblp;
  const venue = byId.get("conf/" + suffix);
  if (venue && (title === key(venue.short) || shortNames.get(suffix)?.includes(title))) return venue.id;
}

function timestamp(value: unknown) {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\d(?: (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)?$/.test(value)) return;
  const date = value.slice(0, 10);
  const time = Date.parse(date + "T00:00:00Z");
  if (Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date) return value;
}

function website(value: unknown) {
  if (typeof value !== "string" || value.length > 1024 || !/^https?:\/\//i.test(value) ||
      /[\s<>\[\]\\]/.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password && !url.href.includes("%00")) return url.href;
  } catch { /* Unknown or malformed conference link. */ }
}

// Supplement missing decisions only on an exact edition + submission date
// match. A moved deadline invalidates an older announcement.
const decisions = new Map<string, [string, string]>([
  ["lisa/2021/2021-02-23", ["2021-03-25", "https://www.usenix.org/conference/lisa21/call-for-participation"]],
  ["micro/2026/2026-04-07", ["2026-07-07", "https://www.microarch.org/micro59/index.php"]],
  ["asplos/2027/2026-04-15", ["2026-07-27", "https://www.asplos-conference.org/asplos2027/cfp/"]],
  ["asplos/2027/2026-09-09", ["2026-12-21", "https://www.asplos-conference.org/asplos2027/cfp/"]],
  ["infocom/2027/2026-07-31", ["2026-12-08", "https://confu.org/INFOCOM/2027/"]],
  ["crypto/2026/2026-02-12", ["2026-05-04", "https://confu.org/CRYPTO/2026/"]],
  ["sigcomm/2026/2026-02-06", ["2026-05-11", "https://conferences.sigcomm.org/sigcomm/2026/cfp/"]],
  ["uist/2026/2026-03-31", ["2026-06-27", "https://uist.acm.org/2026/cfp/"]],
  ["ismar/2026/2026-03-16", ["2026-06-22", "https://www.ieeeismar.net/2026/call-for-papers/"]],
  ["ismar/2025/2025-04-11", ["2025-07-25", "https://www.ieeeismar.net/2025/contribute/papers/"]],
  ["rt/2025/2025-04-07", ["2025-05-23", "https://conferences.eg.org/egsr2025/call-for-submissions/"]],
  ["rt/2026/2026-04-15", ["2026-05-25", "https://callforpaper.org/call-for-papers-egsr-2026-eurographics-symposium-on-rendering-techniques/"]],
  ["ppsn/2026/2026-04-18", ["2026-05-22", "https://www.linkedin.com/posts/activity-7442592852196552704-_hYr"]],
  ["ches/2027/2027-02-15", ["2027-05-15", "https://ches.iacr.org/2027/"]],
  ["nsdi/2027/2026-04-23", ["2026-07-23", "https://www.usenix.org/conference/nsdi27/call-for-papers"]],
  ["nsdi/2027/2026-09-17", ["2026-12-08", "https://www.usenix.org/conference/nsdi27/call-for-papers"]],
  ["sosp/2026/2026-04-01", ["2026-07-03", "https://www.sigops.org/s/conferences/sosp/2026/cfp.html"]],
  ["fm/2026/2025-12-02", ["2026-02-06", "https://conf.researchr.org/track/fm-2026/fm-2026-research-paper"]],
  ["rtss/2026/2026-05-26", ["2026-07-25", "https://2026.rtss.org/submissions/dates/"]],
  ["cscw/2026/2025-05-14", ["2025-08-19", "https://cscw.acm.org/2026/papers.html"]],
]);

function completeDecision(event: Deadline) {
  const day = event.deadline.slice(0, 10);
  const decision = decisions.get([event.id.slice(5), event.year, day].join("/"));
  if (decision) [event.notification, event.link] = decision;
  // VLDB research papers are reviewed in monthly cycles, not once per year.
  if (event.id === "conf/vldb" && [2026, 2027].includes(event.year) && day.endsWith("-01") &&
      day >= (event.year - 1) + "-04-01" && day <= event.year + "-03-01") {
    const next = new Date(day + "T00:00:00Z");
    next.setUTCMonth(next.getUTCMonth() + 1, 15);
    event.notification = next.toISOString().slice(0, 10);
    event.link = "https://www.vldb.org/" + event.year + "/important-dates.html";
  }
}

// Additional published CFPs. MobiHoc and SRDS were TBD in the source feed
// despite the conference pages documenting the final calls. No shifted years.
const extra: Deadline[] = [
  { id: "conf/lisa", year: 2019, deadline: "2019-06-18 23:59:00", zone: "PT",
    notification: "2019-07-12", link: "https://www.usenix.org/conference/lisa19/call-for-participation" },
  { id: "conf/cc", year: 2025, deadline: "2024-11-12", zone: "AoE", abstract: "2024-11-05",
    notification: "2024-12-21", link: "https://conf.researchr.org/dates/CC-2025" },
  { id: "conf/cc", year: 2026, deadline: "2025-11-11", zone: "AoE",
    notification: "2025-12-10", link: "https://conf.researchr.org/track/CC-2026/calls" },
  { id: "conf/hipeac", year: 2025, deadline: "2024-06-01", zone: "",
    round: "ACM TACO", link: "https://www.hipeac.net/news/7056/hipeac-2025-call-papers/" },
  { id: "conf/hipeac", year: 2026, deadline: "2025-06-01", zone: "",
    round: "ACM TACO", link: "https://www.hipeac.net/news/7094/hipeac-2026-call-papers/" },
  { id: "conf/hotchips", year: 2027, deadline: "2027-03-23", zone: "",
    round: "Technical presentation abstract", link: "https://hotchips.org/" },
  { id: "conf/ppsn", year: 2026, deadline: "2026-04-18", zone: "AoE", notification: "2026-05-22",
    round: "Extended", link: "https://www.linkedin.com/posts/activity-7442592852196552704-_hYr" },
  { id: "conf/mobihoc", year: 2026, deadline: "2026-04-20 23:59:00", zone: "AoE",
    abstract: "2026-04-13 23:59:00", notification: "2026-08-23", link: "https://www.sigmobile.org/mobihoc/2026/cfp.html" },
  { id: "conf/srds", year: 2026, deadline: "2026-05-08 23:59:00", zone: "AoE",
    abstract: "2026-05-01 23:59:00", notification: "2026-07-03", link: "https://srds-conference.org/2026/index.php/call-for-papers/index.html" },
  ...[
    ["2024-01-05", "2024-03-03"], ["2025-01-10", "2025-02-24"],
    ["2026-01-09", "2026-02-20"], ["2027-02-04", "2027-03-17"],
  ].map(([deadline, notification]) => {
    const year = Number(deadline.slice(0, 4));
    return { id: "conf/si3d", year, deadline: deadline + " 23:59:00", zone: year === 2027 ? "AoE" : "UTC-7",
      notification, link: "https://i3dsymposium.org/" + year + "/cfp.html" };
  }),
];

/** Parse untrusted third-party data without accessing Obsidian or the network. */
export function parseCcfDates(raw: unknown, venues: readonly Venue[], undated?: Set<string>): Deadline[] {
  if (!Array.isArray(raw) || raw.length > 5000) return [];
  const byId = new Map(venues.filter(v => v.kind === "conference").map(v => [v.id, v]));
  const entries = new Map<string, Deadline>();
  for (const row of raw) {
    if (!record(row) || !Array.isArray(row.confs) || row.confs.length > 100) continue;
    const id = matches(row, byId);
    if (!id) continue;
    for (const conf of row.confs) {
      if (!record(conf) || !Array.isArray(conf.timeline) || conf.timeline.length > 100) continue;
      const { year, timezone: zone } = conf;
      const link = website(conf.link);
      if (!link || typeof year !== "number" || !Number.isInteger(year) || year < 2000 || year > 2099 ||
          typeof zone !== "string" || !/^(?:AoE|PT|UTC(?:[+-](?:\d|1[0-4]))?)$/.test(zone)) continue;
      if (conf.timeline.length && conf.timeline.every(s => record(s) && s.deadline === "TBD")) {
        undated?.add(id + ":" + year);
      }
      for (const slot of conf.timeline) {
        if (!record(slot)) continue;
        const deadline = timestamp(slot.deadline);
        if (!deadline) continue;
        const diff = year - Number(deadline.slice(0, 4));
        if (diff < 0 || diff > 2) continue;
        const event: Deadline = { id, year, deadline, zone, link };
        // Updated CHES 2027 and PPSN 2026 announcements supersede older calls.
        // Drop only the cancelled dates so a later feed correction still wins.
        if (id === "conf/ches" && year === 2027 &&
            ["2027-01-15", "2027-04-15"].includes(deadline.slice(0, 10))) continue;
        if (id === "conf/ppsn" && year === 2026 && deadline.startsWith("2026-03-28")) continue;
        const abstract = timestamp(slot.abstract_deadline);
        const notification = timestamp(slot.decision_deadline);
        if (abstract && abstract <= deadline) event.abstract = abstract;
        if (notification && notification.slice(0, 10) >= deadline.slice(0, 10)) event.notification = notification;
        else completeDecision(event);
        if (typeof slot.comment === "string") {
          const round = slot.comment.replace(/\s+/g, " ").trim();
          if (round && round.length <= 180 && !/[<>\[\]{}]/.test(round)) event.round = round;
        }
        entries.set([id, year, deadline, event.round ?? ""].join("/"), event);
        if (entries.size > 12000) return [];
      }
    }
  }
  if (!entries.size) return [];
  const events = [...entries.values()];
  if (events.some(e => e.id === "conf/ches" && e.year === 2027) &&
      !events.some(e => e.id === "conf/ches" && e.year === 2027 && e.deadline >= "2027-01-01")) {
    events.push({ id: "conf/ches", year: 2027, deadline: "2027-02-15 23:59:59", zone: "AoE",
      notification: "2027-05-15", link: "https://ches.iacr.org/2027/", round: "TCHES 2027/3" });
  }
  for (const event of extra) {
    if (byId.has(event.id) && !events.some(e => e.id === event.id && e.year === event.year)) events.push({ ...event });
  }
  // Keep all modern rounds and at least three available editions for venues
  // without recent calls. A historical deadline stays in its original year.
  const years = new Map<string, Set<number>>();
  for (const { id, year } of events) {
    if (!years.has(id)) years.set(id, new Set());
    years.get(id)!.add(year);
  }
  const cutoffs = new Map([...years].map(([id, values]) =>
    [id, Math.min(2024, [...values].sort((a, b) => b - a)[2] ?? 0)]));
  return events.filter(e => e.year >= cutoffs.get(e.id)!).sort((a, b) =>
    a.id.localeCompare(b.id, "en") || a.year - b.year || a.deadline.localeCompare(b.deadline, "en"));
}
