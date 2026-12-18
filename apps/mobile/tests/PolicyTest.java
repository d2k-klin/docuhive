package eu.docuhive.capture;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

public final class PolicyTest {
    public static void main(String[] args) throws Exception {
        for (String line : Files.readAllLines(Path.of("tests/addresses.txt"))) {
            boolean valid = line.startsWith("+");
            try {
                Policy.address(line.substring(1));
                assert valid : line;
            } catch (UnknownHostException e) { assert !valid : line; }
        }
        assert Policy.port(null) == 443 && Policy.port(443) == 443 && Policy.port(8443) == 8443;
        String ip = "192.168.1.20";
        assert Policy.authority(ip, Policy.port(null)).equals(ip);
        assert Policy.authority(ip, Policy.port(443)).equals(ip);
        assert Policy.authority(ip, Policy.port(8443)).equals(ip + ":8443");
        for (Object invalid : new Object[] {80, 8080, 0, "8443", 8443.5, false}) {
            try { Policy.port(invalid); throw new AssertionError(); }
            catch (IllegalArgumentException expected) {}
        }
        byte[] local = Policy.address("192.168.1.12").getAddress();
        assert Policy.onLink(local, 24, Policy.address("192.168.1.18").getAddress());
        assert !Policy.onLink(local, 24, Policy.address("192.168.2.18").getAddress());
        assert !Policy.onLink(local, 24, Policy.address("192.168.1.255").getAddress());
        assert !Policy.onLink(local, 24, local);
        assert !Policy.validToken("a\r\nInjected: true");
        assert !Policy.validToken("dh_" + "a".repeat(8) + "_" + "z".repeat(43) + "\n");
        assert Policy.validToken("dh_" + "a".repeat(8) + "_" + "z".repeat(43));
        assert Policy.read(new ByteArrayInputStream(new byte[8]), 8).length == 8;
        try {
            Policy.read(new ByteArrayInputStream(new byte[9]), 8);
            throw new AssertionError();
        } catch (IOException expected) {}
        String part = new String(Policy.part("abc", 2, false), StandardCharsets.US_ASCII);
        assert part.equals("--abc\r\nContent-Disposition: form-data; name=\"files\"; filename=\"page-2.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n");
        assert new String(Policy.part("abc", 1, true), StandardCharsets.US_ASCII).contains("application/pdf");
        int[] blank = new int[128*128];
        assert new Quality(blank).blurred;
        assert new Quality(blank).corners(800,1000)==null;
        int[] page = new int[128*128];
        for (int y=12;y<116;y++) for (int x=22;x<106;x++) page[y*128+x]=255;
        Quality scan = new Quality(page);
        assert !scan.blurred && scan.glare && scan.resembles(new Quality(page.clone()));
        assert !scan.resembles(new Quality(blank));
        float[] corners=scan.corners(1280,1280);
        assert corners!=null && Math.abs(corners[0]-220)<20 && Math.abs(corners[5]-1160)<20;
        System.out.println("Android quality heuristics and edge checks passed");
        System.out.println("Android policy, token, multipart and input bounds passed");
    }
}
