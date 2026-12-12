package eu.docuhive.capture;

import android.content.Context;
import android.graphics.*;
import android.view.*;

final class Crop extends View {
    private final Bitmap image;
    private final float[] corners;
    private final Paint brush = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Matrix display = new Matrix();
    private int drag = -1;

    Crop(Context context, Bitmap bitmap) {
        super(context);
        image = bitmap;
        int w = image.getWidth(), h = image.getHeight();
        float[] detected = Inspect.measure(bitmap).corners(w,h);
        corners = detected != null ? detected : new float[]{0,0, w,0, w,h, 0,h};
        setContentDescription("Drag the four corners to match the paper");
    }

    void reset() {
        int w=image.getWidth(), h=image.getHeight();
        System.arraycopy(new float[]{0,0,w,0,w,h,0,h},0,corners,0,8);
        invalidate();
    }

    @Override protected void onDraw(Canvas canvas) {
        float pad = 16 * getResources().getDisplayMetrics().density;
        display.setRectToRect(new RectF(0,0,image.getWidth(),image.getHeight()),
                new RectF(pad,pad,getWidth()-pad,getHeight()-pad), Matrix.ScaleToFit.CENTER);
        canvas.drawBitmap(image, display, null);
        float[] p = corners.clone();
        display.mapPoints(p);
        brush.setColor(0xff2f5bea);
        brush.setStrokeWidth(pad/5);
        for (int i = 0; i < 8; i += 2) {
            canvas.drawLine(p[i], p[i+1], p[(i+2)%8], p[(i+3)%8], brush);
            canvas.drawCircle(p[i], p[i+1], pad*.65f, brush);
        }
    }

    @Override public boolean onTouchEvent(MotionEvent event) {
        float[] p = {event.getX(), event.getY()};
        Matrix inverse = new Matrix();
        if (!display.invert(inverse)) return false;
        inverse.mapPoints(p);
        if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
            double nearest = Double.MAX_VALUE;
            for (int i = 0; i < 8; i += 2) {
                double d = Math.hypot(p[0]-corners[i], p[1]-corners[i+1]);
                if (d < nearest) { drag = i; nearest = d; }
            }
        }
        if (drag >= 0 && event.getActionMasked() == MotionEvent.ACTION_MOVE) {
            corners[drag] = Math.max(0, Math.min(image.getWidth(), p[0]));
            corners[drag+1] = Math.max(0, Math.min(image.getHeight(), p[1]));
            invalidate();
        }
        return true;
    }

    private double side(int i, int j) {
        return Math.hypot(corners[i]-corners[j], corners[i+1]-corners[j+1]);
    }

    Bitmap render(boolean mono) {
        for (int a = 0; a < 8; a += 2) {
            int b = (a+2)%8, c = (a+4)%8;
            float cross = (corners[b]-corners[a])*(corners[c+1]-corners[a+1])
                    - (corners[b+1]-corners[a+1])*(corners[c]-corners[a]);
            if (cross < 100 || side(a,b) < 16) throw new IllegalArgumentException();
        }
        int w = (int)Math.min(2400, Math.max(side(0,2), side(4,6)));
        int h = (int)Math.min(2400, Math.max(side(2,4), side(6,0)));
        Matrix correction = new Matrix();
        if (!correction.setPolyToPoly(corners, 0, new float[]{0,0,w,0,w,h,0,h}, 0, 4))
            throw new IllegalArgumentException();
        Bitmap result = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);
        if (mono) {
            ColorMatrix filter = new ColorMatrix();
            filter.setSaturation(0);
            filter.postConcat(new ColorMatrix(new float[]{
                1.4f,0,0,0,-45, 0,1.4f,0,0,-45, 0,0,1.4f,0,-45, 0,0,0,1,0}));
            paint.setColorFilter(new ColorMatrixColorFilter(filter));
        }
        new Canvas(result).drawBitmap(image, correction, paint);
        return result;
    }
}
