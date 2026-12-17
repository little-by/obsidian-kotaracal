package app.kotaracal.mobile;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Map;
import org.json.JSONObject;

/** Exchange a fake server and device snapshot with the plugin's actual sync engine. */
public final class Interop {
    public static void main(String[] args) throws Exception {
        String text=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8)).readLine();
        JSONObject input=new JSONObject(text);
        if ("dida".equals(input.optString("kind"))) {
            DidaSyncTest.exchange(input);
            System.out.write(input.toString().getBytes(StandardCharsets.UTF_8));
            return;
        }
        boolean cal = "caldav".equals(input.optString("kind"));
        WebDavTest.Server web = new WebDavTest.Server();
        CalDavSyncTest.Calendar calendar = new CalDavSyncTest.Calendar();
        Map<String,String> bodies = cal ? calendar.bodies : web.bodies;
        Map<String,String> tags = cal ? calendar.tags : web.tags;
        JSONObject files=input.getJSONObject("files");
        for (Iterator<?> keys=files.keys(); keys.hasNext();) {
            String id=(String)keys.next();
            bodies.put(id,files.getJSONObject(id).getString("text"));
            tags.put(id,files.getJSONObject(id).getString("etag"));
        }
        web.version=calendar.version=input.getInt("version");
        JSONObject state=input.getJSONObject("mobile");
        input.put("mobile",cal ? calendar.sync(state) : web.sync(state));
        JSONObject result=new JSONObject();
        for(String id:bodies.keySet()) result.put(id,new JSONObject().put("text",bodies.get(id)).put("etag",tags.get(id)));
        input.put("files",result).put("version",cal ? calendar.version : web.version);
        System.out.write(input.toString().getBytes(StandardCharsets.UTF_8));
    }
}
