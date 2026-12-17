package app.kotaracal.mobile;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Fake transport only. No network requests or access to stored credentials. */
public final class DidaClientTest {
    private static final String UID = "12345678-1234-4789-8abc-000000000001";
    private static final String TOKEN = "synthetic-fixture";

    private interface Operation { void run() throws Exception; }

    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }

    private static void reject(String code, Operation op) throws Exception {
        try {
            op.run();
            throw new AssertionError("Expected " + code);
        } catch (IOException failure) {
            check(code.equals(failure.getMessage()) && failure.getCause() == null);
        }
    }

    private static final class Fixtures implements WebDavClient.Transport {
        final List<String> calls = new ArrayList<>(), bodies = new ArrayList<>();
        final List<WebDavClient.Reply> replies = new ArrayList<>();

        void reply(int status, Object data) {
            replies.add(new WebDavClient.Reply(status, null, data == null ? "" : data.toString()));
        }

        DidaClient client() throws IOException { return new DidaClient("  Bearer " + TOKEN + " ", this); }

        public WebDavClient.Reply request(URI base, String path, String method,
                                         Map<String,String> headers, byte[] payload) {
            check("https://api.dida365.com".equals(base.toString()) && path.startsWith("/open/v1/"));
            check(("Bearer " + TOKEN).equals(headers.get("Authorization")));
            check(!path.contains(TOKEN) && !headers.containsKey("Cookie"));
            if (payload != null) check("application/json; charset=utf-8".equals(headers.get("Content-Type")));
            calls.add(method + " " + path.substring("/open/v1".length()));
            String body = payload == null ? "" : new String(payload, StandardCharsets.UTF_8);
            check(!body.contains(TOKEN));
            bodies.add(body);
            if (replies.isEmpty()) throw new AssertionError("Unexpected " + method + " " + path);
            return replies.remove(0);
        }
    }

    private static JSONObject sample(String project, String id) throws Exception {
        return new JSONObject().put("id", id).put("projectId",project).put("title", "Mock")
            .put("parentId","parent").put("status",0).put("sortOrder",43);
    }

    private static void accounts() throws Exception {
        Fixtures server = new Fixtures();
        DidaClient api = server.client();
        server.reply(200, new JSONArray().put(new JSONObject().put("id", "p1").put("name", "Work").put("secret", "ignored"))
            .put(new JSONObject().put("id", "p2").put("closed", true)).put(new JSONObject().put("kind","NOTE")));
        server.reply(200, new JSONObject().put("project", new JSONObject().put("id", "inbox123"))
            .put("tasks", new JSONArray().put(sample("inbox123","item")).put(new JSONObject().put("kind","NOTE"))
                .put(sample("inbox123","closed").put("status",2))));
        JSONArray projects = api.projects();
        check(projects.length() == 2 && projects.getJSONObject(0).getString("id").equals("inbox"));
        check(projects.getJSONObject(1).length() == 2 && "Work".equals(projects.getJSONObject(1).getString("name")));
        check(api.projects().length() == 2);
        check(api.identifyInbox().equals("inbox123") && api.bindingKey().startsWith("dida:inbox:"));
        check(!api.bindingKey().contains(TOKEN));
        JSONArray active = api.tasks("inbox");
        check(active.length() == 1 && active.getJSONObject(0).getInt("sortOrder") == 43);
        check(api.belongs("inbox", active.getJSONObject(0)) && !api.belongs("p1", active.getJSONObject(0)));
        check(server.calls.equals(Arrays.asList("GET /project", "GET /project/inbox/data")));
        server.reply(200, sample("p1", "item"));
        JSONObject moved = api.get("inbox", "item");
        check(!api.belongs("inbox", moved) && moved.getString("projectId").equals("p1"));
        check(server.calls.get(2).equals("GET /project/inbox123/task/item"));
        server.reply(404, null);
        check(api.get("inbox","item") == null);
        server.reply(200, sample("p1","different"));
        reject("DAV_TASK", () -> api.get("p1","item"));
        server.reply(200, new JSONObject().put("tasks", new JSONArray().put(sample("inbox999", "next"))));
        reject("DAV_ACCOUNT", () -> api.tasks("inbox"));
        Fixtures synthetic = new Fixtures();
        synthetic.reply(200, "{\"tasks\":[]}");
        DidaClient unknown = synthetic.client();
        check(unknown.identifyInbox().equals("inbox"));
        check(unknown.bindingKey().equals("dida:token:" + WebDavClient.digest(TOKEN)));
        check(unknown.tasks("inbox").length() == 0 && synthetic.calls.size() == 1);
        Fixtures known = new Fixtures();
        known.reply(200, "[{\"id\":\"inbox123\"}]");
        DidaClient explicit = known.client();
        check(explicit.projects().length() == 1 && explicit.bindingKey().equals(api.bindingKey()));
        check(known.calls.size() == 1);
    }

    private static long instant(JSONObject span, String key) throws Exception {
        return Instant.parse(span.getString(key).replace("+0000", "Z")).toEpochMilli();
    }

    private static void history() throws Exception {
        Fixtures server = new Fixtures();
        DidaClient api = server.client();
        JSONArray full = new JSONArray();
        for (int i=0; i<200; i++) full.put(sample("other", "ignored" + i).put("status", 2));
        server.reply(200, full);
        JSONObject task = sample("p1", "one");
        task.remove("status");
        server.reply(200, new JSONArray().put(task).put(sample("p2","extra").put("status",2)));
        server.reply(200, new JSONArray().put(task).put(new JSONObject().put("kind","NOTE")));
        server.reply(200, new JSONArray().put(sample("p1", "two").put("status",2)));
        server.reply(200, "[]");
        JSONArray completed = api.completed("p1");
        check(completed.length() == 2 && completed.getJSONObject(0).getInt("status") == 2);
        check(completed.getJSONObject(0).getString("parentId").equals("parent"));
        check(completed.getJSONObject(1).getString("id").equals("two"));
        check(server.calls.size() == 5);
        long previous = 0, first = 0;
        for (int i=1; i<5; i++) {
            check(server.calls.get(i).equals("POST /task/completed"));
            JSONObject span = new JSONObject(server.bodies.get(i));
            long from = instant(span,"startDate"), to = instant(span,"endDate");
            if (i == 1) first = from;
            else check(from == previous+1);
            check(to >= from && to-from < 30L*86400000);
            previous = to;
        }
        check(previous-first+1 == 90L*86400000);
        // A permanently saturated millisecond must fail the entire read.
        for(int i=0; i<34; i++)server.reply(200, full);
        reject("DAV_SIZE", () -> api.completed("p1"));
    }

    private static void writes() throws Exception {
        Fixtures server = new Fixtures();
        DidaClient api = server.client();
        server.reply(200, "[{\"id\":\"inbox123\"}]");
        api.projects();
        JSONObject raw = sample("inbox123", "item");
        JSONObject doc = DidaDocument.decode(raw, UID, null);
        server.reply(201, "{\"id\":\"assigned\"}");
        check("assigned".equals(api.create("inbox",doc,"parent")));
        JSONObject create = new JSONObject(server.bodies.get(1));
        check(!create.has("id") && !create.has("uid") && create.getString("parentId").equals("parent"));
        check(create.getString("projectId").equals("inbox123"));
        api.update("inbox","item",doc,"parent",raw);
        check(server.calls.size() == 2);
        doc.getJSONObject("task").put("title","Renamed");
        server.reply(204, null);
        api.update("inbox","item",doc,"parent",raw);
        JSONObject update = new JSONObject(server.bodies.get(2));
        check(update.length()==3 && "Renamed".equals(update.getString("title")));
        reject("DAV_CHANGED", () -> api.update("p2","item",doc,"parent",raw));
        server.reply(200, "{}");
        api.setParent("inbox","item","other");
        JSONObject patch = new JSONObject(server.bodies.get(3)).getJSONArray("update").getJSONObject(0);
        check(patch.getString("parentId").equals("other") && patch.length()==3);
        server.reply(204,null);
        api.complete("inbox","item");
        server.reply(200,"{\"id2error\":{}}");
        api.reopen("inbox","item");
        JSONObject reopen = new JSONObject(server.bodies.get(5)).getJSONArray("update").getJSONObject(0);
        check(reopen.getInt("status")==0 && reopen.length()==3);
        server.reply(204,null);
        api.remove("inbox","item");
        check(server.calls.equals(Arrays.asList("GET /project", "POST /task", "POST /task/item",
            "POST /task/batch", "POST /project/inbox123/task/item/complete", "POST /task/batch",
            "DELETE /project/inbox123/task/item")));
        server.reply(200,"{\"id2error\":{\"item\":\"denied\"}}");
        reject("DAV_CHANGED", () -> api.reopen("inbox","item"));
        server.reply(200,"false");
        reject("DAV_CHANGED", () -> api.remove("inbox","item"));
        server.reply(201,"{}");
        reject("DAV_TASK", () -> api.create("p1",doc,null));
        check(server.calls.size()==10);
    }

    private static void errors() throws Exception {
        for (String bad : new String[]{null, "", "   ", "Bearer ", "abc\r\ndef", "abc\tdef","bad word","☃"}) {
            reject("DIDA_TOKEN", () -> new DidaClient(bad));
        }
        Fixtures server = new Fixtures();
        DidaClient api = server.client();
        reject("DAV_TASK", () -> api.get("../bad","id"));
        reject("DAV_TASK", () -> api.complete("safe","a?b"));
        reject("DAV_TASK", () -> api.setParent("safe","id","id"));
        check(server.calls.isEmpty());
        for (int code : new int[]{302,307,401,403,404,429,503}) {
            server.reply(code,"private response");
            reject("DAV_HTTP_"+code, api::projects);
        }
        check(server.calls.size()==7);
        server.reply(200,"[private body]");
        reject("DAV_TASK", api::projects);
        server.reply(200,"[] trailing");
        reject("DAV_TASK", api::projects);
        server.reply(200, new String(new char[1024]).replace('\0','['));
        reject("DAV_TASK", api::projects);
        server.reply(200, new String(new char[WebDavClient.TASK_LIMIT+1]));
        reject("DAV_SIZE", api::projects);
        DidaClient failed = new DidaClient(TOKEN, (base,path,method,headers,bytes) -> {
            throw new IOException("Dida " + headers.get("Authorization"));
        });
        reject("DAV_NETWORK", failed::projects);
    }

    public static void main(String[] args) throws Exception {
        accounts();
        history();
        writes();
        errors();
        System.out.println("Dida365 transport, account, history and write checks passed");
    }
}
