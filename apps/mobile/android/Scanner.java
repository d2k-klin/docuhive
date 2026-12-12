package eu.docuhive.capture;

import android.app.Activity;
import android.content.Context;
import android.graphics.*;
import android.hardware.camera2.*;
import android.hardware.camera2.params.OutputConfiguration;
import android.hardware.camera2.params.SessionConfiguration;
import android.media.Image;
import android.media.ImageReader;
import android.util.Size;
import android.view.*;
import android.widget.*;
import java.nio.ByteBuffer;
import java.util.*;

public final class Scanner extends Activity implements TextureView.SurfaceTextureListener {
    private TextureView preview;
    private CameraDevice camera;
    private CameraCaptureSession session;
    private ImageReader reader;
    private Surface surface;
    private int rotation;
    private Button shutter;

    @Override public void onCreate(android.os.Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        preview = new TextureView(this);
        preview.setSurfaceTextureListener(this);
        root.addView(preview);
        shutter = new Button(this);
        shutter.setText(getIntent().getBooleanExtra("qr",false) ? "Read pairing QR" : "Capture page");
        shutter.setEnabled(false);
        shutter.setOnClickListener(v -> capture());
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(-2, -2,
                Gravity.CENTER_HORIZONTAL | Gravity.BOTTOM);
        params.bottomMargin = (int)(64 * getResources().getDisplayMetrics().density);
        root.addView(shutter, params);
        setContentView(root);
    }

    private void fail() {
        Toast.makeText(this, "Camera unavailable. Try again or choose an image.", Toast.LENGTH_LONG).show();
        finish();
    }

    private void open() {
        CameraManager service = getSystemService(CameraManager.class);
        try {
            for (String id : service.getCameraIdList()) {
                CameraCharacteristics info = service.getCameraCharacteristics(id);
                if (!Objects.equals(info.get(CameraCharacteristics.LENS_FACING),
                        CameraCharacteristics.LENS_FACING_BACK)) continue;
                var streams = info.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
                if (streams == null) continue;
                rotation = (info.get(CameraCharacteristics.SENSOR_ORIENTATION)
                        - getDisplay().getRotation() * 90 + 360) % 360;
                Size still = Arrays.stream(streams.getOutputSizes(ImageFormat.JPEG))
                        .filter(s -> s.getWidth() <= 4200 && s.getHeight() <= 4200)
                        .max(Comparator.comparingLong(s -> (long)s.getWidth()*s.getHeight()))
                        .orElseThrow();
                Size live = Arrays.stream(streams.getOutputSizes(SurfaceTexture.class))
                        .filter(s -> s.getWidth() <= 1920 && s.getHeight() <= 1080)
                        .max(Comparator.comparingInt(s -> s.getWidth()*s.getHeight())).orElseThrow();
                preview.getSurfaceTexture().setDefaultBufferSize(live.getWidth(), live.getHeight());
                surface = new Surface(preview.getSurfaceTexture());
                float w = preview.getWidth(), h = preview.getHeight();
                float ratio = (float)live.getWidth()/live.getHeight();
                if (rotation % 180 != 0) ratio = 1 / ratio;
                Matrix fit = new Matrix();
                fit.setScale(Math.min(1, h*ratio/w), Math.min(1, w/(h*ratio)), w/2, h/2);
                fit.postRotate(-getDisplay().getRotation()*90, w/2, h/2);
                preview.setTransform(fit);
                reader = ImageReader.newInstance(still.getWidth(), still.getHeight(), ImageFormat.JPEG, 2);
                reader.setOnImageAvailableListener(source -> {
                    try (Image image = source.acquireLatestImage()) {
                        if (image == null) return;
                        ByteBuffer bytes = image.getPlanes()[0].getBuffer();
                        try (var out = openFileOutput("capture", MODE_PRIVATE)) {
                            while (bytes.hasRemaining()) out.getChannel().write(bytes);
                        }
                        setResult(RESULT_OK);
                        finish();
                    } catch (Exception e) { fail(); }
                }, null);
                service.openCamera(id, getMainExecutor(), new CameraDevice.StateCallback() {
                    public void onOpened(CameraDevice device) {
                        if (isFinishing() || reader == null) { device.close(); return; }
                        camera = device;
                        startPreview();
                    }
                    public void onDisconnected(CameraDevice device) { device.close(); fail(); }
                    public void onError(CameraDevice device, int code) { device.close(); fail(); }
                });
                return;
            }
        } catch (Exception ignored) { }
        fail();
    }

    private void startPreview() {
        try {
            camera.createCaptureSession(new SessionConfiguration(SessionConfiguration.SESSION_REGULAR,
                    List.of(new OutputConfiguration(surface), new OutputConfiguration(reader.getSurface())),
                    getMainExecutor(), new CameraCaptureSession.StateCallback() {
                public void onConfigureFailed(CameraCaptureSession s) { fail(); }
                public void onConfigured(CameraCaptureSession s) {
                    if (camera == null) return;
                    try {
                        session = s;
                        var builder = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                        builder.addTarget(surface);
                        s.setSingleRepeatingRequest(builder.build(), getMainExecutor(),
                                new CameraCaptureSession.CaptureCallback() {});
                        shutter.setEnabled(true);
                    } catch (Exception e) { fail(); }
                }
            }));
        } catch (Exception e) { fail(); }
    }

    private void capture() {
        shutter.setEnabled(false);
        try {
            var shot = camera.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
            shot.addTarget(reader.getSurface());
            shot.set(CaptureRequest.JPEG_ORIENTATION, rotation);
            session.captureSingleRequest(shot.build(), getMainExecutor(),
                    new CameraCaptureSession.CaptureCallback() {
                @Override public void onCaptureFailed(CameraCaptureSession session,
                        CaptureRequest request, CaptureFailure failure) { fail(); }
            });
        } catch (Exception e) { fail(); }
    }

    @Override protected void onResume() {
        super.onResume();
        if (preview.isAvailable()) open();
    }

    private void close() {
        shutter.setEnabled(false);
        if (session != null) session.close();
        if (camera != null) camera.close();
        if (reader != null) reader.close();
        if (surface != null) surface.release();
        session = null; camera = null; reader = null; surface = null;
    }
    @Override protected void onPause() { close(); super.onPause(); }
    public void onSurfaceTextureAvailable(SurfaceTexture t, int w, int h) { open(); }
    public boolean onSurfaceTextureDestroyed(SurfaceTexture t) { close(); return true; }
    public void onSurfaceTextureSizeChanged(SurfaceTexture t, int w, int h) {}
    public void onSurfaceTextureUpdated(SurfaceTexture t) {}
}
