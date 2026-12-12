package eu.docuhive.capture;

import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.*;

final class Inspect {
    static Quality measure(Bitmap bitmap) {
        int n = Quality.N;
        Bitmap small = Bitmap.createScaledBitmap(bitmap,n,n,true);
        int[] pixels = new int[n*n];
        small.getPixels(pixels,0,n,0,0,n,n);
        for (int i=0; i<pixels.length; i++) {
            int p = pixels[i];
            pixels[i] = (77*((p>>16)&255)+150*((p>>8)&255)+29*(p&255))>>8;
        }
        return new Quality(pixels);
    }

    static String warnings(Draft draft) {
        if (draft.pdf()) return "";
        List<String> notes = new ArrayList<>();
        int count = draft.files.size();
        int expected = draft.info.optInt("expected");
        if (expected > count) notes.add("Missing pages? Expected "+expected+", found "+count+".");
        List<Quality> seen = new ArrayList<>();
        try {
            for (int i=0; i<count; i++) {
                var image = Draft.decode(ImageDecoder.createSource(draft.files.get(i)),512);
                Quality q = measure(image);
                image.recycle();
                if (q.blurred) notes.add("Page "+(i+1)+" may be blurred or blank.");
                if (q.glare) notes.add("Check page "+(i+1)+" for glare.");
                for (int j=0; j<i; j++) if (q.resembles(seen.get(j))) {
                    notes.add("Pages "+(j+1)+" and "+(i+1)+" look alike.");
                    break;
                }
                seen.add(q);
            }
        } catch (Exception e) { notes.add("Review all pages. A preview could not be checked."); }
        return String.join("\n",notes);
    }

    static String qr(Bitmap bitmap) throws Exception {
        int w=bitmap.getWidth(),h=bitmap.getHeight();
        int[] rgb = new int[w*h];
        bitmap.getPixels(rgb,0,w,0,0,w,h);
        BinaryBitmap input = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(w,h,rgb)));
        String result = new QRCodeReader().decode(input,Map.of(DecodeHintType.TRY_HARDER,true)).getText();
        if (result.length()>4096 || !result.startsWith("{")) throw new IllegalArgumentException();
        return result;
    }
}
