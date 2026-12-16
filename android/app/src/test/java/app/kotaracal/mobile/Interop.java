package app.kotaracal.mobile;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Exchange a fake server and device snapshot with the plugin's actual sync engine. */
public final class Interop {
    public static void main(String[] args) throws Exception {
        String text=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8)).readLine();
        JSONObject input=new JSONObject(text);
        WebDavTest.Server server=new WebDavTest.Server();
        JSONObject files=input.getJSONObject("files");
        for (String id:new String[]{WebDavTest.A,WebDavTest.B}) {
            if(!files.has(id))continue;
            server.bodies.put(id,files.getJSONObject(id).getString("text"));
            server.tags.put(id,files.getJSONObject(id).getString("etag"));
        }
        server.version=input.getInt("version");
        input.put("mobile",server.sync(input.getJSONObject("mobile")));
        JSONObject result=new JSONObject();
        for(String id:server.bodies.keySet()) result.put(id,new JSONObject().put("text",server.bodies.get(id)).put("etag",server.tags.get(id)));
        input.put("files",result).put("version",server.version);
        System.out.write(input.toString().getBytes(StandardCharsets.UTF_8));
    }
}
