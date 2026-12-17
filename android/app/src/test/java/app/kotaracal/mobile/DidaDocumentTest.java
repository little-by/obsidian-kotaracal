package app.kotaracal.mobile;

import java.io.IOException;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/** Synthetic task fixtures. No device, token, or server is needed. */
public final class DidaDocumentTest {
    private static final String UID = "12345678-1234-4789-8abc-000000000001";
    private static final String PARENT = "12345678-1234-4789-8abc-000000000002";

    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }

    private static JSONObject copy(JSONObject obj) throws Exception {
        return new JSONObject(obj.toString());
    }

    private static JSONObject raw() throws Exception {
        return new JSONObject().put("id", "child").put("projectId", "inbox123").put("parentId", "parent")
            .put("title", "编辑周报").put("content", "line 1\nline 2 🪴").put("tags", new JSONArray().put("组内"))
            .put("priority", 3).put("status", 0).put("isAllDay", true).put("timeZone", "Asia/Hong_Kong")
            .put("startDate", "2026-12-30T16:00:00.000+0000").put("dueDate", "2026-12-31T16:00:00+00:00")
            .put("repeatFlag", "RRULE:FREQ=MONTHLY;INTERVAL=1").put("reminders", new JSONArray().put("TRIGGER:PT0S"))
            .put("private", "ordinary private metadata");
    }

    private static void oneDay() throws Exception {
        JSONObject raw = raw();
        JSONObject doc = DidaDocument.decode(raw, UID, PARENT);
        check(doc.getString("uid").equals(UID) && doc.getString("parentUid").equals(PARENT));
        check(doc.toString().equals(WebDavDocument.document(doc).toString()));
        check(!doc.toString().contains("private") && !doc.toString().contains("inbox123"));
        JSONObject task = doc.getJSONObject("task");
        check(task.getString("startDate").equals("2026-12-31") && task.getString("dueDate").equals("2027-01-01"));
        check(task.getJSONArray("items").length() == 0 && task.getString("content").equals(raw.getString("content")));
        JSONObject create = DidaDocument.payload("inbox123", null, doc, "parent", null);
        check(create.getString("startDate").equals("2026-12-30T16:00:00+0000"));
        check(create.getString("dueDate").equals("2026-12-31T16:00:00+0000"));
        check(create.getString("parentId").equals("parent") && create.getString("repeatFlag").equals(raw.getString("repeatFlag")));
        check(!create.has("uid") && !create.has("parentUid") && !create.has("status") && !create.has("id"));
        check(!create.has("reminders") && !create.has("items") && !create.has("desc"));
        check(DidaDocument.payload("inbox123", "child", doc, "parent", raw).length() == 2);
        task.put("title", "任务改名").put("status", 2);
        JSONObject edit = DidaDocument.payload("inbox123", "child", doc, "parent", raw);
        check(edit.length() == 3 && "任务改名".equals(edit.getString("title")));
        task.put("startDate", "").put("dueDate", "");
        JSONObject clear = DidaDocument.payload("inbox123", "child", doc, null, raw);
        check(clear.has("startDate") && clear.isNull("startDate") && clear.has("dueDate") && clear.isNull("dueDate"));
        check("".equals(clear.getString("parentId")));
        JSONObject fixed = raw.put("timeZone","GMT+0530").put("startDate","2026-05-01T19:00:00Z").put("dueDate", "2026-05-03");
        JSONObject fields = DidaDocument.decode(fixed, UID, null).getJSONObject("task");
        check("2026-05-02".equals(fields.getString("startDate")) && "2026-05-03".equals(fields.getString("dueDate")));
    }

    private static void timed() throws Exception {
        JSONObject raw = raw().put("isAllDay", false).put("startDate", "2026-07-11T13:15:48.123Z")
            .put("dueDate", "2026-07-11T14:00:01+0000");
        JSONObject doc = DidaDocument.decode(raw, UID, null);
        JSONObject task = doc.getJSONObject("task");
        check(task.getString("startDate").equals("2026-07-11T09:15"));
        check(task.getString("dueDate").equals("2026-07-11T10:00"));
        task.put("dueDate", "2026-07-11T12:00");
        JSONObject edit = DidaDocument.payload("p1", "child", doc, "parent", raw);
        check(!edit.has("startDate") && edit.getString("dueDate").equals("2026-07-11T16:00:00+0000"));
        task.put("startDate", "2026-03-08T02:30");
        try {
            DidaDocument.payload("p1", "child", doc, "parent", raw);
            throw new AssertionError("Nonexistent civil time accepted");
        } catch (IOException error) {
            check("DAV_TASK".equals(error.getMessage()));
        }
    }

    private static void checklist() throws Exception {
        JSONArray items = new JSONArray().put(new JSONObject().put("id", "a").put("title", "One")
            .put("status", 1).put("sortOrder", 23).put("completedTime", "previous"))
            .put(new JSONObject().put("id", "b").put("title", "Two").put("status", 0).put("timeZone","UTC"));
        JSONObject raw = raw().put("kind", "CHECKLIST").put("desc", "").put("items", items);
        JSONObject doc = DidaDocument.decode(raw, UID, PARENT);
        JSONObject task = doc.getJSONObject("task");
        check("".equals(task.getString("content")) && !task.toString().contains("sortOrder"));
        JSONArray rows = task.getJSONArray("items");
        rows.getJSONObject(0).put("status", 0);
        rows.getJSONObject(1).put("status", 1);
        rows.put(new JSONObject().put("id", PARENT).put("title", "Three").put("status", 0));
        task.put("content", "new description");
        JSONObject edit = DidaDocument.payload("p1", "child", doc, "parent", raw);
        check(edit.getString("desc").equals("new description") && !edit.has("content") && !edit.has("kind"));
        JSONArray changed = edit.getJSONArray("items");
        check(changed.getJSONObject(0).getInt("sortOrder") == 23 && changed.getJSONObject(0).isNull("completedTime"));
        check("UTC".equals(changed.getJSONObject(1).getString("timeZone")));
        check(changed.getJSONObject(1).getString("completedTime").endsWith("+0000"));
        check(!changed.getJSONObject(2).has("id"));
        check("previous".equals(items.getJSONObject(0).getString("completedTime")));
        JSONObject created = DidaDocument.payload("p1", null, doc, "parent", null);
        check("CHECKLIST".equals(created.getString("kind")) && created.has("desc") && !created.has("content"));
        check(!created.getJSONArray("items").getJSONObject(0).has("id"));
        task.put("items", new JSONArray());
        check(DidaDocument.payload("p1", "child", doc, "parent", raw).getJSONArray("items").length() == 0);
        raw.remove("kind");
        raw.remove("desc");
        check(DidaDocument.decode(raw, UID, PARENT).getJSONObject("task").getString("content").equals(raw.getString("content")));
        items.put(copy(items.getJSONObject(0)));
        reject(raw);
    }

    private static void reject(JSONObject raw) throws Exception {
        try {
            DidaDocument.decode(raw, UID, null);
            throw new AssertionError("Bad task accepted");
        } catch (IOException error) {
            check("DAV_TASK".equals(error.getMessage()) && error.getCause() == null);
        }
    }

    public static void main(String[] args) throws Exception {
        TimeZone old = TimeZone.getDefault();
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("America/New_York"));
            oneDay();
            timed();
            checklist();
            reject(raw().put("kind", "NOTE"));
            reject(raw().put("status", 7));
            reject(raw().put("priority", "2"));
            reject(raw().put("title", "two\nlines"));
            reject(raw().put("startDate", "private-not-a-date"));
            reject(raw().put("dueDate", "2026-02-29"));
            reject(raw().put("items", new JSONObject()));
        } finally {
            TimeZone.setDefault(old);
        }
        System.out.println("Dida365 date, description and checklist codec checks passed");
    }
}
