package app.kotaracal.mobile;

import static app.kotaracal.mobile.DidaDocument.check;
import static app.kotaracal.mobile.DidaDocument.id;
import static app.kotaracal.mobile.DidaDocument.number;
import static app.kotaracal.mobile.DidaDocument.text;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

/** One personal account for a single probe or sync. Reuse the existing
 * bounded TLS transport, with a fixed origin and no redirects or retries. */
final class DidaClient {
    private static final URI ORIGIN = URI.create("https://api.dida365.com");
    private static final String PREFIX = "/open/v1";
    private static final DateTimeFormatter STAMP = DateTimeFormatter
        .ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSS'+0000'", Locale.ROOT).withZone(ZoneOffset.UTC);
    private static final long MONTH = 30L * 86400000L;
    private final String token;
    private final WebDavClient.Transport transport;
    private String inbox = "inbox", binding;
    private boolean identified;
    private JSONArray firstInbox, projects;

    DidaClient(String token) throws IOException {
        this(token, new WebDavHttps());
    }

    DidaClient(String input, WebDavClient.Transport transport) throws IOException {
        if (input == null || input.length() > 4096 || !input.matches("[ -~]+")) throw new IOException("DIDA_TOKEN");
        token = input.trim().replaceFirst("(?i)^Bearer +", "");
        if (token.isEmpty() || token.contains(" ") || "Bearer".equalsIgnoreCase(token)) throw new IOException("DIDA_TOKEN");
        this.transport = transport;
    }

    private static Object parse(String body) throws IOException {
        if (body == null || body.length() > WebDavClient.TASK_LIMIT ||
                body.getBytes(StandardCharsets.UTF_8).length > WebDavClient.TASK_LIMIT) throw new IOException("DAV_SIZE");
        if (body.trim().isEmpty()) return null;
        // Limit nesting before invoking Android's recursive JSON parser.
        int depth = 0;
        boolean quoted = false;
        for (int i = 0; i < body.length(); i++) {
            char c = body.charAt(i);
            if (quoted && c == '\\') { i++; continue; }
            if (c == '"') quoted = !quoted;
            if (quoted) continue;
            check(c != '\'' && c != '/' && c != '#' && c != 0);
            if (c == '{' || c == '[') check(++depth <= 24);
            if (c == '}' || c == ']') check(--depth >= 0);
        }
        check(!quoted && depth == 0);
        try {
            JSONTokener reader = new JSONTokener(body);
            Object value = reader.nextValue();
            check(reader.nextClean() == 0);
            return value;
        } catch (Exception invalid) {
            throw new IOException("DAV_TASK");
        }
    }

    private Object request(String method, String path, JSONObject payload) throws IOException {
        Map<String, String> headers = new HashMap<>();
        headers.put("Authorization", "Bearer " + token);
        headers.put("Accept", "application/json");
        byte[] body = null;
        if (payload != null) {
            String json = payload.toString();
            check(json != null && StandardCharsets.UTF_8.newEncoder().canEncode(json));
            body = json.getBytes(StandardCharsets.UTF_8);
            if (body.length > WebDavClient.TASK_LIMIT) throw new IOException("DAV_SIZE");
            headers.put("Content-Type", "application/json; charset=utf-8");
        }
        boolean read = "GET".equals(method) || "/task/completed".equals(path);
        if (!read) firstInbox = null;
        WebDavClient.Reply reply;
        try {
            reply = transport.request(ORIGIN, PREFIX + path, method, headers, body);
        } catch (Exception error) {
            throw new IOException("DAV_SIZE".equals(error.getMessage()) ? "DAV_SIZE" : "DAV_NETWORK");
        }
        if (reply == null || reply.status < 100 || reply.status > 599) throw new IOException("DAV_NETWORK");
        if (reply.status == 409 || reply.status == 412) throw new IOException("DAV_CHANGED");
        if (reply.status != 200 && (read || reply.status != 201 && reply.status != 204)) {
            throw new IOException("DAV_HTTP_" + reply.status);
        }
        return reply.status == 204 ? null : parse(reply.text);
    }

    private static JSONArray rows(Object value) throws IOException {
        check(value instanceof JSONArray);
        JSONArray rows = (JSONArray) value;
        if (rows.length() > 10000) throw new IOException("DAV_SIZE");
        return rows;
    }

    private static JSONObject object(Object value) throws IOException {
        check(value instanceof JSONObject);
        return (JSONObject) value;
    }

    private void remember(String key) throws IOException {
        if (!"inbox".equals(key)) {
            if (!"inbox".equals(inbox) && !inbox.equals(key)) throw new IOException("DAV_ACCOUNT");
            inbox = id(key);
        }
        identified = true;
    }

    String identifyInbox() throws Exception {
        if (!identified) firstInbox = listTasks("inbox");
        return inbox;
    }

    String bindingKey() throws Exception {
        if (binding == null) {
            String key = identifyInbox();
            binding = "inbox".equals(key) ? "dida:token:" + WebDavClient.digest(token)
                : "dida:inbox:" + WebDavClient.digest(key);
        }
        return binding;
    }

    JSONArray projects() throws Exception {
        if (projects != null) return projects;
        JSONArray result = new JSONArray().put(new JSONObject().put("id", "inbox").put("name", "收集箱"));
        Set<String> seen = new HashSet<>();
        JSONArray data = rows(request("GET", "/project", null));
        for (int i = 0; i < data.length(); i++) {
            JSONObject row = object(data.opt(i));
            String kind = text(row, "kind");
            if (row.optBoolean("closed") || !kind.isEmpty() && !"TASK".equalsIgnoreCase(kind)) continue;
            String project = id(row.opt("id"));
            if (project.matches("inbox[0-9]+")) { remember(project); continue; }
            if ("inbox".equals(project)) continue;
            check(seen.add(project));
            String name = text(row, "name");
            result.put(new JSONObject().put("id", project).put("name", name.isEmpty() ? project : name));
        }
        projects = result;
        return result;
    }

    private String remote(String project) throws IOException {
        return "inbox".equals(project) ? inbox : id(project);
    }

    boolean belongs(String project, JSONObject raw) {
        Object value = raw.opt("projectId");
        return project != null && (project.equals(value) || "inbox".equals(project) && inbox.equals(value));
    }

    private JSONObject task(JSONObject raw, String project) throws Exception {
        id(raw.opt("id"));
        if (raw.isNull("projectId")) raw.put("projectId", remote(project));
        id(raw.opt("projectId"));
        String parent = text(raw, "parentId");
        if (!parent.isEmpty()) check(!id(parent).equals(raw.opt("id")));
        check(!"NOTE".equals(raw.opt("kind")));
        return raw;
    }

    private JSONArray listTasks(String project) throws Exception {
        JSONObject page = object(request("GET", "/project/" + id(project) + "/data", null));
        JSONArray data = rows(page.opt("tasks"));
        if ("inbox".equals(project)) {
            JSONObject details = page.optJSONObject("project");
            Object key = details == null ? null : details.opt("id");
            if ((key == null || key == JSONObject.NULL || "inbox".equals(key)) && data.length() > 0) {
                key = object(data.opt(0)).opt("projectId");
            }
            remember(key == null || key == JSONObject.NULL ? "inbox" : id(key));
        }
        Set<String> ids = new HashSet<>();
        JSONArray result = new JSONArray();
        for (int i = 0; i < data.length(); i++) {
            JSONObject row = object(data.opt(i));
            if ("NOTE".equals(row.opt("kind")) || number(row, "status", 0, -1, 0, 2) != 0) continue;
            task(row, project);
            check(belongs(project, row) && ids.add(row.getString("id")));
            result.put(row);
        }
        return result;
    }

    JSONArray tasks(String project) throws Exception {
        if (!"inbox".equals(project) || firstInbox == null) return listTasks(project);
        JSONArray result = firstInbox;
        firstInbox = null;
        return result;
    }

    // The history endpoint returns account-wide pages without an offset.
    // Split saturated windows down to inclusive millisecond boundaries and
    // stop on an ambiguous page instead of treating tasks as deleted.
    JSONArray completed(String project) throws Exception {
        id(project);
        long end = System.currentTimeMillis();
        Map<String, JSONObject> records = new LinkedHashMap<>();
        int[] budget = {128, 4 * WebDavClient.TASK_LIMIT};
        for (long from = end - 3 * MONTH + 1; from <= end; from += MONTH) {
            history(project, from, Math.min(end, from + MONTH - 1), records, budget);
        }
        return new JSONArray(records.values());
    }

    private void history(String project, long from, long to, Map<String, JSONObject> records, int[] budget) throws Exception {
        if (--budget[0] < 0) throw new IOException("DAV_SIZE");
        JSONObject span = new JSONObject().put("startDate", STAMP.format(Instant.ofEpochMilli(from)))
            .put("endDate", STAMP.format(Instant.ofEpochMilli(to)));
        JSONArray page = rows(request("POST", "/task/completed", span));
        if (page.length() >= 200) {
            if (to <= from) throw new IOException("DAV_SIZE");
            long mid = from + (to - from) / 2;
            history(project, from, mid, records, budget);
            history(project, mid + 1, to, records, budget);
            return;
        }
        for (int i = 0; i < page.length(); i++) {
            JSONObject row = object(page.opt(i));
            if ("NOTE".equals(row.opt("kind"))) continue;
            id(row.opt("projectId"));
            if (!belongs(project, row) || number(row, "status", 2, -1, 0, 2) != 2) continue;
            task(row, project);
            row.put("status", 2);
            budget[1] -= row.toString().getBytes(StandardCharsets.UTF_8).length;
            records.put(row.getString("id"), row);
            if (records.size() > 10000 || budget[1] < 0) throw new IOException("DAV_SIZE");
        }
    }

    JSONObject get(String project, String taskId) throws Exception {
        Object data;
        try {
            data = request("GET", "/project/" + remote(project) + "/task/" + id(taskId), null);
        } catch (IOException e) {
            if ("DAV_HTTP_404".equals(e.getMessage())) return null;
            throw e;
        }
        JSONObject result = task(object(data), project);
        check(taskId.equals(result.opt("id")));
        return result;
    }

    String create(String project, JSONObject doc, String parentId) throws Exception {
        JSONObject body = DidaDocument.payload(remote(project), null, doc, parentId, null);
        return id(object(request("POST", "/task", body)).opt("id"));
    }

    void update(String project, String taskId, JSONObject doc, String parentId, JSONObject original) throws Exception {
        if (original == null || !belongs(project, original) || !id(taskId).equals(original.opt("id"))) {
            throw new IOException("DAV_CHANGED");
        }
        JSONObject body = DidaDocument.payload(remote(project), taskId, doc, parentId, original);
        if (body.length() > 2) request("POST", "/task/" + taskId, body);
    }

    void complete(String project, String taskId) throws Exception {
        request("POST", "/project/" + remote(project) + "/task/" + id(taskId) + "/complete", null);
    }

    private void patch(String project, String taskId, String field, Object value) throws Exception {
        JSONObject patch = new JSONObject().put("projectId", remote(project)).put("id", id(taskId)).put(field, value);
        Object data = request("POST", "/task/batch", new JSONObject().put("update", new JSONArray().put(patch)));
        if (data != null) {
            JSONObject result = object(data);
            if (!result.isNull("id2error") && object(result.opt("id2error")).length() > 0) throw new IOException("DAV_CHANGED");
        }
    }

    void reopen(String project, String taskId) throws Exception {
        patch(project, taskId, "status", 0);
    }

    void setParent(String project, String taskId, String parentId) throws Exception {
        String parent = parentId == null || parentId.isEmpty() ? "" : id(parentId);
        check(!parent.equals(taskId) && !parent.startsWith("local-") && !parent.startsWith("demo-"));
        patch(project, taskId, "parentId", parent);
    }

    void remove(String project, String taskId) throws Exception {
        Object result = request("DELETE", "/project/" + remote(project) + "/task/" + id(taskId), null);
        if (result != null && result != JSONObject.NULL && !Boolean.TRUE.equals(result)) throw new IOException("DAV_CHANGED");
    }
}
