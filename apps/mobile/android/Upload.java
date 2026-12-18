package eu.docuhive.capture;

import android.content.Context;
import android.net.*;
import org.json.JSONObject;
import java.security.MessageDigest;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.function.IntConsumer;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;

final class Upload {
    private static boolean directWifi(ConnectivityManager manager, Network network, byte[] target) {
        NetworkCapabilities caps = manager.getNetworkCapabilities(network);
        LinkProperties links = manager.getLinkProperties(network);
        if (caps == null || links == null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                || caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
                || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
                || links.getHttpProxy() != null) return false;
        for (LinkAddress local : links.getLinkAddresses()) {
            if (Policy.onLink(local.getAddress().getAddress(), local.getPrefixLength(), target))
                return true;
        }
        return false;
    }

    static String binding(Pairing server) throws Exception {
        byte[] key = (server.authority+"|"+server.fingerprint()+"|"+server.token)
                .getBytes(StandardCharsets.UTF_8);
        return Draft.hex(MessageDigest.getInstance("SHA-256").digest(key));
    }

    static String send(Context context, Pairing server, Draft draft, boolean clear, IntConsumer progress) {
        List<File> files = List.copyOf(draft.files);
        HttpsURLConnection connection = null;
        try {
            if (!binding(server).equals(draft.info.optString("binding")))
                return "This draft belongs to another connection. Reconnect or explicitly requeue.";
            JSONObject receipt = draft.info.optJSONObject("receipt");
            if (clear && receipt == null) throw new IOException();
            byte[] target = Policy.address(server.address).getAddress();
            ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
            Network wifi = manager.getActiveNetwork();
            if (wifi == null || !directWifi(manager, wifi, target))
                return "Join the server’s Wi-Fi directly. Check the address, VPN and proxy settings.";
            if (!Policy.validToken(server.token) || files.isEmpty() || files.size() > Policy.PAGES)
                throw new IOException();
            boolean pdf = files.get(0).getName().endsWith(".pdf");
            if (pdf && files.size() != 1) throw new IOException();
            URL url = new URL("https://" + server.authority
                    + "/api/upload/mobile" + (receipt == null ? "" : "/status"));
            // Bind the connection to this Network, even if the default changes mid-upload.
            connection = (HttpsURLConnection) wifi.openConnection(url, java.net.Proxy.NO_PROXY);
            connection.setSSLSocketFactory(server.sockets()); // Keep platform IP SAN verification.
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(60000);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            String boundary = UUID.randomUUID().toString();
            connection.setRequestProperty("Content-Type", receipt == null ?
                    "multipart/form-data; boundary=" + boundary : "application/json");
            connection.setRequestProperty("Authorization", "Bearer " + server.token);
            if (receipt != null) {
                byte[] json = receipt.toString().getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(json.length);
                try (OutputStream out = connection.getOutputStream()) { out.write(json); }
            } else {
                byte[] end = ("--" + boundary + "--\r\n").getBytes(StandardCharsets.US_ASCII);
                String text = "--"+boundary+"\r\nContent-Disposition: form-data; name=\"metadata\"\r\n\r\n"
                        + draft.info.optString("metadata", "{}") + "\r\n";
                byte[] fields = text.getBytes(StandardCharsets.UTF_8);
                long total = 0, length = end.length + fields.length;
                for (int i = 0; i < files.size(); i++) {
                    long bytes = files.get(i).length();
                    if (bytes <= 0 || (total += bytes) > Policy.LIMIT) throw new IOException();
                    length += Policy.part(boundary, i + 1, pdf).length + bytes + 2;
                }
                connection.setFixedLengthStreamingMode((int)length);
                try (OutputStream out = new BufferedOutputStream(connection.getOutputStream())) {
                    out.write(fields);
                    byte[] buffer = new byte[65536];
                    long sent = 0;
                    int percent = -1;
                    for (int i = 0; i < files.size(); i++) {
                        out.write(Policy.part(boundary, i + 1, pdf));
                        try (InputStream input = new FileInputStream(files.get(i))) {
                            int n;
                            while ((n = input.read(buffer)) != -1) {
                                out.write(buffer, 0, n);
                                sent += n;
                                int next = (int)(sent * 100 / total);
                                if (next != percent) progress.accept(percent = next);
                            }
                        }
                        out.write('\r');
                        out.write('\n');
                    }
                    out.write(end);
                }
            }
            switch (connection.getResponseCode()) {
                case 401: case 403: return "Check your upload token and pair again.";
                case 413: return "The server’s limit is smaller. Send fewer pages.";
                case 404: return "Check the server version or resend to obtain a new receipt.";
                case 422: return "Check the title, enabled category ID and tags before retrying.";
                case 415: return "Check the document. Choose images or one PDF.";
                case 202: break;
                default: throw new IOException();
            }
            JSONObject result = new JSONObject(new String(Policy.read(
                    connection.getInputStream(), 16384), StandardCharsets.UTF_8));
            if (!result.getString("document_id").matches("[0-9A-HJKMNP-TV-Z]{26}"))
                throw new IOException();
            String status = result.getString("status");
            String state = result.getString("state");
            if (!List.of("staged","duplicate").contains(status)
                    || !List.of("staged","processing","stored","trash","quarantined","unverified","linked").contains(state)
                    || !result.getString("proof").matches("[a-f0-9]{64}")
                    || !draft.digest().equals(result.getString("sha256"))) throw new IOException();
            JSONObject check = new JSONObject();
            for (String key : List.of("document_id","proof","status")) {
                if (receipt != null && !receipt.getString(key).equals(result.getString(key)))
                    throw new IOException();
                check.put(key,result.getString(key));
            }
            JSONObject next = new JSONObject(draft.info.toString()).put("receipt",check)
                    .put("state",state).put("sha256",result.getString("sha256"))
                    .put("duplicate",status.equals("duplicate")).put("updated",System.currentTimeMillis());
            draft.update(next);
            if (clear && "stored".equals(state)) draft.clearVerified();
            return "";
        } catch (SSLException | java.security.cert.CertificateException e) {
            return "Couldn’t verify the server. Check its address and certificate.";
        } catch (Exception e) {
            return "Upload unconfirmed. Check Wi-Fi and the server, then retry. Your draft is here.";
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
