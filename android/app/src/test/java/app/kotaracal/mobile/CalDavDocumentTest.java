package app.kotaracal.mobile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/** JVM fixtures mirror tests/dav-ical.test.ts. No network or device data. */
public final class CalDavDocumentTest {
    private static String calendar(String lines) {
        return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + lines + "\r\nEND:VCALENDAR\r\n";
    }

    private static String todo(String fields) {
        return calendar("BEGIN:VTODO\r\nUID:external@host\r\n" + fields + "\r\nEND:VTODO");
    }

    private static JSONObject task(String fields) throws Exception {
        return CalDavDocument.read(todo(fields)).getJSONObject("task");
    }

    private static void check(boolean condition) {
        if (!condition) throw new AssertionError();
    }

    private interface Attempt { void run() throws Exception; }

    private static void reject(Attempt attempt) throws Exception {
        try { attempt.run(); }
        catch (IOException e) {
            check("CAL_TASK".equals(e.getMessage()));
            return;
        }
        throw new AssertionError("Expected unsupported VTODO to be rejected");
    }

    private static String unfold(String text) {
        return text.replace("\r\n ", "");
    }

    private static void unicode() throws Exception {
        JSONObject doc = CalDavDocument.read(todo("SUMMARY:一"));
        String uid = "child@host;哥哥,一\\n";
        doc.put("uid", uid).put("parentUid", "parent,1@host");
        JSONObject task = doc.getJSONObject("task");
        String title = "Weave «🍀»; 中文, Test \\ ";
        String notes = "第一行,\n第二行;\\n\nUID:spoof\nEND:VTODO\nBEGIN:VEVENT\n\t  literal spaces";
        for (int i = 0; i < 37; i++) title += "🪴";
        JSONArray tags = new JSONArray().put("植物,绿色").put("priority;3").put("a\\").put("b").put("c\\,d");
        JSONObject item = new JSONObject().put("id", "local-1").put("title", "Call \\ Florist; lilies,\nroses")
            .put("status", 1).put("sortOrder", 42);
        task.put("title", title).put("content", notes).put("priority", 5).put("status", 2)
            .put("startDate", "2026-12-12").put("dueDate", "2026-12-15")
            .put("tags", tags).put("items", new JSONArray().put(item))
            .put("repeatFlag", "RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TH");
        String text = CalDavDocument.write(doc, null);
        check(text.endsWith("END:VCALENDAR\r\n"));
        for (String line : text.split("\r\n")) check(line.getBytes(StandardCharsets.UTF_8).length <= 75);
        check(text.contains("STATUS:COMPLETED\r\n") && text.contains("COMPLETED:20"));
        check(text.contains("PRIORITY:1\r\n") && text.contains("DTSTART;VALUE=DATE:20261212\r\n"));
        check(!text.contains("\r\nUID:spoof") && text.split("\r\nEND:VTODO\r\n").length == 2);
        JSONObject after = CalDavDocument.read(text);
        check(uid.equals(after.getString("uid")) && "parent,1@host".equals(after.getString("parentUid")));
        check(task.toString().equals(after.getJSONObject("task").toString()));
        check(doc.getJSONObject("task").getString("content").equals(notes));
    }

    private static void annotations() throws Exception {
        String data = "X-KOTARACAL-CHECKLIST:[{\"id\":\"a\"\\,\"title\":\"First\"\\,\"status\":0\\,\"sortOrder\":42}\\,"
            + "{\"id\":\"b\"\\,\"title\":\"Other\"\\,\"status\":1\\,\"startDate\":\"2026-12-01\"}]";
        String source = todo("SUMMARY:old\r\n" + data);
        JSONObject doc = CalDavDocument.read(source);
        JSONObject task = doc.getJSONObject("task");
        JSONArray items = task.getJSONArray("items");
        JSONObject a = items.getJSONObject(0), b = items.getJSONObject(1);
        a.remove("sortOrder");
        b.remove("startDate");
        task.put("title", "Renamed");
        check(unfold(CalDavDocument.write(doc, source)).contains(data + "\r\n"));
        task.put("items", new JSONArray().put(b.put("title", "Updated")).put(a.put("status", 1)));
        String next = CalDavDocument.write(doc, source);
        JSONArray saved = CalDavDocument.read(next).getJSONObject("task").getJSONArray("items");
        check(saved.getJSONObject(0).getString("startDate").equals("2026-12-01"));
        check(saved.getJSONObject(0).getString("title").equals("Updated"));
        check(saved.getJSONObject(1).getInt("sortOrder") == 42 && saved.getJSONObject(1).getInt("status") == 1);
        check(!a.has("sortOrder") && !b.has("startDate"));
        task.put("items", new JSONArray());
        check(!CalDavDocument.write(doc, source).contains("CHECKLIST"));
        check(!task("X-KOTARACAL-CHECKLIST:[]").has("items"));
        task.put("items", new JSONArray().put(a).put(a));
        reject(() -> CalDavDocument.write(doc, source));
    }

    private static void preserve() throws Exception {
        String[] lines = {
            "DESCRIPTION;ALTREP=\"cid:contact;x\":First\\Nsecond", "CATEGORIES:One,Two", "CATEGORIES:Three",
            "PRIORITY:4", "STATUS:IN-PROCESS", "PERCENT-COMPLETE:56", "RELATED-TO;RELTYPE=SIBLING:other",
            "DTSTART;TZID=America/New_York:20260714T093016", "DUE;TZID=America/New_York:20260714T103059",
            "X-SERVER-METADATA:important", "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Alarm",
            "TRIGGER:-PT30M", "END:VALARM"
        };
        String source = todo("SUMMARY;LANGUAGE=en:Test\r\nRELATED-TO:parent@host\r\n" + String.join("\r\n", lines));
        JSONObject doc = CalDavDocument.read(source);
        JSONObject task = doc.getJSONObject("task");
        check(doc.getString("parentUid").equals("parent@host"));
        check(task.getString("content").equals("First\nsecond"));
        check(task.getJSONArray("tags").length() == 3 && task.getInt("priority") == 5 && task.getInt("status") == 0);
        check(task.getString("timeZone").equals("America/New_York"));
        check(task.getString("startDate").equals("2026-07-14T21:30"));
        task.put("title", "Rename");
        doc.remove("parentUid");
        String updated = CalDavDocument.write(doc, source);
        check(!updated.contains("RELATED-TO:parent@host"));
        for (String field : lines) check(updated.contains(field + "\r\n"));
        check(updated.indexOf("SUMMARY:Rename") < updated.indexOf("BEGIN:VALARM"));
        task.put("content", "").put("tags", new JSONArray());
        updated = CalDavDocument.write(doc, source);
        check(!updated.contains("DESCRIPTION;ALTREP") && !updated.contains("CATEGORIES:") && updated.contains("DESCRIPTION:Alarm"));
    }

    private static void dates() throws Exception {
        String source = todo("DTSTART;TZID=America/New_York:20261217T094545\r\nDUE;TZID=America/New_York:20261217T124520");
        JSONObject doc = CalDavDocument.read(source);
        JSONObject task = doc.getJSONObject("task");
        check(task.getString("startDate").equals("2026-12-17T22:45"));
        check(task.getString("dueDate").equals("2026-12-18T01:45"));
        task.put("startDate", "2026-12-17T22:57");
        String updated = CalDavDocument.write(doc, source);
        check(updated.contains("DTSTART;TZID=America/New_York:20261217T095700"));
        check(updated.contains("DUE;TZID=America/New_York:20261217T124520"));
        check(task("DUE:20261018T093000").getString("dueDate").equals("2026-10-18T09:30"));
        check(task("DUE;VALUE=DATE:20261231").getString("dueDate").equals("2026-12-31"));
        check(task("DUE:20261018T163000Z").getString("dueDate").equals("2026-10-19T00:30"));
        check(task("DUE;TZID=Europe/Berlin:20261025T023000").getString("dueDate").equals("2026-10-25T09:30"));
        check(task("DUE;TZID=America/New_York:20261101T013000").getString("dueDate").equals("2026-11-01T13:30"));
        check(!task("X-KOTARACAL-UNDATED-TIMED:TRUE").getBoolean("isAllDay"));
        source = todo("DUE:20261018T093000");
        doc = CalDavDocument.read(source);
        task = doc.getJSONObject("task").put("dueDate", "2026-10-18T09:45");
        check(CalDavDocument.write(doc, source).contains("DUE:20261018T094500\r\n"));
        check(CalDavDocument.write(doc, null).contains("DUE:20261018T014500Z\r\n"));
        for (int priority : new int[]{0, 1, 3, 5}) {
            task.put("priority", priority);
            String encoded = CalDavDocument.write(doc, null);
            check(CalDavDocument.read(encoded).getJSONObject("task").toString().equals(task.toString()));
        }
        task.put("dueDate", "").put("isAllDay", false);
        check(CalDavDocument.write(doc, source).contains("X-KOTARACAL-UNDATED-TIMED:TRUE"));
    }

    private static void recurrenceAndStatus() throws Exception {
        String zone = "BEGIN:VTIMEZONE\r\nTZID:Europe/Berlin\r\nBEGIN:STANDARD\r\nDTSTART:20001029T030000\r\n"
            + "TZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\nEND:STANDARD\r\nEND:VTIMEZONE";
        String source = calendar(zone + "\r\nBEGIN:VTODO\r\nUID:series\r\nSUMMARY:Sample\r\n"
            + "DTSTART;TZID=Europe/Berlin:20261212T103000\r\nRRULE:FREQ=WEEKLY;BYDAY=SA\r\n"
            + "EXDATE;TZID=Europe/Berlin:20261219T103000\r\nEND:VTODO");
        JSONObject doc = CalDavDocument.read(source).put("parentUid", "p1");
        doc.getJSONObject("task").put("priority", 1);
        String changed = CalDavDocument.write(doc, source);
        check(changed.contains(zone) && changed.contains("EXDATE;TZID=Europe/Berlin:20261219T103000"));
        check(CalDavDocument.read(changed).getString("parentUid").equals("p1"));
        check(CalDavDocument.read(changed).getJSONObject("task").getString("repeatFlag").equals("RRULE:FREQ=WEEKLY;BYDAY=SA"));
        doc.getJSONObject("task").put("startDate", "2027-01-11T12:00");
        reject(() -> CalDavDocument.write(doc, source));
        String closed = todo("SUMMARY:Done\r\nSTATUS:COMPLETED\r\nCOMPLETED:20260101T000000Z\r\nPERCENT-COMPLETE:100");
        JSONObject completed = CalDavDocument.read(closed);
        completed.getJSONObject("task").put("status", 0);
        String reopened = CalDavDocument.write(completed, closed);
        check(!reopened.contains("COMPLETED") && reopened.contains("PERCENT-COMPLETE:0"));
        check(task("PERCENT-COMPLETE:100").getInt("status") == 2);
        check(task("STATUS:CANCELLED").getInt("status") == -1);
    }

    private static void malformed() throws Exception {
        String event = calendar("BEGIN:VEVENT\r\nUID:event\r\nSUMMARY:Show\r\nEND:VEVENT");
        check(CalDavDocument.read(event) == null);
        JSONObject doc = CalDavDocument.read(todo("SUMMARY:test"));
        reject(() -> CalDavDocument.write(doc, event));
        reject(() -> CalDavDocument.write(doc, todo("SUMMARY:test").replace("external@host", "wrong")));
        reject(() -> CalDavDocument.write(doc.put("uid", "a\r\nUID:b"), null));
        doc.put("uid", "ok");
        doc.getJSONObject("task").put("repeatFlag", "RRULE:FREQ=DAILY\nEND:VTODO");
        reject(() -> CalDavDocument.write(doc, null));
        doc.getJSONObject("task").put("repeatFlag", "").put("dueDate", "2026-02-29");
        reject(() -> CalDavDocument.write(doc, null));
        for (String bad : new String[]{
            "<html>No calendar</html>", todo("UID:another"), todo("SUMMARY:First\nSUMMARY:Second"),
            todo("RECURRENCE-ID:20260101T080000Z"), todo("RELATED-TO:external@host"),
            todo("RELATED-TO:a\nRELATED-TO:b"), todo("DTSTART:20260229"), todo("DTSTART:20260101T296199Z"),
            todo("DUE;TZID=Unknown/Timezone:20261217T124520"), todo("DTSTART;TZID=America/New_York:20260308T023000"),
            todo("DTSTART:20261217T000000Z\nDUE;VALUE=DATE:20261218"), todo("X-KOTARACAL-CHECKLIST:[]x"),
            todo("X-KOTARACAL-CHECKLIST:[{}]"), todo("X-KOTARACAL-CHECKLIST:[[[[]]]]"),
            todo("RRULE:FREQ=DAILY;FREQ=MONTHLY"), todo("BEGIN:VEVENT\nEND:VEVENT"),
            calendar("METHOD:REQUEST\nBEGIN:VTODO\nUID:meeting\nEND:VTODO"),
            todo("BEGIN:VALARM\nEND:VEVENT"), todo("END:VTODO\nBEGIN:VTODO\nUID:second"),
            calendar("BEGIN:VEVENT\nEND:VEVENT\nBEGIN:VTODO\nUID:a\nEND:VTODO"),
        }) reject(() -> CalDavDocument.read(bad));
    }

    public static void main(String[] args) throws Exception {
        TimeZone original = TimeZone.getDefault();
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("Asia/Shanghai"));
            unicode();
            annotations();
            preserve();
            dates();
            recurrenceAndStatus();
            malformed();
            System.out.println("CalDAV VTODO codec fixtures passed");
        } finally {
            TimeZone.setDefault(original);
        }
    }
}
