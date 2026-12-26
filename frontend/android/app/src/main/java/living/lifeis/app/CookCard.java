package living.lifeis.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The card that shows cooking on the Lock Screen: one notification that stays, makes no sound, and counts the timer down
 * by itself while the app sleeps. On Android 16 and up it asks to be a "Live Update", which puts the timer (or "3/8") at
 * the top of the screen. The phone decides, and the person can turn that off in the phone's own settings.
 *
 * What it says comes from the pages (frontend/src/device/cookCard.js), already without names if the person hid them. That is
 * why the Lock Screen may show all of it (VISIBILITY_PUBLIC). The timer's own "Timer done" notice is not made here
 * (phoneReminders.js).
 *
 * Swiped away, it stays away until the next time cooking starts, as Google asks. If the app is closed for good, the card
 * goes by itself 3 hours after the last change or the last timer.
 */
final class CookCard {
    private static final int ID = 5000;   // phoneReminders.js uses 1001 to 4199
    private static final String CHANNEL = "cooking";
    private static final String TICK = "living.lifeis.app.COOK_TICK";
    private static final String GONE = "living.lifeis.app.COOK_GONE";
    private static final long STALE = 3 * 60 * 60 * 1000L;
    private static final long MINUTE = 60 * 1000L;

    /** The person swiped the card away during this cooking. */
    private static boolean dismissed = false;
    /** When Android takes the card away by itself, which is not the person's doing. */
    private static long until = Long.MAX_VALUE;

    private CookCard() {}

    static synchronized void show(Context context, JSONObject card) throws JSONException {
        if (dismissed) return;
        NotificationManager notices = context.getSystemService(NotificationManager.class);
        if (notices == null) return;

        long now = System.currentTimeMillis();
        JSONArray timers = card.getJSONArray("timers");   // soonest first
        long ends = 0;
        for (int i = 0; i < timers.length() && ends == 0; i++) if (timers.getLong(i) > now) ends = timers.getLong(i);
        long last = timers.length() > 0 ? timers.getLong(timers.length() - 1) : 0;
        boolean cooking = card.getBoolean("cooking");
        boolean done = timers.length() > 0 && ends == 0;
        String text = card.optString("text");
        String dish = card.optString("dish");
        String all = text.isEmpty() || dish.isEmpty() ? text + dish : text + "\n" + dish;

        // Sound is off on the channel, so the card is quiet but still counts as one to show on the Lock Screen.
        NotificationChannel channel = new NotificationChannel(CHANNEL, card.getString("channel"), NotificationManager.IMPORTANCE_DEFAULT);
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        notices.createNotificationChannel(channel);

        Intent open = new Intent(context, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        long stays = cooking ? Math.max(now, last) + STALE - now : Math.max(now, last) + MINUTE - now;
        until = now + stays;

        NotificationCompat.Builder note = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher_foreground)   // the owner's own icon; Android draws its shape in one color
            .setContentTitle(done && !cooking ? card.getString("done") : card.getString("title"))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setRequestPromotedOngoing(true)
            .setTimeoutAfter(stays)
            .setContentIntent(PendingIntent.getActivity(context, ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setDeleteIntent(tell(context, GONE, null));
        try { note.setColor(Color.parseColor(card.optString("color"))); } catch (IllegalArgumentException odd) { /* the phone's own color */ }
        if (!all.isEmpty()) note.setContentText(text.isEmpty() ? dish : text).setStyle(new NotificationCompat.BigTextStyle().bigText(all));
        if (done && cooking) note.setSubText(card.getString("done"));
        if (ends > 0) {
            note.setWhen(ends).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true);
        } else {
            note.setShowWhen(false);
            if (!card.optString("chip").isEmpty()) note.setShortCriticalText(card.getString("chip"));
        }
        notices.notify(ID, note.build());

        // When this timer ends the app may be asleep: the card is drawn again then, with the next timer or "Timer done".
        // Android may be a little late with this. It needs no permission.
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms == null) return;
        PendingIntent tick = tell(context, TICK, card.toString());
        if (ends > 0) alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ends + 500, tick);
        else alarms.cancel(tick);
    }

    static synchronized void clear(Context context) {
        dismissed = false;
        stop(context);
        NotificationManager notices = context.getSystemService(NotificationManager.class);
        if (notices != null) notices.cancel(ID);
    }

    private static synchronized void gone(Context context) {
        if (System.currentTimeMillis() < until - 1000) dismissed = true;
        stop(context);
    }

    private static void stop(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms != null) alarms.cancel(tell(context, TICK, null));
    }

    private static PendingIntent tell(Context context, String what, String card) {
        Intent intent = new Intent(context, Heard.class).setAction(what);
        if (card != null) intent.putExtra("card", card);
        return PendingIntent.getBroadcast(context, ID, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Hears only from this app and Android: a timer on the card ended, or the card was swiped away. */
    public static class Heard extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (GONE.equals(intent.getAction())) { gone(context); return; }
            String card = intent.getStringExtra("card");
            if (!TICK.equals(intent.getAction()) || card == null) return;
            try { show(context, new JSONObject(card)); } catch (JSONException | RuntimeException problem) { /* the card stays as it was */ }
        }
    }
}
