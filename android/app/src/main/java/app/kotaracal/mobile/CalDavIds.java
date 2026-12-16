package app.kotaracal.mobile;

import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * A task has three identities: a UUID in the phone UI, an opaque VTODO UID
 * (also used by RELATED-TO), and a server-selected resource name. Only the
 * last one belongs in an HTTP path. Keep these maps scoped to one collection.
 */
final class CalDavIds {
    private final Map<String, String> toWire = new HashMap<>(), toLocal = new HashMap<>();

    void register(String id, String uid) throws IOException {
        // Mirror davId() in the plugin, which embeds the escaped UID in a note property.
        if (!WebDavClient.UID.matcher(id).matches() || uid.trim().isEmpty() || uid.length() > 2048 ||
                uid.chars().anyMatch(c -> c < 32 || c == 127) || toWire.containsKey(id) || toLocal.containsKey(uid)) {
            throw new IOException("CAL_TASK");
        }
        toWire.put(id, uid);
        toLocal.put(uid, id);
    }

    String wire(String id) throws IOException {
        String uid = toWire.get(id);
        if (uid == null) throw new IOException("DAV_HIERARCHY");
        return uid;
    }

    private String local(String uid) throws IOException {
        String id = toLocal.get(uid);
        if (id == null) {
            id = WebDavClient.UID.matcher(uid).matches() && !toWire.containsKey(uid)
                ? uid : UUID.randomUUID().toString();
            register(id, uid);
        }
        return id;
    }

    // CalDAV omits an empty checklist. A new local task has items:[].
    static JSONObject canonical(JSONObject row) throws Exception {
        JSONObject doc = WebDavDocument.document(row);
        JSONObject task = doc.getJSONObject("task");
        JSONArray items = task.optJSONArray("items");
        if (items != null && items.length() == 0) task.remove("items");
        return doc;
    }

    JSONObject decode(String text) throws Exception {
        JSONObject raw = CalDavDocument.read(text);
        if (raw == null) return null;
        raw.put("uid", local(raw.getString("uid")));
        if (raw.has("parentUid")) raw.put("parentUid", local(raw.getString("parentUid")));
        return canonical(raw);
    }

    String encode(JSONObject doc, String previous) throws Exception {
        JSONObject raw = new JSONObject().put("schema", doc.getString("schema"))
            .put("uid", wire(doc.getString("uid"))).put("task", doc.getJSONObject("task"));
        if (doc.has("parentUid")) raw.put("parentUid", wire(doc.getString("parentUid")));
        return CalDavDocument.write(raw, previous);
    }
}
