// Save https://ccfddl.com/conference/allconf.json locally, then run
// node --import tsx scripts/ccf-dates.mjs path/to/allconf.json YYYY-MM-DD
// Use the actual date of the download. No files in an Obsidian vault are read.
import { readFile, writeFile } from "node:fs/promises";
import { CCF_DATES_URL, hasConferenceCoverage, parseCcfDates } from "./ccf-dates.ts";

const [input, asOf] = process.argv.slice(2);
if (!input || !asOf || !/^\d{4}-\d\d-\d\d$/.test(asOf) || new Date(asOf).toISOString().slice(0, 10) !== asOf) {
  throw new Error("Pass a local copy of allconf.json and its UTC download date (YYYY-MM-DD)");
}
const src = new URL("../src/", import.meta.url);
const { venues } = JSON.parse(await readFile(new URL("ccf-catalog.json", src), "utf8"));
const conferences = venues.filter(v => v.kind === "conference");
const events = parseCcfDates(JSON.parse(await readFile(input, "utf8")), venues);
const covered = new Set(events.map(e => e.id));
const destination = new URL("ccf-dates.json", src);
const previous = await readFile(destination, "utf8").catch(error => {
  if (error.code === "ENOENT") return '{"events":[]}';
  throw error;
});
const missing = conferences.filter(v => v.rank !== "C" && !covered.has(v.id));
if (missing.length || !hasConferenceCoverage(events, JSON.parse(previous).events, conferences)) {
  throw new Error("Incomplete conference feed. Check A/B/C coverage before replacing the snapshot. " +
    missing.map(v => v.short).join(", "));
}
const datalines = events.map(row => "    " + JSON.stringify(row)).join(",\n");
const output = '{\n  "asOf": "' + asOf + '",\n  "source": "' + CCF_DATES_URL + '",\n  "events": [\n' + datalines + "\n  ]\n}\n";
await writeFile(destination, output);
const decisions = new Set(events.filter(e => e.notification).map(e => e.id));
console.log({ conferences: covered.size, deadlines: events.length, withDecision: decisions.size });
for (const rank of ["A", "B", "C"]) {
  const ids = new Set(conferences.filter(v => v.rank === rank).map(v => v.id));
  console.log(rank, {
    catalog: ids.size, covered: [...ids].filter(id => covered.has(id)).length,
    deadlines: events.filter(e => ids.has(e.id)).length,
    withDecision: [...ids].filter(id => decisions.has(id)).length,
  });
}
