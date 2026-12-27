package living.lifeis.app;

import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Cooking on the Lock Screen: the pages (frontend/src/device/cookCard.js) say what the card reads, CookCard draws it.
 *
 *   show({ card })  shows the card, or changes the one showing. `card` is JSON text.
 *   clear()         takes it away.
 *
 * Nothing is sent by this code. It is used only while the person has "Cooking on the Lock Screen" on in Settings.
 * Never run on a real phone yet.
 */
@CapacitorPlugin(name = "LifeIsCooking")
public class LifeIsCooking extends Plugin {
    /** How long the pages have, once the app has started, to say something is cooking. */
    private static final long WAIT = 10_000;
    private volatile boolean heard = false;

    @Override
    public void load() {
        // A card left by an earlier run of the app (the phone closed it while a dish was open) is over.
        new Handler(Looper.getMainLooper()).postDelayed(() -> { if (!heard) CookCard.clear(getContext()); }, WAIT);
    }

    @PluginMethod
    public void show(PluginCall call) {
        String text = call.getString("card");
        if (text == null) { call.reject("Nothing to show."); return; }
        heard = true;
        try {
            CookCard.show(getContext(), new JSONObject(text));
            call.resolve();
        } catch (JSONException | RuntimeException problem) {
            call.reject("Cooking could not be shown on the Lock Screen.");
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        heard = true;
        CookCard.clear(getContext());
        call.resolve();
    }
}
