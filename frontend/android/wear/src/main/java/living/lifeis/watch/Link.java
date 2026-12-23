package living.lifeis.watch;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import com.google.android.gms.wearable.CapabilityClient;
import com.google.android.gms.wearable.Node;
import com.google.android.gms.wearable.Wearable;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.zip.GZIPInputStream;

/**
 * The watch's side of the link to the phone (the other side is LifeIsWatch.java in the phone app), and the one copy of
 * what is Kept. It is saved in the watch app's own private folder, so the grocery list is there at the store with the
 * phone app closed. Everything here runs on the main thread.
 *
 * Like the phone, the watch sends only to a phone that is directly connected (isNearby), so nothing goes by way of
 * Google's servers. A check or an added line waits here until the phone says it got it.
 */
final class Link {
    private static final String PHONE = "lifeis_phone";   // app/src/main/res/values/wear.xml
    private static final int MOST = 5_000_000;
    /** How long the phone gets to answer before the watch says something about it. */
    private static final long ANSWER = 4000;

    private static Link one;
    static synchronized Link of(Context context) {
        if (one == null) one = new Link(context.getApplicationContext());
        return one;
    }

    final Kept kept;
    /** A short line for the person on the step's screen, such as why a timer did not start. */
    String note = "";
    /** Whether something has waited so long that the phone app must be closed or far away. */
    boolean waiting = false;

    private final Context context;
    private final File file;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<Runnable> screens = new ArrayList<>();
    /** The timer asked for, until the phone says it heard. */
    private String asked = "";

    private Link(Context context) {
        this.context = context;
        file = new File(context.getFilesDir(), "kept.json");
        String text = "";
        try { if (file.exists()) text = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8); } catch (IOException unreadable) { /* starts empty */ }
        kept = Kept.from(text);
    }

    // ---------- the screens ----------

    void follow(Runnable draw) { screens.add(draw); }
    void leave(Runnable draw) { screens.remove(draw); }

    private void changed() {
        File next = new File(file.getPath() + ".new");
        try (FileOutputStream out = new FileOutputStream(next)) {
            out.write(kept.text().getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        } catch (IOException full) { next.delete(); /* kept in memory */ }
        if (next.exists() && !next.renameTo(file)) next.delete();
        Glance.show(context, kept);
        redraw();
    }

    private void redraw() { for (Runnable draw : new ArrayList<>(screens)) draw.run(); }

    // ---------- what the person does ----------

    boolean move(int by) {
        JSONObject place = kept.move(by, System.currentTimeMillis());
        if (place == null) return false;
        note = "";
        tell(place);
        changed();
        return true;
    }

    void nextDish() {
        kept.nextDish(System.currentTimeMillis());
        note = "";
        changed();
    }

    void startTimer() {
        JSONObject timer = kept.timer(System.currentTimeMillis());
        if (timer == null || !asked.isEmpty()) return;   // one is being asked for already
        note = "";
        String mine = tell(timer);
        asked = mine;
        main.postDelayed(() -> {
            if (!mine.equals(asked)) return;
            asked = "";
            note = kept.word("open", "Open Life Is on your phone to start a timer.");
            redraw();
        }, ANSWER);
        redraw();
    }

    void check(int id, boolean done) {
        kept.check(id, done, System.currentTimeMillis(), name());
        changed();
        sendWaiting();
    }

    void add(String text) {
        kept.add(text, System.currentTimeMillis(), name());
        changed();
        sendWaiting();
    }

    private static String name() { return UUID.randomUUID().toString(); }

    // ---------- to the phone ----------

    /** The watch app came to the front: ask for the newest, and send what still waits. */
    void hello() {
        send("/life-is/hello", new byte[0]);
        sendWaiting();
    }

    private String tell(JSONObject message) {
        String n = name();
        try { message.put("n", n); } catch (JSONException odd) { throw new IllegalStateException(odd); }
        send("/life-is/did", message.toString().getBytes(StandardCharsets.UTF_8));
        return n;
    }

    private void sendWaiting() {
        List<JSONObject> unsent = kept.unsent(System.currentTimeMillis());
        for (JSONObject message : unsent) send("/life-is/did", message.toString().getBytes(StandardCharsets.UTF_8));
        if (unsent.isEmpty()) { waiting = false; return; }
        String oldest = unsent.get(0).optString("n");
        main.postDelayed(() -> {
            // Only what was sent then counts: something added a second ago still has time.
            boolean still = false;
            for (JSONObject message : kept.unsent(System.currentTimeMillis())) if (message.optString("n").equals(oldest)) still = true;
            if (still && !waiting) { waiting = true; redraw(); }
        }, ANSWER);
    }

    private void send(String path, byte[] data) {
        Wearable.getCapabilityClient(context).getCapability(PHONE, CapabilityClient.FILTER_REACHABLE).addOnSuccessListener((found) -> {
            for (Node node : found.getNodes()) if (node.isNearby()) Wearable.getMessageClient(context).sendMessage(node.getId(), path, data);
        });
    }

    // ---------- from the phone ----------

    void take(String path, byte[] data) {
        if ("/life-is/got".equals(path)) {
            String n = new String(data, StandardCharsets.UTF_8);
            if (n.equals(asked)) asked = "";
            kept.got(n);
            if (kept.unsent(System.currentTimeMillis()).isEmpty()) waiting = false;
            changed();
            return;
        }
        String text = open(data);
        if (text == null) return;
        if ("/life-is/cook".equals(path)) {
            for (JSONObject place : kept.takeCook(text)) tell(place);
        } else if ("/life-is/home".equals(path)) {
            kept.takeHome(text, System.currentTimeMillis());
        } else {
            return;
        }
        changed();
        sendWaiting();   // the phone app is open: what waited for it goes now
    }

    private static String open(byte[] data) {
        try (InputStream in = new GZIPInputStream(new ByteArrayInputStream(data))) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] some = new byte[8192];
            for (int n = in.read(some); n >= 0; n = in.read(some)) {
                out.write(some, 0, n);
                if (out.size() > MOST) return null;
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException unreadable) { return null; }
    }
}
