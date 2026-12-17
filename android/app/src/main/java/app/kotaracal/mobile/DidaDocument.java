package app.kotaracal.mobile;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/** Converts only the fields shared with the task editor. Raw server objects
 * stay in memory for incremental writes and never become local documents. */
final class DidaDocument {
    private DidaDocument() {}

    private static final Pattern ID = Pattern.compile("[A-Za-z0-9_-]{1,256}");
    private static final Pattern OFFSET = Pattern.compile("(?i)(?:GMT|UTC)?([+-])(\\d{1,2})(?::?([0-5]\\d))?");
    private static final DateTimeFormatter MINUTE =
        DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm", Locale.ROOT);
    private static final DateTimeFormatter WIRE = DateTimeFormatter
        .ofPattern("uuuu-MM-dd'T'HH:mm:ss'+0000'", Locale.ROOT).withZone(ZoneOffset.UTC);

    static void check(boolean ok) throws IOException {
        if (!ok) throw new IOException("DAV_TASK");
    }

    static String id(Object value) throws IOException {
        check(value instanceof String && ID.matcher((String) value).matches());
        return (String) value;
    }

    static String text(JSONObject raw, String key) throws IOException {
        Object value = raw.opt(key);
        if (value == null || value == JSONObject.NULL) return "";
        check(value instanceof String);
        return (String) value;
    }

    static int number(JSONObject raw, String key, int fallback, int... allowed) throws IOException {
        Object value = raw.opt(key);
        if (value == null || value == JSONObject.NULL) return fallback;
        for (int n : allowed) {
            if (value instanceof Number && ((Number) value).doubleValue() == n || String.valueOf(n).equals(value)) return n;
        }
        throw new IOException("DAV_TASK");
    }

    private static JSONArray array(JSONObject raw, String key) throws IOException {
        if (raw.isNull(key)) return new JSONArray();
        JSONArray values = raw.optJSONArray(key);
        check(values != null);
        return values;
    }

    // Timed tasks use device-local civil minutes. All-day boundaries use
    // midnight in the task's time zone, including on the exclusive end day.
    private static ZoneId zone(String value) {
        Matcher offset = OFFSET.matcher(value);
        if (!offset.matches()) return ZoneId.of(value);
        String minutes = offset.group(3) == null ? "00" : offset.group(3);
        return ZoneOffset.of(offset.group(1) + (offset.group(2).length() == 1 ? "0" : "") + offset.group(2) + ":" + minutes);
    }

    private static String readDate(String value, boolean allDay, String zone) {
        if (value.isEmpty()) return "";
        if (allDay && value.length() == 10) return LocalDate.parse(value).toString();
        String iso = value.replaceFirst("([+-]\\d{2})(\\d{2})$", "$1:$2");
        Instant instant = OffsetDateTime.parse(iso).toInstant();
        return allDay ? instant.atZone(zone(zone)).toLocalDate().toString()
            : MINUTE.format(instant.atZone(ZoneId.systemDefault()));
    }

    private static Object writeDate(String value, boolean allDay, String zone) throws IOException {
        if (value.isEmpty()) return JSONObject.NULL;
        LocalDateTime local = allDay ? LocalDate.parse(value).atStartOfDay() : LocalDateTime.parse(value);
        ZonedDateTime time = local.atZone(allDay ? zone(zone) : ZoneId.systemDefault());
        check(time.toLocalDateTime().equals(local)); // A missing minute in a DST gap.
        return WIRE.format(time.toInstant());
    }

    private static boolean checklist(JSONObject raw) throws IOException {
        String kind = text(raw, "kind");
        return "CHECKLIST".equals(kind) || (kind.isEmpty() && array(raw, "items").length() > 0);
    }

    private static JSONArray readItems(JSONObject raw) throws Exception {
        JSONArray rows = array(raw, "items"), clean = new JSONArray();
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject item = rows.getJSONObject(i);
            String id = id(item.opt("id"));
            check(seen.add(id) && item.opt("title") instanceof String);
            clean.put(new JSONObject().put("id", id).put("title", item.getString("title"))
                .put("status", number(item, "status", 0, 0, 1)));
        }
        return clean;
    }

    static JSONObject decode(JSONObject raw, String uid, String parentUid) throws IOException {
        try {
            check(!"NOTE".equals(raw.opt("kind")));
            String zone = text(raw, "timeZone");
            if (zone.isEmpty()) zone = ZoneId.systemDefault().getId();
            check(raw.isNull("isAllDay") || raw.opt("isAllDay") instanceof Boolean);
            boolean allDay = raw.optBoolean("isAllDay", false);
            boolean list = checklist(raw);
            String field = list ? "desc" : "content";
            if (raw.isNull(field)) field = list ? "content" : "desc";
            JSONObject task = new JSONObject()
                .put("title", text(raw, "title")).put("content", text(raw, field))
                .put("startDate", readDate(text(raw, "startDate"), allDay, zone))
                .put("dueDate", readDate(text(raw, "dueDate"), allDay, zone))
                .put("isAllDay", allDay).put("timeZone", zone)
                .put("repeatFlag", text(raw, "repeatFlag"))
                .put("priority", number(raw, "priority", 0, 0, 1, 3, 5))
                .put("status", number(raw, "status", 0, -1, 0, 2))
                .put("tags", array(raw, "tags")).put("items", readItems(raw));
            return WebDavDocument.document(new JSONObject().put("schema", "kotaracal.task.v1")
                .put("uid", uid).put("parentUid", parentUid).put("task", task));
        } catch (Exception invalid) {
            throw new IOException("DAV_TASK");
        }
    }

    // Dida365 replaces the entire array. Only return opaque metadata to the
    // same server item it came from. The server allocates IDs for new items.
    private static JSONArray writeItems(JSONArray items, JSONObject original) throws Exception {
        Map<String, JSONObject> originals = new HashMap<>();
        if (original != null) {
            JSONArray rows = array(original, "items");
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                originals.put(id(row.opt("id")), row);
            }
        }
        Set<String> seen = new HashSet<>();
        JSONArray result = new JSONArray();
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            String key = id(item.opt("id")), title = item.getString("title");
            check(seen.add(key) && !title.trim().isEmpty());
            JSONObject old = originals.get(key);
            if (original != null && old == null && !WebDavClient.UID.matcher(key).matches() && !key.startsWith("local-")) {
                throw new IOException("DAV_CHANGED");
            }
            JSONObject next = old == null ? new JSONObject() : new JSONObject(old.toString());
            int status = item.getInt("status");
            if (status != next.optInt("status", 0)) {
                next.put("completedTime", status == 1 ? WIRE.format(Instant.now()) : JSONObject.NULL);
            }
            result.put(next.put("title", title).put("status", status));
        }
        return result;
    }

    /** POST only changed fields. The id and projectId alone signify a no-op.
     * Completion and reopening use separate, explicitly verified operations. */
    static JSONObject payload(String project, String remoteId, JSONObject doc, String parentId, JSONObject original)
            throws IOException {
        try {
            JSONObject clean = WebDavDocument.document(doc);
            JSONObject task = clean.getJSONObject("task");
            JSONObject prior = original == null ? null : decode(original, clean.getString("uid"), null).getJSONObject("task");
            JSONObject body = new JSONObject().put("projectId", id(project));
            if (remoteId != null) body.put("id", id(remoteId));
            for (String key : new String[]{"title", "priority", "repeatFlag"}) {
                if (prior == null || !task.get(key).equals(prior.get(key))) body.put(key, task.get(key));
            }
            String parent = parentId == null || parentId.isEmpty() ? "" : id(parentId);
            check(!parent.equals(remoteId) && !parent.startsWith("local-") && !parent.startsWith("demo-"));
            if (!parent.equals(original == null ? "" : text(original, "parentId"))) body.put("parentId", parent);
            JSONArray items = array(task, "items");
            boolean list = original != null && checklist(original);
            boolean convert = !list && items.length() > 0 && (prior == null || prior.getJSONArray("items").length() == 0);
            if (convert) body.put("kind", "CHECKLIST");
            if (convert || prior == null || !task.getString("content").equals(prior.getString("content"))) {
                body.put(list || convert ? "desc" : "content", task.getString("content"));
            }
            if (prior == null ? items.length() > 0 : !items.toString().equals(prior.getJSONArray("items").toString())) {
                body.put("items", writeItems(items, original));
            }
            if (prior == null || !task.getJSONArray("tags").toString().equals(prior.getJSONArray("tags").toString())) {
                body.put("tags", task.getJSONArray("tags"));
            }
            boolean allDay = task.getBoolean("isAllDay");
            String zone = task.getString("timeZone");
            boolean timing = prior == null || allDay != prior.getBoolean("isAllDay") || !zone.equals(prior.getString("timeZone"));
            if (zone.isEmpty()) zone = ZoneId.systemDefault().getId();
            for (String key : new String[]{"startDate", "dueDate"}) {
                String date = task.getString(key);
                if (prior == null ? !date.isEmpty() : timing || !date.equals(prior.getString(key))) {
                    body.put(key, writeDate(date, allDay, zone));
                }
            }
            if (timing || body.has("startDate") || body.has("dueDate")) {
                body.put("isAllDay", allDay).put("timeZone", zone);
            }
            return body;
        } catch (IOException known) {
            throw known;
        } catch (Exception invalid) {
            throw new IOException("DAV_TASK");
        }
    }
}
