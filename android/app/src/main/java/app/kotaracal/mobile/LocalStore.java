package app.kotaracal.mobile;

import android.content.Context;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

/** Keep network I/O outside this lock. Only commit a sync against the snapshot it started from. */
final class LocalStore {
    private static AtomicFile file(Context c) {
        return new AtomicFile(new File(c.getNoBackupFilesDir(), "tasks-v1.json"));
    }

    static synchronized String load(Context c) throws Exception {
        AtomicFile f = file(c);
        if (!f.getBaseFile().exists() && !new File(f.getBaseFile().getPath()+".bak").exists()) return "";
        String text = new String(f.readFully(), StandardCharsets.UTF_8);
        validate(text);
        return text;
    }

    private static void validate(String text) throws Exception {
        JSONObject data = new JSONObject(text);
        if (data.getInt("version") != 1 || data.getJSONArray("lists").length() == 0) throw new IOException("DAV_LIST");
    }

    static synchronized void save(Context c, String text) throws Exception {
        validate(text);
        AtomicFile f = file(c);
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > 24 * 1024 * 1024) throw new IOException("DAV_SIZE");
        FileOutputStream stream = f.startWrite();
        try {
            stream.write(bytes);
            f.finishWrite(stream);
        } catch (Exception e) {
            f.failWrite(stream);
            throw e;
        }
        if (!java.util.Arrays.equals(bytes, f.readFully())) throw new IOException("DAV_SAVE");
    }

    static int index(JSONObject state, String id) throws Exception {
        JSONArray lists = state.getJSONArray("lists");
        for (int i=0; i<lists.length(); i++) {
            if (id.equals(lists.getJSONObject(i).getString("id"))) return i;
        }
        throw new IOException("DAV_LIST");
    }

    static synchronized String replace(Context c, String old, JSONObject state) throws Exception {
        if (!old.equals(load(c))) throw new IOException("DAV_CHANGED");
        String text = state.toString();
        save(c, text);
        return text;
    }
}
