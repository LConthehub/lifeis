package living.lifeis.app;

import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.wearable.CapabilityClient;
import com.google.android.gms.wearable.CapabilityInfo;
import com.google.android.gms.wearable.MessageClient;
import com.google.android.gms.wearable.MessageEvent;
import com.google.android.gms.wearable.Node;
import com.google.android.gms.wearable.Wearable;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.GZIPOutputStream;

/**
 * The phone's side of the Android watch app (the watch app is in frontend/android/wear). The pages call it through
 * frontend/src/device/watchCook.js and watchHome.js, by the same names as the iPhone's LifeIsWatch.swift:
 *
 *   show({ cook, watch })  hands the watch what cooking mode is showing, as one piece of JSON text. With `watch` false
 *                          nothing goes. (`lock` is the iPhone's Lock Screen and means nothing here.)
 *   showHome({ home })     hands the watch the grocery list.
 *   event "fromWatch"      what the person did on the watch: a step moved, a timer to start, a check, an added line.
 *
 * It uses Google's own link between a phone and its watch (the Wear OS "Data Layer", in Google Play services). When the
 * two are apart that link can go through Google's servers, so everything here is sent only to a watch that says it is
 * directly connected (isNearby), and only as messages, which are not kept. Away from the phone the watch keeps what it
 * last got, and asks again when it is back.
 *
 * Nothing private is written to the phone here: only whether the watch still has to be emptied. Never run on a real
 * phone and watch yet.
 */
@CapacitorPlugin(name = "LifeIsWatch")
public class LifeIsWatch extends Plugin implements MessageClient.OnMessageReceivedListener, CapabilityClient.OnCapabilityChangedListener {
    private static final String WATCH = "lifeis_watch";   // wear/src/main/res/values/wear.xml
    private static final String COOK = "/life-is/cook";
    private static final String HOME = "/life-is/home";
    private static final String GOT = "/life-is/got";
    private static final String HELLO = "/life-is/hello";
    private static final String DID = "/life-is/did";
    /** Google says a message should be no larger than about 100 KB. Squeezed, even long recipes are far below it. */
    private static final int MOST = 95_000;

    /** The newest pictures, by path. */
    private final Map<String, String> newest = new HashMap<>();
    /** The ones the watch has not been handed yet. */
    private final Map<String, String> waiting = new HashMap<>();
    /** The names of the last messages from the watch, so one sent twice is used once. */
    private final ArrayDeque<String> heard = new ArrayDeque<>();

    @Override
    public void load() {
        try {
            Wearable.getMessageClient(getContext()).addListener(this);
            Wearable.getCapabilityClient(getContext()).addListener(this, WATCH);
        } catch (RuntimeException none) { return; /* no Google Play services: there is no watch */ }
        // Signed out, or turned off, while the watch was away: it is emptied now, unless the pages say something newer first.
        if (notes().getBoolean("empty", false)) {
            String nothing = "{\"at\":" + System.currentTimeMillis() + "}";
            hand(COOK, nothing);
            hand(HOME, nothing);
        }
    }

    @Override
    protected void handleOnResume() { push(); }

    @Override
    protected void handleOnDestroy() {
        try {
            Wearable.getMessageClient(getContext()).removeListener(this);
            Wearable.getCapabilityClient(getContext()).removeListener(this);
        } catch (RuntimeException none) { /* never listened */ }
    }

    @PluginMethod
    public void show(PluginCall call) {
        String cook = call.getString("cook");
        if (cook == null) { call.reject("Nothing to show."); return; }
        if (Boolean.TRUE.equals(call.getBoolean("watch", false))) main(() -> hand(COOK, cook));
        call.resolve();
    }

    @PluginMethod
    public void showHome(PluginCall call) {
        String home = call.getString("home");
        if (home == null) { call.reject("Nothing to show."); return; }
        main(() -> {
            notes().edit().putBoolean("empty", empty(home)).apply();
            hand(HOME, home);
        });
        call.resolve();
    }

    private void main(Runnable work) { getBridge().executeOnMainThread(work); }

    private SharedPreferences notes() { return getContext().getSharedPreferences("lifeis_watch", Context.MODE_PRIVATE); }

    private static boolean empty(String home) {
        try {
            JSONArray lines = new JSONObject(home).optJSONArray("groceries");
            return lines == null || lines.length() == 0;
        } catch (JSONException unreadable) { return true; }
    }

    // ---------- to the watch ----------

    private void hand(String path, String text) {
        newest.put(path, text);
        waiting.put(path, text);
        push();
    }

    /** Sends what the watch has not been handed yet. With no watch close by it waits for one, or for the app to be opened again. */
    private void push() {
        if (waiting.isEmpty()) return;
        try {
            Wearable.getCapabilityClient(getContext()).getCapability(WATCH, CapabilityClient.FILTER_REACHABLE).addOnSuccessListener((found) -> {
                for (Node node : found.getNodes()) {
                    if (!node.isNearby()) continue;
                    for (Map.Entry<String, String> one : new HashMap<>(waiting).entrySet()) send(node, one.getKey(), one.getValue());
                }
            }).addOnFailureListener((none) -> { /* no watch, or no Google Play services */ });
        } catch (RuntimeException none) { /* the same */ }
    }

    private void send(Node node, String path, String text) {
        byte[] data = squeeze(text);
        if (data == null || data.length > MOST) return;
        Wearable.getMessageClient(getContext()).sendMessage(node.getId(), path, data).addOnSuccessListener((sent) -> {
            if (text.equals(waiting.get(path))) waiting.remove(path);
            if (HOME.equals(path) && empty(text) && text.equals(newest.get(path))) notes().edit().putBoolean("empty", false).apply();
        });
    }

    private static byte[] squeeze(String text) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (GZIPOutputStream zip = new GZIPOutputStream(out)) {
            zip.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (IOException odd) { return null; }
        return out.toByteArray();
    }

    /** The watch came back, or its app was just installed: what it missed goes now. */
    @Override
    public void onCapabilityChanged(CapabilityInfo info) {
        waiting.putAll(newest);
        push();
    }

    // ---------- from the watch ----------

    @Override
    public void onMessageReceived(MessageEvent event) {
        if (HELLO.equals(event.getPath())) {   // the watch app was opened
            waiting.putAll(newest);
            push();
            return;
        }
        if (!DID.equals(event.getPath())) return;
        // Until the pages listen (the app is still starting, or the watch is turned off) nothing is answered, and the watch keeps it.
        if (!hasListeners("fromWatch")) return;
        JSObject message;
        try { message = new JSObject(new String(event.getData(), StandardCharsets.UTF_8)); } catch (JSONException unreadable) { return; }
        String n = message.optString("n");
        if (n.isEmpty()) return;
        if (!heard.contains(n)) {
            heard.add(n);
            if (heard.size() > 300) heard.remove();
            notifyListeners("fromWatch", message);
        }
        Wearable.getMessageClient(getContext()).sendMessage(event.getSourceNodeId(), GOT, n.getBytes(StandardCharsets.UTF_8));
    }
}
