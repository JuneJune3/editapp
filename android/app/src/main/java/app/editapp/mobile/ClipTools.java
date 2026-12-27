package app.editapp.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import com.yausername.youtubedl_common.utils.ZipUtils;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * The two big parts that link downloads need (Python for yt-dlp, and FFmpeg). They used to be packed into the app, where
 * most people never use them. Now they're fetched the first time someone pastes a link, from one fixed commit of
 * youtubedl-android, and only kept if their SHA-256 is exactly the one written here.
 */
final class ClipTools {
    interface Progress { void at(long done, long total); }
    static final class Stopped extends IOException { Stopped() { super("cancelled"); } }
    static volatile boolean stop = false;
    private static final String FROM = "https://raw.githubusercontent.com/yausername/youtubedl-android/d725d5c9a18c3a99a13ee0308bf78275dc310760/";
    private static final class Part {
        final String name, pref, path, sum; final long size;
        Part(String name, String pref, String path, long size, String sum) { this.name = name; this.pref = pref; this.path = path; this.size = size; this.sum = sum; }
    }
    private static Part[] parts(boolean arm) {
        String a = arm ? "arm64-v8a" : "x86_64";
        return new Part[] {
            new Part("python", "pythonLibVersion", "library/src/main/jniLibs/" + a + "/libpython.zip.so", arm ? 14305904 : 14302766, arm ? "7edecb6c9bd3a94456168d44911d8aea9f917bedef90c320a29500d92ac3eb62" : "27caa316e09681ada860fdb6b35c1914e541e266e674141361758ac127fe2f15"),
            new Part("ffmpeg", "ffmpegLibVersion", "ffmpeg/src/main/jniLibs/" + a + "/libffmpeg.zip.so", arm ? 35624931 : 38595503, arm ? "4664a895283f9f31786be39b0c484c1f96631f02c7c7f9c70a4a4a2da324a092" : "79a442979bfc0363fcdd7e47f75daf022891e84fc01f3fdd866af785d22321ef"),
        };
    }

    /** Puts both parts where the library looks for them. Phones that unpacked them with an older EditApp keep what they have. */
    static void ready(Context c, Progress on) throws Exception {
        stop = false;
        SharedPreferences lib = c.getSharedPreferences("youtubedl-android", Context.MODE_PRIVATE), mine = c.getSharedPreferences("clip-tools", Context.MODE_PRIVATE);
        File home = new File(c.getNoBackupFilesDir(), "youtubedl-android/packages"); Part[] all = parts(new File(c.getApplicationInfo().nativeLibraryDir).getName().startsWith("arm64"));
        boolean[] have = new boolean[all.length]; long total = 0, done = 0;
        for (int i = 0; i < all.length; i++) {
            Part p = all[i]; boolean there = new File(home, p.name + "/usr/lib").isDirectory();
            have[i] = there && (p.sum.equals(mine.getString(p.name, "")) || String.valueOf(p.size).equals(lib.getString(p.pref, ""))); if (!have[i]) total += p.size;
        }
        for (int i = 0; i < all.length; i++) {
            Part p = all[i];
            if (!have[i]) {
                File zip = new File(c.getCacheDir(), "clip-" + p.name + ".zip"), dir = new File(home, p.name), tmp = new File(home, p.name + ".new"); final long from = done, of = total;
                try {
                    get(FROM + p.path, zip, p, n -> on.at(from + n, of));
                    wipe(tmp); tmp.mkdirs(); ZipUtils.INSTANCE.unzip(zip, tmp); wipe(dir); if (!tmp.renameTo(dir)) throw new IOException("The tools couldn\u2019t be unpacked. Check that the phone has free space.");
                } finally { zip.delete(); wipe(tmp); }
                done += p.size; mine.edit().putString(p.name, p.sum).commit();
            } else mine.edit().putString(p.name, p.sum).commit();
            // the library compares this with the size of the packed file, which isn't in the app any more
            lib.edit().putString(p.pref, "0").commit();
        }
    }
    private interface Got { void at(long n); }
    private static void get(String url, File to, Part p, Got on) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection(); h.setConnectTimeout(15000); h.setReadTimeout(30000); h.setRequestProperty("Accept-Encoding", "identity");
        MessageDigest m = MessageDigest.getInstance("SHA-256"); long n = 0, said = 0;
        try {
            if (h.getResponseCode() != 200) throw new IOException("unable to download the tools");
            try (InputStream in = h.getInputStream(); OutputStream out = new FileOutputStream(to)) {
                byte[] b = new byte[1 << 16]; on.at(0);
                for (int k; (k = in.read(b)) > 0; ) { if (stop) throw new Stopped(); m.update(b, 0, k); out.write(b, 0, k); n += k; if (n > p.size) break; if (n - said > 400000) { said = n; on.at(n); } }
            }
        } catch (Stopped e) { throw e; } catch (IOException e) { if (String.valueOf(e.getMessage()).contains("ENOSPC")) throw new IOException("The phone is out of space. Free about 200 MB and try again."); throw new IOException("unable to download the tools"); } finally { h.disconnect(); }
        StringBuilder s = new StringBuilder(); for (byte x : m.digest()) s.append(String.format("%02x", x));
        if (!p.sum.contentEquals(s)) throw new IOException("The tools were damaged on the way, so they were thrown away. Try again.");
    }
    /** Deletes a folder without following links out of it. */
    private static void wipe(File f) {
        if (java.nio.file.Files.isDirectory(f.toPath(), java.nio.file.LinkOption.NOFOLLOW_LINKS)) { File[] l = f.listFiles(); if (l != null) for (File x : l) wipe(x); }
        f.delete();
    }
}
