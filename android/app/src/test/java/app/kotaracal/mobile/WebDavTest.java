package app.kotaracal.mobile;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Offline JVM tests using Android's org.json implementation and in-memory HTTP responses. */
public final class WebDavTest {
    private static final String FOLDER = "https://dav.example.test/work/";
    static final String A = "68de11b0-dc30-4671-8616-74dd5c99bdce";
    static final String B = "283bf92f-dab3-4201-b99c-613bdd7394c2";
    private static final String FILE = "/work/kotaracal-" + A + ".json";
    private static int checks;

    static void check(boolean ok) {
        checks++;
        if (!ok) throw new AssertionError("Check " + checks + " failed");
    }

    interface Attempt { void run() throws Exception; }
    static void reject(String key, Attempt attempt) throws Exception {
        try {
            attempt.run();
            throw new AssertionError("Expected " + key);
        } catch (IOException e) {
            if (!key.equals(e.getMessage())) throw new AssertionError("Expected " + key + ", got " + e.getMessage());
            checks++;
        }
    }

    static JSONObject task(String uid, String title) throws Exception {
        JSONObject check = new JSONObject().put("id", "sample").put("title", "附件").put("status", 1);
        JSONObject task = new JSONObject().put("title", title).put("content", "Line 1\nLine 2 ♦")
            .put("priority", 3).put("repeatFlag", "RRULE:FREQ=WEEKLY").put("status", 0)
            .put("startDate", "2027-05-06T09:00").put("dueDate", "2027-05-06T10:00")
            .put("isAllDay", false).put("timeZone", "Asia/Hong_Kong").put("items", new JSONArray().put(check))
            .put("tags", new JSONArray().put("example"));
        return new JSONObject().put("schema", "kotaracal.task.v1").put("uid", uid).put("task", task);
    }

    static JSONObject list(JSONObject... rows) throws Exception {
        JSONArray data = new JSONArray();
        for (JSONObject row : rows) data.put(row);
        return new JSONObject().put("id", "local-id").put("name", "Project").put("tasks", data)
            .put("private", "private-list");
    }

    static JSONObject row(JSONObject list, String uid) throws Exception {
        JSONArray tasks = list.getJSONArray("tasks");
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject row = tasks.getJSONObject(i);
            if (row.getString("uid").equals(uid)) return row;
        }
        throw new AssertionError("Missing " + uid);
    }

    private static String resource(String path, String tag) {
        return "<D:response><D:href>" + path + "</D:href><D:propstat><D:prop>"
            + (tag == null ? "<D:resourcetype><D:collection/></D:resourcetype>" : "<D:getetag>" + tag + "</D:getetag>")
            + "</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>";
    }

    static String listing(String content) {
        return "<D:multistatus xmlns:D=\"DAV:\">" + content + "</D:multistatus>";
    }

    static final class Server implements WebDavClient.Transport {
        String expectedFolder = FOLDER;
        final Map<String, String> bodies = new LinkedHashMap<>(), tags = new LinkedHashMap<>();
        final List<String> writes = new ArrayList<>();
        String custom;
        int version;
        int requests;
        boolean failAfterWrite, conflict, redirect;

        WebDavClient client() throws Exception { return new WebDavClient(FOLDER, "u", "p", this); }
        JSONObject sync(JSONObject list) throws Exception {return WebDavSync.sync(client(), list);}

        void set(String uid, String data) {
            bodies.put(uid, data);
            tags.put(uid, "\"v" + (++version) + "\"");
        }

        void remove(String uid) {
            bodies.remove(uid);
            tags.remove(uid);
        }

        String listingBody() {
            StringBuilder body = new StringBuilder(resource("/work/", null))
                .append(resource("/work/private.md", null)).append(resource("/work/personal/", null));
            for (String uid : bodies.keySet()) {
                body.append(resource("/work/kotaracal-" + uid + ".json", tags.get(uid).replace("\"", "")));
            }
            return listing(body.toString());
        }

        public WebDavClient.Reply request(URI base, String path, String method, Map<String,String> headers, byte[] bytes)
                throws IOException {
            requests++;
            check(base.toString().equals(expectedFolder));
            check(headers.get("Authorization").equals("Basic dTpw"));
            if (redirect) return new WebDavClient.Reply(307, null, "redirect");
            if (method.equals("PROPFIND")) {
                check("/work/".equals(path) && "1".equals(headers.get("Depth")));
                return new WebDavClient.Reply(207, null, custom != null ? custom : listingBody());
            }
            check(path.startsWith("/work/kotaracal-") && path.endsWith(".json"));
            String uid = path.substring("/work/kotaracal-".length(), path.length() - 5);
            check(uid.equals(A) || uid.equals(B));
            String tag = tags.get(uid);
            if (method.equals("GET")) {
                return new WebDavClient.Reply(tag == null ? 404 : 200, tag, bodies.get(uid));
            }
            if (tag == null) check("*".equals(headers.get("If-None-Match")) && !headers.containsKey("If-Match"));
            else check(tag.equals(headers.get("If-Match")) && !headers.containsKey("If-None-Match"));
            if (conflict) return new WebDavClient.Reply(412, null, "");
            writes.add(method + uid);
            if (method.equals("PUT")) set(uid, new String(bytes, StandardCharsets.UTF_8));
            else {
                check(method.equals("DELETE") && tag != null);
                remove(uid);
            }
            if (failAfterWrite) throw new IOException("transport error containing private URL");
            return new WebDavClient.Reply(204, null, "");
        }
    }

    static void roundTrip() throws Exception {
        Server server = new Server();
        JSONObject a = task(A, "Group").put("private", "private-row");
        a.getJSONObject("task").put("private", "private-task");
        a.getJSONObject("task").getJSONArray("items").getJSONObject(0).put("hidden", "private-item");
        JSONObject b = task(B, "Step").put("parentUid", A);
        JSONObject original = list(b, a);
        String before = original.toString();
        JSONObject synced = server.sync(original);
        check(before.equals(original.toString()));
        check(server.writes.equals(Arrays.asList("PUT" + A, "PUT" + B)));
        check(!server.bodies.get(A).contains("private") && !server.bodies.get(A).contains("_dav"));
        check(row(synced,A).getString("private").equals("private-row") && synced.has("private"));
        check(row(synced,A).getJSONObject("task").has("private"));
        check(row(synced,A).getJSONObject("task").getJSONArray("items").getJSONObject(0).has("hidden"));
        check(synced.getString("_davAccount").equals(WebDavSync.account("https://DAV.example.test:443/work", "u")));
        JSONObject other = server.sync(list());
        check(row(other,B).getString("parentUid").equals(A));
        JSONObject imported = row(other,A).getJSONObject("task");
        check(imported.getJSONArray("items").getJSONObject(0).getInt("status") == 1);
        check(imported.getString("content").equals("Line 1\nLine 2 ♦"));
        check(imported.getString("timeZone").equals("Asia/Hong_Kong") && imported.getInt("priority") == 3);
        check(imported.getString("repeatFlag").equals("RRULE:FREQ=WEEKLY"));
        check(imported.getJSONArray("tags").getString(0).equals("example"));
        check(server.writes.size() == 2);
        int beforeRefresh = server.requests;
        server.sync(synced);
        check(server.requests == beforeRefresh + 1);

        row(synced,B).getJSONObject("task").put("status", 2);
        server.sync(synced);
        JSONObject changed = server.sync(other);
        check(row(changed,B).getJSONObject("task").getInt("status") == 2);
        check(server.writes.size() == 3);
        row(changed,A).put("deleted",true);
        row(changed,B).put("deleted",true);
        JSONObject removed = server.sync(changed);
        check(removed.getJSONArray("tasks").length() == 0);
        check(server.writes.subList(3,5).equals(Arrays.asList("DELETE" + B, "DELETE" + A)));
        check(server.sync(other).getJSONArray("tasks").length() == 0 && server.writes.size() == 5);
    }

    static void conflicts() throws Exception {
        Server server = new Server();
        JSONObject mine = server.sync(list(task(A,"First")));
        row(mine,A).getJSONObject("task").put("title","On phone");
        server.set(A, task(A,"On desktop").toString());
        JSONObject result = server.sync(mine);
        check(result.getInt("_davConflicts") == 1);
        check(row(result,A).getJSONObject("_davRemote").getJSONObject("task").getString("title").equals("On desktop"));
        check(row(result,A).getJSONObject("task").getString("title").equals("On phone"));
        check(server.writes.size() == 1 && server.sync(result).getInt("_davConflicts") == 1);
        WebDavSync.resolve(result,A,true);
        check(server.writes.size() == 1);
        server.set(A, task(A,"Changed again").toString());
        JSONObject raced = server.sync(result);
        check(raced.getInt("_davConflicts") == 1 && server.writes.size() == 1);
        WebDavSync.resolve(raced,A,true);
        JSONObject done = server.sync(raced);
        check(server.bodies.get(A).contains("On phone") && !server.bodies.get(A).contains("_dav"));
        check(done.getInt("_davConflicts") == 0 && server.writes.size() == 2);

        row(done,A).put("deleted",true);
        server.set(A, task(A,"Restored").toString());
        JSONObject keep = server.sync(done);
        check(keep.getInt("_davConflicts") == 1 && row(keep,A).getBoolean("deleted"));
        WebDavSync.resolve(keep,A,false);
        check(!row(keep,A).has("deleted") && row(keep,A).getJSONObject("task").getString("title").equals("Restored"));
        row(keep,A).getJSONObject("task").put("title","Phone edit");
        server.remove(A);
        JSONObject lost = server.sync(keep);
        check(lost.getInt("_davConflicts") == 1 && row(lost,A).has("_davRemote") && row(lost,A).isNull("_davRemote"));
        check(!server.bodies.containsKey(A));
        JSONObject restore = new JSONObject(lost.toString());
        WebDavSync.resolve(lost,A,false);
        check(lost.getJSONArray("tasks").length() == 0);
        WebDavSync.resolve(restore,A,true);
        server.sync(restore);
        check(server.bodies.get(A).contains("Phone edit"));

        JSONObject deleting = server.sync(list());
        row(deleting,A).put("deleted",true);
        server.set(B,task(B,"New child").put("parentUid",A).toString());
        JSONObject protectedTree = server.sync(deleting);
        check(protectedTree.getInt("_davConflicts") == 1 && row(protectedTree,A).has("_davRemote"));
        check(server.bodies.containsKey(A) && server.bodies.containsKey(B));
    }

    static void coarseValidator() throws Exception {
        Server server = new Server();
        server.set(A, task(A,"Earlier").toString());
        server.tags.put(A,"\"314159-1765242000-4096\"");
        JSONObject snapshot = server.sync(list());
        server.bodies.put(A, task(A,"Changed").toString());
        JSONObject changed = server.sync(snapshot);
        check(row(changed,A).getJSONObject("task").getString("title").equals("Changed"));
        row(snapshot,A).getJSONObject("task").put("priority",1);
        check(server.sync(snapshot).getInt("_davConflicts") == 1 && server.writes.isEmpty());
    }

    static void retryAndValidation() throws Exception {
        Server server = new Server();
        JSONObject input = list(task(A,"Creation"));
        server.failAfterWrite = true;
        reject("DAV_NETWORK", () -> server.sync(input));
        check(!row(input,A).has("_davBase"));
        server.failAfterWrite = false;
        JSONObject retry = server.sync(input);
        check(retry.getInt("_davConflicts") == 0 && server.writes.size() == 1);
        int requests = server.requests;
        reject("DAV_ACCOUNT", () -> WebDavSync.sync(new WebDavClient("https://other.example.test/", "u", "p", server),retry));
        check(requests == server.requests);
        row(retry,A).getJSONObject("task").put("title","Modified");
        server.conflict = true;
        reject("DAV_CHANGED", () -> server.sync(retry));
        check(!server.bodies.get(A).contains("Modified"));
        server.conflict = false;
        server.set(B,task(A,"Wrong filename").toString());
        reject("DAV_TASK", () -> server.sync(retry));
        check(!server.bodies.get(A).contains("Modified"));
        server.remove(B);
        server.custom = listing(resource("/work/",null));
        reject("DAV_CHANGED", () -> server.sync(retry));
        server.custom = null;
        row(retry,A).put("deleted",true);
        server.failAfterWrite = true;
        reject("DAV_NETWORK", () -> server.sync(retry));
        server.failAfterWrite = false;
        check(server.sync(retry).getJSONArray("tasks").length() == 0 && server.bodies.isEmpty());
        reject("DAV_HIERARCHY", () -> server.sync(list(task(A,"A").put("parentUid",B),task(B,"B").put("parentUid",A))));
        reject("DAV_HIERARCHY", () -> server.sync(list(task(A,"A").put("parentUid",B))));
        reject("DAV_TASK", () -> server.sync(list(task(A,"A"),task(A,"A"))));
        JSONObject invalid = task(B, "Invalid");
        invalid.getJSONObject("task").put("startDate","2027-02-30T02:03");
        reject("DAV_TASK", () -> server.sync(list(invalid)));
        check(server.bodies.isEmpty());
    }

    static void addressesAndListing() throws Exception {
        for (String address : new String[]{"http://dav.example.test/", "https://u:p@dav.example.test/",
                FOLDER+"?key=1", FOLDER+"#topic", FOLDER+"%2e%2e/", FOLDER+"%252f", FOLDER+"%5c", FOLDER+"//"}) {
            reject("DAV_ADDRESS", () -> WebDavSync.account(address,"u"));
        }
        reject("DAV_ADDRESS", () -> WebDavSync.account(FOLDER,"u:p"));
        Server server = new Server();
        for (String href : new String[]{"https://attack.example.test" + FILE, ".." + FILE,
                "/work/%2e%2e/" + A, "//example.test/", FILE + "?a"}) {
            server.custom = listing(resource(href,"v1"));
            reject("DAV_ADDRESS", () -> server.sync(list()));
        }
        server.custom = listing(resource("/outside/file.json", "v1"));
        reject("DAV_LIST", () -> server.sync(list()));
        server.custom = listing(resource(FILE,"v1") + resource(FILE,"v1"));
        reject("DAV_LIST", () -> server.sync(list()));
        server.custom = listing(resource(FILE,"W/\"v1\""));
        reject("DAV_ETAG", () -> server.sync(list()));
        server.custom = listing(resource(FILE,"v1") + "<D:response><D:status>HTTP/1.1 507 Incomplete</D:status></D:response>");
        reject("DAV_LIST", () -> server.sync(list()));
        server.custom = "<!DOCTYPE test>" + listing(resource(FILE,"v1"));
        reject("DAV_LIST", () -> server.sync(list()));
        server.redirect = true;
        int requests = server.requests;
        reject("DAV_HTTP_307", () -> server.sync(list()));
        check(server.requests == requests+1 && server.writes.isEmpty());
    }

    static WebDavClient.Reply http(String raw) throws Exception {
        return WebDavHttps.read(new ByteArrayInputStream(("HTTP/1.1 200 OK\r\n"+raw)
            .getBytes(StandardCharsets.UTF_8)), 32);
    }

    static void framing() throws Exception {
        check(http("ETag: \"v1\"\r\nContent-Length: 3\r\n\r\n一").text.equals("一"));
        check(http("Transfer-Encoding: chunked\r\n\r\n2\r\nab\r\n1\r\nc\r\n0\r\n\r\n").text.equals("abc"));
        check(http("ETag: \"v2\"\r\n\r\nabc").etag.equals("\"v2\""));
        reject("DAV_NETWORK", () -> http("Content-Length: 4\r\n\r\nabc"));
        reject("DAV_NETWORK", () -> http("ETag: a\r\nETag: b\r\n\r\nabc"));
        reject("DAV_NETWORK", () -> http("Transfer-Encoding: chunked\r\nContent-Length: 0\r\n\r\n"));
        reject("DAV_NETWORK", () -> http("Transfer-Encoding: chunked\r\n\r\n4\r\nab"));
        reject("DAV_NETWORK", () -> http("Content-Length: 33\r\n\r\n"));
    }

    public static void main(String[] args) throws Exception {
        roundTrip();
        conflicts();
        coarseValidator();
        retryAndValidation();
        addressesAndListing();
        framing();
        System.out.println("WebDAV offline checks passed: " + checks);
    }
}
