package app.kotaracal.mobile;

import static app.kotaracal.mobile.WebDavDocument.document;
import static app.kotaracal.mobile.WebDavDocument.hash;
import static app.kotaracal.mobile.WebDavSync.accept;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/** One explicit binding to a Dida365 project. The server assigns opaque IDs.
 * Never use titles to identify tasks or send device data as an API payload. */
final class DidaSync {
    interface Checkpoint { void save(JSONObject snapshot) throws Exception; }
    private static final int LIMIT = 10000;
    private final DidaClient client;
    private final String project;
    private final JSONObject list;
    private final Checkpoint store;
    private final Map<String,JSONObject> rows = new LinkedHashMap<>();
    private final Map<String,String> byId = new LinkedHashMap<>();
    private final Map<String,JSONObject> remote = new LinkedHashMap<>();
    private final Map<String,JSONObject> baseline = new LinkedHashMap<>();
    private int conflicts;

    static String account(DidaClient client, String project) throws Exception {
        check(project != null && project.matches("[A-Za-z0-9_-]{1,256}"), "DIDA_PROJECT");
        client.projects();
        return WebDavClient.digest("dida\n" + client.bindingKey() + "\n" + project);
    }

    private DidaSync(DidaClient api, String selected, JSONObject source, Checkpoint save) throws Exception {
        client = api;
        project = selected;
        store = save;
        list = new JSONObject(source.toString());
        check("dida".equals(list.optString("_davKind", "dida"))
            && project.equals(list.optString("_didaProject", project)), "DIDA_ACCOUNT");
        String identity = account(client, project);
        check(identity.equals(list.optString("_davAccount", identity)), "DIDA_ACCOUNT");
        JSONArray projects = client.projects();
        String name = null;
        for (int i = 0; i < projects.length(); i++) {
            JSONObject p = projects.getJSONObject(i);
            if (project.equals(p.getString("id"))) name = p.getString("name");
        }
        check(name != null, "DIDA_PROJECT");
        JSONArray tasks = list.getJSONArray("tasks");
        check(tasks.length() <= LIMIT, "DAV_SIZE");
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject row = tasks.getJSONObject(i);
            String uid = document(row).getString("uid");
            check(rows.put(uid, row) == null && !row.has("_davEtag") && !row.has("_calUid"), "DAV_TASK");
            if (row.has("_didaId")) {
                String id = row.getString("_didaId");
                check(list.has("_davAccount") && id.matches("[A-Za-z0-9_-]{1,256}") && byId.put(id, uid) == null,
                    "DIDA_ACCOUNT");
            } else check(!row.has("_davBase"), "DIDA_ACCOUNT");
            if (row.has("_davRemote")) conflicts++;
        }
        list.put("_davKind","dida").put("_davAccount",identity).put("_didaProject",project).put("_didaName",name);
    }

    static JSONObject sync(DidaClient api, String project, JSONObject list, Checkpoint save) throws Exception {
        return new DidaSync(api,project,list,save).run();
    }

    private static void check(boolean ok, String code) throws IOException {
        if (!ok) throw new IOException(code);
    }

    private static String parent(JSONObject raw) {
        return raw.isNull("parentId") ? "" : raw.optString("parentId");
    }

    private static String uidFor(JSONObject row) { return row.optString("uid"); }

    private void register(JSONObject raw) throws Exception {
        String id = raw.getString("id");
        check(id.matches("[A-Za-z0-9_-]{1,256}") && client.belongs(project,raw), "DIDA_PROJECT");
        if (!byId.containsKey(id)) byId.put(id,UUID.randomUUID().toString());
        remote.put(id,raw);
        check(byId.size() <= LIMIT, "DAV_SIZE");
    }

    private void collect() throws Exception {
        // The active occurrence of a repeating task takes precedence over its history.
        JSONArray history=client.completed(project), active=client.tasks(project);
        for (int i=0;i<history.length();i++) {
            JSONObject raw=history.getJSONObject(i);
            if(client.belongs(project,raw)) register(raw);
        }
        for (int i=0;i<active.length();i++) register(active.getJSONObject(i));
        for (Map.Entry<String,String> entry:byId.entrySet()) {
            String id=entry.getKey();
            if(remote.containsKey(id))continue;
            // A history cutoff or list omission is not proof of deletion.
            JSONObject found=client.get(project,id);
            if(found!=null && client.belongs(project,found)) register(found);
            else if(found!=null) rows.get(entry.getValue()).put("_didaMoved",true);
        }
        // A still-open subtask may have a parent older than the history window.
        List<JSONObject> todo=new ArrayList<>(remote.values());
        for(int i=0;i<todo.size();i++){
            String id=parent(todo.get(i));
            if(id.isEmpty() || remote.containsKey(id)) continue;
            JSONObject ancestor=client.get(project,id);
            check(ancestor!=null && id.equals(ancestor.optString("id")) && client.belongs(project,ancestor),"DAV_HIERARCHY");
            register(ancestor);
            todo.add(ancestor);
        }
        for(JSONObject raw:remote.values()) {
            String id=raw.getString("id"),uid=byId.get(id);
            JSONObject doc=decode(raw,uid);
            baseline.put(uid,doc);
            if(!rows.containsKey(uid))rows.put(uid,accept(null,doc).put("_didaId",id));
        }
        check(rows.size()<=LIMIT,"DAV_SIZE");
        ordered(baseline);
    }

    private JSONObject decode(JSONObject raw,String uid) throws Exception {
        String p=parent(raw);
        check(client.belongs(project,raw) && (p.isEmpty()||byId.containsKey(p)),"DAV_CHANGED");
        return DidaDocument.decode(raw,uid,byId.get(p));
    }

    // Validate the forest before sending anything. Parents are created first,
    // while completion and deletion walk in reverse to avoid losing children.
    private static List<String> ordered(Map<String,JSONObject> all) throws Exception {
        List<String> result=new ArrayList<>();
        Set<String> seen=new HashSet<>();
        for(String uid:all.keySet()){
            if(seen.contains(uid))continue;
            List<String> path=new ArrayList<>();
            Set<String> visiting=new HashSet<>();
            while(!uid.isEmpty()&&!seen.contains(uid)){
                JSONObject row=all.get(uid);
                check(row!=null && visiting.add(uid),"DAV_HIERARCHY");
                path.add(uid);
                uid=row.optString("parentUid");
            }
            Collections.reverse(path);
            result.addAll(path);
            seen.addAll(path);
        }
        return result;
    }

    private JSONObject snapshot() throws Exception {
        JSONArray values=new JSONArray();
        for(JSONObject row:rows.values())values.put(row);
        return list.put("tasks",values).put("_davConflicts",conflicts);
    }

    private void checkpoint() throws Exception {
        store.save(new JSONObject(snapshot().toString()));
    }

    private void conflict(JSONObject row, JSONObject other) throws Exception {
        if(!row.has("_davRemote"))conflicts++;
        row.put("_davRemote",other==null?JSONObject.NULL:other);
    }

    private void plan() throws Exception {
        List<String> drops=new ArrayList<>();
        for(JSONObject row:rows.values()){
            String uid=uidFor(row);
            JSONObject theirs=baseline.get(uid);
            boolean deleted=row.optBoolean("deleted");
            if(theirs==null){
                if(deleted)drops.add(uid);
                else if(row.has("_didaId"))conflict(row,null);
                continue;
            }
            JSONObject mine=document(row);
            String base=row.optString("_davBase"),ours=hash(mine),server=hash(theirs);
            if(deleted){
                if(!server.equals(base))conflict(row,theirs);
                continue;
            }
            if(ours.equals(server)){
                accept(row,theirs);
                row.remove("_didaVerify");
            }else if(row.optBoolean("_didaVerify")){
                // The server assigned an ID just before an interruption.
                // Read it back rather than creating a second copy.
                if(matches(mine,theirs,true)) verified(row,theirs);
                else conflict(row,theirs);
            }else if(base.equals(ours)){
                String before=mine.getJSONObject("task").getString("content");
                String after=theirs.getJSONObject("task").getString("content");
                if(before.length()>after.length() && before.startsWith(after)){
                    // List responses can omit or truncate descriptions.
                    JSONObject detail=readback(row);
                    baseline.put(uid,detail);
                    String full=detail.getJSONObject("task").getString("content");
                    if(before.length()>=1024 && before.length()>full.length() && before.startsWith(full)) conflict(row,detail);
                    else accept(row,detail);
                }else accept(row,theirs);
            }else if(!base.equals(server))conflict(row,theirs);
        }
        for(String uid:drops)rows.remove(uid);
        for(JSONObject row:rows.values()){
            JSONObject parent=rows.get(row.optString("parentUid"));
            if(!row.optBoolean("deleted") && parent!=null && parent.optBoolean("deleted")) {
                // A new server child appeared after the user deleted a family.
                conflict(parent,baseline.get(uidFor(parent)));
            }
        }
    }

    private JSONObject run() throws Exception {
        if(conflicts!=0)return snapshot();
        collect();
        plan();
        if(conflicts!=0)return snapshot();
        List<String> order=ordered(rows);
        for(String uid:order){
            JSONObject row=rows.get(uid);
            if(row.optBoolean("deleted"))continue;
            JSONObject task=row.getJSONObject("task");
            JSONObject previous=baseline.get(uid);
            if(task.getInt("status")!=status(previous)) {
                check(task.getInt("status")!=-1 && status(previous)!=-1,"DAV_TASK");
                check(task.optString("repeatFlag").isEmpty(),"DIDA_REPEAT");
            }
        }
        // Pin the selected account + project, and ensure the result fits
        // on disk before the first remote mutation.
        checkpoint();
        for(String uid:order){
            JSONObject row=rows.get(uid);
            if(!row.optBoolean("deleted")) {
                write(row);
                if(conflicts>0)return snapshot();
            }
        }
        Collections.reverse(order);
        for(String uid:order){
            JSONObject row=rows.get(uid);
            if(row.optBoolean("deleted"))remove(row);
            else if(status(row)!=status(baseline.get(uid)))changeStatus(row,false);
            if(conflicts>0)return snapshot();
        }
        return snapshot();
    }

    private static int status(JSONObject doc) throws Exception {
        return doc==null?0:doc.getJSONObject("task").getInt("status");
    }

    private static List<String> tags(JSONObject t) throws Exception {
        List<String> result=new ArrayList<>();
        JSONArray tags=t.getJSONArray("tags");
        for(int i=0;i<tags.length();i++)result.add(tags.getString(i));
        Collections.sort(result);
        return result;
    }

    // Status changes are separate API calls. Verify the editable projection
    // before attempting those calls, allowing assigned IDs for new checklist items.
    private static boolean matches(JSONObject mine,JSONObject theirs,boolean compareParent) throws Exception {
        JSONObject a=mine.getJSONObject("task"),b=theirs.getJSONObject("task");
        if(compareParent && !mine.optString("parentUid").equals(theirs.optString("parentUid")))return false;
        for(String key:new String[]{"title","startDate","dueDate","repeatFlag","priority"}){
            if(!a.get(key).equals(b.get(key)))return false;
        }
        if((!a.getString("startDate").isEmpty()||!a.getString("dueDate").isEmpty())
                && a.getBoolean("isAllDay")!=b.getBoolean("isAllDay"))return false;
        if(!a.getString("content").replace("\r\n","\n").equals(b.getString("content").replace("\r\n","\n"))
                || !tags(a).equals(tags(b)))return false;
        JSONArray left=a.optJSONArray("items"),right=b.optJSONArray("items");
        int n=left==null?0:left.length();
        if(n!=(right==null?0:right.length()))return false;
        for(int i=0;i<n;i++){
            JSONObject x=left.getJSONObject(i),y=right.getJSONObject(i);
            String id=x.getString("id");
            if(!id.equals(y.getString("id")) && !WebDavClient.UID.matcher(id).matches() && !id.startsWith("local-"))return false;
            if(!x.getString("title").equals(y.getString("title"))||x.getInt("status")!=y.getInt("status"))return false;
        }
        return true;
    }

    private void verified(JSONObject row,JSONObject actual) throws Exception {
        int wanted=status(row);
        if(status(actual)!=wanted && !(wanted==2&&status(actual)==0)){
            conflict(row,actual);
            return;
        }
        accept(row,actual);
        row.remove("_didaVerify");
        baseline.put(uidFor(row),actual);
        row.getJSONObject("task").put("status",wanted);
    }

    private JSONObject fresh(JSONObject row) throws Exception {
        String uid=uidFor(row);
        JSONObject raw=client.get(project,row.getString("_didaId"));
        check(raw!=null && hash(decode(raw,uid)).equals(hash(baseline.get(uid))),"DAV_CHANGED");
        return raw;
    }

    private JSONObject readback(JSONObject row) throws Exception {
        String id=row.getString("_didaId");
        JSONObject raw=client.get(project,id);
        check(raw!=null,"DAV_CHANGED");
        remote.put(id,raw);
        return decode(raw,uidFor(row));
    }

    private void write(JSONObject row) throws Exception {
        String uid=uidFor(row);
        JSONObject before=baseline.get(uid);
        JSONObject mine=document(row);
        if(before!=null && hash(before).equals(hash(mine)))return;
        if(before!=null && status(before)==2 && status(row)==0) {
            changeStatus(row,true);
            if(conflicts>0)return;
            before=baseline.get(uid);
        }
        if(before!=null && matches(mine,before,true))return;
        String parentId=null;
        if(mine.has("parentUid")){
            JSONObject parent=rows.get(mine.getString("parentUid"));
            check(parent!=null && parent.has("_didaId") && !parent.optBoolean("deleted"),"DAV_HIERARCHY");
            parentId=parent.getString("_didaId");
            if(before==null || !mine.optString("parentUid").equals(before.optString("parentUid"))){
                check(status(baseline.get(uidFor(parent)))==0,"DAV_HIERARCHY");
            }
        }
        if(before==null){
            // A local validation failure cannot be an ambiguous server write.
            DidaDocument.payload(project,null,mine,parentId,null);
            // POST /task has no idempotency key. A durable marker prevents a
            // blind retry even if the process dies before the response arrives.
            row.put("_didaUncertain",true);
            conflict(row,null);
            checkpoint();
            String id;
            try {
                id=client.create(project,mine,parentId);
                check(!byId.containsKey(id),"DIDA_UNCERTAIN");
            } catch(Exception failure){
                String code=failure instanceof IOException?failure.getMessage():null;
                if(code!=null && code.matches("DAV_HTTP_(400|401|403|404|413|422|429)|DIDA_TOKEN")){
                    row.remove("_didaUncertain");
                    row.remove("_davRemote");
                    conflicts--;
                    checkpoint();
                    throw failure;
                }
                throw new IOException("DIDA_UNCERTAIN");
            }
            byId.put(id,uid);
            row.remove("_didaUncertain");
            row.remove("_davRemote");
            conflicts--;
            row.put("_didaId",id).put("_didaVerify",true);
            checkpoint();
        }else{
            check(status(before)!=-1,"DAV_TASK");
            JSONObject original=fresh(row);
            client.update(project,row.getString("_didaId"),mine,parentId,original);
        }
        JSONObject actual=readback(row);
        // Some accounts ignore parentId on creation. Try one explicit patch
        // only when every other field agrees and the previous parent is intact.
        if(!matches(mine,actual,true) && matches(mine,actual,false) && status(actual)==0
                && actual.optString("parentUid").equals(before==null?"":before.optString("parentUid"))){
            client.setParent(project,row.getString("_didaId"),parentId);
            actual=readback(row);
        }
        if(matches(mine,actual,true)) verified(row,actual);
        else conflict(row,actual);
        checkpoint();
    }

    private void changeStatus(JSONObject row,boolean reopen) throws Exception {
        String id=row.getString("_didaId"),uid=uidFor(row);
        JSONObject before=baseline.get(uid);
        check(before.getJSONObject("task").optString("repeatFlag").isEmpty(),"DIDA_REPEAT");
        fresh(row);
        if(reopen)client.reopen(project,id);
        else client.complete(project,id);
        JSONObject current=readback(row);
        check(!reopen || !remote.get(id).isNull("status"),"DAV_CHANGED");
        if(!matches(before,current,true)||status(current)!=status(row)){
            conflict(row,current);
        }else{
            baseline.put(uid,current);
            if(reopen)row.put("_davBase",hash(current));
            else accept(row,current);
        }
        checkpoint();
    }

    private void remove(JSONObject row) throws Exception {
        String id=row.getString("_didaId");
        JSONObject actual=fresh(row);
        JSONArray children=actual.optJSONArray("childIds");
        check(actual.isNull("childIds") || (children!=null && children.length()==0),"DAV_HIERARCHY");
        // DELETE may cascade. Reject an out-of-band child even when the
        // detail response omits childIds.
        JSONArray active=client.tasks(project);
        for(int i=0;i<active.length();i++)check(!id.equals(parent(active.getJSONObject(i))),"DAV_HIERARCHY");
        client.remove(project,id);
        check(client.get(project,id)==null,"DAV_CHANGED");
        rows.remove(uidFor(row));
        checkpoint();
    }

    static void resolve(JSONObject list,String uid,boolean keepLocal) throws Exception {
        check("dida".equals(list.optString("_davKind")),"DIDA_ACCOUNT");
        JSONArray tasks=list.getJSONArray("tasks");
        for(int i=0;i<tasks.length();i++){
            JSONObject row=tasks.getJSONObject(i);
            if(!uid.equals(uidFor(row)) || !row.has("_davRemote"))continue;
            boolean missing=row.isNull("_davRemote");
            if(missing && !keepLocal) {
                // The user explicitly accepted the missing parent. Retain
                // independent local children instead of cascading a deletion.
                List<JSONObject> children=new ArrayList<>();
                for(int j=0;j<tasks.length();j++){
                    JSONObject child=tasks.getJSONObject(j);
                    if(!uid.equals(child.optString("parentUid")))continue;
                    check(!child.has("_davRemote"),"DAV_HIERARCHY");
                    children.add(child);
                }
                for(JSONObject child:children)child.remove("parentUid");
            }
            WebDavSync.resolve(list,uid,keepLocal);
            if(missing && keepLocal)row.remove("_didaId");
            row.remove("_didaVerify");
            row.remove("_didaUncertain");
            row.remove("_didaMoved");
            return;
        }
        throw new IOException("DAV_TASK");
    }
}
