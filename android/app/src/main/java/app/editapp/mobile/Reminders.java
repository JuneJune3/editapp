package app.editapp.mobile;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Says when it's time to post a clip, also with the app closed. The app hands over its whole plan each time it changes. */
public class Reminders extends BroadcastReceiver {
    private static final String CHANNEL = "posting", RING = "app.editapp.mobile.REMIND";
    private static final int MOST = 64;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("reminders", Context.MODE_PRIVATE); }
    private static PendingIntent alarm(Context c, int i, JSONObject o) {
        Intent n = new Intent(c, Reminders.class).setAction(RING).setData(Uri.parse("editapp-remind:" + i));
        if (o != null) n.putExtra("id", o.optString("id")).putExtra("title", o.optString("title"));
        return PendingIntent.getBroadcast(c, i, n, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static boolean allowed(Context c) { return c.getSystemService(NotificationManager.class).areNotificationsEnabled(); }

    /** @param list [{id, title, at}], where at is in milliseconds. Anything already past is left out by the app. */
    static void set(Context c, JSONArray list) { prefs(c).edit().putString("list", list.toString()).apply(); plan(c); }
    static void plan(Context c) {
        AlarmManager m = c.getSystemService(AlarmManager.class);
        JSONArray l;
        try { l = new JSONArray(prefs(c).getString("list", "[]")); } catch (JSONException e) { l = new JSONArray(); }
        boolean exact = Build.VERSION.SDK_INT < 31 || m.canScheduleExactAlarms();
        for (int i = 0; i < MOST; i++) {
            JSONObject o = l.optJSONObject(i);
            long at = o == null ? 0 : o.optLong("at");
            // a phone that was off rings for what it missed in the last hour, and stays quiet about older ones
            if (at < System.currentTimeMillis() - 3600_000L) { m.cancel(alarm(c, i, null)); continue; }
            PendingIntent p = alarm(c, i, o);
            if (exact) m.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p); else m.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
        }
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (!RING.equals(i.getAction())) { plan(c); return; }
        String id = i.getStringExtra("id"), title = i.getStringExtra("title");
        done(c, id);
        // the app shows its own message while it's open
        if (id == null || !allowed(c) || Updater.visible) return;
        NotificationManager n = c.getSystemService(NotificationManager.class);
        n.createNotificationChannel(new NotificationChannel(CHANNEL, "Time to post", NotificationManager.IMPORTANCE_HIGH));
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse("editapp://post/" + Uri.encode(id)), c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        n.notify(id, 1, new Notification.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_note).setColor(0xFFFF6B45).setContentTitle("Time to post").setContentText(title).setAutoCancel(true).setCategory(Notification.CATEGORY_REMINDER)
            .setContentIntent(PendingIntent.getActivity(c, id.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)).build());
        Log.i("EditAppRemind", "shown");
    }
    /** Take one out of the list, so a restart doesn't ring it twice. */
    private static void done(Context c, String id) {
        try {
            JSONArray l = new JSONArray(prefs(c).getString("list", "[]")), o = new JSONArray();
            for (int i = 0; i < l.length(); i++) o.put(l.getJSONObject(i).optString("id").equals(id) ? new JSONObject() : l.get(i));
            prefs(c).edit().putString("list", o.toString()).apply();
        } catch (JSONException ignored) { }
    }
}
