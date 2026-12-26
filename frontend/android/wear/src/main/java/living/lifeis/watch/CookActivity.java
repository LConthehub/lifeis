package living.lifeis.watch;

import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * The cooking remote: the open step of the dish the phone is cooking, a big Next step, Back, the step's own timer, and the
 * timers that are running. What the step uses is below it. Timers belong to the phone, whose own "Timer done" notice also
 * reaches the watch; while this screen is showing, the watch taps the wrist itself too.
 */
public class CookActivity extends Screen {
    private final Handler clock = new Handler(Looper.getMainLooper());
    private final Map<String, TextView> counting = new HashMap<>();
    /** Timers whose end was already felt. */
    private final Set<String> ended = new HashSet<>();
    private LinearLayout bar;
    private Button back;
    private Button next;
    private String showing = "";

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_HORIZONTAL);
        bar.setPadding(0, dp(4), 0, part(.115f));
        back = press("‹", row(), text(), () -> go(-1));
        back.setTextSize(20);
        back.setPadding(0, 0, 0, dp(3));
        next = press("", button(), 0xffffffff, () -> go(1));
        next.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        next.setMaxLines(1);
        next.setAutoSizeTextTypeUniformWithConfiguration(10, 14, 1, TypedValue.COMPLEX_UNIT_SP);
        bar.addView(back, new LinearLayout.LayoutParams(dp(48), dp(48)));
        LinearLayout.LayoutParams wide = new LinearLayout.LayoutParams(part(.46f), dp(48));
        wide.setMarginStart(dp(6));
        bar.addView(next, wide);
        all.addView(bar, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        // The watch asks the person once whether Life Is may show its icon on the watch face (Glance.java).
        if (saved == null && Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] asked, int[] answers) {
        super.onRequestPermissionsResult(code, asked, answers);
        Glance.show(this, link.kept);
    }

    @Override
    protected void onResume() {
        long now = System.currentTimeMillis();
        for (JSONObject timer : link.kept.timers(now)) if (timer.optLong("ends") <= now) ended.add(timer.optString("id"));
        super.onResume();
        tick();
    }

    @Override
    protected void onPause() {
        clock.removeCallbacksAndMessages(null);
        super.onPause();
    }

    private void go(int by) {
        if (link.move(by)) all.performHapticFeedback(HapticFeedbackConstants.CONFIRM);
    }

    @Override
    void draw() {
        long now = System.currentTimeMillis();
        JSONObject dish = link.kept.dish(now);
        List<JSONObject> timers = link.kept.timers(now);
        List<JSONObject> steps = dish == null ? null : Kept.steps(dish);
        int at = dish == null ? 0 : Kept.index(dish);
        JSONObject step = steps == null || steps.isEmpty() ? null : steps.get(at);

        // Another step starts at its top. The same step drawn again stays where it was scrolled.
        String place = dish == null ? "" : dish.optInt("id") + "." + at;
        if (!place.equals(showing)) scroll.scrollTo(0, 0);
        showing = place;

        all.setBackgroundColor(page());
        column.removeAllViews();
        counting.clear();
        column.setPadding(0, part(.09f), 0, step == null ? part(.25f) : part(.12f) + dp(56));

        if (dish != null) {
            if (link.kept.dishCount() > 1) {
                Button other = press(dish.optString("title") + " ›", row(), mark(), () -> link.nextDish());
                other.setMaxLines(1);
                other.setEllipsize(TextUtils.TruncateAt.MIDDLE);
                other.setContentDescription(dish.optString("title") + ". " + word("otherDish", "Next dish"));
                put(other, .6f, 0);
            } else {
                put(oneLine(dish.optString("title")), .56f, 0);
            }
        }
        if (step != null) put(words(link.kept.count(dish), 12, soft(), false), .66f, 0);

        // The open step's own timer has no name: its step is right below. The others say theirs.
        for (JSONObject timer : timers) {
            boolean own = step != null && timer.optInt("dish") == dish.optInt("id") && timer.optInt("p", -1) == step.optInt("p");
            TextView left = words("", own || step == null ? 27 : 16, mark(), true);
            counting.put(timer.optString("id"), left);
            put(left, .8f, 0);
            if (!own) put(oneLine(timer.optString("label")), .8f, 0);
        }

        if (step != null) {
            if (!step.isNull("head") && !step.optString("head").isEmpty()) put(words(step.optString("head"), 12, soft(), true), .8f, dp(2));
            put(words(step.optString("text"), 16, text(), false), .82f, dp(4));
            JSONArray uses = step.optJSONArray("uses");
            for (int i = 0; uses != null && i < uses.length(); i++) put(words(uses.optString(i), 13, soft(), false), .78f, dp(i == 0 ? 6 : 2));
            if (step.optInt("min") > 0) {
                String start = step.isNull("tl") ? "" : step.optString("tl");
                put(press(start.isEmpty() ? word("timer", "Timer") : start, row(), text(), () -> {
                    all.performHapticFeedback(HapticFeedbackConstants.CONFIRM);
                    link.startTimer();
                }), .78f, dp(8));
            }
            if (at == steps.size() - 1) put(words(word("last", "That is the last step."), 13, soft(), false), .78f, dp(6));
        } else if (dish != null) {
            put(words(word("noSteps", "This recipe has no steps."), 15, text(), false), .8f, dp(8));
        } else if (timers.isEmpty()) {
            put(words(word("idle", "Start cooking a recipe on your phone. Its steps show here."), 15, text(), false), .8f, part(.14f));
        }
        if (!link.note.isEmpty()) {
            TextView note = words(link.note, 13, mark(), false);
            note.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            put(note, .78f, dp(6));
        }

        bar.setVisibility(step == null ? View.GONE : View.VISIBLE);
        bar.setBackgroundColor(page());
        paint(back, row(), text(), at > 0);
        back.setContentDescription(word("back", "Back"));
        paint(next, button(), 0xffffffff, steps != null && at < steps.size() - 1);
        next.setText(word("next", "Next step"));
        count(now);
    }

    private TextView oneLine(String text) {
        TextView view = words(text, 12, soft(), false);
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    private void paint(Button button, int back, int front, boolean can) {
        button.setBackground(rounded(back));
        button.setTextColor(front);
        button.setEnabled(can);
        button.setAlpha(can ? 1f : .4f);
    }

    // ---------- counting down ----------

    private void tick() {
        long now = System.currentTimeMillis();
        List<JSONObject> timers = link.kept.timers(now);
        boolean over = false;
        for (JSONObject timer : timers) if (timer.optLong("ends") <= now && ended.add(timer.optString("id"))) over = true;
        if (over) {
            Vibrator wrist = getSystemService(Vibrator.class);
            if (wrist != null) wrist.vibrate(VibrationEffect.createWaveform(new long[] { 0, 300, 150, 300, 150, 300 }, -1));
        }
        if (timers.size() != counting.size()) draw(); else count(now);   // one that ended a minute ago goes away
        clock.postDelayed(this::tick, 1000 - now % 1000);
    }

    private void count(long now) {
        for (JSONObject timer : link.kept.timers(now)) {
            TextView view = counting.get(timer.optString("id"));
            if (view == null) continue;
            long left = (timer.optLong("ends") - now + 999) / 1000;
            view.setText(left <= 0 ? word("done", "Timer done") : left >= 3600
                ? String.format(Locale.ROOT, "%d:%02d:%02d", left / 3600, left / 60 % 60, left % 60)
                : String.format(Locale.ROOT, "%d:%02d", left / 60, left % 60));
        }
    }
}
