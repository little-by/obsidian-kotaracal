package app.kotaracal.mobile;

import java.io.IOException;
import java.io.StringReader;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;

/** One HTTPS collection. WebDAV uses KotaraCal JSON UIDs, CalDAV uses resource names. */
final class WebDavClient {
    static final int XML_LIMIT = 4 * 1024 * 1024;
    static final int TASK_LIMIT = 4 * 1024 * 1024;
    static final Pattern UID = Pattern.compile("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}");
    private static final Pattern FILE = Pattern.compile("kotaracal-" + UID + "\\.json");
    private static final Pattern ESCAPE = Pattern.compile("%[a-fA-F0-9]{2}");
    private static final Pattern CONTROL = Pattern.compile("[\\x00-\\x1f\\x7f]");
    private static final Pattern DECLARATION = Pattern.compile("<!(DOCTYPE|ENTITY)", Pattern.CASE_INSENSITIVE);
    private static final String PROPS = "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
        + "<d:propfind xmlns:d=\"DAV:\"><d:prop><d:resourcetype/><d:getetag/></d:prop></d:propfind>";
    private static final String TODOS = "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
        + "<c:calendar-query xmlns:d=\"DAV:\" xmlns:c=\"urn:ietf:params:xml:ns:caldav\">"
        + "<d:prop><d:getetag/></d:prop><c:filter><c:comp-filter name=\"VCALENDAR\">"
        + "<c:comp-filter name=\"VTODO\"/></c:comp-filter></c:filter></c:calendar-query>";

    interface Transport {
        Reply request(URI base, String path, String method, Map<String, String> headers, byte[] body)
            throws IOException;
    }

    static final class Reply {
        final int status;
        final String etag, text;

        Reply(int status, String etag, String text) {
            this.status = status;
            this.etag = etag;
            this.text = text;
        }
    }

    final String account;
    final boolean calendar;
    private final URI base;
    private final String authorization;
    private final Transport transport;

    WebDavClient(String url, String user, String password, Transport transport) throws Exception {
        this(url, user, password, transport, false);
    }

    WebDavClient(String url, String user, String password, Transport transport, boolean calendar) throws Exception {
        this.calendar = calendar;
        base = address(url, null);
        if (user == null || user.trim().isEmpty() || user.contains(":") || password == null ||
                password.isEmpty() || user.length() + password.length() > 4096 ||
                CONTROL.matcher(user + password).find()) throw new IOException("DAV_ADDRESS");
        int port = base.getPort() == -1 ? 443 : base.getPort();
        // Preserve existing WebDAV bindings. A list must not change formats at the same URL.
        account = digest((calendar ? "caldav\n" : "") + base.getHost().toLowerCase(java.util.Locale.ROOT)
            + ":" + port + base.getPath() + "\n" + user);
        authorization = "Basic " + Base64.getEncoder().encodeToString((user + ":" + password).getBytes(StandardCharsets.UTF_8));
        this.transport = transport;
    }

    static String digest(String value) throws Exception {
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        return Base64.getEncoder().encodeToString(bytes);
    }

    private static URI address(String input, URI base) throws IOException {
        try {
            if (input == null || input.isEmpty() || input.length() > 8192 || input.startsWith("//")
                    || CONTROL.matcher(input).find()) throw new IllegalArgumentException();
            URI uri = new URI(input);
            String path = uri.getRawPath();
            if (uri.getRawQuery() != null || uri.getRawFragment() != null || uri.getRawUserInfo() != null ||
                    path == null || path.contains("//")) throw new IllegalArgumentException();
            for (String part : path.split("/")) {
                String decoded = new URI("/" + part).getPath().substring(1);
                if (decoded.equals(".") || decoded.equals("..") || decoded.contains("/") || decoded.contains("\\") ||
                        decoded.contains("\ufffd") || CONTROL.matcher(decoded).find() || ESCAPE.matcher(decoded).find()) {
                    throw new IllegalArgumentException();
                }
            }
            if (base != null) uri = base.resolve(uri);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getPort() > 65535 ||
                    uri.getPort() == 0 || uri.getRawAuthority().contains("%") || uri.getRawAuthority().contains("@")) {
                throw new IllegalArgumentException();
            }
            if (base != null) {
                if (!base.getHost().equalsIgnoreCase(uri.getHost()) ||
                        (base.getPort() == -1 ? 443 : base.getPort()) != (uri.getPort() == -1 ? 443 : uri.getPort())) {
                    throw new IllegalArgumentException();
                }
                return uri;
            }
            return new URI(uri.toASCIIString() + (path.endsWith("/") ? "" : "/"));
        } catch (Exception invalid) {
            // URI errors may contain complete URLs or embedded credentials.
            throw new IOException("DAV_ADDRESS");
        }
    }

    // Validate stored keys as strictly as hrefs returned in a REPORT. Even on
    // a write, the server never gets to change the configured path prefix.
    private String member(String key) throws IOException {
        if (key == null || key.isEmpty()) throw new IOException("DAV_TASK");
        if (!calendar) {
            if (!UID.matcher(key).matches()) throw new IOException("DAV_TASK");
            return "kotaracal-" + key + ".json";
        }
        if (key.contains("/")) throw new IOException("DAV_ADDRESS");
        return asciiName(address("/" + key, base));
    }

    private static String asciiName(URI href) {
        String url = href.toASCIIString();
        return url.substring(url.lastIndexOf('/') + 1);
    }

    private Reply send(String method, String key, String content, String tag, int... accepted) throws Exception {
        Map<String, String> headers = new HashMap<>();
        headers.put("Authorization", authorization);
        boolean listing = "PROPFIND".equals(method) || "REPORT".equals(method);
        String path = base.getRawPath() + (listing ? "" : member(key));
        byte[] bytes = content == null ? null : content.getBytes(StandardCharsets.UTF_8);
        if (bytes != null && bytes.length > TASK_LIMIT) throw new IOException("DAV_SIZE");
        if (listing) {
            headers.put("Depth", "1");
            headers.put("Content-Type", "application/xml; charset=utf-8");
        } else if ("PUT".equals(method)) {
            headers.put("Content-Type", (calendar ? "text/calendar" : "application/json") + "; charset=utf-8");
            if (tag == null) headers.put("If-None-Match", "*");
        }
        if (tag != null) headers.put("If-Match", strong(tag));
        Reply reply;
        try {
            reply = transport.request(base, path, method, headers, bytes);
        } catch (Exception ignored) {
            throw new IOException("DAV_NETWORK");
        }
        for (int status : accepted) if (reply.status == status) return reply;
        if (reply.status == 409 || reply.status == 412) throw new IOException("DAV_CHANGED");
        throw new IOException("DAV_HTTP_" + reply.status);
    }

    Reply get(String key) throws Exception {
        Reply result = send("GET", key, null, null, 200, 404);
        if (result.status == 404) return null;
        strong(result.etag);
        if (result.text == null || result.text.getBytes(StandardCharsets.UTF_8).length > TASK_LIMIT) {
            throw new IOException("DAV_SIZE");
        }
        return result;
    }

    void put(String key, String text, String etag) throws Exception {
        send("PUT", key, text, etag, 200, 201, 204);
    }

    void remove(String key, String etag) throws Exception {
        send("DELETE", key, null, strong(etag), 200, 204);
    }

    private static String strong(String tag) throws IOException {
        if (tag == null || tag.length() > 1024 || !tag.matches("\"[\\x21\\x23-\\x7e\\x80-\\xff]*\"")) {
            throw new IOException("DAV_ETAG");
        }
        return tag;
    }

    /** Maps JSON UIDs or percent-encoded calendar member names to strong ETags. */
    Map<String, String> list() throws Exception {
        String xml = send(calendar ? "REPORT" : "PROPFIND", null, calendar ? TODOS : PROPS, null, 207).text;
        check(xml != null && xml.length() <= XML_LIMIT && xml.getBytes(StandardCharsets.UTF_8).length <= XML_LIMIT
            && !DECLARATION.matcher(xml).find());
        Element root;
        try {
            DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
            factory.setNamespaceAware(true);
            factory.setExpandEntityReferences(false);
            DocumentBuilder parser = factory.newDocumentBuilder();
            parser.setEntityResolver((publicId, systemId) -> { throw new SAXException(); });
            root = parser.parse(new InputSource(new StringReader(xml))).getDocumentElement();
        } catch (Exception ignored) {
            throw new IOException("DAV_LIST");
        }
        check(is(root, "multistatus"));
        check(root.getElementsByTagNameNS("*", "parsererror").getLength() == 0);
        check(root.getElementsByTagNameNS("DAV:", "error").getLength() == 0);
        check(root.getElementsByTagNameNS("DAV:", "number-of-matches-within-limits").getLength() == 0);
        Map<String, String> files = new LinkedHashMap<>();
        Set<String> seen = new HashSet<>();
        List<Element> responses = children(root, null);
        check(responses.size() <= 10002);
        int count = 0;
        for (Element row : responses) {
            if (is(row, "responsedescription") || is(row, "sync-token")) continue;
            check(is(row, "response") && ++count <= 10000 && children(row, "status").isEmpty());
            URI href = address(field(row, "href"), base);
            String path = href.getPath(), prefix = base.getPath();
            check(path.startsWith(prefix) || (path + "/").equals(prefix));
            String file = path.length() <= prefix.length() ? "" : path.substring(prefix.length());
            check(!file.contains("/") || !calendar && file.matches("[^/]+/"));
            boolean collection = false;
            String etag = null;
            List<Element> parts = children(row, "propstat");
            check(!parts.isEmpty());
            for (Element part : parts) {
                String status = field(part, "status");
                if (status.matches("HTTP/[\\d.]+ 404( .*)?")) continue;
                check(status.matches("HTTP/[\\d.]+ 200( .*)?"));
                List<Element> properties = children(part, "prop");
                check(properties.size() == 1);
                Element props = properties.get(0);
                for (Element type : children(props, "resourcetype")) {
                    if (!children(type, "collection").isEmpty()) collection = true;
                }
                if (!children(props, "getetag").isEmpty()) {
                    check(etag == null);
                    etag = field(props, "getetag");
                }
            }
            if (collection || file.isEmpty() || !calendar && !FILE.matcher(file).matches()) continue;
            // Compare decoded names to reject aliases. Keep encoded names for the wire.
            check(seen.add(file));
            String key = calendar ? asciiName(href) : file.substring("kotaracal-".length(), file.length() - ".json".length());
            // WsgiDAV can omit quotes in PROPFIND, never relax validators for REPORT or GET.
            if (!calendar && etag != null && etag.matches("[A-Za-z0-9_.:-]+")) etag = "\"" + etag + "\"";
            check(files.put(key, strong(etag)) == null);
        }
        check((calendar || count > 0) && count == root.getElementsByTagNameNS("*", "response").getLength());
        return files;
    }

    private static void check(boolean ok) throws IOException {
        if (!ok) throw new IOException("DAV_LIST");
    }

    private static boolean is(Element item, String name) {
        return "DAV:".equals(item.getNamespaceURI()) && name.equals(item.getLocalName());
    }

    private static List<Element> children(Element parent, String name) {
        List<Element> result = new ArrayList<>();
        for (Node node = parent.getFirstChild(); node != null; node = node.getNextSibling()) {
            if (node instanceof Element && (name == null || is((Element) node, name))) result.add((Element) node);
        }
        return result;
    }

    private static String field(Element parent, String name) throws IOException {
        List<Element> items = children(parent, name);
        check(items.size() == 1 && children(items.get(0), null).isEmpty());
        return items.get(0).getTextContent().trim();
    }
}
