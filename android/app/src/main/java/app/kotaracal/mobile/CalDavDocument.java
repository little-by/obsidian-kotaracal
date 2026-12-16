package app.kotaracal.mobile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.ResolverStyle;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

/** The single-VTODO subset shared with src/dav-ical.ts. UIDs here are calendar
 * identities, independent of both resource URLs and local Android UUIDs. */
final class CalDavDocument {
    private static final String CHECKLIST = "X-KOTARACAL-CHECKLIST";
    private static final String ZONE = "X-KOTARACAL-TIMEZONE";
    private static final String UNDATED = "X-KOTARACAL-UNDATED-TIMED";
    private static final String PARENT = "RELATED-TO";
    private static final DateTimeFormatter STAMP = DateTimeFormatter
        .ofPattern("uuuuMMdd'T'HHmmss", Locale.ROOT).withResolverStyle(ResolverStyle.STRICT);
    private static final DateTimeFormatter MINUTE = DateTimeFormatter
        .ofPattern("uuuu-MM-dd'T'HH:mm", Locale.ROOT).withResolverStyle(ResolverStyle.STRICT);

    private CalDavDocument() {}

    static JSONObject read(String text) throws IOException {
        try {
            Calendar source = parse(text);
            return source == null ? null : decode(source);
        } catch (Exception invalid) {
            // Never expose parse errors containing raw calendar data.
            throw new IOException("CAL_TASK");
        }
    }

    static String write(JSONObject doc, String previous) throws IOException {
        try {
            Calendar source = previous == null ? new Calendar() : parse(previous);
            check(source != null);
            return encode(doc, source, previous == null ? null : decode(source));
        } catch (Exception invalid) {
            throw new IOException("CAL_TASK");
        }
    }

    private static void check(boolean condition) throws IOException {
        if (!condition) throw new IOException("CAL_TASK");
    }

    private static String escape(String value) {
        return value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
            .replace("\r\n", "\n").replace('\r', '\n').replace("\n", "\\n");
    }

    private static String unescape(String value) {
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            if (ch == '\\' && i + 1 < value.length() && "\\;,nN".indexOf(value.charAt(i + 1)) >= 0) {
                ch = value.charAt(++i);
                if (ch == 'n' || ch == 'N') ch = '\n';
            }
            text.append(ch);
        }
        return text.toString();
    }

    // Fold by octets, keeping UTF-8 sequences intact and counting the continuation space.
    private static void line(StringBuilder out, String text) throws IOException {
        int bytes = 0;
        for (int i = 0; i < text.length();) {
            int c = text.codePointAt(i);
            check(c != 0 && c != '\n' && c != '\r' && (c < 0xd800 || c > 0xdfff));
            int width = c < 128 ? 1 : c < 2048 ? 2 : c < 65536 ? 3 : 4;
            if (bytes + width > 75) {
                out.append("\r\n ");
                bytes = 1;
            }
            bytes += width;
            out.appendCodePoint(c);
            i += Character.charCount(c);
        }
        out.append("\r\n");
    }

    private static final class Field {
        final String raw, value;
        final Map<String, String> params = new HashMap<>();
        String name;

        // Quoted parameter values can contain both delimiters.
        Field(String raw) throws IOException {
            this.raw = raw;
            boolean quoted = false;
            int start = 0;
            for (int i = 0; i < raw.length(); i++) {
                char c = raw.charAt(i);
                if (c == '"') quoted = !quoted;
                if (quoted || (c != ':' && c != ';')) continue;
                String part = raw.substring(start, i);
                if (start == 0) {
                    check(part.matches("[a-zA-Z0-9_-]+"));
                    name = part.toUpperCase(Locale.ROOT);
                } else {
                    int eq = part.indexOf('=');
                    check(eq > 0);
                    String key = part.substring(0, eq).toUpperCase(Locale.ROOT);
                    String param = part.substring(eq + 1);
                    if (param.length() >= 2 && param.startsWith("\"") && param.endsWith("\"")) {
                        param = param.substring(1, param.length() - 1);
                    }
                    check(params.put(key, param) == null);
                }
                if (c == ':') {
                    value = raw.substring(i + 1);
                    return;
                }
                start = i + 1;
            }
            throw new IOException("CAL_TASK");
        }

        boolean editable() {
            String type = params.get("RELTYPE");
            return !PARENT.equals(name) || type == null || "PARENT".equalsIgnoreCase(type);
        }
    }

    private static final class Calendar {
        List<String> before = Arrays.asList("BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KotaraCal//Tasks//EN", "BEGIN:VTODO");
        List<String> after = Arrays.asList("END:VTODO", "END:VCALENDAR");
        final List<Field> fields = new ArrayList<>();

        Field get(String key) throws IOException {
            Field found = null;
            for (Field field : fields) {
                if (!key.equals(field.name) || !field.editable()) continue;
                check(found == null && !field.params.containsKey("ENCODING"));
                found = field;
            }
            return found;
        }

        String text(String key) throws IOException {
            Field field = get(key);
            return field == null ? "" : unescape(field.value);
        }
    }

    private static Calendar parse(String source) throws IOException {
        check(source.indexOf('\0') < 0 && StandardCharsets.UTF_8.newEncoder().canEncode(source));
        if (source.startsWith("\ufeff")) source = source.substring(1);
        String unfolded = source.replace("\r\n", "\n").replace("\n ", "").replace("\n\t", "");
        check(unfolded.indexOf('\r') < 0);
        List<String> lines = new ArrayList<>();
        for (String raw : unfolded.split("\n")) if (!raw.isEmpty()) lines.add(raw);
        check(!lines.isEmpty() && lines.get(0).equalsIgnoreCase("BEGIN:VCALENDAR")
            && lines.get(lines.size() - 1).equalsIgnoreCase("END:VCALENDAR"));

        Calendar cal = new Calendar();
        ArrayDeque<String> stack = new ArrayDeque<>();
        boolean incompatible = false;
        int begin = -1, suffix = -1;
        for (int i = 0; i < lines.size(); i++) {
            Field field = new Field(lines.get(i));
            if ("BEGIN".equals(field.name) || "END".equals(field.name)) {
                check(field.params.isEmpty() && field.value.matches("[a-zA-Z0-9_-]+"));
                String type = field.value.toUpperCase(Locale.ROOT);
                if ("END".equals(field.name)) {
                    check(type.equals(stack.poll()) && (!stack.isEmpty() || i == lines.size() - 1));
                    if ("VTODO".equals(type) && suffix < 0) suffix = i;
                    continue;
                }
                if ("VCALENDAR".equals(type)) check(i == 0);
                if (Arrays.asList("VEVENT", "VFREEBUSY", "VJOURNAL", "VTIMEZONE").contains(type)) {
                    check(stack.size() == 1);
                }
                if ("VTODO".equals(type)) {
                    check(stack.size() == 1 && begin == -1);
                    begin = i;
                } else if (stack.size() == 1 && !"VTIMEZONE".equals(type)) incompatible = true;
                if ("VTODO".equals(stack.peek()) && suffix < 0) suffix = i;
                stack.push(type);
            } else if ("VTODO".equals(stack.peek())) {
                check(suffix < 0 && !"RECURRENCE-ID".equals(field.name));
                cal.fields.add(field);
            } else if (stack.size() == 1 && ("METHOD".equals(field.name)
                    || ("VERSION".equals(field.name) && !"2.0".equals(field.value)))) incompatible = true;
        }
        check(stack.isEmpty());
        if (begin < 0) return null;
        check(!incompatible && suffix > begin);
        cal.before = lines.subList(0, begin + 1);
        cal.after = lines.subList(suffix, lines.size());
        return cal;
    }

    // Task dates in both clients are device-local civil minutes. Preserve UTC,
    // TZID and floating semantics independently for each changed field.
    private static ZonedDateTime zoned(LocalDateTime date, ZoneId zone, ZoneOffset preferred) throws IOException {
        ZonedDateTime time = ZonedDateTime.ofLocal(date, zone, preferred);
        check(time.toLocalDateTime().equals(date)); // DST gap
        return time;
    }

    private static String date(Field field) throws IOException {
        if (field == null) return "";
        String value = field.value.toUpperCase(Locale.ROOT);
        String zone = field.params.get("TZID"), type = field.params.get("VALUE");
        boolean day = value.matches("[0-9]{8}"), utc = value.endsWith("Z");
        check(type == null || (day ? "DATE" : "DATE-TIME").equalsIgnoreCase(type));
        check(zone == null || (!day && !utc));
        if (day) return LocalDate.parse(value, DateTimeFormatter.BASIC_ISO_DATE).toString();
        check(value.matches("[0-9]{8}T[0-9]{6}Z?"));
        LocalDateTime local = LocalDateTime.parse(value.substring(0, 15), STAMP);
        if (zone == null && !utc) return MINUTE.format(local);
        // Match dav-ical.ts when clocks move back. Its first projection
        // uses the offset at the requested wall minute interpreted as UTC.
        ZoneId source = utc ? ZoneOffset.UTC : ZoneId.of(zone);
        ZoneOffset preferred = source.getRules().getOffset(local.toInstant(ZoneOffset.UTC));
        ZonedDateTime instant = zoned(local, source, preferred);
        return MINUTE.format(instant.withZoneSameInstant(ZoneId.systemDefault()));
    }

    private static String dateLine(String name, String value, boolean day, Field prior) throws IOException {
        if (value.isEmpty()) return null;
        if (day) return name + ";VALUE=DATE:" + LocalDate.parse(value).format(DateTimeFormatter.BASIC_ISO_DATE);
        LocalDateTime local = LocalDateTime.parse(value, MINUTE);
        ZonedDateTime time = zoned(local, ZoneId.systemDefault(), null);
        String zone = prior == null ? null : prior.params.get("TZID");
        if (zone != null) return name + ";TZID=" + zone + ":" + STAMP.format(time.withZoneSameInstant(ZoneId.of(zone)));
        if (prior != null && prior.value.length() == 15) return name + ":" + STAMP.format(local);
        return name + ":" + STAMP.format(time.withZoneSameInstant(ZoneOffset.UTC)) + "Z";
    }

    private static String rule(String raw) throws IOException {
        Set<String> keys = new HashSet<>();
        for (String piece : raw.split(";", -1)) {
            check(piece.matches("[a-zA-Z0-9_-]+=[a-zA-Z0-9_,+\\-]+"));
            int sep = piece.indexOf('=');
            String key = piece.substring(0, sep).toUpperCase(Locale.ROOT);
            check(keys.add(key));
            if ("FREQ".equals(key)) {
                check(piece.substring(sep + 1).matches("(?i)SECONDLY|MINUTELY|HOURLY|DAILY|WEEKLY|MONTHLY|YEARLY"));
            }
        }
        check(keys.contains("FREQ") && !(keys.contains("COUNT") && keys.contains("UNTIL")));
        return "RRULE:" + raw;
    }

    private static JSONArray categories(Calendar cal) throws IOException {
        JSONArray tags = new JSONArray();
        for (Field field : cal.fields) if ("CATEGORIES".equals(field.name)) {
            check(!field.params.containsKey("ENCODING"));
            int start = 0;
            String text = field.value;
            for (int i = 0; i <= text.length(); i++) {
                if (i < text.length() && text.charAt(i) == '\\') check(++i < text.length());
                else if (i == text.length() || text.charAt(i) == ',') {
                    if (i > start) tags.put(unescape(text.substring(start, i)));
                    start = i + 1;
                }
            }
        }
        return tags;
    }

    private static void identity(String uid, String parent) throws IOException {
        check(!uid.trim().isEmpty() && !uid.equals(parent) && (parent.isEmpty() || !parent.trim().isEmpty()));
        for (String s : new String[]{uid, parent}) {
            check(s.indexOf('\r') < 0 && s.indexOf('\n') < 0 && s.indexOf('\0') < 0);
        }
    }

    private static JSONObject decode(Calendar cal) throws Exception {
        String uid = cal.text("UID"), parent = cal.text(PARENT);
        identity(uid, parent);
        Field start = cal.get("DTSTART"), end = cal.get("DUE");
        String from = date(start), to = date(end);
        check(from.isEmpty() || to.isEmpty() || (from.length() == to.length() && from.compareTo(to) <= 0));
        check(cal.get("DURATION") == null || (start != null && end == null));
        Field first = start == null ? end : start;
        String zone = cal.text(ZONE);
        if (zone.isEmpty() && first != null && first.params.containsKey("TZID")) zone = first.params.get("TZID");
        if (zone.isEmpty()) zone = first != null && first.value.endsWith("Z") ? "UTC" : ZoneId.systemDefault().getId();
        String priority = cal.text("PRIORITY");
        check(priority.matches("[0-9]?"));
        int p = priority.isEmpty() ? 0 : Integer.parseInt(priority);
        String status = cal.text("STATUS").toUpperCase(Locale.ROOT);
        check(Arrays.asList("", "NEEDS-ACTION", "IN-PROCESS", "COMPLETED", "CANCELLED").contains(status));
        boolean complete = "COMPLETED".equals(status) || (status.isEmpty()
            && (cal.get("COMPLETED") != null || "100".equals(cal.text("PERCENT-COMPLETE"))));
        String title = cal.text("SUMMARY");
        JSONObject task = new JSONObject().put("title", title.trim().isEmpty() ? uid : title)
            .put("content", cal.text("DESCRIPTION")).put("startDate", from).put("dueDate", to)
            .put("timeZone", zone).put("repeatFlag", cal.get("RRULE") == null ? "" : rule(cal.get("RRULE").value))
            .put("isAllDay", first == null ? !"TRUE".equals(cal.text(UNDATED)) : (start == null ? to : from).length() == 10)
            .put("priority", p == 0 ? 0 : p < 5 ? 5 : p == 5 ? 3 : 1)
            .put("status", "CANCELLED".equals(status) ? -1 : complete ? 2 : 0).put("tags", categories(cal));
        if (cal.get(CHECKLIST) != null) {
            JSONArray items = parseItems(cal.text(CHECKLIST));
            if (items.length() > 0) task.put("items", items);
        }
        JSONObject doc = new JSONObject().put("schema", "kotaracal.task.v1").put("uid", uid);
        if (!parent.isEmpty()) doc.put("parentUid", parent);
        return doc.put("task", task);
    }

    // Android's JSON implementation parses recursively. Bound this extension
    // to its expected array-of-flat-objects shape before decoding it.
    private static JSONArray parseItems(String json) throws Exception {
        boolean quoted = false;
        int depth = 0;
        for (int i = 0; i < json.length(); i++) {
            char c = json.charAt(i);
            if (quoted && c == '\\') { i++; continue; }
            if (c == '"') quoted = !quoted;
            if (quoted) continue;
            if (c == '[' || c == '{') check(++depth <= 2);
            if (c == ']' || c == '}') check(--depth >= 0);
            check(c != '/' && c != '#' && c != '\'');
        }
        check(!quoted && depth == 0);
        JSONTokener parser = new JSONTokener(json);
        JSONArray rows = new JSONArray(parser);
        check(parser.nextClean() == 0);
        validateItems(rows);
        return rows;
    }

    private static void validateItems(JSONArray items) throws Exception {
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < items.length(); i++) {
            JSONObject row = items.getJSONObject(i);
            check(row.opt("id") instanceof String && row.getString("id").matches("[a-zA-Z0-9_-]+")
                && ids.add(row.getString("id")));
            check(row.opt("title") instanceof String && !row.getString("title").trim().isEmpty());
            check(row.opt("status") instanceof Number && (row.getDouble("status") == 0 || row.getDouble("status") == 1));
            Iterator<?> keys = row.keys();
            while (keys.hasNext()) {
                String key = (String) keys.next();
                if ("id".equals(key) || "title".equals(key) || "status".equals(key)) continue;
                if ("sortOrder".equals(key)) check(row.get(key) instanceof Number && Double.isFinite(row.getDouble(key)));
                else if ("isAllDay".equals(key)) check(row.get(key) instanceof Boolean);
                else check(("timeZone".equals(key) || "startDate".equals(key) || "completedTime".equals(key))
                    && row.get(key) instanceof String);
            }
        }
    }

    // Only id, title and status are editable on the phone. Preserve annotations
    // from the latest server copy by ID, including across checklist reordering.
    private static void checklist(Map<String, String> changes, JSONArray items, JSONArray old) throws Exception {
        if (old == null) old = new JSONArray();
        if (items == null) items = new JSONArray();
        validateItems(items);
        Map<String, JSONObject> saved = new HashMap<>();
        for (int i = 0; i < old.length(); i++) {
            JSONObject item = old.getJSONObject(i);
            saved.put(item.getString("id"), item);
        }
        JSONArray result = new JSONArray();
        boolean edited = items.length() != old.length();
        for (int i = 0; i < items.length(); i++) {
            JSONObject now = items.getJSONObject(i);
            String id = now.getString("id"), title = now.getString("title");
            int status = now.getInt("status");
            JSONObject was = saved.get(id);
            edited |= was == null || !title.equals(was.getString("title")) || status != was.getInt("status")
                || i >= old.length() || !id.equals(old.getJSONObject(i).getString("id"));
            result.put(was == null ? now : was.put("title", title).put("status", status));
        }
        if (edited) changes.put(CHECKLIST, result.length() == 0 ? null : CHECKLIST + ":" + escape(result.toString()));
    }

    private static String encode(JSONObject doc, Calendar source, JSONObject previous) throws Exception {
        String uid = doc.getString("uid"), parent = doc.optString("parentUid");
        identity(uid, parent);
        check(previous == null || previous.getString("uid").equals(uid));
        JSONObject task = doc.getJSONObject("task");
        JSONObject old = previous == null ? new JSONObject() : previous.getJSONObject("task");
        Map<String, String> changed = new LinkedHashMap<>();
        String now = STAMP.format(LocalDateTime.now(ZoneOffset.UTC)) + "Z";
        changed.put("DTSTAMP", "DTSTAMP:" + now);
        changed.put("LAST-MODIFIED", "LAST-MODIFIED:" + now);
        if (previous == null) changed.put("UID", "UID:" + escape(uid));
        if (!parent.equals(previous == null ? "" : previous.optString("parentUid"))) {
            changed.put(PARENT, parent.isEmpty() ? null : "RELATED-TO;RELTYPE=PARENT:" + escape(parent));
        }
        String title = task.getString("title"), content = task.getString("content");
        check(!title.trim().isEmpty());
        if (!title.equals(old.opt("title"))) changed.put("SUMMARY", "SUMMARY:" + escape(title));
        if (!content.equals(old.opt("content"))) changed.put("DESCRIPTION", content.isEmpty() ? null : "DESCRIPTION:" + escape(content));

        int priority = task.getInt("priority"), status = task.getInt("status");
        check(priority == 0 || priority == 1 || priority == 3 || priority == 5);
        check(status == 0 || status == 2 || status == -1);
        if (priority != old.optInt("priority", -1)) {
            changed.put("PRIORITY", "PRIORITY:" + (priority == 5 ? 1 : priority == 3 ? 5 : priority == 1 ? 9 : 0));
        }
        if (status != old.optInt("status", -2)) {
            changed.put("STATUS", "STATUS:" + (status == 2 ? "COMPLETED" : status == -1 ? "CANCELLED" : "NEEDS-ACTION"));
            changed.put("PERCENT-COMPLETE", "PERCENT-COMPLETE:" + (status == 2 ? "100" : "0"));
            changed.put("COMPLETED", status == 2 ? "COMPLETED:" + now : null);
        }
        JSONArray tags = task.getJSONArray("tags");
        if (!tags.toString().equals(old.optString("tags"))) {
            StringBuilder text = new StringBuilder("CATEGORIES:");
            for (int i = 0; i < tags.length(); i++) {
                check(tags.get(i) instanceof String && !tags.getString(i).trim().isEmpty());
                if (i > 0) text.append(',');
                text.append(escape(tags.getString(i)));
            }
            changed.put("CATEGORIES", tags.length() == 0 ? null : text.toString());
        }
        checklist(changed, task.has("items") ? task.getJSONArray("items") : null, old.optJSONArray("items"));
        String repeat = task.getString("repeatFlag");
        if (!repeat.equals(old.opt("repeatFlag"))) {
            check(repeat.isEmpty() || repeat.startsWith("RRULE:"));
            changed.put("RRULE", repeat.isEmpty() ? null : rule(repeat.substring(6)));
        }

        String from = task.getString("startDate"), to = task.getString("dueDate"), zone = task.getString("timeZone");
        boolean day = task.getBoolean("isAllDay");
        boolean typeChanged = previous == null || day != old.getBoolean("isAllDay");
        boolean startChanged = typeChanged || !from.equals(old.opt("startDate"));
        boolean endChanged = typeChanged || !to.equals(old.opt("dueDate"));
        if (startChanged || endChanged || !zone.equals(old.opt("timeZone"))) {
            for (Field field : source.fields) {
                check(!"DURATION".equals(field.name) && !"RDATE".equals(field.name) && !"EXDATE".equals(field.name));
            }
            check(from.isEmpty() || to.isEmpty() || from.compareTo(to) <= 0);
            check(repeat.isEmpty() || !from.isEmpty() || !to.isEmpty());
            if (startChanged) changed.put("DTSTART", dateLine("DTSTART", from, day, source.get("DTSTART")));
            if (endChanged) changed.put("DUE", dateLine("DUE", to, day, source.get("DUE")));
            changed.put(ZONE, zone.isEmpty() ? null : ZONE + ":" + escape(zone));
            changed.put(UNDATED, from.isEmpty() && to.isEmpty() && !day ? UNDATED + ":TRUE" : null);
        }

        StringBuilder out = new StringBuilder();
        for (String raw : source.before) line(out, raw);
        for (Field field : source.fields) {
            if (!changed.containsKey(field.name) || !field.editable()) line(out, field.raw);
        }
        for (String raw : changed.values()) if (raw != null) line(out, raw);
        for (String raw : source.after) line(out, raw);
        return out.toString();
    }
}
