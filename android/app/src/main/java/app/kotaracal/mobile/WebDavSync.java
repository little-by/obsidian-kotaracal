package app.kotaracal.mobile;

import static app.kotaracal.mobile.WebDavDocument.decode;
import static app.kotaracal.mobile.WebDavDocument.document;
import static app.kotaracal.mobile.WebDavDocument.hash;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Blocking, single-collection synchronization. Call off the UI thread. */
public final class WebDavSync {
    private WebDavSync() {}

    public static String account(String url, String user) throws Exception {
        return new WebDavClient(url, user, "-", null).account;
    }

    public static JSONObject sync(String url, String user, String password, JSONObject list) throws Exception {
        return sync(new WebDavClient(url, user, password, new WebDavHttps()), list);
    }

    private enum Action { ACCEPT, PUT, REMOVE, DROP, CONFLICT }

    private static final class Plan {
        final String uid;
        final JSONObject local, mine;
        JSONObject remote;
        String etag;
        Action action;

        Plan(String uid, JSONObject row) throws Exception {
            this.uid = uid;
            this.local = row;
            this.mine = row == null ? null : document(row);
        }

        void compare() throws Exception {
            String base = local == null ? "" : local.optString("_davBase");
            boolean deleted = local != null && local.optBoolean("deleted");
            boolean pending = local != null && local.has("_davRemote");
            String ours = mine == null ? "" : hash(mine);
            String theirs = remote == null ? "" : hash(remote);
            if (mine == null) action = Action.ACCEPT;
            else if (remote == null) {
                // A previously accepted UID must never be silently re-created.
                if (deleted) action = Action.DROP;
                else if (pending) action = Action.CONFLICT;
                else if (base.isEmpty()) action = Action.PUT;
                else action = base.equals(ours) ? Action.DROP : Action.CONFLICT;
            } else if (!deleted && ours.equals(theirs)) {
                // Also acknowledges a committed PUT whose response got lost.
                action = Action.ACCEPT;
            } else if (pending) action = Action.CONFLICT;
            else if (deleted) {
                action = base.equals(theirs) || ours.equals(theirs) ? Action.REMOVE : Action.CONFLICT;
            } else if (base.equals(ours)) action = Action.ACCEPT;
            else if (base.equals(theirs)) action = Action.PUT;
            else action = Action.CONFLICT;
        }

        JSONObject nextRemote() {
            return action == Action.PUT ? mine : action == Action.REMOVE ? null : remote;
        }

        JSONObject nextLocal() {
            if (action == Action.DROP || action == Action.REMOVE) return null;
            return action == Action.ACCEPT ? remote : mine;
        }

        void checkFresh(WebDavClient client) throws Exception {
            WebDavClient.Reply now = client.get(uid);
            if (now == null || !etag.equals(now.etag) ||
                    !hash(remote).equals(hash(decode(uid, now.text)))) throw new IOException("DAV_CHANGED");
        }

        // Reuse only fully agreed content. Some DAV implementations derive
        // tags from a second-resolution timestamp and length. A checkbox edit
        // can leave these coarse validators unchanged, so always fetch those.
        boolean unchanged() throws Exception {
            return etag != null && local != null && !local.has("_davRemote") && !local.optBoolean("deleted")
                && etag.equals(local.optString("_davEtag"))
                && !etag.matches("(?i)\"(?:[a-f0-9]{32}|\\d+)-\\d+-\\d+\"")
                && hash(mine).equals(local.optString("_davBase"));
        }
    }

    // Never modify input during I/O. If a later request fails, the next run
    // compares content under the same UIDs, so committed operations reconcile.
    static JSONObject sync(WebDavClient client, JSONObject list) throws Exception {
        if (list.has("_davAccount") && !client.account.equals(list.optString("_davAccount"))) {
            throw new IOException("DAV_ACCOUNT");
        }
        try {
            return run(client, new JSONObject(list.toString()).put("_davAccount", client.account));
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IOException("DAV_TASK");
        }
    }

    private static JSONObject run(WebDavClient client, JSONObject copy) throws Exception {
        Map<String, Plan> all = new LinkedHashMap<>();
        JSONArray tasks = copy.getJSONArray("tasks");
        if (tasks.length() > 10000) throw new IOException("DAV_SIZE");
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject row = tasks.getJSONObject(i);
            String uid = row.getString("uid");
            if (all.put(uid, new Plan(uid, row)) != null) throw new IOException("DAV_TASK");
        }

        Map<String, String> inventory = client.list();
        for (String uid : inventory.keySet()) if (!all.containsKey(uid)) all.put(uid, new Plan(uid, null));
        if (all.size() > 10000) throw new IOException("DAV_SIZE");
        long remaining = 12L * 1024 * 1024;
        for (Plan p : all.values()) {
            p.etag = inventory.get(p.uid);
            // Check missing records directly too. A truncated PROPFIND response
            // or stale index alone must not delete or recreate local tasks.
            if (p.unchanged()) p.remote = p.mine;
            else if (p.etag != null || p.local.has("_davBase") || p.local.has("_davRemote") || p.local.optBoolean("deleted")) {
                WebDavClient.Reply got = client.get(p.uid);
                if (p.etag == null ? got != null : got == null || !p.etag.equals(got.etag)) {
                    throw new IOException("DAV_CHANGED");
                }
                if (got != null) {
                    remaining -= got.text.getBytes(StandardCharsets.UTF_8).length;
                    if (remaining < 0) throw new IOException("DAV_SIZE");
                    p.remote = decode(p.uid, got.text);
                }
            }
            p.compare();
            if (p.action == Action.PUT &&
                    p.mine.toString().getBytes(StandardCharsets.UTF_8).length > WebDavClient.TASK_LIMIT) {
                throw new IOException("DAV_SIZE");
            }
        }

        List<Plan> oldOrder = order(all, p -> p.remote);
        protectParents(all);
        List<Plan> nextOrder = order(all, Plan::nextRemote);
        order(all, Plan::nextLocal);
        for (Plan p : nextOrder) {
            if (p.action != Action.PUT) continue;
            if (p.remote != null) p.checkFresh(client);
            client.put(p.uid, p.mine.toString(), p.etag);
            WebDavClient.Reply verified = client.get(p.uid);
            if (verified == null || !hash(p.mine).equals(hash(decode(p.uid, verified.text)))) {
                throw new IOException("DAV_CHANGED");
            }
            inventory.put(p.uid, verified.etag);
        }
        Collections.reverse(oldOrder);
        boolean checked = false;
        for (Plan p : oldOrder) {
            if (p.action != Action.REMOVE) continue;
            // Check for new children or edits just before beginning deletes.
            if (!checked && !inventory.equals(client.list())) throw new IOException("DAV_CHANGED");
            checked = true;
            p.checkFresh(client);
            client.remove(p.uid, p.etag);
            if (client.get(p.uid) != null) throw new IOException("DAV_CHANGED");
        }

        JSONArray result = new JSONArray();
        int conflicts = 0;
        for (Plan p : all.values()) {
            if (p.action == Action.CONFLICT) {
                conflicts++;
                result.put(p.local.put("_davRemote", p.remote == null ? JSONObject.NULL : p.remote));
            } else if (p.nextLocal() != null) {
                result.put(accept(p.local, p.nextLocal()).put("_davEtag", inventory.get(p.uid)));
            }
        }
        return copy.put("tasks", result).put("_davConflicts", conflicts);
    }

    // Keep a deleted parent for review if a surviving child still needs it.
    // Also block writes whose remote parent is missing and unresolved.
    private static void protectParents(Map<String, Plan> all) throws Exception {
        ArrayDeque<Plan> queue = new ArrayDeque<>();
        for (Plan p : all.values()) if (p.nextLocal() != null) queue.add(p);
        while (!queue.isEmpty()) {
            JSONObject doc = queue.remove().nextLocal();
            Plan parent = all.get(doc.optString("parentUid"));
            if (parent != null && parent.nextLocal() == null) {
                parent.action = Action.CONFLICT;
                queue.add(parent);
            }
        }
        for (Plan p : order(all, Plan::nextLocal)) {
            if (p.action != Action.PUT) continue;
            Plan parent = all.get(p.mine.optString("parentUid"));
            if (parent != null && parent.nextRemote() == null) p.action = Action.CONFLICT;
        }
        for (Plan p : all.values()) if (p.nextRemote() != null) queue.add(p);
        while (!queue.isEmpty()) {
            JSONObject doc = queue.remove().nextRemote();
            Plan parent = all.get(doc.optString("parentUid"));
            if (parent != null && parent.action == Action.REMOVE) {
                parent.action = Action.CONFLICT;
                queue.add(parent);
            }
        }
    }

    private interface State { JSONObject row(Plan plan); }

    /** Iterative parent-first order, with a cycle and missing-parent check. */
    private static List<Plan> order(Map<String, Plan> all, State state) throws IOException {
        List<Plan> out = new ArrayList<>();
        Set<String> done = new HashSet<>();
        for (Plan p : all.values()) {
            if (state.row(p) == null || done.contains(p.uid)) continue;
            ArrayDeque<Plan> path = new ArrayDeque<>();
            Set<String> visiting = new HashSet<>();
            while (!done.contains(p.uid)) {
                JSONObject row = state.row(p);
                if (row == null || !visiting.add(p.uid)) throw new IOException("DAV_HIERARCHY");
                path.push(p);
                if (!row.has("parentUid")) break;
                p = all.get(row.optString("parentUid"));
                if (p == null) throw new IOException("DAV_HIERARCHY");
            }
            while (!path.isEmpty()) {
                Plan next = path.pop();
                done.add(next.uid);
                out.add(next);
            }
        }
        return out;
    }

    private static JSONObject accept(JSONObject row, JSONObject doc) throws Exception {
        if (row == null) row = new JSONObject();
        row.put("schema", doc.getString("schema")).put("uid", doc.getString("uid"));
        row.put("parentUid", doc.opt("parentUid"));
        JSONObject task = row.optJSONObject("task");
        if (task == null) task = new JSONObject();
        JSONObject incoming = doc.getJSONObject("task");
        JSONArray items = incoming.optJSONArray("items");
        if (items == null) task.remove("items");
        else {
            // Locally managed annotations stay on the device and travel with
            // their original item ID if the server reorders the checklist.
            Map<String, JSONObject> byId = new LinkedHashMap<>();
            JSONArray previous = task.optJSONArray("items");
            if (previous != null) for (int i = 0; i < previous.length(); i++) {
                JSONObject item = previous.getJSONObject(i);
                byId.put(item.getString("id"), item);
            }
            JSONArray updated = new JSONArray();
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.getJSONObject(i);
                JSONObject cached = byId.remove(item.getString("id"));
                updated.put(cached == null ? item : cached.put("title", item.getString("title"))
                    .put("status", item.getInt("status")));
            }
            task.put("items", updated);
        }
        java.util.Iterator<?> keys = incoming.keys();
        while (keys.hasNext()) {
            String key = (String) keys.next();
            if (!key.equals("items")) task.put(key, incoming.get(key));
        }
        row.put("task", task).put("_davBase", hash(doc));
        row.remove("deleted");
        row.remove("_davRemote");
        return row;
    }

    /** Only records the choice. A subsequent sync checks the chosen version again. */
    public static void resolve(JSONObject list, String uid, boolean keepLocal) throws Exception {
        JSONArray tasks = list.getJSONArray("tasks");
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject row = tasks.getJSONObject(i);
            if (!uid.equals(row.optString("uid")) || !row.has("_davRemote")) continue;
            JSONObject remote = row.optJSONObject("_davRemote");
            if (keepLocal) {
                row.remove("_davEtag");
                if (remote == null) row.remove("_davBase");
                else row.put("_davBase", hash(document(remote)));
                row.remove("_davRemote");
            } else if (remote == null) {
                for (int j = 0; j < tasks.length(); j++) {
                    if (uid.equals(tasks.getJSONObject(j).optString("parentUid"))) throw new IOException("DAV_HIERARCHY");
                }
                tasks.remove(i);
            } else {
                accept(row, document(remote)).remove("_davEtag");
            }
            list.put("_davConflicts", Math.max(0, list.optInt("_davConflicts") - 1));
            return;
        }
        throw new IOException("DAV_TASK");
    }
}
