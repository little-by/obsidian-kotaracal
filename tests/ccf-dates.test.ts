import { test } from "node:test";
import assert from "node:assert/strict";
import catalog from "../src/ccf-catalog.json";
import snapshot from "../src/ccf-dates.json";
import { CCF_DATES_URL, parseCcfDates } from "../scripts/ccf-dates";
import { validDate, webLink } from "../src/ccf";
import { updateFeed } from "../src/ccf-data";

test("CCF snapshot preserves all A/B editions and includes only available C dates", () => {
  assert.equal(snapshot.source, CCF_DATES_URL);
  assert.ok(validDate(snapshot.asOf));
  const conferences = catalog.venues.filter(v => v.kind === "conference");
  const dates = new Map(conferences.map(v => [v.id, new Set<number>()]));
  const unique = new Set<string>();
  for (const e of snapshot.events) {
    const years = dates.get(e.id);
    assert.ok(years, e.id);
    years.add(e.year);
    assert.ok(validDate(e.deadline) && webLink(e.link), e.id);
    if (e.notification) assert.ok(validDate(e.notification) && e.notification.slice(0, 10) >= e.deadline.slice(0, 10));
    if (e.abstract) assert.ok(validDate(e.abstract) && e.abstract <= e.deadline);
    const slot = JSON.stringify([e.id, e.year, e.deadline, e.round]);
    assert.ok(!unique.has(slot), slot);
    unique.add(slot);
  }
  const ab = conferences.filter(v => v.rank !== "C");
  const c = conferences.filter(v => v.rank === "C");
  assert.equal(ab.length, 190);
  for (const { id } of ab) assert.ok(dates.get(id)!.size >= 2, id);
  assert.equal(c.length, 196);
  assert.ok(c.filter(v => dates.get(v.id)!.size).length >= 145);
  assert.ok(c.filter(v => dates.get(v.id)!.size >= 2).length >= 142);
  assert.equal(Math.max(...dates.get("conf/lisa")!), 2021);
  assert.ok(dates.get("conf/si3d")!.has(2027));
  const vldb = snapshot.events.filter(e => e.id === "conf/vldb" && e.year === 2027);
  assert.equal(vldb.length, 12);
  assert.equal(vldb.find(e => e.deadline.startsWith("2026-12"))?.notification, "2027-01-15");
  assert.equal(vldb.at(-1)?.notification, "2027-04-15");
  const ches = snapshot.events.filter(e => e.id === "conf/ches" && e.year === 2027);
  assert.deepEqual(ches.map(e => e.deadline.slice(0, 10)), ["2026-07-15", "2026-10-15", "2027-02-15"]);
  assert.equal(ches.at(-1)?.notification?.slice(0, 10), "2027-05-15");
});

const targets = catalog.venues.filter(v => ["conf/ccs", "conf/fse", "conf/sigsoft", "conf/IEEEpact", "conf/soda"].includes(v.id));
const venue = (title: string, dblp: string, slot = {}) => ({ title, dblp, confs: [{
  year: 2027, timezone: "AoE", link: "https://example.org/cfp",
  timeline: [{ deadline: "2026-11-05 23:59:59", ...slot }],
}] });

test("CCF feed disambiguates colliding titles, colliding DBLP keys and aliases", () => {
  const feed = [venue("FSE", "fse"), venue("FSE", "sigsoft"), venue("PACT", "pact"),
    venue("AsiaCCS", "ccs", { deadline: "2026-05-01" }), venue("CCS", "ccs")];
  const rows = parseCcfDates(feed, targets);
  assert.deepEqual(rows.map(r => r.id).sort(), ["conf/IEEEpact", "conf/ccs", "conf/fse", "conf/sigsoft"]);
  assert.equal(rows.find(r => r.id === "conf/ccs")?.deadline, "2026-11-05 23:59:59");
});

test("C aliases use the right series and never borrow dates from similar or joint conferences", () => {
  const sample = [
    venue("CCS", "ccs"), venue("AsiaCCS", "ccs", { deadline: "2026-05-01" }),
    venue("SEC", "sec"), venue("SEC", "ieeesec"), venue("FG", "fg"),
    venue("CASA", "ca"), venue("PacificVis", "pacificvis"), venue("FSCD", "fscd"),
    venue("WHC", "haptics"), venue("BigData", "bigdataconf"), venue("Cloud", "IEEEcloud"),
    venue("SIGSPATIAL", "sigspatial"),
    { ...venue("IFIP WG 11.9", "NO DBLP"), conference_key: "SC/ifip119" },
    { ...venue("JCC", "N"), conference_key: "DS/jcc" },
    { ...venue("WISA", "wisa"), conference_key: "DB/wisa" },
    { ...venue("HotSec", "events"), conference_key: "SC/hotsec" },
  ];
  const catalogSubset = catalog.venues.filter(v => v.rank === "C" || v.id === "conf/ccs");
  const rows = parseCcfDates(sample, catalogSubset);
  assert.deepEqual(rows.map(r => r.id.slice(5)).sort(), [
    "ccs", "asiaccs", "sec", "ieeesec", "fgr", "ca", "apvis", "rta", "haptics",
    "bigdataconf", "IEEEcloud", "gis", "ifip11-9", "jcc", "IEEEwisa", "hotsec",
  ].sort());
  assert.equal(rows.find(r => r.id === "conf/asiaccs")?.deadline, "2026-05-01");
  assert.equal(rows.find(r => r.id === "conf/ccs")?.deadline, "2026-11-05 23:59:59");
  assert.deepEqual(parseCcfDates([
    venue("JCC", "N"), { ...venue("WISA", "wisa"), conference_key: "SC/wisa" },
    venue("DFRWS APAC", "di"), venue("APWeb-WAIM", "APWeb"), venue("Other", "ccs"),
  ], catalogSubset), []);
});

test("Conference refresh accepts normal C coverage, new listings and TBDs but rejects partial feeds", () => {
  const dated = new Set(snapshot.events.map(e => e.id));
  const sample = catalog.venues.filter(v => dated.has(v.id));
  const fixture = (rows: typeof sample) => rows.map(v => venue(v.short, v.id.slice(5)));
  const datedAB = fixture(sample.filter(v => v.rank !== "C"));
  const datedC = fixture(sample.filter(v => v.rank === "C"));
  const unknown = catalog.venues.find(v => v.kind === "conference" && v.rank === "C" && !dated.has(v.id))!;
  const tbd = venue("AsiaCCS", "ccs", { deadline: "TBD" });
  const original = snapshot.events.find(e => e.id === "conf/asiaccs")!;
  tbd.confs[0].year = original.year;
  const update = updateFeed([...datedAB, ...datedC.filter(r => r.dblp !== "asiaccs"), tbd, ...fixture([unknown])]);
  assert.ok(update.events.some(row => row.id === unknown.id));
  assert.ok(update.undated?.includes(original.id + ":" + original.year));
  assert.throws(() => updateFeed(datedAB));
  assert.throws(() => updateFeed(datedC));
  assert.throws(() => updateFeed([...datedAB, ...datedC.slice(0, 50), ...datedC.slice(0, 50)]));
});

test("CCF feed preserves submission dates, not rebuttals, and rejects malformed updates", () => {
  const first = venue("SODA", "soda", {
    abstract_deadline: "2026-11-01", rebuttal_deadline: "2026-12-02", decision_deadline: "2027-01-01",
  });
  const second = venue("SODA", "soda", { deadline: "2026-12-01", decision_deadline: "2026-05-01" });
  const malformed = venue("SODA", "soda", { deadline: "2026-12-10" });
  malformed.confs[0].link = "javascript:alert(1)";
  const rows = parseCcfDates([null, first, second, malformed, first,
    venue("SODA", "soda", { deadline: "TBD" }), venue("SODA", "soda", { deadline: "2026-02-29" })], targets);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].abstract, "2026-11-01");
  assert.equal(rows[0].notification, "2027-01-01");
  assert.equal(rows[1].notification, undefined);
  assert.deepEqual(parseCcfDates([], catalog.venues), []);
});
