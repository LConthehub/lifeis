package living.lifeis.watch;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * What the watch's two screens share: one column that scrolls (with a finger or the crown), kept clear of the round edge,
 * in the colors of the theme on the phone. No art.
 */
abstract class Screen extends Activity {
    Link link;
    LinearLayout column;
    ScrollView scroll;
    FrameLayout all;
    private final Runnable draw = this::draw;

    /** Fills the column again. Called when the screen comes up and each time something changes. */
    abstract void draw();

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        link = Link.of(this);
        column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        scroll = new ScrollView(this);
        scroll.setFocusable(true);
        scroll.setFocusableInTouchMode(true);   // the crown scrolls what has the focus
        scroll.setDefaultFocusHighlightEnabled(false);
        scroll.addView(column, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT));
        all = new FrameLayout(this);
        all.addView(scroll);
        setContentView(all);
    }

    @Override
    protected void onResume() {
        super.onResume();
        link.follow(draw);
        draw();
        scroll.requestFocus();
        link.hello();
    }

    @Override
    protected void onPause() {
        link.leave(draw);
        super.onPause();
    }

    // ---------- sizes, words and colors ----------

    int dp(float size) { return Math.round(size * getResources().getDisplayMetrics().density); }
    /** A part of the screen's width. */
    int part(float of) { return Math.round(getResources().getDisplayMetrics().widthPixels * of); }

    int page() { return color("page", "#2a190d"); }
    int text() { return color("text", "#fbf4e4"); }
    int soft() { return color("soft", "#e4cfa4"); }
    int button() { return color("button", "#8c5a33"); }
    int mark() { return color("mark", "#eead3e"); }
    int row() { return color("row", "#422a17"); }

    private int color(String key, String classic) {
        try { return Color.parseColor(link.kept.color(key, classic)); } catch (IllegalArgumentException odd) { return Color.parseColor(classic); }
    }

    String word(String key, String english) { return link.kept.word(key, english); }

    // ---------- pieces ----------

    TextView words(String text, float size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return view;
    }

    void put(View view, float width, int above) {
        LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(part(width), LinearLayout.LayoutParams.WRAP_CONTENT);
        size.topMargin = above;
        column.addView(view, size);
    }

    /** A rounded button at least 48dp tall. */
    Button press(String text, int back, int front, Runnable work) {
        Button button = new Button(this, null, 0, 0);
        button.setText(text);
        button.setTextSize(14);
        button.setTextColor(front);
        button.setGravity(Gravity.CENTER);
        button.setMinHeight(dp(48));
        button.setBackground(rounded(back));
        button.setPadding(dp(12), dp(6), dp(12), dp(6));
        button.setClickable(true);
        button.setOnClickListener((view) -> work.run());
        return button;
    }

    RippleDrawable rounded(int back) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(back);
        shape.setCornerRadius(dp(24));
        return new RippleDrawable(ColorStateList.valueOf(0x40ffffff), shape, null);
    }
}
