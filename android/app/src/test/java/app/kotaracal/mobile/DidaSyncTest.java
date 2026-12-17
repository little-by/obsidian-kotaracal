package app.kotaracal.mobile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/** Stateful in-memory Open API. No device, network or real account. */
public final class DidaSyncTest {
    private static final String P = "p1";
    private static final String PATH = "/project/p1/task/";
    private final Map<String,JSONObject> server = new LinkedHashMap<>();
    private final List<String> writes = new ArrayList<>();
    private JSONObject saved;
    private String inbox = "inbox321";
    private boolean loseResponse, failRead, noHistory, skipParent, race, omitContent;
    private int count;

    private static void expect(boolean condition) {
        if (!condition) throw new AssertionError();
    }

    private interface Checked { void run() throws Exception; }
    private static void fails(String code, Checked action) throws Exception {
        try {
            action.run();
            throw new AssertionError("Expected " + code);
        } catch (IOException error) {
            if (!code.equals(error.getMessage())) throw error;
        }
    }

    private static JSONObject raw(String id, String title) throws Exception {
        return new JSONObject().put("id",id).put("projectId",P).put("title",title).put("status",0);
    }

    private static JSONObject local(String title) throws Exception {
        return DidaDocument.decode(raw("temp",title),UUID.randomUUID().toString(),null).put("remind",true);
    }

    private static JSONObject list(JSONObject... rows) throws Exception {
        JSONArray data = new JSONArray();
        for (JSONObject row:rows) data.put(row);
        return new JSONObject().put("tasks",data);
    }

    private static JSONObject row(JSONObject list, String title) throws Exception {
        JSONArray data = list.getJSONArray("tasks");
        for (int i=0; i<data.length(); i++) {
            JSONObject row = data.getJSONObject(i);
            if (title.equals(row.getJSONObject("task").getString("title"))) return row;
        }
        throw new AssertionError("Missing " + title);
    }

    private static WebDavClient.Reply reply(int status, Object json) {
        return new WebDavClient.Reply(status,null,json == null ? "" : json.toString());
    }

    private WebDavClient.Reply respond(String path, String method, byte[] bytes) throws Exception {
        JSONObject body = bytes == null ? null : new JSONObject(new String(bytes,StandardCharsets.UTF_8));
        if (path.equals("/project")) return reply(200,new JSONArray().put(new JSONObject().put("id",P).put("name","Books")));
        if (path.equals("/project/inbox/data")) return reply(200,new JSONObject().put("project",new JSONObject().put("id",inbox))
            .put("tasks",new JSONArray().put(raw("private","Other list").put("projectId",inbox))));
        if (path.equals("/project/p1/data") || path.equals("/task/completed")) {
            boolean history = path.endsWith("completed");
            JSONArray values = new JSONArray();
            if (history) values.put(raw("elsewhere","Hidden").put("projectId","p2").put("status",2));
            for (JSONObject r:server.values()) {
                if (history ? r.optInt("status")==2 && !noHistory : r.optInt("status")==0 && P.equals(r.optString("projectId"))) values.put(r);
            }
            if (!history && omitContent) {
                values=new JSONArray(values.toString());
                for (int i=0;i<values.length();i++) values.getJSONObject(i).remove("content");
            }
            return history ? reply(200,values) : reply(200,new JSONObject().put("tasks",values));
        }
        if (method.equals("GET") && path.startsWith(PATH)) {
            if (failRead) throw new IOException();
            JSONObject r = server.get(path.substring(PATH.length()));
            if (r == null) return reply(404,"{}");
            if (race) r.put("title","Changed after listing");
            return reply(200,r);
        }
        writes.add(method + " " + path);
        if (body!=null) {
            String json = body.toString();
            expect(!json.contains("remind") && !json.contains("_dav") && !json.contains("_dida") && !json.contains("\"uid\""));
        }
        if (path.equals("/task")) {
            expect(P.equals(body.getString("projectId")));
            String id = "new" + (++count);
            JSONArray items = body.optJSONArray("items");
            if (items != null) for(int i=0;i<items.length();i++) items.getJSONObject(i).put("id",id+"item"+i);
            if (skipParent) body.remove("parentId");
            server.put(id,body.put("id",id).put("status",0));
            if (loseResponse) throw new IOException();
            return reply(201,new JSONObject().put("id",id));
        }
        if (path.startsWith("/task/")) {
            boolean batch = path.equals("/task/batch");
            JSONObject patch = batch ? body.getJSONArray("update").getJSONObject(0) : body;
            JSONObject target = server.get(patch.getString("id"));
            java.util.Iterator<?> keys = patch.keys();
            while (keys.hasNext()) {
                String k = keys.next().toString();
                target.put(k,patch.get(k));
            }
            return reply(200,batch ? new JSONObject().put("id2error",new JSONObject()) : target);
        }
        if (method.equals("DELETE") && path.startsWith(PATH)) {
            expect(server.remove(path.substring(PATH.length()))!=null);
            return reply(204,null);
        }
        if (path.startsWith(PATH) && path.endsWith("/complete")) {
            server.get(path.substring(PATH.length(),path.indexOf("/complete"))).put("status",2);
            return reply(204,null);
        }
        throw new AssertionError(method + " " + path);
    }

    private DidaClient api() throws Exception {
        return new DidaClient("fixture", (base,path,method,headers,body)->{
            expect(path.startsWith("/open/v1/"));
            try { return respond(path.substring(8),method,body); }
            catch (IOException e) { throw e; }
            catch (Exception e) { throw new AssertionError(e); }
        });
    }

    private JSONObject sync(JSONObject value) throws Exception {
        return DidaSync.sync(api(),P,value,result->saved=result);
    }

    private void roundTrip() throws Exception {
        server.put("old",raw("old","Finished").put("status",2));
        server.put("book",raw("book","Reading"));
        JSONObject top=local("Plan");
        JSONObject sub=local("Draft").put("parentUid",top.getString("uid"));
        sub.getJSONObject("task").put("content","Text\nNotes");
        skipParent=true;
        JSONObject data=sync(list(sub,top));
        expect(data.getJSONArray("tasks").length()==4 && data.getInt("_davConflicts")==0);
        expect(server.get("new1").getString("title").equals("Plan"));
        expect(server.get("new2").getString("parentId").equals("new1") && writes.size()==3);
        expect(!top.has("_didaId") && row(data,"Draft").getBoolean("remind"));
        writes.clear();
        noHistory=true;
        data=sync(data);
        expect(writes.isEmpty() && row(data,"Finished").getJSONObject("task").getInt("status")==2);
        row(data,"Draft").getJSONObject("task").put("content","Changed").put("status",2);
        server.get("book").put("title","Read now");
        data=sync(data);
        expect(row(data,"Read now").has("_didaId") && server.get("new2").getInt("status")==2);
        expect(server.get("new2").getString("content").equals("Changed"));
        row(data,"Draft").getJSONObject("task").put("status",0).put("title","Revise");
        data=sync(data);
        expect(server.get("new2").getInt("status")==0 && server.get("new2").getString("title").equals("Revise"));
        writes.clear();
        row(data,"Revise").put("deleted",true);
        row(data,"Plan").put("deleted",true);
        data=sync(data);
        expect(writes.toString().equals("[DELETE "+PATH+"new2, DELETE "+PATH+"new1]"));
        expect(data.getJSONArray("tasks").length()==2);
    }

    private void conflicts() throws Exception {
        server.put("r",raw("r","Initial"));
        JSONObject data=sync(list());
        String uid=row(data,"Initial").getString("uid");
        row(data,"Initial").getJSONObject("task").put("title","Local");
        server.get("r").put("title","Remote");
        data=sync(data);
        expect(data.getInt("_davConflicts")==1 && writes.isEmpty());
        DidaSync.resolve(data,uid,true);
        data=sync(data);
        expect(server.get("r").getString("title").equals("Local"));
        row(data,"Local").getJSONObject("task").put("title","Second");
        server.get("r").put("title","Server");
        data=sync(data);
        DidaSync.resolve(data,uid,false);
        data=sync(data);
        expect(row(data,"Server").getString("uid").equals(uid) && writes.size()==1);
        server.clear();
        data.getJSONArray("tasks").put(local("Child").put("parentUid",uid));
        data=sync(data);
        expect(row(data,"Server").isNull("_davRemote") && data.getInt("_davConflicts")==1);
        DidaSync.resolve(data,uid,false);
        expect(!row(data,"Child").has("parentUid"));
        data=sync(data);
        expect(data.getJSONArray("tasks").length()==1 && server.size()==1);
    }

    private void interrupts() throws Exception {
        JSONObject draft=list(local("Offline"));
        fails("disk",()->DidaSync.sync(api(),P,draft,result->{throw new IOException("disk");}));
        expect(writes.isEmpty());
        loseResponse=true;
        fails("DIDA_UNCERTAIN",()->sync(draft));
        expect(row(saved,"Offline").getBoolean("_didaUncertain"));
        loseResponse=false;
        JSONObject pending=sync(saved);
        expect(pending.getInt("_davConflicts")==1 && writes.size()==1);
        DidaSync.resolve(pending,row(pending,"Offline").getString("uid"),false);
        pending=sync(pending);
        expect(row(pending,"Offline").getString("_didaId").equals("new1") && writes.size()==1);

        failRead=true;
        fails("DAV_NETWORK",()->sync(list(local("Other"))));
        expect(row(saved,"Other").getBoolean("_didaVerify"));
        failRead=false;
        JSONObject recovered=sync(saved);
        expect(!row(recovered,"Other").has("_didaVerify") && writes.size()==2);
        inbox="inbox999";
        fails("DIDA_ACCOUNT",()->sync(recovered));
        expect(writes.size()==2);
    }

    private void safety() throws Exception {
        server.put("r",raw("r","First").put("repeatFlag","RRULE:FREQ=DAILY"));
        JSONObject bound=sync(list());
        row(bound,"First").getJSONObject("task").put("status",2);
        fails("DIDA_REPEAT",()->sync(bound));
        row(bound,"First").getJSONObject("task").put("status",0).put("title","Edited");
        race=true;
        fails("DAV_CHANGED",()->sync(bound));
        expect(writes.isEmpty());
        race=false;
        JSONObject initial=sync(list());
        row(initial,"Changed after listing").put("deleted",true);
        server.put("child",raw("child","Surprise").put("parentId","r"));
        JSONObject review=sync(initial);
        expect(review.getInt("_davConflicts")==1 && writes.isEmpty());
        server.remove("child");
        server.get("r").put("childIds","malformed");
        fails("DAV_HIERARCHY",()->sync(initial));
        server.get("r").put("projectId","p2");
        JSONObject moved=sync(bound);
        expect(row(moved,"Edited").getBoolean("_didaMoved") && writes.isEmpty());
    }

    private void descriptions() throws Exception {
        String text = String.join("",java.util.Collections.nCopies(1100,"分"));
        server.put("r",raw("r","Notes").put("content",text));
        JSONObject data=sync(list());
        omitContent=true;
        data=sync(data);
        expect(row(data,"Notes").getJSONObject("task").getString("content").equals(text));
        server.get("r").put("content",text.substring(0,500));
        data=sync(data);
        expect(data.getInt("_davConflicts")==1 && writes.isEmpty());
        expect(row(data,"Notes").getJSONObject("task").getString("content").equals(text));
    }

    static void exchange(JSONObject input) throws Exception {
        DidaSyncTest fixture=new DidaSyncTest();
        fixture.count=input.optInt("version");
        JSONObject files=input.getJSONObject("files");
        for(java.util.Iterator<?> keys=files.keys();keys.hasNext();){
            String id=keys.next().toString();
            fixture.server.put(id,files.getJSONObject(id));
        }
        input.put("mobile",fixture.sync(input.getJSONObject("mobile")));
        JSONObject result=new JSONObject();
        for(String id:fixture.server.keySet())result.put(id,fixture.server.get(id));
        input.put("files",result).put("version",fixture.count);
    }

    public static void main(String[] args) throws Exception {
        new DidaSyncTest().roundTrip();
        new DidaSyncTest().conflicts();
        new DidaSyncTest().interrupts();
        new DidaSyncTest().safety();
        new DidaSyncTest().descriptions();
        System.out.println("Dida365 sync tests passed (isolated in-memory server)");
    }
}
