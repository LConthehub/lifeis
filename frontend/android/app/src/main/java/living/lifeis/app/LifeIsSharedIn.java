package living.lifeis.app;

import android.content.Intent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * "Share, then Life Is" from a browser or another app: a recipe page's address, or a recipe's words. The pages ask for it
 * (frontend/src/device/sharedIn.js) and open it as a draft.
 *
 *   take()    answers { text } with what was shared, once, or nothing. (The iPhone's may keep several, and says how many are left.)
 *   "shared"  is said when something arrives while Life Is is open.
 *
 * It is held in memory only and never written down. Nothing is read from the web and nothing is saved here.
 */
@CapacitorPlugin(name = "LifeIsSharedIn")
public class LifeIsSharedIn extends Plugin {
    /** Plenty for a long recipe, and a limit on what another app can hand over. */
    private static final int MOST = 20_000;
    private String held = null;

    @Override
    public void load() {
        Intent first = getActivity().getIntent();
        // Opened again from the recent apps, Android repeats the old intent: that recipe was already taken.
        if (first != null && (first.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) hold(first);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (hold(intent)) notifyListeners("shared", new JSObject());
    }

    private synchronized boolean hold(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction())) return false;
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (text == null || text.toString().trim().isEmpty()) return false;
        held = text.length() > MOST ? text.subSequence(0, MOST).toString() : text.toString();
        intent.removeExtra(Intent.EXTRA_TEXT);   // so the same recipe never comes back when Android makes the screen again
        return true;
    }

    @PluginMethod
    public synchronized void take(PluginCall call) {
        JSObject answer = new JSObject();
        if (held != null) answer.put("text", held);
        held = null;
        call.resolve(answer);
    }
}
