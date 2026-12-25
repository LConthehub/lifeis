package living.lifeis.watch;

import android.app.RemoteInput;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.widget.CheckBox;
import android.widget.TextView;

import androidx.wear.input.RemoteInputIntentHelper;

import org.json.JSONObject;

import java.util.Collections;
import java.util.List;

/**
 * The first screen: the grocery list, by aisle, then "Add a grocery item", then what is checked off. While something is
 * cooking the app opens on the step (CookActivity), on top of this one, and a row at the top here leads back to it.
 *
 * Adding uses the watch's own typing and speaking screen. Life Is does not listen.
 */
public class GroceryActivity extends Screen {
    private static final int ADD = 1;
    private static final String LINE = "line";
    /** Whether something was cooking when this was last drawn, so a dish opened on the phone brings its step up once. */
    private boolean cooking = false;

    @Override
    void draw() {
        Kept kept = link.kept;
        long now = System.currentTimeMillis();
        JSONObject dish = kept.dish(now);
        List<JSONObject> timers = kept.timers(now);
        boolean was = cooking;
        cooking = dish != null || !timers.isEmpty();

        all.setBackgroundColor(page());
        column.removeAllViews();
        column.setPadding(0, part(.11f), 0, part(.25f));

        if (cooking) put(press(dish == null ? word("timers", "Timers") : kept.count(dish), button(), 0xffffffff, this::cook), .62f, 0);

        if (!kept.heard()) {
            put(words(getString(R.string.turn_on), 15, text(), false), .8f, part(.1f));
            return;
        }
        put(words(word("groceries", "Groceries"), 13, text(), true), .6f, cooking ? dp(6) : 0);

        List<Kept.Line> open = kept.open();
        List<Kept.Line> checked = kept.checked();
        String aisle = "";
        for (Kept.Line line : open) {
            if (!line.aisle.equals(aisle)) heading(line.aisle);
            aisle = line.aisle;
            line(line);
        }
        // Lines added here show at once, though they cannot be checked until the phone has them.
        for (String added : kept.adding()) put(words(added, 14, soft(), false), .8f, dp(6));
        if (open.isEmpty() && kept.adding().isEmpty()) put(words(word("noGroceries", "The grocery list is empty."), 14, text(), false), .8f, dp(8));
        if (link.waiting) {
            TextView note = words(word("waiting", "Saved. Your phone gets it when Life Is opens."), 13, mark(), false);
            note.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            put(note, .8f, dp(6));
        }
        if (kept.mayAdd()) put(press(word("addTitle", "Add a grocery item"), button(), 0xffffffff, this::ask), .86f, dp(8));
        if (!checked.isEmpty()) {
            heading(word("checked", "Checked off"));
            for (Kept.Line line : checked) line(line);
        }
        // The app was just opened, or a dish was just opened on the phone.
        if (cooking && !was) cook();
    }

    private void cook() { startActivity(new Intent(this, CookActivity.class)); }

    private void heading(String text) {
        if (!text.isEmpty()) put(words(text, 12, soft(), true), .7f, dp(8));
    }

    private void line(Kept.Line line) {
        CheckBox box = new CheckBox(this, null, 0, 0);
        box.setText(line.text);
        box.setTextSize(14);
        box.setTextColor(line.done ? soft() : text());
        box.setMaxLines(3);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setButtonDrawable(circle());
        box.setMinHeight(dp(48));   // after the circle: setting that makes the row only as tall as the circle
        box.setBackground(rounded(row()));
        box.setPadding(dp(10), dp(6), dp(12), dp(6));
        if (line.done) box.setPaintFlags(box.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
        box.setChecked(line.done);
        box.setClickable(true);
        box.setOnClickListener((view) -> {
            all.performHapticFeedback(HapticFeedbackConstants.CONFIRM);
            link.check(line.id, !line.done);
        });
        put(box, .86f, dp(5));
    }

    /** A gold ring, filled when the line is checked. */
    private Drawable circle() {
        StateListDrawable both = new StateListDrawable();
        both.addState(new int[] { android.R.attr.state_checked }, ring(true));
        both.addState(new int[0], ring(false));
        return both;
    }

    private Drawable ring(boolean full) {
        GradientDrawable ring = new GradientDrawable();
        ring.setShape(GradientDrawable.OVAL);
        ring.setSize(dp(18), dp(18));
        ring.setStroke(dp(2), mark());
        ring.setColor(full ? mark() : 0);
        return new InsetDrawable(ring, dp(14), 0, 0, 0);   // clear of the row's round end
    }

    // ---------- adding ----------

    private void ask() {
        String title = word("addTitle", "Add a grocery item");
        Intent intent = RemoteInputIntentHelper.createActionRemoteInputIntent();
        RemoteInputIntentHelper.putRemoteInputsExtra(intent, Collections.singletonList(new RemoteInput.Builder(LINE).setLabel(title).build()));
        RemoteInputIntentHelper.putTitleExtra(intent, title);
        try { startActivityForResult(intent, ADD); } catch (ActivityNotFoundException none) { /* a watch with no way to type */ }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Bundle said = request == ADD && data != null ? RemoteInput.getResultsFromIntent(data) : null;
        CharSequence text = said == null ? null : said.getCharSequence(LINE);
        if (text != null) link.add(text.toString());
    }
}
