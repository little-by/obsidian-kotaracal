package app.kotaracal.mobile;

import static app.kotaracal.mobile.WebDavTest.*;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpsConfigurator;
import com.sun.net.httpserver.HttpsServer;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicReference;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import org.json.JSONObject;

/** Local TLS end-to-end check. Uses a throwaway certificate valid only for 127.0.0.1. */
public final class WebDavLoopbackTest {
    private static final AtomicReference<Throwable> failure = new AtomicReference<>();

    static void serve(HttpExchange exchange, WebDavClient.Transport dav, URI expected) {
        try {
            Map<String, String> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
            exchange.getRequestHeaders().forEach((name, values) -> headers.put(name, values.get(0)));
            check(headers.get("Host").equals(expected.getRawAuthority()));
            ByteArrayOutputStream payload = new ByteArrayOutputStream();
            try (InputStream in = exchange.getRequestBody()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) != -1) payload.write(buf, 0, n);
            }
            WebDavClient.Reply reply = dav.request(expected, exchange.getRequestURI().getRawPath(),
                exchange.getRequestMethod(), headers, payload.toByteArray());
            if (reply.etag != null) exchange.getResponseHeaders().set("ETag", reply.etag);
            if (reply.status == 307) exchange.getResponseHeaders().set("Location", expected + "redirect/");
            byte[] response = reply.text == null ? new byte[0] : reply.text.getBytes(StandardCharsets.UTF_8);
            // Exercise both chunked and fixed-size framing.
            exchange.sendResponseHeaders(reply.status, reply.status == 207 ? 0 : response.length == 0 ? -1 : response.length);
            if (response.length != 0) exchange.getResponseBody().write(response);
        } catch (Throwable error) {
            failure.compareAndSet(null, error);
        } finally {
            exchange.close();
        }
    }

    public static void main(String[] args) throws Exception {
        char[] pass = "loopback".toCharArray();
        KeyStore key = KeyStore.getInstance("PKCS12");
        try (InputStream in = new FileInputStream(args[0])) { key.load(in, pass); }
        KeyManagerFactory factory = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        factory.init(key, pass);
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(factory.getKeyManagers(), null, null);
        Server dav = new Server();
        HttpsServer server = HttpsServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        String folder = "https://127.0.0.1:" + server.getAddress().getPort() + "/work/";
        dav.expectedFolder = folder;
        server.setHttpsConfigurator(new HttpsConfigurator(context));
        URI calendar = URI.create(folder).resolve("/calendar/");
        CalDavClientTest.CalendarServer todo = new CalDavClientTest.CalendarServer();
        server.createContext("/", exchange -> serve(exchange, dav, URI.create(folder)));
        server.createContext("/calendar/", exchange -> serve(exchange, todo, calendar));
        server.start();
        try {
            CalDavClientTest.roundTrip(new WebDavClient(calendar.toString(), "u", "p", new WebDavHttps(), true));
            JSONObject data = list(task(A,"测试 ✓"),task(B,"Step").put("parentUid",A));
            JSONObject state = WebDavSync.sync(folder, "u", "p", data);
            check(dav.writes.size() == 2 && dav.bodies.get(A).contains("测试 ✓"));
            JSONObject other = WebDavSync.sync(folder,"u","p",list());
            check(row(other,B).getString("parentUid").equals(A));
            row(other,A).getJSONObject("task").put("status",2);
            WebDavSync.sync(folder,"u","p",other);
            JSONObject refreshed = WebDavSync.sync(folder,"u","p",state);
            check(row(refreshed,A).getJSONObject("task").getInt("status") == 2);
            row(refreshed,B).put("deleted",true);
            WebDavSync.sync(folder,"u","p",refreshed);
            check(!dav.bodies.containsKey(B) && dav.bodies.containsKey(A));
            int requests = dav.requests;
            dav.redirect = true;
            reject("DAV_HTTP_307", () -> WebDavSync.sync(folder,"u","p",list()));
            check(dav.requests == requests + 1);
        } finally {
            server.stop(0);
            if (failure.get() != null) throw new AssertionError(failure.get());
        }
        System.out.println("HTTPS loopback passed: PROPFIND, REPORT, GET, PUT, DELETE, ETag, no redirects");
    }
}
