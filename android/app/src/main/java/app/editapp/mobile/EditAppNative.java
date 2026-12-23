package app.editapp.mobile;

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
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ConcurrentHashMap;

/** The few things a web page can't do by itself: save a video or photo to the gallery, share it, keep the screen on. */
@CapacitorPlugin(name = "EditAppNative")
public class EditAppNative extends Plugin {
    private static class Job { Uri uri; OutputStream out; String mime; }
    private final ConcurrentHashMap<Integer, Job> jobs = new ConcurrentHashMap<>();
    private int next = 1;

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name", "EditApp.mp4").replaceAll("[\\\\/:*?\"<>|]", " ");
        String mime = call.getString("mime", "video/mp4");
        boolean photo = mime.startsWith("image/");
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, (photo ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_MOVIES) + "/EditApp");
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        ContentResolver r = getContext().getContentResolver();
        Job j = new Job();
        j.mime = mime;
        try {
            j.uri = r.insert(photo ? MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) : MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            if (j.uri == null) throw new IOException("no uri");
            j.out = r.openOutputStream(j.uri);
            if (j.out == null) throw new IOException("no stream");
        } catch (Exception e) {
            if (j.uri != null) r.delete(j.uri, null, null);
            call.reject((photo ? "The photo" : "The video") + " couldn\u2019t be saved. Check that the phone has free space.");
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
        if (!MediaStore.AUTHORITY.equals(u.getAuthority())) { call.reject("That video can\u2019t be shared."); return; }
        Intent i = new Intent(Intent.ACTION_SEND).setType(call.getString("mime", "video/mp4")).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().startActivity(Intent.createChooser(i, null));
        call.resolve();
    }

    @PluginMethod
    public void awake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
        call.resolve();
    }
}
