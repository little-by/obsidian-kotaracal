import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCcf, directoryURL, importJournals, updateFeed, venues } from "../src/ccf-data";
import { calendarLayer, initialCcfOptions, localDeadline, noDate, recordsFor, selected, selectVenues, validDate, venueSelection, visibleSlots, webLink, type CcfOptions, type Deadline } from "../src/ccf";
import { filterVenues, indexVenues, venueFilters } from "../src/ccf-filters";
import { noteDetails, venueNote } from "../src/ccf-notes";
import { localWorkspace } from "../src/local-workspace";
import { localDay } from "../src/calendar-dates";
import journals from "../src/ccf-journals.json";
import official from "../src/ccf-official.json";
import type { App } from "obsidian";

test("CCF options survive both storage profiles without creating entries or lists", () => {
  let workspace = localWorkspace(undefined, true);
  assert.ok(!workspace.state.ccfEnabled);
  workspace.state.ccfEnabled = true;
  workspace.state.ccf = { exceptions: ["conf/aaai"], weekly: true };
  workspace = localWorkspace(workspace.cache(), true);
  assert.equal(workspace.state.ccfEnabled, true);
  assert.deepEqual(workspace.state.ccf?.exceptions, ["conf/aaai"]);
  workspace.state.didaInbox = "inbox";
  workspace = localWorkspace(workspace.cache(), true);
  assert.equal(workspace.state.ccf?.weekly, true);
  assert.equal(workspace.state.entries.length, 0);
  assert.deepEqual(workspace.state.projects.map(p => p.id), ["local:inbox"]);
});

test("CCF calendar projects historical slots onto real dates only, honours rank, subscriptions and rounds", () => {
  const day = "2026-12-31";
  const { records, layer } = buildCcf({}, day);
  assert.equal(records.length, venues.length);
  assert.ok(records.every(r => r.venue.kind === "journal" || r.slots.length));
  const c = [...layer.values()].filter(o => o.record.venue.rank === "C");
  assert.ok(c.length > 0 && c.every(o => o.task.tags.includes("CCF/C")));
  for (const r of records.filter(r => !r.slots.length)) assert.equal(calendarLayer([r], {}, day).size, 0);
  const lisa = records.find(r => r.venue.id === "conf/lisa")!;
  assert.ok(visibleSlots(lisa, {}, day).every(s => s.past && s.day.startsWith("2021-")));
  assert.deepEqual(visibleSlots(lisa, { history: false }, day), []);
  assert.ok([...layer.values()].every(o => o.task.startDate.startsWith(o.slot.day)));
  const visible = records.flatMap(r => visibleSlots(r, {}, day));
  const aliases = visible.filter(s => s.row.joint && s.row.id === "conf/waim");
  assert.equal(layer.size, visible.length - aliases.length);
  const journals = records.filter(r => r.venue.kind === "journal");
  assert.ok(journals.filter(j => j.slots.length).length >= 24);
  assert.ok(journals.some(j => !j.slots.length && j.info?.review));
  const empty = journals.find(j => !j.slots.length)!;
  assert.equal(calendarLayer([empty], {}, day).size, 0);
  const chosen = new Set(venues.filter(v => v.rank === "A").map(v => v.id));
  const opts = { includeNew: false, exceptions: [...chosen] };
  assert.ok([...calendarLayer(records, opts, day).values()].every(e => chosen.has(e.record.venue.id)));
  assert.ok(!selected(opts, "conf/new"));
  assert.ok(selected({ exceptions: ["conf/eccv"] }, "conf/new"));
  assert.deepEqual(selectVenues({ exceptions: ["conf/eccv"] }, ["conf/eccv"], true), []);
  assert.deepEqual(selectVenues({ includeNew: false }, ["conf/eccv"], true), ["conf/eccv"]);
});

test("Organizer supplements have real timestamps, linked calls and ordered review milestones", () => {
  const conf = new Set(venues.filter(v => v.kind === "conference").map(v => v.id));
  const rounds: Deadline[] = official.events;
  for (const d of rounds) {
    assert.ok(conf.has(d.id) && webLink(d.link) && validDate(d.deadline), d.id);
    if (d.deadline.length > 10) assert.ok(localDeadline(d.deadline, d.zone).time, d.id);
    if (d.abstract) assert.ok(validDate(d.abstract) && d.abstract.slice(0, 10) <= d.deadline.slice(0, 10), d.id);
    if (d.notification) assert.ok(validDate(d.notification) && d.notification.slice(0, 10) > d.deadline.slice(0, 10), d.id);
  }
  const day = "2027-01-02";
  const { records } = buildCcf({}, day);
  const p2p = records.find(r => r.venue.id === "conf/p2p")!;
  assert.ok(p2p.slots.some(slot => slot.past && slot.day === "2013-04-12"));
  assert.equal(visibleSlots(p2p, { history: false }, day).length, 0);
});

test("A joint call is searchable under both names and takes one calendar slot per round after updates", () => {
  const day = "2027-01-03";
  const ids = ["conf/apweb", "conf/waim"];
  const opts = { includeNew: false, history: false, exceptions: ids };
  const { records, layer } = buildCcf(opts, day);
  assert.equal(layer.size, 2);
  for (const id of ids) {
    const only = calendarLayer(records, { ...opts, exceptions: [id] }, day);
    assert.deepEqual([...only.keys()], [...layer.keys()]);
    assert.ok([...only.values()].every(o => o.record.venue.id === id && o.task.title.startsWith("APWeb-WAIM ")));
  }
  const changed = { id: ids[1], year: 2027, deadline: "2027-05-19", zone: "", link: "https://example.org" };
  const feed = { fetched: Date.UTC(2027, 0, 9), events: [changed] };
  const result = buildCcf({ ...opts, feed }, day);
  assert.deepEqual([...result.layer.values()].map(e => e.slot.day), [changed.deadline]);
  for (const record of result.records.filter(r => ids.includes(r.venue.id))) {
    assert.equal(record.slots.filter(s => s.past).length, 2);
    assert.equal(record.slots.filter(s => !s.past).length, 1);
  }
  const placeholder = { ...feed, events: [], undated: ["conf/apweb:2027"] };
  assert.equal(buildCcf({ ...opts, feed: placeholder }, day).layer.size, 2);
  const sameDate = { ...changed, deadline: "2027-03-09" };
  const duplicated = { ...feed, events: [sameDate, { ...sameDate, id: ids[0] }] };
  const refreshed = buildCcf({ ...opts, feed: duplicated }, day);
  assert.deepEqual([...refreshed.layer.values()].map(e => e.slot.row.notification), ["2027-04-20"]);
});

test("C journals distinguish dated calls, journal metrics and closed titles", () => {
  const { records } = buildCcf({}, "2027-01-02");
  const c = records.filter(r => r.venue.rank === "C" && r.venue.kind === "journal");
  assert.ok(c.length && c.every(r => webLink(r.info?.link)));
  for (const { slots, info, venue } of c) {
    assert.equal(!!info?.review, !!info?.reviewEn, venue.id);
    if (info?.closed) assert.equal(slots.length, 0, venue.id);
    for (const slot of slots) {
      const d = slot.row;
      assert.ok(d.round && webLink(d.link), venue.id);
      if (d.notification) assert.ok(d.notification.slice(0, 10) > d.deadline.slice(0, 10), venue.id);
    }
  }
  assert.ok(c.some(r => r.slots.length && r.slots.every(s => s.row.round?.startsWith("SI · "))));
  assert.ok(c.some(r => !r.slots.length && r.info?.review && r.info.reviewEn));
  const archived = c.find(r => r.venue.id === "journals/mt")!;
  assert.ok(archived.info?.closed && !archived.slots.length);
  assert.match(noteDetails(archived, undefined, directoryURL, journals.asOf), new RegExp(noDate(archived)));
  const monthly = c.find(r => r.venue.id === "journals/jeric")!;
  assert.equal(monthly.slots.filter(s => s.row.year === 2027).length, 12);
  assert.equal(monthly.slots[0].row.zone, "AoE");
  const note = noteDetails(monthly, 2027, directoryURL, journals.asOf);
  assert.ok(note.includes(monthly.info!.submissionLink!) && note.includes("90"));
  const invalid = (extra: object) => importJournals({ ...journals, info: { [monthly.venue.id]: { ...monthly.info, ...extra } } });
  assert.throws(() => invalid({ submissionLink: "javascript:alert(1)" }));
  assert.throws(() => invalid({ closed: true, rolling: true }));
});

test("The additional C venues are opt-in and explicit choices survive reload", () => {
  const extra = venues.filter(v => v.rank === "C");
  assert.ok(extra.length);
  for (const old of [{}, { exceptions: ["conf/aaai"] }, { includeNew: false, exceptions: ["conf/eccv"] }]) {
    const next = initialCcfOptions(old, venues);
    const included = venueSelection(next);
    for (const v of venues) assert.equal(included(v.id), v.rank !== "C" && selected(old, v.id));
    const saved = { ...next, exceptions: selectVenues(next, [extra[0].id], true) };
    const restored = initialCcfOptions(structuredClone(saved), venues);
    assert.ok(selected(restored, extra[0].id));
    assert.ok(!selected(restored, extra[1].id));
  }
});

test("Venue filters combine ranks, fields, type, dates, selection and text without duplicating cross-listings", () => {
  const { records } = buildCcf({}, "2026-12-31");
  const index = indexVenues(records);
  const options = initialCcfOptions({}, venues);
  const filters = venueFilters();
  const find = (q = "") => filterVenues(index, filters, q, venueSelection(options));
  assert.equal(find().length, venues.length);
  filters.rank.add("A").add("C");
  filters.kind.add("conference");
  filters.area.add("人工智能").add("计算机网络");
  const expected = records.filter(({ venue: v }) => v.rank !== "B" && v.kind === "conference" && filters.area.has(v.area));
  assert.equal(find().length, expected.length);
  assert.deepEqual(new Set(find().map(r => r.venue.rank)), new Set(["A", "C"]));
  filters.selection.add("off");
  assert.ok(find().every(r => r.venue.rank === "C"));
  filters.deadline.add("past").add("none");
  assert.ok(find().every(r => r.slots.every(s => s.past)));
  filters.selection.add("on");
  filters.deadline.add("upcoming");
  assert.equal(find().length, expected.length);
  const cross = records.find(r => r.venue.rank === "C" && r.venue.otherAreas?.length)!.venue;
  filters.kind.add("journal");
  filters.area.clear();
  filters.area.add(cross.otherAreas![0]);
  assert.ok(find().some(r => r.venue.id === cross.id));
  filters.area.add(cross.area);
  assert.equal(find(cross.short).filter(r => r.venue.id === cross.id).length, 1);
});

test("AoE and PT use device-local dates and Pacific DST, unknown times stay date-only", () => {
  function expected(utc: string) {
    const date = new Date(utc);
    return { day: localDay(date), time: date.toTimeString().slice(0, 5) };
  }
  assert.deepEqual(localDeadline("2026-12-31 23:59:59", "AoE"), expected("2027-01-01T11:59:59Z"));
  assert.deepEqual(localDeadline("2026-12-31 14:00:00", "PT"), expected("2026-12-31T22:00:00Z"));
  assert.deepEqual(localDeadline("2026-07-10 14:00:00", "PT"), expected("2026-07-10T21:00:00Z"));
  assert.deepEqual(localDeadline("2027-01-01 23:59:00", "UTC-10"), expected("2027-01-02T09:59:00Z"));
  assert.deepEqual(localDeadline("2027-04-02", ""), { day: "2027-04-02", time: "" });
  assert.ok(!validDate("2027-02-29") && !validDate("2027-02-30 25:10:00"));
});

test("CCF updates replace moved deadlines without duplicates and reject incomplete feeds", () => {
  const sample = { id: "conf/eccv", year: 2026, deadline: "2026-03-11", zone: "", link: "https://example.org" };
  const opt: CcfOptions = { feed: { fetched: Date.UTC(2027, 0, 7), events: [sample] } };
  const { records } = buildCcf(opt, "2027-01-07");
  assert.deepEqual(records.find(c => c.venue.id === sample.id)!.slots.filter(s => s.row.year === 2026).map(s => s.row), [sample]);
  const tbd = buildCcf({ feed: { fetched: Date.UTC(2027, 0, 7), events: [], undated: ["conf/eccv:2026"] } }, "2027-01-07");
  const previous = tbd.records.find(r => r.venue.id === sample.id)!.slots;
  assert.ok(previous.length && previous.every(slot => slot.row.year < 2026 && slot.past));
  assert.throws(() => updateFeed({}));
  assert.throws(() => updateFeed([]));
  assert.equal(importJournals(journals).events.length, journals.events.length);
  for (const bad of [{ link: "javascript:alert(0)" }, { deadline: "2026-11-31" }, { id: sample.id }, { round: "foo\nbar" }]) {
    assert.throws(() => importJournals({ ...journals, events: [{ ...journals.events[0], ...bad }] }));
  }
});

test("Academic notes update the unchanged data section, retain personal writing and protect manually edited sections", async () => {
  const v = venues.find(v => v.id === "conf/eccv")!;
  const d = { id: v.id, year: 2026, deadline: "2026-03-05", zone: "", notification: "2026-06-17", link: "https://example.org" };
  const files: { path: string; body: string }[] = [];
  type File = typeof files[number];
  const app = { vault: {
    getFolderByPath: () => ({}), getFileByPath: (path: string) => files.find(f => f.path === path),
    getMarkdownFiles: () => files, create: async (path: string, body: string) => { const f = { path, body }; files.push(f); return f; },
    read: (file: File) => file.body, process: (f: File, fn: (s: string) => string) => { f.body = fn(f.body); },
  } } as unknown as App;
  const open = async (deadline: string) => {
    const record = recordsFor([v], [{ ...d, deadline }], {}, "2026-12-31")[0];
    return venueNote(app, "Tasks", record, record.slots[0], directoryURL, "2026-12-31");
  };
  await open(d.deadline);
  assert.match(files[0].path, /^Tasks\/CCF\/ECCV /);
  assert.match(files[0].body, /CCF B/);
  assert.match(files[0].body, /104/);
  assert.doesNotMatch(files[0].body, /k-id:/);
  files[0].body += "Personal text";
  await open("2026-03-06");
  assert.equal(files.length, 1);
  assert.match(files[0].body, /2026-03-06/);
  assert.match(files[0].body, /Personal text$/);
  files[0].body = files[0].body.replace("2026-03-06", "My correction");
  const preserved = await open("2026-03-08");
  assert.ok(preserved.preserved);
  assert.match(files[0].body, /My correction/);
});
