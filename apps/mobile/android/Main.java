package eu.docuhive.capture;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import org.json.JSONObject;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.*;

public final class Main extends Activity {
    private static final int PROFILE = 1, DOCUMENT = 2, CAMERA = 3, LAN = 4;
    private static final int BLUE = 0xff2f5bea, INK = 0xff15181d, MUTED = 0xff505968;
    private LinearLayout body;
    private Draft draft;
    private Pairing server;
    private boolean sending;
    private String message = "";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        setRecentsScreenshotEnabled(false);
        locked = protectedApp();
        if (locked) getWindow().getDecorView().setVisibility(View.INVISIBLE);
        try {
            draft = new Draft(this);
            for (Draft entry : Draft.all(this)) if (!entry.archived()) { draft=entry; break; }
        }
        catch (Exception e) {
            screen();
            label("Couldn’t open the draft. Check device storage and restart.", 18, INK);
            return;
        }
        try { server = Pairing.load(this); }
        catch (Exception e) { message = "Pair again with a current server file and upload token."; }
        home();
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private void screen() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(0xfff7f8fa);
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            var safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                    | WindowInsets.Type.ime());
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return insets;
        });
        body = new LinearLayout(this);
        body.setPadding(dp(20),dp(20),dp(20),dp(32));
        body.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(body);
        setContentView(scroll);
        label("⬡  DocuHive", 19, BLUE).setTypeface(Typeface.DEFAULT_BOLD);
    }

    private TextView label(String copy, int size, int color) {
        TextView text = new TextView(this);
        text.setText(copy);
        text.setTextColor(color);
        text.setTextSize(size);
        text.setPadding(0, dp(6),0,dp(6));
        body.addView(text);
        return text;
    }

    private Button action(String title, boolean primary, Runnable task) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setText(title);
        button.setTextSize(16);
        button.setTextColor(primary ? Color.WHITE : BLUE);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(12));
        bg.setColor(primary ? BLUE : 0xffffffff);
        if (!primary) bg.setStroke(dp(1),0xffd5dae5);
        button.setBackground(new android.graphics.drawable.RippleDrawable(
                android.content.res.ColorStateList.valueOf(0x22494980), bg, null));
        button.setMinHeight(dp(52));
        button.setOnClickListener(v -> task.run());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1,-2);
        params.topMargin = dp(10);
        body.addView(button, params);
        return button;
    }

    private void notifyUser(String copy) { Toast.makeText(this, copy, Toast.LENGTH_LONG).show(); }

    private static final int QR = 5;
    private Runnable afterGrant;
    private int cameraRequest = CAMERA;
    private boolean unlocking;
    private volatile boolean locked;
    private AlertDialog popup;

    private boolean protectedApp() {
        return getPreferences(MODE_PRIVATE).getBoolean("lock",false);
    }

    private void authenticate(boolean enable) {
        if (unlocking) return;
        int methods = android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG
                | android.hardware.biometrics.BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        unlocking = true;
        new android.hardware.biometrics.BiometricPrompt.Builder(this)
                .setTitle(enable ? "Protect your drafts" : "Unlock DocuHive")
                .setAllowedAuthenticators(methods).build().authenticate(
                new android.os.CancellationSignal(),getMainExecutor(),
                new android.hardware.biometrics.BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(
                    android.hardware.biometrics.BiometricPrompt.AuthenticationResult result) {
                unlocking = false;
                if (enable) {
                    getPreferences(MODE_PRIVATE).edit().putBoolean("lock",true).apply();
                    home();
                } else {
                    locked = false;
                    getWindow().getDecorView().setVisibility(View.VISIBLE);
                }
            }
            @Override public void onAuthenticationError(int code, CharSequence error) {
                unlocking = false;
                if (!enable) finish();
                else notifyUser("Set up biometrics or a screen lock in Settings, then retry.");
            }
        });
    }

    @Override protected void onStart() {
        super.onStart();
        if (locked) authenticate(false);
    }

    @Override protected void onStop() {
        if (protectedApp()) {
            locked = true;
            if (popup != null) popup.dismiss();
            getWindow().getDecorView().setVisibility(View.INVISIBLE);
        }
        super.onStop();
    }

    private void home() {
        screen();
        boolean empty = draft.files.isEmpty();
        label(empty ? "New document" : "Review document", 28, INK).setTypeface(Typeface.DEFAULT_BOLD);
        label(server == null ? "Wi-Fi only  ·  Pair before uploading"
                : "Wi-Fi only  ·  " + server.authority + "  ·  " + server.token.substring(3,11),15,MUTED);
        if (!message.isEmpty()) label(message,16,INK);
        action("Drafts, queue and history",false,this::library);
        if (!empty) {
            String title = draft.info.optString("title","");
            if (!title.isEmpty()) label(title,18,INK);
            label(draft.status(),16,INK);
            label((draft.pdf() ? "PDF" : draft.files.size()==1 ? "1 page" : draft.files.size()+" pages")
                    + "  ·  " + android.text.format.Formatter.formatShortFileSize(this,draft.size()),15,MUTED);
            if (!draft.pdf()) for (int i=0; i<draft.files.size(); i++) page(i);
            String warnings = Inspect.warnings(draft);
            if (!warnings.isEmpty()) label(warnings,16,0xff884400);
            if (!draft.frozen() || draft.queued()) action("Document details",false,this::details);
            if (server != null) {
                boolean check = draft.info.has("receipt");
                action(check ? "Refresh storage status" : draft.queued() ? "Retry upload" : "Upload privately",
                        true, () -> confirmSend(false));
                if (!draft.frozen()) action("Queue for later",false,() -> confirmSend(true));
                if (check && "stored".equals(draft.info.optString("state")))
                    action("Verify and clear local copy",false,() -> {
                        popup = new AlertDialog.Builder(this).setTitle("Clear the local copy?")
                                .setMessage("DocuHive will check storage again before deleting these files from your phone.")
                                .setNegativeButton("Cancel",null)
                                .setPositiveButton("Verify and clear",(d,w) -> transfer(List.of(draft),true)).show();
                    });
                if (check) action("Request a new receipt",false,() -> confirmSend(true));
            }
            action("Start another draft",false,this::newDraft);
        } else {
            label("Scan paper or choose a saved document. Review the pages before sending them to your archive.",17,MUTED);
        }
        if (!draft.frozen() && !draft.pdf() && draft.files.size() < Policy.PAGES) {
            action(empty ? "Scan document" : "Scan another page",empty,() -> camera(CAMERA));
            action(empty ? "Choose an image or PDF" : "Add an image",false,() -> choose(DOCUMENT));
        }
        label("Up to 20 images in one document or one PDF, 50 MB total. Drafts stay on this phone until verified and cleared.",14,MUTED);
        action(server == null ? "Pair with DocuHive" : "Manage connection", false, () -> {
            if (server == null) choose(PROFILE);
            else popup = new AlertDialog.Builder(this).setTitle("Forget this connection?")
                    .setMessage("Remove the saved token from this phone. Revoke it in API tokens too. Your draft will stay here.")
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Forget", (dialog,which) -> {
                        try { Pairing.forget(this); server = null; message = ""; home(); }
                        catch (Exception e) { notifyUser("Couldn’t forget this server. Revoke the token in DocuHive."); }
                    }).show();
        });
        if (server == null)
            action("Scan pairing QR",false,() -> camera(QR));
        action(protectedApp() ? "Turn off app lock" : "Enable biometric app lock",false,() -> {
            if (protectedApp()) {
                getPreferences(MODE_PRIVATE).edit().putBoolean("lock",false).apply();
                home();
            } else authenticate(true);
        });
        label("Uses strong biometrics or your device screen lock.",14,MUTED);
        if (server == null)
            label("Select docuhive-lan.json from your server. You’ll need an Upload documents token from API tokens.", 14, MUTED);
    }

    private void page(int index) {
        ImageView thumbnail = new ImageView(this);
        var source = ImageDecoder.createSource(draft.files.get(index));
        try { thumbnail.setImageBitmap(Draft.decode(source, 480)); }
        catch (Exception e) { label("Couldn’t read this page. Replace it before uploading.", 15, INK); }
        thumbnail.setContentDescription("Page " + (index+1));
        body.addView(thumbnail, -1, dp(180));
        if (draft.frozen()) return;
        action("Page " + (index+1) + "  ·  Edit or move", false, () -> {
            List<String> choices = new ArrayList<>(List.of("Crop or enhance", "Rotate right"));
            if (index > 0) choices.add("Move earlier");
            if (index+1 < draft.files.size()) choices.add("Move later");
            if (draft.files.size()>1) choices.add("Remove page");
            popup = new AlertDialog.Builder(this).setItems(choices.toArray(new String[0]), (dialog,which) -> {
                try {
                    switch (choices.get(which)) {
                        case "Remove page": confirmRemove(index); return;
                        case "Move earlier": draft.move(index,index-1); break;
                        case "Move later": draft.move(index,index+1); break;
                        case "Crop or enhance": edit(Draft.decode(source,2400), index); return;
                        case "Rotate right":
                            Bitmap image = Draft.decode(source,2400);
                            Matrix turn = new Matrix();
                            turn.setRotate(90);
                            draft.save(index, Bitmap.createBitmap(image,0,0,image.getWidth(),
                                    image.getHeight(),turn,true),null);
                    }
                    message = "";
                    home();
                } catch (Exception e) { notifyUser("Couldn’t change the page. Check storage and try again."); }
            }).show();
        });
    }

    private void confirmRemove(int index) {
        popup = new AlertDialog.Builder(this).setTitle(index < 0 ? "Clear this draft?" : "Remove page " + (index+1) + "?")
                .setMessage("This deletes the local copy. Check that you have another copy first.")
                .setNegativeButton("Cancel", null).setPositiveButton("Delete", (dialog,which) -> {
                    try { draft.remove(index); message = ""; home(); }
                    catch (Exception e) { notifyUser("Couldn’t remove the copy. Check storage."); }
                }).show();
    }

    private void edit(Bitmap image, int index) {
        screen();
        label("Drag each corner to the edge of the paper.",17,INK);
        Crop crop = new Crop(this,image);
        body.addView(crop, -1, (int)(getResources().getDisplayMetrics().heightPixels * .50));
        action("Use full image",false,crop::reset);
        CheckBox mono = new CheckBox(this);
        mono.setText("High-contrast black and white");
        mono.setTextColor(INK);
        body.addView(mono);
        action("Keep page", true, () -> {
            try {
                draft.save(index, crop.render(mono.isChecked()),null);
                message = "";
                home();
            } catch (IllegalArgumentException e) { notifyUser("Keep all four corners in order and apart."); }
            catch (Exception e) { notifyUser("Check storage and the 50 MB limit, then retry."); }
        });
        action("Cancel",false,this::home);
    }

    private void choose(int purpose) {
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_LOCAL_ONLY,true);
        if (purpose == PROFILE) picker.setType("application/json");
        else if (draft.files.isEmpty()) picker.setType("*/*")
                .putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/*","application/pdf"});
        else picker.setType("image/*");
        startActivityForResult(picker,purpose);
    }

    private void pair(JSONObject profile) throws Exception {
        Pairing pending = new Pairing(profile,"");
        screen();
        label("Pair with " + pending.authority,24,INK);
        label("Compare the full fingerprint with the one on your server before entering a token.",16,MUTED);
        label(pending.fingerprint(),15,INK).setTypeface(Typeface.MONOSPACE);
        EditText token = new EditText(this);
        token.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        token.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        token.setSaveEnabled(false);
        token.setHint("Upload-only token");
        body.addView(token);
        action("Fingerprint matches · Save",true, () -> {
            try {
                Pairing next = new Pairing(profile,token.getText().toString().trim());
                next.save(this);
                token.setText("");
                server = next;
                message = "Connection saved. The server will be verified on upload.";
                home();
            } catch (Exception e) { notifyUser("Couldn’t save. Check the token and device security settings."); }
        });
        action("Cancel",false,this::home);
    }

    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if (result != RESULT_OK || draft == null) return;
        try {
            if (request == CAMERA || request == QR) {
                File capture = getFileStreamPath("capture");
                try {
                    Bitmap photo = Draft.decode(ImageDecoder.createSource(capture),2400);
                    if (request==QR) pair(new JSONObject(Inspect.qr(photo)));
                    else edit(photo,-1);
                }
                finally { capture.delete(); }
                return;
            }
            if (data == null || data.getData() == null || !"content".equals(data.getData().getScheme()))
                throw new IOException();
            byte[] raw = Policy.read(getContentResolver().openInputStream(data.getData()),
                    request == PROFILE ? 16384 : Policy.LIMIT);
            if (request == PROFILE) {
                pair(new JSONObject(new String(raw,StandardCharsets.UTF_8)));
            } else if (raw.length > 5 && new String(raw,0,5,StandardCharsets.US_ASCII).equals("%PDF-")) {
                draft.save(-1,null,raw);
                message = "";
                home();
            } else edit(Draft.decode(ImageDecoder.createSource(ByteBuffer.wrap(raw)),2400),-1);
        } catch (Exception e) {
            notifyUser(request == PROFILE || request==QR ? "Choose the original server pairing file."
                    : "Choose a readable image or one PDF within 50 MB. Check storage.");
        }
    }

    private void camera(int purpose) {
        cameraRequest=purpose;
        if (checkSelfPermission(android.Manifest.permission.CAMERA) != 0)
            requestPermissions(new String[]{android.Manifest.permission.CAMERA},CAMERA);
        else startActivityForResult(new Intent(this,Scanner.class).putExtra("qr",purpose==QR), purpose);
    }

    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results) {
        super.onRequestPermissionsResult(code,permissions,results);
        if (results.length == 0 || results[0] != 0) {
            notifyUser(code == CAMERA ? "Allow camera access to scan or choose a saved image."
                    : "Allow local network access in Settings to upload.");
        } else if (code == CAMERA) camera(cameraRequest);
        else if (code == LAN && afterGrant!=null) { Runnable task=afterGrant; afterGrant=null; task.run(); }
    }

    private void newDraft() {
        try { draft=new Draft(this); message=""; home(); }
        catch (Exception e) { notifyUser("Check the storage on your phone."); }
    }

    private void library() {
        screen();
        label("Drafts, queue and history",23,INK);
        action("Start a document",true,this::newDraft);
        action("Back",false,this::home);
        try {
            List<Draft> all = Draft.all(this);
            List<Draft> queue = new ArrayList<>();
            for (Draft item : all) if (item.queued()) queue.add(item);
            if (all.isEmpty()) label("Scan a page or choose a file to start your first draft.",16,MUTED);
            if (!queue.isEmpty() && server != null)
                action("Send queue ("+queue.size()+")",false,() -> {
                    popup = new AlertDialog.Builder(this).setTitle("Send queued documents?")
                            .setMessage("Only documents queued for "+server.authority+" and this token will be sent. Keep the app open.")
                            .setNegativeButton("Cancel",null)
                            .setPositiveButton("Send",(d,w) -> transfer(queue,false)).show();
                });
            for (Draft item : all) {
                String title=item.info.optString("title");
                if (title.isBlank()) title=item.pdf() ? "PDF" : "Document";
                String date=java.text.DateFormat.getDateTimeInstance(3,3).format(
                        new Date(new File(getNoBackupFilesDir(),item.name).lastModified()));
                String line=title+" · "+date+"\n"+item.status();
                if (item.archived()) label(line,16,MUTED);
                else action(line,false,() -> { draft=item; message=""; home(); });
            }
        } catch (Exception e) { label("Couldn’t load the queue. Check device storage.",16,INK); }
    }

    private EditText field(String title,String value,int limit) {
        label(title,15,MUTED);
        EditText text = new EditText(this);
        text.setSingleLine();
        text.setText(value);
        text.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(limit)});
        text.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        body.addView(text);
        return text;
    }

    private void details() {
        screen();
        label("Document details",22,INK);
        EditText title=field("Title",draft.info.optString("title"),120);
        EditText category=field("Category ID from DocuHive",draft.info.optString("category"),120);
        EditText tags=field("Tags separated by commas",draft.info.optString("tags"),1300);
        EditText count=draft.pdf() ? null : field("Expected pages (1–20)",draft.info.optString("expected"),2);
        if (count != null) count.setInputType(InputType.TYPE_CLASS_NUMBER);
        label("Optional. Existing duplicates keep their details.",14,MUTED);
        action("Save details",true,() -> {
            try {
                String name=title.getText().toString().trim(), cat=category.getText().toString().trim();
                String raw=tags.getText().toString().trim();
                String pages=count==null ? "" : count.getText().toString().trim();
                if (!pages.isEmpty() && !pages.matches("[1-9]|1[0-9]|20")) throw new IllegalArgumentException();
                var list = new org.json.JSONArray();
                for (String tag : raw.split(",")) {
                    String value=tag.trim();
                    if (value.isEmpty()) continue;
                    if (value.length()>64 || list.length()>=20) throw new IllegalArgumentException();
                    list.put(value);
                }
                String metadata = new JSONObject().put("title",name).put("category",cat).put("tags",list).toString();
                draft.update(new JSONObject(draft.info.toString()).put("title",name).put("category",cat)
                        .put("tags",raw).put("expected",pages).put("metadata",metadata));
                message=""; home();
            } catch (Exception e) { notifyUser("Check the page count, storage and up to 20 tags of 64 characters each."); }
        });
        action("Cancel",false,this::home);
    }

    private void confirmSend(boolean later) {
        if (sending || server==null || draft.files.isEmpty()) return;
        boolean checking = draft.info.has("receipt") && !later;
        if (checking) { transfer(List.of(draft),false); return; }
        String notes = Inspect.warnings(draft);
        String prompt = "Private upload to "+server.authority+" with token "+server.token.substring(3,11)
                +". Confirm the account and page order.";
        if (draft.info.has("receipt"))
            prompt = "Replace the saved receipt and queue a new upload? "+prompt;
        popup = new AlertDialog.Builder(this).setTitle(later ? "Queue document?" : "Send document?")
                .setMessage(notes.isEmpty() ? prompt : notes+"\n\n"+prompt)
                .setNegativeButton("Cancel",null).setPositiveButton(later ? "Queue" : "Upload",(d,w) -> {
                    try {
                        JSONObject next = new JSONObject(draft.info.toString());
                        for (String key : List.of("receipt","state","duplicate","sha256")) next.remove(key);
                        next.put("binding",Upload.binding(server));
                        draft.update(next);
                        if (later) { message="Saved. Open the queue on your Wi-Fi to send."; home(); }
                        else transfer(List.of(draft),false);
                    } catch (Exception e) { notifyUser("Couldn’t save the queue. Check storage."); }
                }).show();
    }

    private void transfer(List<Draft> items,boolean clear) {
        if (sending || server==null || locked) return;
        if (android.os.Build.VERSION.SDK_INT>=37 &&
                checkSelfPermission(android.Manifest.permission.ACCESS_LOCAL_NETWORK)!=0) {
            afterGrant=() -> transfer(items,clear);
            requestPermissions(new String[]{android.Manifest.permission.ACCESS_LOCAL_NETWORK},LAN);
            return;
        }
        sending=true;
        screen();
        TextView status=label("Checking Wi-Fi and server…",18,INK);
        Pairing target=server;
        new Thread(() -> {
            String error="";
            int i=0;
            for (Draft item:items) {
                if (isDestroyed() || locked) break;
                int index=++i;
                String result=Upload.send(getApplicationContext(),target,item,clear,
                    p -> runOnUiThread(() -> status.setText(index+" / "+items.size()+"  ·  "+p+"%")));
                if (!result.isEmpty()) error=result;
            }
            String outcome=error;
            runOnUiThread(() -> {
                sending=false;
                if (isDestroyed()) return;
                try {
                    draft=new Draft(this,draft.name);
                    if (draft.archived()) { newDraft(); message="Verified and cleared. Receipt saved in history."; }
                    else message=outcome.isEmpty() && items.size()>1 ? "Queue checked. See history for each result." : outcome;
                    home();
                } catch (Exception e) { label("Check storage and reopen DocuHive.",16,INK); }
            });
        }).start();
    }
}
