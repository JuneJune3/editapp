package app.editapp.mobile;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.os.Build;
import android.util.Log;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Keeps the app up to date by itself. Looks for a newer release, downloads it on Wi-Fi, checks that it is
 * complete and signed with our key, and installs it while nobody is using the app.
 * Android asks the person once whether EditApp may install apps; without that it only offers a button.
 */
final class Updater {
    private Updater() { }
    private static final String TAG = "EditAppUpdate", FEED = "https://api.github.com/repos/JuneJune3/editapp/releases/latest", ALL = "https://api.github.com/repos/JuneJune3/editapp/releases?per_page=15", FROM = "https://github.com/JuneJune3/editapp/releases/download/";
    static final int LOOK = 71, INSTALL = 72;
    static final String STATUS = "app.editapp.mobile.UPDATE_STATUS";
    private static final long LOOK_AGAIN = 6 * 3600_000L, SETTLE = 10 * 60_000L;
    private static final ExecutorService work = Executors.newSingleThreadExecutor();
    interface Watcher { void changed(JSObject state); }
    static volatile Watcher watcher;
    /** The app is on screen, or making or downloading a video. */
    static volatile boolean visible = false, busy = false;
    private static volatile String now = "idle";
    private static volatile double done = 0;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("updates", Context.MODE_PRIVATE); }
    private static File dir(Context c) { return new File(c.getFilesDir(), "update"); }
    private static File apk(Context c) { return new File(dir(c), "EditApp.apk"); }
    private static boolean debug(Context c) { return (c.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0; }

    static boolean allowed(Context c) { return c.getPackageManager().canRequestPackageInstalls(); }
    /** Android 12 and newer let an app update itself without asking each time. */
    static boolean silent() { return Build.VERSION.SDK_INT >= 31; }
    static boolean auto(Context c) { return prefs(c).getBoolean("auto", true); }
    static void setAuto(Context c, boolean on) { prefs(c).edit().putBoolean("auto", on).apply(); if (on) plan(c); else { JobScheduler j = c.getSystemService(JobScheduler.class); j.cancel(LOOK); j.cancel(INSTALL); } }

    /** Whether versions that aren't out for everyone yet count too. The page only says so for people with Plus. */
    static boolean beta(Context c) { return prefs(c).getBoolean("beta", false); }
    static void setBeta(Context c, boolean on) {
        prefs(c).edit().putBoolean("beta", on).remove("looked").apply();
        if (!on) { apk(c).delete(); prefs(c).edit().remove("version").remove("seen").apply(); now = "idle"; }
    }

    private static String mine(Context c) { try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (PackageManager.NameNotFoundException e) { return "0"; } }
    static boolean newer(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < 3; i++) { int p = i < x.length ? num(x[i]) : 0, q = i < y.length ? num(y[i]) : 0; if (p != q) return p > q; }
        return false;
    }
    private static int num(String s) { try { return Integer.parseInt(s.replaceAll("\\D.*$", "")); } catch (NumberFormatException e) { return 0; } }
    /** A checked download that is still newer than what's installed. */
    private static boolean ready(Context c) { String v = prefs(c).getString("version", ""); return !v.isEmpty() && newer(v, mine(c)) && apk(c).exists(); }

    static JSObject state(Context c) {
        boolean r = ready(c);
        String s = "look".equals(now) || "get".equals(now) ? now : r ? "ready" : now;
        return new JSObject().put("state", s).put("version", prefs(c).getString(r ? "version" : "seen", "")).put("done", done).put("allowed", allowed(c)).put("tap", !silent() || prefs(c).getBoolean("tap", false));
    }
    private static void tell(Context c, String s, double d) { now = s; done = d; Watcher w = watcher; if (w != null) w.changed(state(c)); }

    // ---- looking and downloading ------------------------------------------------------------------
    interface Then { void run(Exception e); }
    /** @param byHand the person pressed a button: look right away, and use any connection */
    static void look(Context app, boolean byHand, Then then) {
        Context c = app.getApplicationContext();
        work.execute(() -> {
            Exception bad = null;
            try {
                if (!ready(c) || byHand) { if (byHand || System.currentTimeMillis() - prefs(c).getLong("looked", 0) > LOOK_AGAIN) check(c, byHand); }
            } catch (Exception e) { bad = e; Log.w(TAG, "look", e); soon(c); tell(c, "idle", 0); }
            if (then != null) then.run(bad);
        });
    }
    /** The next look may come after a quarter of an hour instead of six hours. */
    private static void soon(Context c) { prefs(c).edit().putLong("looked", System.currentTimeMillis() - LOOK_AGAIN + 15 * 60_000L).apply(); }
    private static void check(Context c, boolean byHand) throws Exception {
        tell(c, "look", 0);
        String feed = beta(c) ? ALL : FEED; boolean test = false;
        File over = new File(c.getFilesDir(), "feed");   // test builds can be pointed at a pretend release
        if (debug(c) && over.exists()) { feed = new String(Files.readAllBytes(over.toPath()), StandardCharsets.UTF_8).trim(); test = true; }
        JSONObject rel = pick(text(feed).trim(), beta(c));
        prefs(c).edit().putLong("looked", System.currentTimeMillis()).apply();
        if (rel == null) { tell(c, "ok", 0); return; }
        String v = rel.getString("tag_name").replaceFirst("^v", "");
        if (!newer(v, mine(c))) { tell(c, "ok", 0); return; }
        prefs(c).edit().putString("seen", v).apply();
        if (ready(c) && v.equals(prefs(c).getString("version", ""))) { tell(c, "ready", 1); return; }
        String url = null, sum = null, digest = null; long size = 0;
        JSONArray as = rel.getJSONArray("assets");
        for (int i = 0; i < as.length(); i++) {
            JSONObject a = as.getJSONObject(i); String n = a.getString("name"), u = a.getString("browser_download_url");
            if (!test && !u.startsWith(FROM)) continue;
            if (n.equals("EditApp.apk")) { url = u; size = a.optLong("size"); digest = a.optString("digest", "").replaceFirst("^sha256:", ""); }
            if (n.equals("EditApp.apk.sha256")) sum = u;
        }
        if (url == null || sum == null) { tell(c, "ok", 0); return; }
        if (!byHand && c.getSystemService(ConnectivityManager.class).isActiveNetworkMetered()) { soon(c); tell(c, "new", 0); return; }   // it's on mobile data: look again once Wi-Fi may be back
        String want = text(sum).trim().split("\\s+")[0].toLowerCase();
        if (!want.matches("[0-9a-f]{64}") || (digest.length() == 64 && !digest.equalsIgnoreCase(want))) throw new IOException("the release has no usable checksum");
        if (size > 0 && dir(c).getParentFile().getUsableSpace() < size * 3) throw new IOException("There isn\u2019t enough free space for the update.");
        dir(c).mkdirs(); File part = new File(dir(c), "part");
        tell(c, "get", 0);
        String got = fetch(url, part, size, d -> tell(c, "get", d));
        if (!got.equals(want)) { part.delete(); throw new IOException("The download was damaged. It will be tried again."); }
        genuine(c, part);
        File f = apk(c); f.delete(); if (!part.renameTo(f)) throw new IOException("couldn\u2019t keep the download");
        prefs(c).edit().putString("version", v).putBoolean("tap", false).apply();
        tell(c, "ready", 1);
    }
    /** The newest release in GitHub's answer: a single one, or a list that also has betas in it. */
    private static JSONObject pick(String s, boolean beta) throws org.json.JSONException {
        if (!s.startsWith("[")) return new JSONObject(s);
        JSONArray l = new JSONArray(s); JSONObject best = null;
        for (int i = 0; i < l.length(); i++) {
            JSONObject r = l.getJSONObject(i); if (r.optBoolean("draft") || (!beta && r.optBoolean("prerelease"))) continue;
            if (best == null || newer(r.getString("tag_name").replaceFirst("^v", ""), best.getString("tag_name").replaceFirst("^v", ""))) best = r;
        }
        return best;
    }
    /** Refuse anything that isn't this app, newer, and signed with the same key. Android checks this too. */
    private static void genuine(Context c, File f) throws Exception {
        PackageManager pm = c.getPackageManager(); int flag = PackageManager.GET_SIGNING_CERTIFICATES;
        PackageInfo a = pm.getPackageArchiveInfo(f.getAbsolutePath(), flag), b = pm.getPackageInfo(c.getPackageName(), flag);
        boolean ok = a != null && c.getPackageName().equals(a.packageName) && a.getLongVersionCode() > b.getLongVersionCode() && a.signingInfo != null && b.signingInfo != null
            && new HashSet<Signature>(Arrays.asList(a.signingInfo.getApkContentsSigners())).equals(new HashSet<Signature>(Arrays.asList(b.signingInfo.getApkContentsSigners())));
        if (!ok) { f.delete(); throw new IOException("That update isn\u2019t from EditApp, so it was thrown away."); }
    }
    interface Part { void at(double d); }
    private static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection(); h.setConnectTimeout(15000); h.setReadTimeout(30000); h.setRequestProperty("User-Agent", "EditApp-Android"); h.setRequestProperty("Accept", "application/octet-stream, application/vnd.github+json");
        if (h.getResponseCode() != 200) { int s = h.getResponseCode(); h.disconnect(); throw new IOException("the update server answered " + s); }
        return h;
    }
    private static String text(String url) throws IOException {
        HttpURLConnection h = open(url);
        try (InputStream i = h.getInputStream()) { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n; while ((n = i.read(b)) > 0) { o.write(b, 0, n); if (o.size() > 2 << 20) throw new IOException("answer too long"); } return o.toString("UTF-8"); } finally { h.disconnect(); }
    }
    private static String fetch(String url, File to, long size, Part on) throws Exception {
        HttpURLConnection h = open(url); MessageDigest m = MessageDigest.getInstance("SHA-256"); long total = size > 0 ? size : h.getContentLengthLong(), at = 0; int last = -1;
        try (InputStream i = h.getInputStream(); OutputStream o = new FileOutputStream(to)) {
            byte[] b = new byte[1 << 16]; int n;
            while ((n = i.read(b)) > 0) { o.write(b, 0, n); m.update(b, 0, n); at += n; int p = total > 0 ? (int) (at * 100 / total) : 0; if (p != last) { last = p; on.at(p / 100.0); } if (at > 400L << 20) throw new IOException("too big"); }
        } finally { h.disconnect(); }
        StringBuilder s = new StringBuilder(); for (byte x : m.digest()) s.append(String.format("%02x", x)); return s.toString();
    }

    // ---- installing -------------------------------------------------------------------------------
    /** Hand the download to Android. On Android 12+ this finishes on its own; before that Android asks. */
    static void install(Context app) throws IOException {
        Context c = app.getApplicationContext(); File f = apk(c);
        if (!ready(c)) throw new IOException("There\u2019s no update to install.");
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        for (PackageInstaller.SessionInfo s : pi.getMySessions()) try { pi.abandonSession(s.getSessionId()); } catch (SecurityException ignored) { }
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName()); p.setSize(f.length());
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(p);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (OutputStream o = s.openWrite("EditApp.apk", 0, f.length()); InputStream i = new FileInputStream(f)) { byte[] b = new byte[1 << 16]; int n; while ((n = i.read(b)) > 0) o.write(b, 0, n); s.fsync(o); }
            Intent back = new Intent(c, UpdateReceiver.class).setAction(STATUS).setPackage(c.getPackageName());
            s.commit(PendingIntent.getBroadcast(c, id, back, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
        } catch (IOException | RuntimeException e) { try { pi.abandonSession(id); } catch (RuntimeException ignored) { } throw e; }
        Log.i(TAG, "handed version " + prefs(c).getString("version", "") + " to Android");
    }
    /** Install only when nobody is using the app and Android won't have to ask. */
    static boolean installQuietly(Context c) {
        if (!ready(c) || !auto(c) || !allowed(c) || !silent() || visible || busy || prefs(c).getBoolean("tap", false)) return false;
        try { install(c); return true; } catch (Exception e) { Log.w(TAG, "install", e); return false; }
    }
    static void needsTap(Context c, boolean yes) { prefs(c).edit().putBoolean("tap", yes).apply(); tell(c, now, done); }
    /** The new version is in: tidy up after the old one. */
    static void arrived(Context c) { File[] l = dir(c).listFiles(); if (l != null) for (File f : l) f.delete(); prefs(c).edit().remove("version").remove("seen").remove("tap").remove("looked").apply(); now = "idle"; if (auto(c)) plan(c); }
    static void failed(Context c, boolean drop) { if (drop) { apk(c).delete(); prefs(c).edit().remove("version").remove("looked").apply(); } tell(c, "idle", 0); }

    // ---- when -------------------------------------------------------------------------------------
    /** Look twice a day, on Wi-Fi, whether or not the app has been opened. */
    static void plan(Context c) {
        JobScheduler j = c.getSystemService(JobScheduler.class); if (j.getPendingJob(LOOK) != null) return;
        j.schedule(new JobInfo.Builder(LOOK, new ComponentName(c, UpdateJob.class)).setPeriodic(12 * 3600_000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED).setRequiresBatteryNotLow(true).build());
    }
    /** Called when the app leaves the screen: if it stays away for a while, the update goes in. */
    static void left(Context c) {
        visible = false; if (!ready(c) || !auto(c) || !allowed(c) || !silent()) return;
        c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(INSTALL, new ComponentName(c, UpdateJob.class)).setMinimumLatency(SETTLE).setOverrideDeadline(SETTLE * 6).build());
    }
    static void back(Context c) { visible = true; c.getSystemService(JobScheduler.class).cancel(INSTALL); }
}
