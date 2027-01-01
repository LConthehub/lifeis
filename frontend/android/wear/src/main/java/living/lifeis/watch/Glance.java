package living.lifeis.watch;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;

import androidx.core.app.NotificationCompat;
import androidx.wear.ongoing.OngoingActivity;
import androidx.wear.ongoing.Status;

import org.json.JSONObject;

/**
 * The small icon at the bottom of the watch face while something is cooking (Wear OS calls it an ongoing activity). The
 * watch goes back to its face after a while; a tap on the icon leads back to the step.
 *
 * Other people can see a watch face, so it says only "Step 3 of 8" and the timer that ends next: never a dish or a step.
 */
final class Glance {
    private static final int ID = 1;
    private static final String CHANNEL = "cooking";

    private Glance() {}

    static void show(Context context, Kept kept) {
        NotificationManager notices = context.getSystemService(NotificationManager.class);
        if (notices == null) return;
        long now = System.currentTimeMillis();
        JSONObject dish = kept.dish(now);
        if (dish != null && Kept.steps(dish).isEmpty()) dish = null;
        long ends = 0, last = 0;
        for (JSONObject timer : kept.timers(now)) {
            if (timer.optLong("ends") <= now) continue;
            if (ends == 0) ends = timer.optLong("ends");
            last = timer.optLong("ends");
        }
        if (dish == null && ends == 0) { notices.cancel(ID); return; }

        String title = kept.word("cooking", "Cooking");
        String text = dish == null ? kept.word("timer", "Timer") : kept.count(dish);
        notices.createNotificationChannel(new NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(context, ID, new Intent(context, CookActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder note = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher_foreground)   // the owner's own icon; Android draws its shape in one color
            .setContentTitle(title)
            .setContentText(text)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setLocalOnly(true)
            .setTimeoutAfter(dish == null ? last - now : Math.max(Kept.OLD_COOKING, last - now))
            .setContentIntent(open);
        Status.Builder status = new Status.Builder().addPart("step", new Status.TextPart(text));
        if (ends > 0) status.addTemplate("#step# #left#").addPart("left", new Status.TimerPart(SystemClock.elapsedRealtime() + ends - now));
        else status.addTemplate("#step#");
        new OngoingActivity.Builder(context, ID, note).setStaticIcon(R.mipmap.ic_launcher_foreground).setTouchIntent(open)
            .setStatus(status.build()).build().apply(context);
        try { notices.notify(ID, note.build()); } catch (SecurityException notAllowed) { /* the person said no: the app still works */ }
    }
}
