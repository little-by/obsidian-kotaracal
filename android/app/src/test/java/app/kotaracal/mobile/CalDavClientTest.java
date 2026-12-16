package app.kotaracal.mobile;

import static app.kotaracal.mobile.WebDavTest.check;
import static app.kotaracal.mobile.WebDavTest.listing;
import static app.kotaracal.mobile.WebDavTest.reject;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/** Exercise the same request contract as src/dav-client.ts, without a real account. */
public final class CalDavClientTest {
    private static final String BASE = "https://dav.example.test/calendar/";
    private static final String NAME = "%E6%97%A5%20plan@example.org";
    private static final String CONTENT = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VTODO\r\n"
        + "UID:different-from-file\r\nSUMMARY:测试\r\nEND:VTODO\r\nEND:VCALENDAR\r\n";

    private static String resource(String href, String tag) {
        return "<D:response><D:href>" + href + "</D:href><D:propstat><D:prop><D:getetag>"
            + tag + "</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>";
    }

    /** Also used by the HTTPS loopback test. */
    static final class CalendarServer implements WebDavClient.Transport {
        String text, tag, custom;
        int requests, version;

        public WebDavClient.Reply request(URI base, String path, String method,
                                          Map<String, String> headers, byte[] payload) {
            requests++;
            check("/calendar/".equals(base.getRawPath()) && "Basic dTpw".equals(headers.get("Authorization")));
            if ("REPORT".equals(method)) {
                check("/calendar/".equals(path) && "1".equals(headers.get("Depth")));
                check("application/xml; charset=utf-8".equals(headers.get("Content-Type")));
                String query = new String(payload, StandardCharsets.UTF_8);
                check(query.contains("calendar-query") && query.contains("urn:ietf:params:xml:ns:caldav"));
                check(query.contains("getetag") && query.contains("name=\"VCALENDAR\"")
                    && query.contains("name=\"VTODO\"") && !query.contains("VEVENT") && !query.contains("calendar-data"));
                String xml = listing(tag == null ? "" : resource("/calendar/" + NAME, tag));
                return new WebDavClient.Reply(207, null, custom == null ? xml : custom);
            }
            check(path.equals("/calendar/" + NAME));
            if ("GET".equals(method)) return new WebDavClient.Reply(tag == null ? 404 : 200, tag, text);
            String expected = headers.get("If-Match"), absent = headers.get("If-None-Match");
            if (tag == null ? expected != null || !"*".equals(absent) : absent != null || !tag.equals(expected)) {
                return new WebDavClient.Reply(412, null, "");
            }
            if ("PUT".equals(method)) {
                check("text/calendar; charset=utf-8".equals(headers.get("Content-Type")));
                text = new String(payload, StandardCharsets.UTF_8);
                tag = "\"rev-" + (++version) + "\"";
            } else {
                check("DELETE".equals(method) && tag != null);
                text = tag = null;
            }
            return new WebDavClient.Reply(204, null, "");
        }
    }

    static void roundTrip(WebDavClient client) throws Exception {
        check(client.calendar && client.list().isEmpty());
        client.put(NAME, CONTENT, null);
        Map<String, String> files = client.list();
        check(files.size() == 1 && files.containsKey(NAME));
        WebDavClient.Reply first = client.get(NAME);
        check(CONTENT.equals(first.text) && first.etag.equals(files.get(NAME)));
        reject("DAV_CHANGED", () -> client.put(NAME, CONTENT, null));
        String edit = CONTENT.replace("测试", "第二次");
        client.put(NAME, edit, first.etag);
        reject("DAV_CHANGED", () -> client.put(NAME, CONTENT, first.etag));
        reject("DAV_CHANGED", () -> client.remove(NAME, first.etag));
        WebDavClient.Reply second = client.get(NAME);
        check(edit.equals(second.text) && !first.etag.equals(second.etag));
        client.remove(NAME, second.etag);
        check(client.get(NAME) == null && client.list().isEmpty());
    }

    public static void main(String[] args) throws Exception {
        CalendarServer server = new CalendarServer();
        WebDavClient client = new WebDavClient(BASE, "u", "p", server, true);
        WebDavClient json = new WebDavClient(BASE, "u", "p", server);
        check(!json.calendar && !client.account.equals(json.account));
        check(json.account.equals(WebDavClient.digest("dav.example.test:443/calendar/\nu")));
        check(client.account.equals(new WebDavClient("https://DAV.example.test:443/calendar", "u", "q", null, true).account));
        roundTrip(client);

        String good = resource("one.ics", "&quot;tag&quot;");
        server.custom = listing(resource("/cal%65ndar/日%20plan@example.org", "\"one\"") + good
            + resource(BASE + "third", "\"three\""));
        Map<String,String> items = client.list();
        check(items.size() == 3 && items.containsKey(NAME) && items.containsKey("one.ics") && items.containsKey("third"));
        server.custom = "<multistatus xmlns=\"DAV:\"/>";
        check(client.list().isEmpty());
        for (String xml : new String[]{"<html/>", "<multistatus/>", "<!DOCTYPE html>" + listing(good),
                listing(good + good), listing(good + resource("%6Fne.ics", "\"alias\"")),
                listing(good + "<D:response><D:status>HTTP/1.1 507 Incomplete</D:status></D:response>"),
                listing(good + "<D:error/>"), listing(good + "<D:next/>"), listing(good + "<response/>"),
                listing(good.replace("200 OK", "403 Forbidden")), listing(resource("/another/file", "\"tag\"")),
                listing(resource("nested/file.ics", "\"tag\"")), listing(resource("folder/", "\"tag\""))}) {
            server.custom = xml;
            reject("DAV_LIST", client::list);
        }
        for (String bad : new String[]{"https://other.example.test/calendar/item", "//other.example.test/item",
                BASE + "file?query", "/calendar/%2e%2e/item", "child#tag", "file%2Fname", "file%5Cname",
                "file%252Fname", "file%00", "file%0A", "..", "%2e", "https://dav.example.test:8443/calendar/item"}) {
            server.custom = listing(resource(bad, "\"tag\""));
            reject("DAV_ADDRESS", client::list);
            int requests = server.requests;
            reject("DAV_ADDRESS", () -> client.get(bad));
            reject("DAV_ADDRESS", () -> client.put(bad, CONTENT, null));
            reject("DAV_ADDRESS", () -> client.remove(bad, "\"tag\""));
            check(server.requests == requests);
        }
        for (String tag : new String[]{"*", "bare", "W/\"weak\"", "\"one\", \"two\""}) {
            server.custom = listing(resource(NAME, tag));
            reject("DAV_ETAG", client::list);
            server.tag = tag;
            reject("DAV_ETAG", () -> client.get(NAME));
            int requests = server.requests;
            reject("DAV_ETAG", () -> client.put(NAME, CONTENT, tag));
            reject("DAV_ETAG", () -> client.remove(NAME, tag));
            check(server.requests == requests);
        }
        int requests = server.requests;
        reject("DAV_TASK", () -> client.get(null));
        reject("DAV_TASK", () -> client.remove("", "\"tag\""));
        reject("DAV_ADDRESS", () -> client.put("sub/item.ics", CONTENT, null));
        check(server.requests == requests);
        System.out.println("CalDAV transport checks passed");
    }
}
