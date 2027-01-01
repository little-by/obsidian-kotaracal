import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCcf } from "../src/ccf-data";
import { ccfSlotKey, ccfTarget, matchCcfTarget } from "../src/ccf-match";
import { recordsFor, type Deadline, type Venue } from "../src/ccf";

const conf = "conf/fixture";
const journal = "journals/fixture";
function row(deadline: string, round?: string, id = conf): Deadline {
  return { id, deadline, round, year: 2027, zone: "", link: "https://example.org/call" };
}
function records(...rows: Deadline[]) {
  const venues: Venue[] = [...new Set(rows.map(d => d.id))].map(id => ({
    id, short: id, name: id, rank: "A", area: "", url: "", kind: id === journal ? "journal" : "conference",
  }));
  return recordsFor(venues, rows, {}, "2027-01-01");
}

test("CCF follows a conference edition across a reschedule, not the calendar year or another venue", () => {
  const first = row("2026-12-29 23:59:00");
  const target = ccfTarget(records(first)[0].slots[0]);
  const changed = { ...first, deadline: "2027-01-11 22:00:00", zone: "AoE", round: "Extended", link: "https://example.org/new" };
  const unrelated = records({ ...first, year: 2028 }, { ...first, id: "conf/other" });
  assert.equal(matchCcfTarget(target, unrelated), undefined);
  assert.equal(matchCcfTarget(target, [...unrelated, ...records(changed)])?.slot.row, changed);
});

test("CCF matches numbered rounds separately, including two on the same date and a later label change", () => {
  const first = row("2027-01-04", "Round 1");
  const second = { ...first, round: "Round 2" };
  const record = records(first, second)[0];
  const targets = record.slots.map(slot => ccfTarget(slot, record));
  assert.notEqual(ccfSlotKey(record.slots[0]), ccfSlotKey(record.slots[1]));
  const postponement = row("2027-01-12", "1st ROUND Deadline");
  const updates = records(second, postponement);
  assert.equal(matchCcfTarget(targets[0], updates)?.slot.row, postponement);
  assert.equal(matchCcfTarget(targets[1], updates)?.slot.row, second);
  assert.equal(matchCcfTarget(targets[0], records(second)), undefined);
});

test("CCF special issues remain distinct even when the journal shares a CFP page and dates", () => {
  const phones = row("2027-03-10", "SI · Mobile systems", journal);
  const cars = { ...phones, round: "SI · Automotive systems" };
  const record = records(phones, cars)[0];
  const target = ccfTarget(record.slots[0], record);
  const delayed = { ...phones, deadline: "2027-04-03" };
  assert.equal(matchCcfTarget(target, records(cars, delayed))?.slot.row, delayed);
  assert.equal(matchCcfTarget(target, records(cars)), undefined);
  assert.equal(matchCcfTarget(target, records({ ...delayed, year: 2028 })), undefined);
});

test("CCF unnamed cycles need an unambiguous replacement, even when other dates disappear", () => {
  const a = row("2027-02-01"), b = row("2027-03-01"), c = row("2027-04-01");
  const record = records(a, b, c)[0];
  const target = ccfTarget(record.slots[1], record);
  const moved = row("2027-03-19");
  assert.equal(matchCcfTarget(target, records(c, moved, a))?.slot.row, moved);
  assert.equal(matchCcfTarget(target, records(moved, c)), undefined);
  assert.equal(matchCcfTarget(target, records(c)), undefined);
  assert.equal(matchCcfTarget(target, records(a, moved, row("2027-04-18"))), undefined);
  assert.equal(matchCcfTarget(target, records(a, b))?.slot.row, b);
  assert.equal(matchCcfTarget(ccfTarget(record.slots[1]), records(a, moved, c)), undefined);
});

test("CCF targets round-trip the bundled directory and share keys across APWeb-WAIM aliases", () => {
  const { records, layer } = buildCcf({}, "2027-01-01");
  for (const record of records) for (const slot of record.slots) {
    const target = JSON.parse(JSON.stringify(ccfTarget(slot, record)));
    assert.equal(matchCcfTarget(target, records)?.slot, slot, ccfSlotKey(slot));
  }
  for (const [id, { slot }] of layer) assert.equal(ccfSlotKey(slot), id);
  const apweb = records.find(r => r.venue.id === "conf/apweb")!;
  const waim = records.find(r => r.venue.id === "conf/waim")!;
  const slot = apweb.slots.find(s => s.row.year === 2027)!;
  const alias = matchCcfTarget(ccfTarget(slot, apweb), [waim])!;
  assert.equal(alias.record, waim);
  assert.equal(ccfSlotKey(alias.slot), ccfSlotKey(slot));
});
