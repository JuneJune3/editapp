package app.editapp.mobile;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;
import java.io.File;
import java.io.IOException;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.io.OutputStream;
import java.util.concurrent.ConcurrentHashMap;

/** The few things a web page can't do by itself: save a video or photo to the gallery, share it, keep the screen on. */
@CapacitorPlugin(name = "EditAppNative", permissions = @Permission(alias = "notify", strings = { Manifest.permission.POST_NOTIFICATIONS }))
public class EditAppNative extends Plugin {
    private static class Job { Uri uri; OutputStream out; String mime; }
    private final ConcurrentHashMap<Integer, Job> jobs = new ConcurrentHashMap<>();
    private int next = 1;

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name", "EditApp.mp4").replaceAll("[\\\\/:*?\"<>|]", " ");
        String mime = call.getString("mime", "video/mp4");
        boolean photo = mime.startsWith("image/"), file = !photo && !mime.startsWith("video/");
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, (file ? Environment.DIRECTORY_DOWNLOADS : photo ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_MOVIES) + "/EditApp");
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        ContentResolver r = getContext().getContentResolver();
        Job j = new Job();
        j.mime = mime;
        try {
            j.uri = r.insert(file ? MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) : photo ? MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) : MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            if (j.uri == null) throw new IOException("no uri");
            j.out = r.openOutputStream(j.uri);
            if (j.out == null) throw new IOException("no stream");
        } catch (Exception e) {
            if (j.uri != null) r.delete(j.uri, null, null);
            call.reject((file ? "The file" : photo ? "The photo" : "The video") + " couldn\u2019t be saved. Check that the phone has free space.");
            return;
        }
        int id;
        synchronized (this) { id = next++; }
        jobs.put(id, j);
        call.resolve(new JSObject().put("id", id));
    }

    @PluginMethod
    public void write(PluginCall call) {
        Job j = jobs.get(call.getInt("id", 0));
        String data = call.getString("data");
        if (j == null || data == null) { call.reject("Nothing is being saved."); return; }
        try { j.out.write(Base64.decode(data, Base64.NO_WRAP)); call.resolve(); }
        catch (IOException e) { call.reject("The phone ran out of space while saving."); }
    }

    @PluginMethod
    public void finish(PluginCall call) {
        Job j = jobs.remove(call.getInt("id", 0));
        if (j == null) { call.resolve(); return; }
        ContentResolver r = getContext().getContentResolver();
        boolean ok = Boolean.TRUE.equals(call.getBoolean("ok", false));
        try { j.out.close(); } catch (IOException e) { ok = false; }
        if (!ok) { r.delete(j.uri, null, null); call.resolve(); return; }
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.IS_PENDING, 0);
        r.update(j.uri, v, null, null);
        call.resolve(new JSObject().put("uri", j.uri.toString()));
    }

    @PluginMethod
    public void share(PluginCall call) {
        Uri u = Uri.parse(call.getString("uri", ""));
        if (!MediaStore.AUTHORITY.equals(u.getAuthority())) { call.reject("That file can\u2019t be shared."); return; }
        Intent i = new Intent(Intent.ACTION_SEND).setType(call.getString("mime", "video/mp4")).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().startActivity(Intent.createChooser(i, null));
        call.resolve();
    }

    @PluginMethod
    public void awake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Updater.busy = on;
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
        call.resolve();
    }

    // ---- Reminders to post (see Reminders) ----
    @PluginMethod
    public void remindState(PluginCall call) { call.resolve(new JSObject().put("on", Reminders.allowed(getContext()))); }
    /** Android 13 and newer ask the person. Older ones, and anyone who said no before, get the settings page. */
    @PluginMethod
    public void remindAsk(PluginCall call) {
        if (Reminders.allowed(getContext())) { remindState(call); return; }
        if (android.os.Build.VERSION.SDK_INT >= 33 && getPermissionState("notify") != com.getcapacitor.PermissionState.DENIED) { requestPermissionForAlias("notify", call, "asked"); return; }
        startActivityForResult(call, new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getContext().getPackageName()), "noted");
    }
    @PermissionCallback
    private void asked(PluginCall call) { remindState(call); }
    @com.getcapacitor.annotation.ActivityCallback
    private void noted(PluginCall call, androidx.activity.result.ActivityResult r) { if (call != null) remindState(call); }
    @PluginMethod
    public void remind(PluginCall call) { Reminders.set(getContext(), call.getArray("list", new com.getcapacitor.JSArray())); call.resolve(); }

    // ---- Updates (see Updater) ----
    @Override
    public void load() { Updater.watcher = s -> notifyListeners("update", s); }
    @Override
    protected void handleOnDestroy() { Updater.watcher = null; }
    @PluginMethod
    public void updateState(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("auto", true));
        if (on != Updater.auto(getContext())) Updater.setAuto(getContext(), on);
        Boolean beta = call.getBoolean("beta"); if (beta != null && beta != Updater.beta(getContext())) Updater.setBeta(getContext(), beta);
        call.resolve(Updater.state(getContext()));
    }
    @PluginMethod
    public void updateCheck(PluginCall call) {
        boolean now = Boolean.TRUE.equals(call.getBoolean("now", false));
        Updater.look(getContext(), now, e -> { if (e != null && now) call.reject(e.getMessage() != null && e.getMessage().contains(" ") && !(e instanceof java.net.UnknownHostException) ? e.getMessage() : "Couldn\u2019t check for updates. Try again in a moment."); else call.resolve(Updater.state(getContext())); });
    }
    @PluginMethod
    public void updateInstall(PluginCall call) {
        new Thread(() -> { try { Updater.install(getContext()); call.resolve(Updater.state(getContext())); } catch (Exception e) { call.reject(e.getMessage()); } }).start();
    }
    /** Android's own switch for "may install apps". There's no pop-up for it, only this settings page. */
    @PluginMethod
    public void updateAllow(PluginCall call) {
        startActivityForResult(call, new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())), "allowed");
    }
    @com.getcapacitor.annotation.ActivityCallback
    private void allowed(PluginCall call, androidx.activity.result.ActivityResult r) { if (call != null) call.resolve(Updater.state(getContext())); }

    // ---- Paste a YouTube or Twitch link: yt-dlp + FFmpeg run on the phone (youtubedl-android) ----
    private final ExecutorService clipper = Executors.newSingleThreadExecutor();
    private volatile boolean clipInit = false;
    private static final String CLIP_ID = "editapp-link";

    private File linkDir() { File d = new File(getContext().getCacheDir(), "links"); d.mkdirs(); return d; }

    private static boolean okLink(String u) {
        try {
            Uri x = Uri.parse(u.trim());
            String sch = x.getScheme(), h = x.getHost();
            if (h == null || !("https".equals(sch) || "http".equals(sch))) return false;
            h = h.toLowerCase(Locale.ROOT).replaceFirst("^(www|m|music)\\.", "");
            return h.equals("youtube.com") || h.equals("youtu.be") || h.equals("twitch.tv") || h.endsWith(".twitch.tv");
        } catch (Exception e) { return false; }
    }
    private static String t2(double s) { long n = Math.max(0, (long) Math.floor(s)); return String.format(Locale.ROOT, "%d:%02d:%02d", n / 3600, (n / 60) % 60, n % 60); }

    private void progress(String text, double pct, long eta) {
        JSObject m = new JSObject(); m.put("text", text); m.put("pct", pct); m.put("eta", eta); notifyListeners("clipProgress", m);
    }

    @PluginMethod
    public void clipFetch(PluginCall call) {
        String url = call.getString("url", "");
        if (!okLink(url)) { call.reject("Paste a YouTube or Twitch link."); return; }
        Double a = call.getDouble("from"), b = call.getDouble("to");
        int h = Math.max(360, Math.min(1080, call.getInt("quality", 720)));
        call.setKeepAlive(true);
        clipper.execute(() -> {
            awakeNow(true);
            try {
                if (!clipInit) {
                    progress("Getting ready (first time only)\u2026", 0, -1);
                    ClipTools.ready(getContext().getApplicationContext(), (done, total) -> { JSObject m = new JSObject(); m.put("text", "Getting the download tools\u2026 (first time only)"); m.put("done", done); m.put("total", total); notifyListeners("clipProgress", m); });
                    YoutubeDL.getInstance().init(getContext().getApplicationContext());
                    FFmpeg.getInstance().init(getContext().getApplicationContext());
                    clipInit = true;
                    try { YoutubeDL.getInstance().updateYoutubeDL(getContext().getApplicationContext(), YoutubeDL.UpdateChannel._STABLE); } catch (Exception ignored) { }
                }
                File dir = linkDir();
                for (File old : dir.listFiles()) old.delete();
                YoutubeDLRequest r = new YoutubeDLRequest(url.trim());
                r.addOption("--no-playlist"); r.addOption("--no-mtime"); r.addOption("--restrict-filenames");
                r.addOption("-f", "bv*[height<=" + h + "][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=" + h + "]+ba/b[height<=" + h + "]/b");
                r.addOption("-S", "vcodec:h264,acodec:aac");
                r.addOption("--merge-output-format", "mp4"); r.addOption("--remux-video", "mp4");
                r.addOption("-o", new File(dir, "%(title).60B [%(id)s].%(ext)s").getAbsolutePath());
                r.addOption("--print", "after_move:filepath");
                if (a != null && b != null && b > a) { r.addOption("--download-sections", "*" + t2(a) + "-" + t2(b)); r.addOption("--force-keyframes-at-cuts"); }
                progress("Downloading", 0, -1);
                YoutubeDLResponse res = YoutubeDL.getInstance().execute(r, CLIP_ID, (pct, eta, line) -> { progress(pct >= 100 ? "Putting it together\u2026" : "Downloading", pct, eta); return kotlin.Unit.INSTANCE; });
                String path = null;
                for (String line : res.getOut().split("\n")) { String t = line.trim(); if (t.startsWith("/") && new File(t).exists()) path = t; }
                if (path == null) throw new Exception("The video couldn\u2019t be saved.");
                File f = new File(path);
                call.resolve(new JSObject().put("path", path).put("name", f.getName()).put("bytes", f.length()));
            } catch (YoutubeDL.CanceledException | ClipTools.Stopped e) {
                call.reject("cancelled");
            } catch (Exception e) {
                call.reject(friendly(String.valueOf(e.getMessage())));
            } finally {
                awakeNow(false);
                call.setKeepAlive(false);
            }
        });
    }
    private void awakeNow(boolean on) {
        Updater.busy = on;
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }
    private static String friendly(String e) {
        String s = e.toLowerCase(Locale.ROOT);
        if (s.contains("private") || s.contains("members-only") || s.contains("confirm your age")) return "That video is private, members-only or age-restricted, so it can\u2019t be downloaded.";
        if (s.contains("not a bot")) return "YouTube is asking for a sign-in check right now. Try again in a while.";
        if (s.contains("unavailable") || s.contains("does not exist")) return "That video isn\u2019t available.";
        if (s.contains("is live") || s.contains("live event")) return "That stream is still live. Try again once it has ended.";
        if (s.contains("unable to download") || s.contains("timed out") || s.contains("network")) return "The download stopped. Check your internet and try again.";
        if (s.contains("the phone is out of space") || s.startsWith("the tools ")) return e;
        String[] lines = e.trim().split("\n");
        String last = lines[lines.length - 1].replaceFirst("^ERROR:\\s*(\\[[^\\]]+\\]\\s*)?", "");
        return "The video couldn\u2019t be downloaded. " + (last.length() > 200 ? last.substring(0, 200) : last);
    }

    @PluginMethod
    public void clipCancel(PluginCall call) { ClipTools.stop = true; YoutubeDL.getInstance().destroyProcessById(CLIP_ID); call.resolve(); }

    /** The page has copied the file into the project: free the space. */
    @PluginMethod
    public void clipDone(PluginCall call) {
        String p = call.getString("path", "");
        File f = new File(p);
        try { if (f.getCanonicalPath().startsWith(linkDir().getCanonicalPath() + File.separator)) f.delete(); } catch (IOException ignored) { }
        call.resolve();
    }
}
