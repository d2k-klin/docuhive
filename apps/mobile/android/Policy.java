package eu.docuhive.capture;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;

final class Policy {
    static final int LIMIT = 50 * 1024 * 1024;
    static final int PAGES = 20;

    // Parse as four decimal octets. Never hand a name, URI or ambiguous literal to DNS.
    static InetAddress address(String value) throws UnknownHostException {
        String[] parts = value.split("\\.", -1);
        if (parts.length != 4) throw new UnknownHostException();
        byte[] bytes = new byte[4];
        for (int i = 0; i < 4; i++) {
            if (!parts[i].matches("0|[1-9][0-9]{0,2}")) throw new UnknownHostException();
            int octet = Integer.parseInt(parts[i]);
            if (octet > 255) throw new UnknownHostException();
            bytes[i] = (byte)octet;
        }
        InetAddress ip = InetAddress.getByAddress(bytes);
        if (!ip.isSiteLocalAddress()) throw new UnknownHostException();
        return ip;
    }

    static boolean onLink(byte[] local, int prefix, byte[] target) {
        if (local.length != 4 || target.length != 4 || prefix < 1 || prefix > 30) return false;
        int a = java.nio.ByteBuffer.wrap(local).getInt();
        int b = java.nio.ByteBuffer.wrap(target).getInt();
        int mask = -1 << (32 - prefix);
        return a != b && (a & mask) == (b & mask) && (b & ~mask) != 0 && (b & ~mask) != ~mask;
    }

    static int port(Object value) {
        if (value == null) return 443;
        if (value instanceof Integer n && (n == 443 || n == 8443)) return n;
        throw new IllegalArgumentException("Invalid HTTPS port");
    }

    static String authority(String address, int port) {
        return switch (port) {
            case 443 -> address;
            case 8443 -> address + ":8443";
            default -> throw new IllegalArgumentException("Invalid HTTPS port");
        };
    }

    static boolean validToken(String token) {
        return token.matches("dh_[0-9a-f]{8}_[A-Za-z0-9_-]{43}");
    }

    static byte[] read(InputStream input, int limit) throws IOException {
        try (InputStream stream = input) {
            ByteArrayOutputStream result = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            int n;
            while ((n = stream.read(buffer)) != -1) {
                if (n > limit - result.size()) throw new IOException("Size limit");
                result.write(buffer, 0, n);
            }
            return result.toByteArray();
        }
    }

    static byte[] part(String boundary, int index, boolean pdf) {
        return (("--" + boundary + "\r\nContent-Disposition: form-data; name=\"files\"; filename=\""
                + (pdf ? "document.pdf" : "page-" + index + ".jpg") + "\"\r\nContent-Type: "
                + (pdf ? "application/pdf" : "image/jpeg") + "\r\n\r\n")
                .getBytes(StandardCharsets.US_ASCII));
    }
}
