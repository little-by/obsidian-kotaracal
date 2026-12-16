package app.kotaracal.mobile;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Android's HttpURLConnection does not portably support PROPFIND or REPORT. Use the
 * system TLS implementation with HTTPS endpoint verification, and speak a
 * small subset of HTTP/1.1. One connection per exchange. Never follow a
 * redirect, consult a cookie jar, or replay a failed write.
 */
final class WebDavHttps implements WebDavClient.Transport {
    private static final int HEADER_LIMIT = 64 * 1024;

    public WebDavClient.Reply request(URI base, String path, String method,
                                      Map<String, String> headers, byte[] data) throws IOException {
        String host = base.getHost();
        if (host.startsWith("[")) host = host.substring(1, host.length() - 1);
        int port = base.getPort() == -1 ? 443 : base.getPort();
        SSLSocketFactory factory = (SSLSocketFactory) SSLSocketFactory.getDefault();
        try (Socket raw = new Socket()) {
            raw.connect(new InetSocketAddress(host, port), 15000);
            raw.setSoTimeout(30000);
            try (SSLSocket tls = (SSLSocket) factory.createSocket(raw, host, port, true)) {
                tls.setSoTimeout(30000);
                SSLParameters params = tls.getSSLParameters();
                params.setEndpointIdentificationAlgorithm("HTTPS");
                tls.setSSLParameters(params);
                tls.startHandshake();
                StringBuilder request = new StringBuilder(method).append(' ').append(path)
                    .append(" HTTP/1.1\r\nHost: ").append(base.getRawAuthority())
                    .append("\r\nConnection: close\r\nAccept-Encoding: identity\r\nCache-Control: no-cache\r\n");
                if (data != null) request.append("Content-Length: ").append(data.length).append("\r\n");
                for (Map.Entry<String, String> field : headers.entrySet()) {
                    request.append(field.getKey()).append(": ").append(field.getValue()).append("\r\n");
                }
                OutputStream out = tls.getOutputStream();
                out.write(request.append("\r\n").toString().getBytes(StandardCharsets.ISO_8859_1));
                if (data != null) out.write(data);
                out.flush();
                return read(new BufferedInputStream(tls.getInputStream()),
                    ("PROPFIND".equals(method) || "REPORT".equals(method)) ? WebDavClient.XML_LIMIT : WebDavClient.TASK_LIMIT);
            }
        }
    }

    static WebDavClient.Reply read(InputStream in, int max) throws IOException {
        int[] budget = {HEADER_LIMIT};
        String status = line(in, budget);
        require(status.matches("HTTP/1\\.[01] [1-5][0-9]{2}( .*)?"));
        int code = Integer.parseInt(status.substring(9, 12));
        if (code < 200 || code >= 300 || code == 204) {
            return new WebDavClient.Reply(code, null, "");
        }
        Map<String, String> headers = new HashMap<>();
        String field;
        while (!(field = line(in, budget)).isEmpty()) {
            int split = field.indexOf(':');
            require(split > 0);
            String name = field.substring(0, split).toLowerCase(Locale.ROOT);
            require(name.matches("[a-z0-9!#$%&'*+.^_~|`-]+"));
            if (name.equals("content-length") || name.equals("transfer-encoding") ||
                    name.equals("etag") || name.equals("content-encoding")) {
                require(headers.put(name, field.substring(split + 1).trim()) == null);
            }
        }
        String encoding = headers.get("content-encoding");
        String length = headers.get("content-length");
        String transfer = headers.get("transfer-encoding");
        require(encoding == null || "identity".equalsIgnoreCase(encoding));
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        if (transfer != null) {
            require(length == null && transfer.equalsIgnoreCase("chunked"));
            while (true) {
                String chunk = line(in, budget).split(";", 2)[0];
                require(chunk.matches("[0-9A-Fa-f]{1,8}"));
                long size = Long.parseLong(chunk, 16);
                require(size <= max - data.size());
                if (size == 0) {
                    require(line(in, budget).isEmpty()); // trailers intentionally unsupported
                    break;
                }
                copy(in, data, buffer, (int) size);
                require(line(in, budget).isEmpty());
            }
        } else if (length != null) {
            require(length.matches("[0-9]{1,12}") && Long.parseLong(length) <= max);
            copy(in, data, buffer, Integer.parseInt(length));
        } else {
            int n;
            while ((n = in.read(buffer)) != -1) {
                require(n <= max - data.size());
                data.write(buffer, 0, n);
            }
        }
        String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(data.toByteArray())).toString();
        return new WebDavClient.Reply(code, headers.get("etag"), text);
    }

    private static String line(InputStream in, int[] budget) throws IOException {
        StringBuilder result = new StringBuilder();
        while (--budget[0] > 0) {
            int b = in.read();
            if (b == '\r') {
                require(in.read() == '\n');
                return result.toString();
            }
            require(b == '\t' || (b >= 32 && b != 127));
            result.append((char) b);
        }
        throw new IOException("DAV_SIZE");
    }

    private static void copy(InputStream in, ByteArrayOutputStream out, byte[] buf, int count) throws IOException {
        while (count > 0) {
            int n = in.read(buf, 0, Math.min(count, buf.length));
            require(n > 0);
            out.write(buf, 0, n);
            count -= n;
        }
    }

    private static void require(boolean condition) throws IOException {
        if (!condition) throw new IOException("DAV_NETWORK");
    }
}
