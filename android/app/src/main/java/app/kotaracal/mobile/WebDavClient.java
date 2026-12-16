package app.kotaracal.mobile;

import java.io.IOException;
import java.io.StringReader;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;

/** Only direct members named kotaracal-<uuid>.json belong to this protocol. */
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
    private final URI base;
    private final String authorization;
    private final Transport transport;

    WebDavClient(String url, String user, String password, Transport transport) throws Exception {
        base = address(url, null);
        if (user == null || user.trim().isEmpty() || user.contains(":") || password == null ||
                password.isEmpty() || user.length() + password.length() > 4096 ||
                CONTROL.matcher(user + password).find()) throw new IOException("DAV_ADDRESS");
        int port = base.getPort() == -1 ? 443 : base.getPort();
        account = digest(base.getHost().toLowerCase(java.util.Locale.ROOT) + ":" + port + base.getPath() + "\n" + user);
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

    private Reply send(String method, String uid, String content, String tag, int... accepted) throws Exception {
        Map<String, String> headers = new HashMap<>();
        headers.put("Authorization", authorization);
        String path = base.getRawPath();
        if (uid != null) {
            if (!UID.matcher(uid).matches()) throw new IOException("DAV_TASK");
            path += "kotaracal-" + uid + ".json";
        }
        byte[] bytes = content == null ? null : content.getBytes(StandardCharsets.UTF_8);
        if (bytes != null && bytes.length > TASK_LIMIT) throw new IOException("DAV_SIZE");
        if ("PROPFIND".equals(method)) {
            headers.put("Depth", "1");
            headers.put("Content-Type", "application/xml; charset=utf-8");
        } else if ("PUT".equals(method)) {
            headers.put("Content-Type", "application/json; charset=utf-8");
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

    Reply get(String uid) throws Exception {
        Reply result = send("GET", uid, null, null, 200, 404);
        if (result.status == 404) return null;
        strong(result.etag);
        return result;
    }

    void put(String uid, String text, String etag) throws Exception {
        send("PUT", uid, text, etag, 200, 201, 204);
    }

    void remove(String uid, String etag) throws Exception {
        send("DELETE", uid, null, strong(etag), 200, 204);
    }

    private static String strong(String tag) throws IOException {
        if (tag == null || tag.length() > 1024 || !tag.matches("\"[\\x21\\x23-\\x7e\\x80-\\xff]*\"")) {
            throw new IOException("DAV_ETAG");
        }
        return tag;
    }

    Map<String, String> list() throws Exception {
        String xml = send("PROPFIND", null, PROPS, null, 207).text;
        check(xml.length() <= XML_LIMIT && !DECLARATION.matcher(xml).find());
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
        check(root.getElementsByTagNameNS("DAV:", "error").getLength() == 0);
        check(root.getElementsByTagNameNS("DAV:", "number-of-matches-within-limits").getLength() == 0);
        Map<String, String> files = new LinkedHashMap<>();
        int count = 0;
        for (Element row : children(root, null)) {
            if (is(row, "responsedescription") || is(row, "sync-token")) continue;
            check(is(row, "response") && ++count <= 10000 && children(row, "status").isEmpty());
            URI href = address(field(row, "href"), base);
            String path = href.getPath(), prefix = base.getPath();
            check(path.startsWith(prefix) || (path + "/").equals(prefix));
            String file = path.length() <= prefix.length() ? "" : path.substring(prefix.length());
            check(!file.contains("/") || file.matches("[^/]+/"));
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
            if (collection || !FILE.matcher(file).matches()) continue;
            // Some servers omit quotes only in PROPFIND, not in GET.
            if (etag != null && etag.matches("[A-Za-z0-9_.:-]+")) etag = "\"" + etag + "\"";
            String uid = file.substring("kotaracal-".length(), file.length() - ".json".length());
            check(files.put(uid, strong(etag)) == null);
        }
        check(count > 0 && count == root.getElementsByTagNameNS("*", "response").getLength());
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
