package living.lifeis.tv;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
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
  static final long CODE_LIVES_MS = 10 * 60 * 1000;
  static final int TRIES = 5;
  private WebView web;
  private SharedPreferences prefs;
  private Hub hub;
  private final Handler ui = new Handler(Looper.getMainLooper());
  private boolean ready = false;
  // The pairing code is short and does not last: 10 minutes, 5 tries, then a new one. It only carries the long key to a phone.
  private boolean pairing = false;
  private String code = null;
  private long expires = 0;
  private int tries = 0;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    prefs = getSharedPreferences("tv", MODE_PRIVATE);
    if (prefs.getString("key", null) == null) openPairing();
    web = new WebView(this);
    web.setBackgroundColor(Color.rgb(43, 27, 18));
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setBlockNetworkLoads(true); // the page is local and never calls out
    s.setAllowFileAccess(true);
    s.setMediaPlaybackRequiresUserGesture(false); // lets the page beep when a timer ends
    web.setWebViewClient(new WebViewClient() {
      @Override public void onPageFinished(WebView view, String url) { ready = true; push(); }
    });
    setContentView(web);
    web.loadUrl("file:///android_asset/tv.html");
    hub = new Hub(PORT, this);
    hub.start();
  }

  private synchronized void openPairing() {
    code = Lock.newCode();
    expires = System.currentTimeMillis() + CODE_LIVES_MS;
    tries = 0;
    pairing = true;
  }

  private String address() {
    try {
      for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces()))
        for (InetAddress a : Collections.list(n.getInetAddresses()))
          if (!a.isLoopbackAddress() && a instanceof Inet4Address) return a.getHostAddress();
    } catch (Exception e) { /* no network */ }
    return "";
  }

  /** Hands the page everything it shows: the pairing words while pairing is open, and the last copy with when it came. */
  private void push() {
    if (!ready) return;
    try {
      JSONObject o = new JSONObject();
      o.put("address", address());
      o.put("code", pairingCode() != null ? Lock.show(pairingCode()) : "");
      o.put("pairing", pairingCode() != null);
      o.put("paired", prefs.getString("key", null) != null);
      o.put("receivedAt", prefs.getLong("at", 0));
      String words = prefs.getString("words", null);
      if (words != null) o.put("copy", new JSONObject(words).getJSONObject("data"));
      final String js = "window.tv && window.tv.set(" + o.toString() + ")";
      ui.post(new Runnable() { public void run() { web.evaluateJavascript(js, null); } });
    } catch (Exception e) { /* a bad copy is not shown */ }
  }

  @Override protected void onResume() { super.onResume(); push(); ui.postDelayed(tick, 30000); }
  @Override protected void onPause() { super.onPause(); ui.removeCallbacks(tick); }
  private final Runnable tick = new Runnable() {
    public void run() {
      if (pairing && System.currentTimeMillis() > expires) openPairing(); // an open panel never sits on a dead code
      push();
      ui.postDelayed(this, 30000);
    }
  };

  @Override public boolean dispatchKeyEvent(KeyEvent e) {
    if (e.getAction() == KeyEvent.ACTION_UP) {
      int k = e.getKeyCode();
      boolean hasKey = prefs.getString("key", null) != null;
      if (!pairing && hasKey && cooking() && press(k)) return true;
      if (k == KeyEvent.KEYCODE_MENU) {
        if (pairing && hasKey) pairing = false; else openPairing();
        push(); return true;
      }
      if (pairing && (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER)) { openPairing(); push(); return true; }
      if (pairing && (k == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || k == KeyEvent.KEYCODE_MEDIA_PLAY)) {
        // Forget every phone: a new long key is made when the next one pairs, so the old phones stop working.
        prefs.edit().remove("key").remove("words").putLong("at", 0).apply();
        openPairing(); push(); return true;
      }
    }
    return super.dispatchKeyEvent(e);
  }

  @Override protected void onDestroy() { hub.stop(); super.onDestroy(); }

  // --- Hub.Owner ---
  @Override public synchronized String pairingCode() { return pairing && System.currentTimeMillis() <= expires ? code : null; }
  @Override public byte[] key() { String k = prefs.getString("key", null); return k == null ? null : Lock.unbase64(k); }
  @Override public synchronized void paired(byte[] key) {
    prefs.edit().putString("key", Lock.base64(key)).apply();
    pairing = false; code = null;
    push();
  }
  @Override public synchronized void badTry() {
    tries++;
    if (tries >= TRIES) openPairing(); // too many wrong tries: the code is gone and a new one is shown
    push();
  }
  // Remote buttons pressed while a dish is open: kept until the phone asks. The phone owns the dish, so the TV only passes them on.
  private final java.util.ArrayList<String> buttons = new java.util.ArrayList<String>();
  private boolean cooking() {
    try {
      String w = prefs.getString("words", null);
      return w != null && new JSONObject(w).getJSONObject("data").optJSONObject("cooking") != null;
    } catch (Exception e) { return false; }
  }
  @Override public synchronized String takeButtons() {
    String out = new org.json.JSONArray(buttons).toString();
    buttons.clear();
    return out;
  }
  private synchronized boolean press(int k) {
    String b = null;
    if (k == KeyEvent.KEYCODE_DPAD_RIGHT || k == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD || k == KeyEvent.KEYCODE_MEDIA_NEXT) b = "next";
    else if (k == KeyEvent.KEYCODE_DPAD_LEFT || k == KeyEvent.KEYCODE_MEDIA_REWIND || k == KeyEvent.KEYCODE_MEDIA_PREVIOUS) b = "back";
    else if (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER) b = "ok";
    if (b == null) return false;
    if (buttons.size() < 20) buttons.add(b);
    return true;
  }
  @Override public String name() { return Build.MANUFACTURER + " " + Build.MODEL; }
  @Override public long lastSeq() { return prefs.getLong("seq", 0); }
  @Override public void got(String words, long seq) {
    // A partial copy (just the cooking step, or a copy without photos) keeps what the TV already has for the other parts.
    try {
      JSONObject now = new JSONObject(words);
      JSONObject data = now.getJSONObject("data");
      String old = prefs.getString("words", null);
      if (old != null) {
        JSONObject was = new JSONObject(old).getJSONObject("data");
        java.util.Iterator<String> keys = was.keys();
        while (keys.hasNext()) { String k = keys.next(); if (!data.has(k)) data.put(k, was.get(k)); }
      }
      JSONObject cooking = data.optJSONObject("cooking");
      if (cooking != null && data.has("cooking") && cooking.optLong("rx", 0) == 0) cooking.put("rx", System.currentTimeMillis()); // the timers count from now on this TV's clock
      words = now.toString();
    } catch (Exception e) { /* keep what came */ }
    prefs.edit().putString("words", words).putLong("seq", seq).putLong("at", System.currentTimeMillis()).apply();
    push();
  }
}
