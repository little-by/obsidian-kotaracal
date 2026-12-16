package app.kotaracal.mobile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

/** Matches src/dav-web.ts. Never serialize a local row or its sync state directly. */
final class WebDavDocument {
    private static final String SCHEMA = "kotaracal.task.v1";
    private static final String[] STRINGS = {"title", "content", "startDate", "dueDate", "timeZone", "repeatFlag"};

    static JSONObject decode(String uid, String body) throws Exception {
        if (body.getBytes(StandardCharsets.UTF_8).length > WebDavClient.TASK_LIMIT) throw new IOException("DAV_SIZE");
        try {
            // A task only needs five levels. Bound parser recursion before decoding.
            int depth = 0;
            boolean inString = false;
            for (int i = 0; i < body.length(); i++) {
                char c = body.charAt(i);
                if (inString && c == '\\') { i++; continue; }
                if (c == '"') inString = !inString;
                if (inString) continue;
                if (c == '{' || c == '[') check(++depth <= 8);
                if (c == '}' || c == ']') check(--depth >= 0);
            }
            check(!inString && depth == 0);
            JSONTokener parser = new JSONTokener(body);
            JSONObject result = document(new JSONObject(parser));
            check(uid.equals(result.getString("uid")) && parser.nextClean() == 0);
            return result;
        } catch (Exception e) {
            throw new IOException("DAV_TASK");
        }
    }

    static JSONObject document(JSONObject row) throws Exception {
        String uid = string(row, "uid");
        check(WebDavClient.UID.matcher(uid).matches() && SCHEMA.equals(row.opt("schema")));
        JSONObject out = new JSONObject().put("schema", SCHEMA).put("uid", uid);
        if (row.has("parentUid")) {
            String parent = string(row, "parentUid");
            check(WebDavClient.UID.matcher(parent).matches() && !parent.equals(uid));
            out.put("parentUid", parent);
        }

        JSONObject source = row.getJSONObject("task"), task = new JSONObject();
        for (String key : STRINGS) task.put(key, string(source, key));
        String title = task.getString("title");
        check(!title.trim().isEmpty() && !title.contains("\n") && !title.contains("\r"));
        check(source.opt("isAllDay") instanceof Boolean);
        boolean allDay = source.getBoolean("isAllDay");
        String start = task.getString("startDate"), end = task.getString("dueDate");
        date(start, allDay);
        date(end, allDay);
        check(end.isEmpty() || start.compareTo(end) <= 0);
        task.put("isAllDay", allDay);
        task.put("priority", number(source, "priority", 0, 1, 3, 5));
        task.put("status", number(source, "status", -1, 0, 2));
        JSONArray tags = source.getJSONArray("tags");
        for (int i = 0; i < tags.length(); i++) {
            check(tags.get(i) instanceof String && !tags.getString(i).trim().isEmpty());
        }
        task.put("tags", tags);
        if (source.has("items")) {
            JSONArray items = source.getJSONArray("items"), clean = new JSONArray();
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.getJSONObject(i);
                String id = string(item, "id");
                check(!id.isEmpty());
                clean.put(new JSONObject().put("id", id).put("title", string(item, "title"))
                    .put("status", number(item, "status", 0, 1)));
            }
            task.put("items", clean);
        }
        out.put("task", task);
        if (!StandardCharsets.UTF_8.newEncoder().canEncode(out.toString())) throw new IOException("DAV_TASK");
        return out;
    }

    static String hash(JSONObject doc) throws Exception {
        return WebDavClient.digest(doc.toString());
    }

    private static void date(String value, boolean allDay) throws Exception {
        if (value.isEmpty()) return;
        check(value.matches(allDay ? "\\d{4}-\\d\\d-\\d\\d" : "\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d"));
        if (allDay) LocalDate.parse(value);
        else LocalDateTime.parse(value);
    }

    private static String string(JSONObject object, String key) throws Exception {
        check(object.opt(key) instanceof String);
        return object.getString(key);
    }

    private static int number(JSONObject object, String key, int... choices) throws Exception {
        Object raw = object.get(key);
        if (raw instanceof Number) {
            for (int value : choices) if (((Number) raw).doubleValue() == value) return value;
        }
        throw new IOException("DAV_TASK");
    }

    private static void check(boolean ok) throws IOException {
        if (!ok) throw new IOException("DAV_TASK");
    }
}
