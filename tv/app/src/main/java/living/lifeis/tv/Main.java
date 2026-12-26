package living.lifeis.tv;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.Collections;
import org.json.JSONObject;

/**
 * Life Is TV: shows the copy of the week and the grocery list that a paired phone sends over the home network
 * (frontend/src/tvScreen.js). The screen is a local page (assets/tv.html) that never loads anything from the internet.
 * The app keeps the last copy so the TV still shows it, with its age, when the phone is away. Menu shows or hides the
 * pairing code; OK on that panel makes a new code.
 */
public class Main extends Activity implements Hub.Owner {
  static final int PORT = 8765;
  private WebView web;
  private SharedPreferences prefs;
  private Hub hub;
  private final Handler ui = new Handler(Looper.getMainLooper());
  private boolean ready = false;
  private boolean pairing = false;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    prefs = getSharedPreferences("tv", MODE_PRIVATE);
    if (prefs.getString("code", null) == null) prefs.edit().putString("code", Lock.newCode()).apply();
    web = new WebView(this);
    web.setBackgroundColor(Color.rgb(43, 27, 18));
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setBlockNetworkLoads(true); // the page is local and never calls out
    s.setAllowFileAccess(true);
    web.setWebViewClient(new WebViewClient() {
      @Override public void onPageFinished(WebView view, String url) { ready = true; push(); }
    });
    setContentView(web);
    web.loadUrl("file:///android_asset/tv.html");
    hub = new Hub(PORT, this);
    hub.start();
  }

  private String address() {
    try {
      for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces()))
        for (InetAddress a : Collections.list(n.getInetAddresses()))
          if (!a.isLoopbackAddress() && a instanceof Inet4Address) return a.getHostAddress();
    } catch (Exception e) { /* no network */ }
    return "";
  }

  /** Hands the page everything it shows: the pairing words, and the last copy with when it came. */
  private void push() {
    if (!ready) return;
    try {
      JSONObject o = new JSONObject();
      o.put("address", address() + ":" + PORT);
      o.put("code", Lock.show(prefs.getString("code", "")));
      o.put("pairing", pairing);
      o.put("receivedAt", prefs.getLong("at", 0));
      String words = prefs.getString("words", null);
      if (words != null) o.put("copy", new JSONObject(words).getJSONObject("data"));
      final String js = "window.tv && window.tv.set(" + o.toString() + ")";
      ui.post(new Runnable() { public void run() { web.evaluateJavascript(js, null); } });
    } catch (Exception e) { /* a bad copy is not shown */ }
  }

  @Override protected void onResume() { super.onResume(); push(); ui.postDelayed(tick, 30000); }
  @Override protected void onPause() { super.onPause(); ui.removeCallbacks(tick); }
  private final Runnable tick = new Runnable() { public void run() { push(); ui.postDelayed(this, 30000); } };

  @Override public boolean dispatchKeyEvent(KeyEvent e) {
    if (e.getAction() == KeyEvent.ACTION_UP) {
      int k = e.getKeyCode();
      if (k == KeyEvent.KEYCODE_MENU) { pairing = !pairing; push(); return true; }
      if (pairing && (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER)) {
        prefs.edit().putString("code", Lock.newCode()).putLong("seq", 0).remove("words").putLong("at", 0).apply();
        push(); return true;
      }
    }
    return super.dispatchKeyEvent(e);
  }

  @Override protected void onDestroy() { hub.stop(); super.onDestroy(); }

  // --- Hub.Owner ---
  @Override public String code() { return prefs.getString("code", ""); }
  @Override public long lastSeq() { return prefs.getLong("seq", 0); }
  @Override public void got(String words, long seq) {
    prefs.edit().putString("words", words).putLong("seq", seq).putLong("at", System.currentTimeMillis()).apply();
    pairing = false;
    push();
  }
}
