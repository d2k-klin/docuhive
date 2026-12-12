package eu.docuhive.capture;

import android.content.Context;
import android.graphics.*;
import android.util.AtomicFile;
import org.json.*;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.io.*;
import java.util.*;

final class Draft {
    final List<File> files = new ArrayList<>();
    private final File folder;
    private final AtomicFile order;

    final String name;
    JSONObject info = new JSONObject();

    static List<Draft> all(Context context) throws IOException {
        var items = new ArrayList<Draft>();
        File[] orders = context.getNoBackupFilesDir().listFiles((dir,n) ->
                n.equals("pages") || n.matches("pages-[0-9a-f-]{36}"));
        if (orders == null) throw new IOException();
        Arrays.sort(orders,Comparator.comparingLong(File::lastModified).reversed());
        for (File file : orders) items.add(new Draft(context,file.getName()));
        return items;
    }

    Draft(Context context) throws IOException { this(context,"pages-"+UUID.randomUUID()); }

    Draft(Context context, String name) throws IOException {
        this.name = name;
        folder = context.getNoBackupFilesDir();
        order = new AtomicFile(new File(folder, name));
        if (order.getBaseFile().exists()) {
            try (var input = new DataInputStream(order.openRead())) {
                int count = input.readUnsignedByte();
                if (count == 255) {
                    try { info = new JSONObject(input.readUTF()); }
                    catch (JSONException e) { throw new IOException(e); }
                    count = input.readUnsignedByte();
                }
                if (count > Policy.PAGES) throw new IOException();
                for (int i = 0; i < count; i++) {
                    String filename = input.readUTF();
                    if (!filename.matches("[a-f0-9-]+\\.(jpg|pdf)")) throw new IOException();
                    files.add(new File(folder, filename));
                }
            }
        }
    }

    boolean frozen() { return info.has("binding"); }
    boolean archived() { return info.optBoolean("archived"); }
    boolean queued() { return frozen() && !archived() && !info.has("receipt"); }

    void update(JSONObject next) throws IOException {
        var prior = info;
        info = next;
        try { commit(new ArrayList<>(files)); }
        catch (IOException e) { info = prior; throw e; }
    }

    void clearVerified() throws Exception {
        if (!"stored".equals(info.getString("state")) || !digest().equals(info.getString("sha256")))
            throw new IOException();
        info.put("archived", true);
        info.remove("receipt");
        info.remove("sha256");
        info.remove("binding");
        commit(List.of());
    }

    static String hex(byte[] value) {
        StringBuilder text = new StringBuilder();
        for (byte b : value) text.append(String.format(Locale.ROOT,"%02x", b & 255));
        return text.toString();
    }

    String digest() throws Exception {
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[65536];
        StringBuilder hashes = new StringBuilder();
        for (File file : files) {
            try (var in = new FileInputStream(file)) {
                int n;
                while ((n = in.read(buffer)) != -1) sha.update(buffer,0,n);
            }
            hashes.append(hex(sha.digest()));
        }
        if (files.isEmpty()) throw new IOException();
        return files.size()==1 ? hashes.toString() :
                hex(sha.digest(hashes.toString().getBytes(StandardCharsets.US_ASCII)));
    }

    String status() {
        if (archived()) return "Stored · Local copy cleared";
        String prefix = info.optBoolean("duplicate") ? "Duplicate · " : "";
        return prefix + switch (info.optString("state")) {
            case "staged" -> "Received · Waiting for processing";
            case "processing" -> "Processing in DocuHive";
            case "stored" -> "Storage verified";
            case "trash" -> "In Trash · Restore in DocuHive";
            case "quarantined" -> "Quarantined · Check in DocuHive";
            case "linked" -> "Linked original · Keep this copy";
            case "unverified" -> "Storage unverified · Check the vault";
            default -> queued() ? "Queued · Ready to retry" : "Draft";
        };
    }

    boolean pdf() { return !files.isEmpty() && files.get(0).getName().endsWith(".pdf"); }
    long size() { return files.stream().mapToLong(File::length).sum(); }

    private void commit(List<File> next) throws IOException {
        FileOutputStream stream = order.startWrite();
        try {
            var out = new DataOutputStream(stream);
            out.writeByte(255);
            out.writeUTF(info.toString());
            out.writeByte(next.size());
            for (File file : next) out.writeUTF(file.getName());
            out.flush();
            order.finishWrite(stream);
        } catch (IOException e) {
            order.failWrite(stream);
            throw e;
        }
        List<File> old = new ArrayList<>(files);
        files.clear();
        files.addAll(next);
        for (File file : old) if (!files.contains(file)) java.nio.file.Files.deleteIfExists(file.toPath());
    }

    void move(int i, int j) throws IOException {
        var next = new ArrayList<>(files);
        Collections.swap(next, i, j);
        commit(next);
    }

    void remove(int i) throws IOException {
        var next = new ArrayList<>(files);
        if (frozen() || next.size() <= 1) throw new IOException();
        next.remove(i);
        commit(next);
    }

    void save(int index, Bitmap bitmap, byte[] pdf) throws IOException {
        if (frozen()) throw new IOException();
        boolean add = index < 0;
        if ((add && files.size() >= Policy.PAGES) || pdf() || (pdf != null && !files.isEmpty()))
            throw new IOException();
        File file = new File(folder, UUID.randomUUID() + (pdf == null ? ".jpg" : ".pdf"));
        try (FileOutputStream stream = new FileOutputStream(file)) {
            if (pdf != null) stream.write(pdf);
            else if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 88, stream)) throw new IOException();
            stream.getFD().sync();
        } catch (IOException e) {
            file.delete();
            throw e;
        }
        var next = new ArrayList<>(files);
        if (add) next.add(file); else next.set(index, file);
        if (next.stream().mapToLong(File::length).sum() > Policy.LIMIT) {
            file.delete();
            throw new IOException();
        }
        commit(next);
    }

    static Bitmap decode(ImageDecoder.Source input, int limit) throws IOException {
        return ImageDecoder.decodeBitmap(input, (decoder, info, src) -> {
            int w = info.getSize().getWidth(), h = info.getSize().getHeight();
            if ((long)w*h > 100_000_000 || info.isAnimated()) throw new IllegalArgumentException();
            double scale = Math.min(1, (double)limit / Math.max(w, h));
            decoder.setTargetSize(Math.max(1,(int)(w*scale)), Math.max(1,(int)(h*scale)));
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
        });
    }
}
