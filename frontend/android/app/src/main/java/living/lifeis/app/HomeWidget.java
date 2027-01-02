package living.lifeis.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The Life Is widget on an Android Home Screen: tonight's dinner (and tomorrow's) and what is still to buy. It draws the
 * picture the pages left (LifeIsWidget.java, frontend/src/device/homeWidget.js) with Life Is closed, and never opens the
 * encrypted database. A tap on dinner opens the Week, a tap on the groceries opens the list. It changes nothing.
 *
 * With no picture (the widget is off in Settings, or the person signed out) it says how to turn it on and shows nothing of theirs.
 * It is for the Home Screen only: on Android versions that can put widgets on the Lock Screen, res/xml-v36 says not to.
 */
public class HomeWidget extends AppWidgetProvider {
    private static final String NEXT_DAY = "living.lifeis.app.WIDGET_NEXT_DAY";
    /** What one line of the list takes, in dp, at the phone's ordinary text size. */
    private static final int LINE = 22;

    /** Draws every copy of the widget on the Home Screen again. */
    static void drawAll(Context context) {
        AppWidgetManager widgets = AppWidgetManager.getInstance(context);
        if (widgets == null) return;
        int[] ids = widgets.getAppWidgetIds(new ComponentName(context, HomeWidget.class));
        for (int id : ids) draw(context, widgets, id);
        if (ids.length > 0) wakeTomorrow(context);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager widgets, int[] ids) {
        for (int id : ids) draw(context, widgets, id);
        wakeTomorrow(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager widgets, int id, Bundle options) {
        draw(context, widgets, id);
    }

    @Override
    public void onDisabled(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms != null) alarms.cancel(nextDay(context));
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String what = intent.getAction();
        if (NEXT_DAY.equals(what) || Intent.ACTION_TIME_CHANGED.equals(what) || Intent.ACTION_TIMEZONE_CHANGED.equals(what)) drawAll(context);
    }

    private static PendingIntent nextDay(Context context) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, HomeWidget.class).setAction(NEXT_DAY), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** A minute past midnight the dinner changes. This never wakes a sleeping phone: it is done when the phone next wakes. */
    private static void wakeTomorrow(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms == null) return;
        Calendar at = Calendar.getInstance();
        at.add(Calendar.DATE, 1);
        at.set(Calendar.HOUR_OF_DAY, 0);
        at.set(Calendar.MINUTE, 1);
        at.set(Calendar.SECOND, 0);
        alarms.set(AlarmManager.RTC, at.getTimeInMillis(), nextDay(context));
    }

    private static void draw(Context context, AppWidgetManager widgets, int id) {
        JSONObject picture = null;
        String text = LifeIsWidget.picture(context);
        if (text != null) { try { picture = new JSONObject(text); } catch (JSONException odd) { /* drawn as if it were off */ } }

        Bundle options = widgets.getAppWidgetOptions(id);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // The phone says every size this copy can have (upright, on its side), and picks the right one by itself.
            ArrayList<SizeF> sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> views = new HashMap<>();
                for (SizeF size : sizes.subList(0, Math.min(sizes.size(), 16))) views.put(size, view(context, picture, Math.round(size.getWidth()), Math.round(size.getHeight())));
                widgets.updateAppWidget(id, new RemoteViews(views));
                return;
            }
        }
        boolean upright = context.getResources().getConfiguration().orientation != Configuration.ORIENTATION_LANDSCAPE;
        int wide = options.getInt(upright ? AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 180);
        int high = options.getInt(upright ? AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110);
        widgets.updateAppWidget(id, view(context, picture, wide, high));
    }

    /** One drawing of the widget, for a space this many dp wide and high. */
    private static RemoteViews view(Context context, JSONObject picture, int wide, int high) {
        if (picture == null) {
            RemoteViews off = new RemoteViews(context.getPackageName(), R.layout.home_widget_off);
            off.setOnClickPendingIntent(R.id.widget_root, open(context, "widgets", 1));
            return off;
        }
        boolean beside = wide >= 250 && high < 200;   // dinner on the left and the list on the right, or one under the other
        RemoteViews view = new RemoteViews(context.getPackageName(), beside ? R.layout.home_widget_wide : R.layout.home_widget_tall);
        JSONObject words = part(picture, "words");
        Paint paint = new Paint(context, part(picture, "look"));
        String today = day(0);
        float bigger = Math.max(1f, context.getResources().getConfiguration().fontScale);

        view.setOnClickPendingIntent(R.id.widget_root, open(context, "week", 2));
        view.setOnClickPendingIntent(R.id.widget_dinner, open(context, "week", 2));
        view.setOnClickPendingIntent(R.id.widget_buy, open(context, "groceries", 3));
        paint.fill(view, R.id.widget_paper, "page");

        // Dinner, by the phone's own day, so it is right the morning after without Life Is being opened.
        JSONArray dinners = picture.optJSONArray("dinners");
        view.setViewVisibility(R.id.widget_dinner, dinners == null ? View.GONE : View.VISIBLE);
        String tonight = dinner(dinners, today);
        boolean old = dinners != null && tonight == null;   // the week in the picture has passed
        view.setTextViewText(R.id.widget_dinner_word, words.optString("dinner"));
        view.setTextViewText(R.id.widget_dinner_name, old ? words.optString("old") : tonight == null || tonight.isEmpty() ? words.optString("noDinner") : tonight);
        paint.text(view, R.id.widget_dinner_word, "head");
        paint.text(view, R.id.widget_dinner_name, "title");
        String next = dinner(dinners, day(1));
        boolean roomForNext = high >= Math.round((beside ? 100 : 190) * bigger) && next != null && !next.isEmpty();
        view.setViewVisibility(R.id.widget_tomorrow, roomForNext ? View.VISIBLE : View.GONE);
        if (roomForNext) view.setTextViewText(R.id.widget_tomorrow, words.optString("tomorrow").replace("{dinner}", next));
        paint.text(view, R.id.widget_tomorrow, "text");

        // What is still to buy.
        JSONObject buy = picture.optJSONObject("buy");
        view.setViewVisibility(R.id.widget_buy, buy == null ? View.GONE : View.VISIBLE);
        if (buy != null) {
            JSONArray lines = buy.optJSONArray("lines");
            int count = buy.optInt("count");
            String many = count == 0 ? words.optString("nothing") : words.optString("toBuy").replace("{n}", String.format(Locale.getDefault(), "%d", count));
            // A picture from an earlier day says so: someone may have shopped since.
            String from = today.equals(picture.optString("day")) ? "" : words.optString("from");
            String said = from.isEmpty() ? many : many + " · " + from;
            view.setTextViewText(R.id.widget_buy_word, words.optString("groceries"));
            view.setTextViewText(R.id.widget_buy_count, said);
            paint.text(view, R.id.widget_buy_word, "head");
            paint.text(view, R.id.widget_buy_count, "text");
            int room = (int) ((high - (beside ? 64 : roomForNext ? 138 : 118) * bigger) / (LINE * bigger));
            List<String> shown = shown(lines, count, room, words);
            view.removeAllViews(R.id.widget_lines);
            for (String line : shown) {
                RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.home_widget_line);
                row.setTextViewText(R.id.widget_line, line);
                paint.text(row, R.id.widget_line, "text");
                view.addView(R.id.widget_lines, row);
            }
            view.setViewVisibility(R.id.widget_lines, shown.isEmpty() ? View.GONE : View.VISIBLE);

            // Nothing to buy takes a few words, so beside dinner they move up into its first line and dinner gets the whole width.
            if (beside) {
                boolean alone = count == 0 && dinners != null;
                view.setViewVisibility(R.id.widget_buy, alone ? View.GONE : View.VISIBLE);
                view.setViewVisibility(R.id.widget_nothing, alone ? View.VISIBLE : View.GONE);
                view.setTextViewText(R.id.widget_nothing, said);
                view.setOnClickPendingIntent(R.id.widget_nothing, open(context, "groceries", 3));
                paint.text(view, R.id.widget_nothing, "text");
            }
        }
        return view;
    }

    /** As many lines as fit. When some are left out, the last one says how many. */
    static List<String> shown(JSONArray lines, int count, int room, JSONObject words) {
        List<String> shown = new ArrayList<>();
        int have = lines == null ? 0 : lines.length();
        if (room < 1 || have == 0) return shown;
        int take = count <= room ? Math.min(have, count) : Math.min(have, room - 1);
        if (take == 0) return shown;   // room for only "and 9 more" says less than the count above it
        for (int i = 0; i < take; i++) shown.add(lines.optString(i));
        if (count > take) shown.add(words.optString("more").replace("{n}", String.format(Locale.getDefault(), "%d", count - take)));
        return shown;
    }

    private static JSONObject part(JSONObject of, String name) {
        JSONObject found = of == null ? null : of.optJSONObject(name);
        return found == null ? new JSONObject() : found;
    }

    /** That day's dinner, "" when none is planned, or null when the picture does not reach that day. */
    private static String dinner(JSONArray dinners, String day) {
        for (int i = 0; dinners != null && i < dinners.length(); i++) {
            JSONObject one = dinners.optJSONObject(i);
            if (one != null && day.equals(one.optString("day"))) return one.optString("dinner");
        }
        return null;
    }

    /** "2027-01-31", this many days from now, in the phone's own time. */
    private static String day(int ahead) {
        Calendar at = Calendar.getInstance();
        at.add(Calendar.DATE, ahead);
        return String.format(Locale.ROOT, "%04d-%02d-%02d", at.get(Calendar.YEAR), at.get(Calendar.MONTH) + 1, at.get(Calendar.DATE));
    }

    /** Opens Life Is at one of the pages device/main.jsx lets a widget open. */
    private static PendingIntent open(Context context, String page, int number) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("living.lifeis.app://open/" + page), context, MainActivity.class)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, number, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** The theme's colors, light or dark as Life Is is set. Left to the phone, Android 12 and up changes them by itself. */
    private static final class Paint {
        private final JSONObject light;
        private final JSONObject dark;
        private final boolean follows;
        private final boolean night;

        Paint(Context context, JSONObject look) {
            light = part(look, "light");
            dark = part(look, "dark");
            String mode = look.optString("mode");
            follows = !mode.equals("light") && !mode.equals("dark");
            night = follows ? (context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES : mode.equals("dark");
        }

        void text(RemoteViews view, int id, String name) { set(view, id, "setTextColor", name); }

        /** The widget's paper: a white rounded shape, colored in. */
        void fill(RemoteViews view, int id, String name) { set(view, id, "setColorFilter", name); }

        private void set(RemoteViews view, int id, String how, String name) {
            int day = color(light, name, name.equals("page") ? "#f1e5c8" : "#33291f");
            int dusk = color(dark, name, name.equals("page") ? "#2a190d" : "#fbf4e4");
            if (follows && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) view.setColorInt(id, how, day, dusk);
            else view.setInt(id, how, night ? dusk : day);
        }

        private static int color(JSONObject from, String name, String instead) {
            try { return Color.parseColor(from.optString(name, instead)); } catch (IllegalArgumentException odd) { return Color.parseColor(instead); }
        }
    }
}
