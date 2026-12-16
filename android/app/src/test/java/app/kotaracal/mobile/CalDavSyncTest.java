package app.kotaracal.mobile;

import static app.kotaracal.mobile.WebDavTest.*;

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

/** In-memory collection shared with the cross-client test. No live credentials. */
public final class CalDavSyncTest {
    private static final String BASE = "https://dav.example.test/work/";
    private static final String P = "kotaracal-" + A + ".ics", C = "kotaracal-" + B + ".ics";

    static final class Calendar implements WebDavClient.Transport {
        final Map<String,String> bodies = new LinkedHashMap<>(), tags = new LinkedHashMap<>();
        final List<String> writes = new ArrayList<>();
        String hidden;
        boolean stale, failAfterWrite, changeDuringDelete;
        int version, reports, reads;

        WebDavClient client() throws Exception { return new WebDavClient(BASE, "u", "p", this, true); }
        JSONObject sync(JSONObject list) throws Exception { return WebDavSync.sync(client(), list); }

        void set(String name, String text) {
            bodies.put(name, text);
            tags.put(name, "\"v" + (++version) + "\"");
        }

        void erase(String name) { bodies.remove(name); tags.remove(name); }

        @Override public WebDavClient.Reply request(URI base, String path, String method,
                Map<String,String> headers, byte[] bytes) throws IOException {
            check(BASE.equals(base.toString()) && path.startsWith("/work/"));
            String key = path.substring(6);
            if ("REPORT".equals(method)) {
                check(key.isEmpty() && new String(bytes, StandardCharsets.UTF_8).contains("VTODO"));
                if (++reports == 2 && changeDuringDelete) set("extra.ics", todo("other", "New", ""));
                StringBuilder xml = new StringBuilder();
                for (String k : tags.keySet()) if (!k.equals(hidden)) {
                    xml.append("<D:response><D:href>/work/").append(k)
                        .append("</D:href><D:propstat><D:prop><D:getetag>").append(tags.get(k))
                        .append("</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>");
                }
                return new WebDavClient.Reply(207, null, listing(xml.toString()));
            }
            String etag = tags.get(key);
            if ("GET".equals(method)) {
                reads++;
                return new WebDavClient.Reply(etag == null ? 404 : 200, etag, bodies.get(key));
            }
            check(etag == null ? "*".equals(headers.get("If-None-Match")) : etag.equals(headers.get("If-Match")));
            if (stale) return new WebDavClient.Reply(412, null, "");
            writes.add(method + " " + key);
            if ("PUT".equals(method)) {
                check(headers.get("Content-Type").startsWith("text/calendar"));
                set(key, new String(bytes, StandardCharsets.UTF_8));
            } else {
                check("DELETE".equals(method) && etag != null);
                erase(key);
            }
            if (failAfterWrite) throw new IOException("lost response");
            return new WebDavClient.Reply(204, null, "");
        }
    }

    private static String todo(String uid, String title, String extra) {
        return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VTODO\r\nUID:" + uid
            + "\r\nSUMMARY:" + title + "\r\n" + extra + "END:VTODO\r\nEND:VCALENDAR\r\n";
    }

    private static JSONObject byWire(JSONObject state, String uid) throws Exception {
        JSONArray rows = state.getJSONArray("tasks");
        for (int i=0; i<rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            if (uid.equals(row.optString("_calUid"))) return row;
        }
        throw new AssertionError("Missing external task");
    }

    private static void roundTrip() throws Exception {
        Calendar s = new Calendar();
        JSONObject a = task(A, "父任务").put("remind", true);
        a.getJSONObject("task").put("items", new JSONArray()).put("private", "private-task");
        JSONObject b = task(B, "Step").put("parentUid", A);
        JSONObject input = list(b,a);
        String original = input.toString();
        check(WebDavSync.probe(s.client()) == 0 && s.writes.isEmpty());
        JSONObject synced = s.sync(input);
        check(original.equals(input.toString()));
        check("caldav".equals(synced.getString("_davKind")));
        check(s.writes.equals(Arrays.asList("PUT " + P, "PUT " + C)));
        check(!s.bodies.get(P).matches("(?s).*(private|_cal|_dav|remind).*"));
        check(s.bodies.get(C).contains("RELATED-TO;RELTYPE=PARENT:" + A));
        check(s.bodies.get(C).contains("X-KOTARACAL-CHECKLIST"));
        int requests = s.reads;
        s.sync(synced);
        check(requests == s.reads && s.writes.size() == 2);
        check(WebDavSync.probe(s.client()) == 2 && s.writes.size() == 2);
        check(!WebDavSync.account(BASE,"u").equals(WebDavSync.account(BASE,"u","caldav")));
        reject("DAV_ACCOUNT", () -> WebDavSync.account(BASE,"u","other"));
        reject("DAV_ACCOUNT", () -> WebDavSync.sync(new WebDavClient(BASE,"u","p",s),synced));
        check(s.sync(list()).getJSONArray("tasks").length() == 2);

        row(synced,B).getJSONObject("task").put("status",2);
        s.set(P, s.bodies.get(P).replace("父任务", "新标题"));
        JSONObject updated=s.sync(synced);
        check(row(updated,A).getBoolean("remind") && row(updated,A).getJSONObject("task").getString("title").equals("新标题"));
        check(s.bodies.get(C).contains("STATUS:COMPLETED"));
        row(updated,B).put("deleted",true);
        row(updated,A).put("deleted",true);
        s.reports=0;
        s.changeDuringDelete=true;
        reject("DAV_CHANGED", () -> s.sync(updated));
        check(s.bodies.containsKey(P) && s.bodies.containsKey(C));
        s.changeDuringDelete=false;
        s.erase("extra.ics");
        s.writes.clear();
        check(s.sync(updated).getJSONArray("tasks").length() == 0);
        check(s.writes.equals(Arrays.asList("DELETE " + C, "DELETE " + P)));
    }

    private static void opaqueIdentity() throws Exception {
        Calendar s = new Calendar();
        String parent = "team/book@example.com", child = "child-中文";
        String name = "child%20one";
        s.set(name,todo(child,"Child","RELATED-TO:" + parent + "\r\n"));
        s.set("arbitrary.ics",todo(parent, "Parent", "X-KEEP:yes\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nEND:VALARM\r\n"));
        s.set("event.ics","BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:other\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n");
        check(WebDavSync.probe(s.client()) == 2 && s.writes.isEmpty());
        JSONObject state = s.sync(list());
        JSONObject p = byWire(state,parent), c = byWire(state,child);
        check(WebDavClient.UID.matcher(p.getString("uid")).matches());
        check(c.getString("parentUid").equals(p.getString("uid")));
        check(c.getString("_calResource").equals(name));
        p.getJSONObject("task").put("title","Changed");
        c.getJSONObject("task").put("title","Updated");
        s.set("renamed.ics",s.bodies.get("arbitrary.ics"));
        s.erase("arbitrary.ics");
        JSONObject renamed=s.sync(state);
        check(s.writes.equals(Arrays.asList("PUT renamed.ics","PUT "+name)));
        check(s.bodies.get("renamed.ics").contains("BEGIN:VALARM") && s.bodies.get("renamed.ics").contains("X-KEEP:yes"));
        check(byWire(renamed,parent).getString("uid").equals(p.getString("uid")));
        check(s.bodies.get(name).contains("RELATED-TO:" + parent));
        check(s.bodies.size()==3);
        s.hidden=name;
        reject("DAV_CHANGED", () -> s.sync(renamed));
        s.hidden=null;
        s.set("duplicate.ics",s.bodies.get(name));
        reject("CAL_TASK", () -> s.sync(renamed));
        s.erase("duplicate.ics");
        s.erase("renamed.ics");
        reject("DAV_HIERARCHY", () -> s.sync(renamed));
        check(s.writes.size()==2);
    }

    private static void conflictsAndRetries() throws Exception {
        Calendar s=new Calendar();
        JSONObject input=list(task(A,"Local"));
        s.failAfterWrite=true;
        reject("DAV_NETWORK", () -> s.sync(input));
        s.failAfterWrite=false;
        JSONObject first=s.sync(input);
        check(s.writes.size()==1);
        s.set(P,s.bodies.get(P).replace("SUMMARY:Local","SUMMARY:Remote"));
        row(first,A).getJSONObject("task").put("title","Device");
        JSONObject conflict=s.sync(first);
        check(conflict.getInt("_davConflicts")==1 && s.writes.size()==1);
        check(row(conflict,A).getJSONObject("_davRemote").getJSONObject("task").getString("title").equals("Remote"));
        WebDavSync.resolve(conflict,A,true);
        s.stale=true;
        reject("DAV_CHANGED", () -> s.sync(conflict));
        s.stale=false;
        JSONObject accepted=s.sync(conflict);
        check(s.bodies.get(P).contains("SUMMARY:Device"));
        s.erase(P);
        row(accepted,A).getJSONObject("task").put("title","Not uploaded");
        JSONObject missing=s.sync(accepted);
        check(row(missing,A).isNull("_davRemote") && missing.getInt("_davConflicts")==1);
        WebDavSync.resolve(missing,A,false);
        check(missing.getJSONArray("tasks").length()==0 && s.bodies.isEmpty());
        JSONObject retry=s.sync(input);
        s.erase(P);
        check(s.sync(retry).getJSONArray("tasks").length()==0);
        s.set("bad.ics",todo("invalid","Ambiguous","RECURRENCE-ID:20270202T010000Z\r\n"));
        int writes=s.writes.size();
        reject("CAL_TASK", () -> s.sync(input));
        check(writes==s.writes.size());
    }

    private static void bindAfterValidation() throws Exception {
        Calendar s = new Calendar();
        JSONObject input = list(task(A, "Local"));
        s.set("foreign.ics", todo("bad\tuid","Unsafe ID",""));
        boolean[] pinned = {false};
        reject("CAL_TASK", () -> WebDavSync.sync(s.client(), input, () -> pinned[0]=true));
        check(!pinned[0] && s.writes.isEmpty());
        s.set("foreign.ics", todo("ordinary-uid","Remote",""));
        reject("DAV_SAVE", () -> WebDavSync.sync(s.client(), input, () -> {
            throw new IOException("DAV_SAVE");
        }));
        check(s.writes.isEmpty());
        s.reads=0;
        s.reports=0;
        JSONObject result = WebDavSync.sync(s.client(), input, () -> {
            check(s.reads==1 && s.writes.isEmpty());
            pinned[0]=true;
        });
        check(pinned[0] && s.reports==1 && s.reads==2 && s.writes.size()==1);
        check(result.getJSONArray("tasks").length()==2);
    }

    public static void main(String[] args) throws Exception {
        roundTrip();
        opaqueIdentity();
        conflictsAndRetries();
        bindAfterValidation();
        System.out.println("CalDAV sync, conflicts, identity, deletion and retry checks passed");
    }
}
