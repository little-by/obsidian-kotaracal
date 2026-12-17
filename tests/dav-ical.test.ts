import assert from "node:assert/strict";
import test from "node:test";
import { readTodo, writeTodo } from "../src/dav-ical";
import { draft } from "../src/merge";
import type { Task } from "../src/model";

const calendar = (...body: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...body, "END:VCALENDAR"].join("\r\n");
const todo = (...fields: string[]) => calendar("BEGIN:VTODO", "UID:external@host", ...fields, "END:VTODO");
const task = (fields: Partial<Task> = {}): Task => ({
  ...draft("example", "2026-12-12"), title: "Review", ...fields,
});

test("CalDAV round-trips folded Unicode, multi-line text, tags, hierarchy and checklist data", () => {
  const original = task({
    title: "Weave «🍀»; 中文, Test \\ " + "🪴".repeat(37),
    content: "第一行,\n第二行;\\n\nUID:spoof\nEND:VTODO\nBEGIN:VEVENT\n\t  literal spaces",
    items: [{ id: "local-1", title: "Call \\ Florist; lilies,\nroses", status: 1, sortOrder: 42 }],
    tags: ["植物,绿色", "priority;3", "a\\", "b", "c\\,d"], priority: 5, status: 2,
    dueDate: "2026-12-15", repeatFlag: "RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TH",
  });
  const text = writeTodo(original, "child@host", "parent,1@host");
  assert.ok(text.endsWith("END:VCALENDAR\r\n"));
  for (const line of text.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  assert.match(text, /STATUS:COMPLETED\r\n/);
  assert.match(text, /COMPLETED:\d{8}T\d{6}Z\r\n/);
  assert.match(text, /PRIORITY:1\r\n/);
  assert.match(text, /DTSTART;VALUE=DATE:20261212\r\n/);
  assert.doesNotMatch(text, /\r\nUID:spoof/);
  assert.equal(text.match(/\r\nEND:VTODO\r\n/g)?.length, 1);
  const { id, projectId, ...expected } = original;
  assert.deepEqual(readTodo(text), { uid: "child@host", parentUid: "parent,1@host", task: expected });
});

test("Unrelated edits preserve VALARM, unknown properties, custom statuses, relation types and date precision", () => {
  const lines = [
    "SUMMARY;LANGUAGE=en:Test", 'DESCRIPTION;ALTREP="cid:contact;x":First\\Nsecond',
    "CATEGORIES:One,Two", "CATEGORIES:Three", "PRIORITY:4", "STATUS:IN-PROCESS",
    "PERCENT-COMPLETE:56", "RELATED-TO:parent@host", "RELATED-TO;RELTYPE=SIBLING:sibling",
    "DTSTART;TZID=America/New_York:20260714T093016", "DUE;TZID=America/New_York:20260714T103059",
    "X-SERVER-METADATA:important", "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Alarm",
    "TRIGGER:-PT30M", "END:VALARM",
  ];
  const source = todo(...lines);
  const value = readTodo(source)!;
  assert.equal(value.parentUid, "parent@host");
  assert.equal(value.task.content, "First\nsecond");
  assert.deepEqual(value.task.tags, ["One", "Two", "Three"]);
  assert.equal(value.task.priority, 5);
  assert.equal(value.task.status, 0);
  assert.equal(value.task.timeZone, "America/New_York");
  assert.equal(new Date(value.task.startDate).toISOString(), "2026-07-14T13:30:00.000Z");
  const updated = writeTodo(task({ ...value.task, title: "Rename" }), value.uid, undefined, source);
  assert.doesNotMatch(updated, /RELATED-TO:parent@host/);
  assert.equal(readTodo(updated)?.task.title, "Rename");
  for (const line of lines.slice(1)) {
    if (line !== "RELATED-TO:parent@host") assert.ok(updated.includes(line + "\r\n"), line);
  }
  assert.ok(updated.indexOf("SUMMARY:Rename") < updated.indexOf("BEGIN:VALARM"));
});

test("Zoned times obey seasonal offsets, preserve original zones on edits, and support floating and due-only dates", () => {
  const original = todo("DTSTART;TZID=America/New_York:20261217T094545", "DUE;TZID=America/New_York:20261217T124520");
  const value = readTodo(original)!;
  assert.equal(new Date(value.task.startDate).toISOString(), "2026-12-17T14:45:00.000Z");
  const next = new Date(value.task.startDate);
  next.setMinutes(next.getMinutes() + 12);
  const startDate = readTodo(todo("DTSTART:20261217T145700Z"))!.task.startDate;
  assert.equal(new Date(startDate).valueOf(), next.valueOf());
  const changed = writeTodo(task({ ...value.task, startDate }), value.uid, undefined, original);
  assert.match(changed, /DTSTART;TZID=America\/New_York:20261217T095700/);
  assert.match(changed, /DUE;TZID=America\/New_York:20261217T124520/);
  assert.equal(readTodo(todo("DUE:20261018T093000"))?.task.dueDate, "2026-10-18T09:30");
  assert.equal(readTodo(todo("DUE;VALUE=DATE:20261231"))?.task.dueDate, "2026-12-31");
  for (const priority of [0, 1, 3, 5]) {
    const { id, projectId, ...rest } = task({ startDate: "", dueDate: "2026-12-13T08:15", isAllDay: false, priority });
    const result = readTodo(writeTodo({ id, projectId, ...rest }, "id"))!;
    assert.deepEqual(result.task, rest);
  }
});

test("Reopening a completed task clears completion metadata and preserves an unrelated alarm", () => {
  const source = todo("SUMMARY:Complete", "STATUS:COMPLETED", "COMPLETED:20260101T000000Z",
    "PERCENT-COMPLETE:100", "BEGIN:VALARM", "DESCRIPTION:Take a break", "END:VALARM");
  const current = readTodo(source)!;
  const open = writeTodo(task({ ...current.task, status: 0 }), current.uid, undefined, source);
  assert.equal(readTodo(open)?.task.status, 0);
  assert.doesNotMatch(open, /COMPLETED/);
  assert.match(open, /PERCENT-COMPLETE:0/);
  assert.match(open, /DESCRIPTION:Take a break/);
  assert.equal(readTodo(todo("PERCENT-COMPLETE:100"))?.task.status, 2);
  assert.equal(readTodo(todo("STATUS:CANCELLED"))?.task.status, -1);
});

test("Retains VTIMEZONE and advanced recurrence metadata while blocking unsupported date changes", () => {
  const zone = ["BEGIN:VTIMEZONE", "TZID:Europe/Berlin", "BEGIN:STANDARD", "DTSTART:20001029T030000",
    "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD", "END:VTIMEZONE"];
  const source = calendar(...zone, "BEGIN:VTODO", "UID:series", "SUMMARY:Sample",
    "DTSTART;TZID=Europe/Berlin:20261212T103000", "RRULE:FREQ=WEEKLY;BYDAY=SA",
    "EXDATE;TZID=Europe/Berlin:20261219T103000", "END:VTODO");
  const { task: fields } = readTodo(source)!;
  const changed = writeTodo(task({ ...fields, priority: 1 }), "series", "p1", source);
  assert.ok(changed.includes(zone.join("\r\n")));
  assert.match(changed, /EXDATE;TZID=Europe\/Berlin:20261219T103000/);
  assert.equal(readTodo(changed)?.parentUid, "p1");
  assert.equal(readTodo(changed)?.task.repeatFlag, "RRULE:FREQ=WEEKLY;BYDAY=SA");
  assert.throws(() => writeTodo(task({ ...fields, startDate: "2027-01-11T12:00" }), "series", undefined, source));
});

test("Clearing managed fields leaves unrelated sibling links and third-party metadata intact", () => {
  const source = todo("SUMMARY:Try", "DESCRIPTION:Text", "CATEGORIES:one,two", "RELATED-TO;RELTYPE=CHILD:child",
    "RELATED-TO;RELTYPE=PARENT:old", "DUE;VALUE=DATE:20261224", "X-EXTRA:blue");
  const value = readTodo(source)!;
  const changed = writeTodo(task({ ...value.task, content: "", tags: [], dueDate: "" }), value.uid, undefined, source);
  assert.doesNotMatch(changed, /DESCRIPTION:|CATEGORIES:|RELTYPE=PARENT|DUE;/);
  assert.match(changed, /RELATED-TO;RELTYPE=CHILD:child/);
  assert.match(changed, /X-EXTRA:blue/);
  assert.equal(readTodo(changed)?.task.dueDate, "");
});

test("CalDAV checks checklist metadata and rejects unknown fields and duplicate IDs", () => {
  const item = { id: "a", title: "Review", status: 1, sortOrder: 9, isAllDay: true, timeZone: "UTC" };
  const parse = (entries: unknown[]) => readTodo(todo("X-KOTARACAL-CHECKLIST:" + JSON.stringify(entries)));
  assert.deepEqual(parse([item])?.task.items, [item]);
  for (const rows of [[null], [item, item], [{ ...item, status: "1" }], [{ ...item, isAllDay: 1 }],
    [{ ...item, sortOrder: [] }], [{ ...item, extra: "unknown" }]]) {
    assert.throws(() => parse(rows));
  }
});

test("CalDAV ignores events but refuses ambiguous, malformed, or mismatched resources", () => {
  const event = calendar("BEGIN:VEVENT", "UID:event", "SUMMARY:Show", "END:VEVENT");
  assert.equal(readTodo(event), null);
  assert.throws(() => writeTodo(task(), "event", undefined, event));
  assert.throws(() => writeTodo(task(), "wrong", undefined, todo()));
  assert.throws(() => writeTodo(task(), "a\r\nUID:b"));
  assert.throws(() => writeTodo(task({ repeatFlag: "RRULE:FREQ=DAILY\nEND:VTODO" }), "a"));
  assert.throws(() => writeTodo(task({ startDate: "2026-02-29" }), "a"));
  for (const invalid of [
    "<html>No calendar</html>", todo("UID:another"), todo("SUMMARY:First", "SUMMARY:Second"),
    todo("RECURRENCE-ID:20260101T080000Z"), todo("RELATED-TO:external@host"),
    todo("RELATED-TO:a", "RELATED-TO:b"), todo("DTSTART:20260229"), todo("DTSTART:20260101T296199Z"),
    todo("DUE;TZID=Unknown/Timezone:20261217T124520"), todo("DTSTART;TZID=America/New_York:20260308T023000"),
    todo("DTSTART:20261217T000000Z", "DUE;VALUE=DATE:20261218"),
    todo("X-KOTARACAL-CHECKLIST:[]x"), todo("X-KOTARACAL-CHECKLIST:[{}]"),
    todo("RRULE:FREQ=DAILY;FREQ=MONTHLY"), todo("BEGIN:VEVENT", "END:VEVENT"),
    calendar("METHOD:REQUEST", "BEGIN:VTODO", "UID:meeting", "END:VTODO"),
    todo("BEGIN:VALARM", "END:VEVENT"), todo("END:VTODO", "BEGIN:VTODO", "UID:second"),
    calendar("BEGIN:VEVENT", "END:VEVENT", "BEGIN:VTODO", "UID:a", "END:VTODO"),
  ]) assert.throws(() => readTodo(invalid), invalid);
});
