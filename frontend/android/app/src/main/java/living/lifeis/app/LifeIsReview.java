package living.lifeis.app;

import android.app.Activity;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;

/**
 * Asks Google Play to show its own rating box (Play In-App Review), and nothing else. The twin of LifeIsReview.swift.
 * When to ask is decided in the pages (frontend/src/device/askReview.js).
 *
 *   ask()  Google Play shows the box or not, as it likes, and does not say which, so this always answers the same.
 *          A phone without Google Play, or a copy not installed from it, shows nothing.
 */
@CapacitorPlugin(name = "LifeIsReview")
public class LifeIsReview extends Plugin {
    @PluginMethod
    public void ask(PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) { call.resolve(); return; }
        final ReviewManager reviews = ReviewManagerFactory.create(activity);
        reviews.requestReviewFlow().addOnCompleteListener(ready -> {
            if (!ready.isSuccessful() || activity.isFinishing()) { call.resolve(); return; }
            reviews.launchReviewFlow(activity, ready.getResult()).addOnCompleteListener(shown -> call.resolve());
        });
    }
}
