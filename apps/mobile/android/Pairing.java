package eu.docuhive.capture;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManagerFactory;

final class Pairing {
    private static final String ALIAS = "docuhive-pairing";
    private final X509Certificate root;
    final String address;
    final String token;
    final int port;
    final String authority;

    Pairing(JSONObject profile, String token) throws Exception {
        address = profile.getString("address");
        Policy.address(address);
        port = Policy.port(profile.opt("port"));
        authority = Policy.authority(address, port);
        byte[] der = Base64.decode(profile.getString("root"), Base64.DEFAULT);
        root = (X509Certificate) CertificateFactory.getInstance("X.509")
                .generateCertificate(new ByteArrayInputStream(der));
        if (root.getBasicConstraints() < 0 || !Arrays.equals(der, root.getEncoded()))
            throw new IllegalArgumentException();
        root.verify(root.getPublicKey());
        root.checkValidity();
        this.token = token;
    }

    String fingerprint() throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(root.getEncoded());
        StringBuilder text = new StringBuilder();
        for (byte b : digest) text.append(String.format("%02x", b & 255));
        return text.toString();
    }

    SSLSocketFactory sockets() throws Exception {
        root.checkValidity();
        KeyStore anchors = KeyStore.getInstance(KeyStore.getDefaultType());
        anchors.load(null);
        anchors.setCertificateEntry("lan", root);
        TrustManagerFactory trust = TrustManagerFactory.getInstance(
                TrustManagerFactory.getDefaultAlgorithm());
        trust.init(anchors);
        SSLContext tls = SSLContext.getInstance("TLS");
        tls.init(null, trust.getTrustManagers(), null);
        return tls.getSocketFactory();
    }

    private static AtomicFile storage(Context context) {
        return new AtomicFile(new File(context.getNoBackupFilesDir(), "pairing"));
    }

    private static SecretKey key(boolean create) throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (!create || keys.containsAlias(ALIAS)) return (SecretKey) keys.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    static Pairing load(Context context) throws Exception {
        AtomicFile file = storage(context);
        if (!file.getBaseFile().exists()) return null;
        byte[] data = file.readFully();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, data, 0, 12));
        JSONObject json = new JSONObject(new String(
                cipher.doFinal(data, 12, data.length - 12), StandardCharsets.UTF_8));
        return new Pairing(json, json.getString("token"));
    }

    void save(Context context) throws Exception {
        if (!Policy.validToken(token)) throw new IllegalArgumentException();
        JSONObject json = new JSONObject().put("address", address).put("port", port)
                .put("root", Base64.encodeToString(root.getEncoded(), Base64.NO_WRAP))
                .put("token", token);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        byte[] sealed = cipher.doFinal(json.toString().getBytes(StandardCharsets.UTF_8));
        AtomicFile file = storage(context);
        FileOutputStream out = file.startWrite();
        try {
            out.write(cipher.getIV());
            out.write(sealed);
            file.finishWrite(out);
        } catch (Exception e) {
            file.failWrite(out);
            throw e;
        }
    }

    static void forget(Context context) throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        keys.deleteEntry(ALIAS);
        storage(context).delete();
    }
}
