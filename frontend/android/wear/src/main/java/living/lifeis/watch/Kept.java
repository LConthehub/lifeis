package living.lifeis.watch;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

/**
 * What the watch knows, and what is done to it: the last cooking picture and grocery list the phone handed over
 * (frontend/src/device/watchCook.js and watchHome.js), checks the phone has not shown back yet, and what still has to
 * reach the phone. The same rules as the Apple Watch app (CookStore.swift and HomeStore.swift).
 *
 * Nothing in here touches Android, so it is tested on any computer (KeptTest.java). Link.java saves it and carries the
 * messages. Times are milliseconds since 1970.
 */
final class Kept {
    private static final long MINUTE = 60_000L;
    private static final long DAY = 24 * 60 * MINUTE;
    /** A step nobody has moved for this long is an old one: the phone app was closed before it could say cooking ended. */
    static final long OLD_COOKING = 6 * 60 * MINUTE;

    private JSONObject cook = new JSONObject();
    private JSONObject home = new JSONObject();
    /** A grocery line's id -> { done, at }: checked here, and not shown back by the phone yet. */
    private JSONObject checks = new JSONObject();
    /** Checks and added lines the phone has not said it got. Each has its own `n`. */
    private JSONArray queue = new JSONArray();
    /** The dish on the watch's screen, or 0. */
    private int shown = 0;

    // ---------- keeping it ----------

    static Kept from(String text) {
        Kept kept = new Kept();
        try {
            JSONObject all = new JSONObject(text);
            kept.cook = part(all, "cook");
            kept.home = part(all, "home");
            kept.checks = part(all, "checks");
            kept.shown = all.optInt("shown");
            if (all.optJSONArray("queue") != null) kept.queue = all.optJSONArray("queue");
        } catch (JSONException unreadable) { /* starts empty */ }
        return kept;
    }

    private static JSONObject part(JSONObject all, String key) {
        JSONObject found = all.optJSONObject(key);
        return found == null ? new JSONObject() : found;
    }

    String text() {
        return with(with(with(with(with(new JSONObject(), "cook", cook), "home", home), "checks", checks), "queue", queue), "shown", shown).toString();
    }

    private static JSONObject with(JSONObject to, String key, Object value) {
        try { return to.put(key, value); } catch (JSONException odd) { throw new IllegalStateException(odd); }
    }

    private static List<JSONObject> list(JSONArray from) {
        List<JSONObject> found = new ArrayList<>();
        for (int i = 0; from != null && i < from.length(); i++) if (from.optJSONObject(i) != null) found.add(from.optJSONObject(i));
        return found;
    }

    // ---------- words and colors ----------

    /** A word or sentence in the app's language, as the phone sent it, or the English one. */
    String word(String key, String english) {
        for (JSONObject picture : new JSONObject[] { cook, home }) {
            JSONObject words = picture.optJSONObject("words");
            if (words != null && !words.optString(key).isEmpty()) return words.optString(key);
        }
        return english;
    }

    /** One of the theme's colors, such as "#2a190d", from the newer picture. */
    String color(String key, String classic) {
        boolean cookNewer = cook.optLong("at") >= home.optLong("at");
        for (JSONObject picture : cookNewer ? new JSONObject[] { cook, home } : new JSONObject[] { home, cook }) {
            JSONObject colors = picture.optJSONObject("colors");
            if (colors != null && !colors.optString(key).isEmpty()) return colors.optString(key);
        }
        return classic;
    }

    /** Whether the phone has ever sent anything. */
    boolean heard() { return cook.has("at") || home.has("at"); }

    // ---------- cooking ----------

    private List<JSONObject> dishes() { return list(cook.optJSONArray("dishes")); }

    /** The dish on the screen, or null when nothing is cooking. */
    JSONObject dish(long now) {
        JSONObject first = null;
        for (JSONObject dish : dishes()) {
            if (now - Math.max(cook.optLong("at"), dish.optLong("at")) > OLD_COOKING) continue;
            if (dish.optInt("id") == shown) return dish;
            if (first == null) first = dish;
        }
        return first;
    }

    int dishCount() { return dishes().size(); }

    static List<JSONObject> steps(JSONObject dish) { return list(dish.optJSONArray("steps")); }

    /** Which step is open, counted from 0. */
    static int index(JSONObject dish) {
        List<JSONObject> steps = steps(dish);
        for (int i = 0; i < steps.size(); i++) if (steps.get(i).optInt("p") == dish.optInt("step")) return i;
        return 0;
    }

    /** "Step 3 of 8". */
    String count(JSONObject dish) {
        return word("stepOf", "Step {n} of {total}")
            .replace("{n}", String.valueOf(index(dish) + 1)).replace("{total}", String.valueOf(steps(dish).size()));
    }

    /** The timers still running, and any that ended in the last minute, soonest first. */
    List<JSONObject> timers(long now) {
        List<JSONObject> found = new ArrayList<>();
        for (JSONObject timer : list(cook.optJSONArray("timers"))) if (now - timer.optLong("ends") < MINUTE) found.add(timer);
        found.sort((a, b) -> Long.compare(a.optLong("ends"), b.optLong("ends")));
        return found;
    }

    /** Moves the open dish one step on (1) or back (-1). Gives back what to tell the phone, or null when it cannot move. */
    JSONObject move(int by, long now) {
        JSONObject dish = dish(now);
        if (dish == null) return null;
        List<JSONObject> steps = steps(dish);
        int at = index(dish), to = at + by;
        if (to < 0 || to >= steps.size()) return null;
        // Going on checks the step off. Going back takes the check off the step gone back to.
        int changed = steps.get(by > 0 ? at : to).optInt("p");
        List<Integer> checked = new ArrayList<>();
        JSONArray before = dish.optJSONArray("cs");
        for (int i = 0; before != null && i < before.length(); i++) if (before.optInt(i) != changed) checked.add(before.optInt(i));
        if (by > 0) checked.add(changed);
        checked.sort(null);
        with(dish, "cs", new JSONArray(checked));
        with(dish, "step", steps.get(to).optInt("p"));
        with(dish, "at", Math.max(now, dish.optLong("at") + 1));
        shown = dish.optInt("id");
        return place(dish);
    }

    private static JSONObject place(JSONObject dish) {
        JSONObject message = with(with(new JSONObject(), "kind", "place"), "id", dish.optInt("id"));
        return with(with(with(message, "step", dish.optInt("step")), "cs", dish.optJSONArray("cs") == null ? new JSONArray() : dish.optJSONArray("cs")), "at", dish.optLong("at"));
    }

    /** The next open dish, when there is more than one. */
    void nextDish(long now) {
        JSONObject open = dish(now);
        List<JSONObject> all = dishes();
        for (int i = 0; open != null && i < all.size(); i++) {
            if (all.get(i).optInt("id") == open.optInt("id")) { shown = all.get((i + 1) % all.size()).optInt("id"); return; }
        }
    }

    /** What asks the phone to start the open step's timer, or null when it has none. The timers belong to the phone. */
    JSONObject timer(long now) {
        JSONObject dish = dish(now);
        if (dish == null || steps(dish).isEmpty()) return null;
        JSONObject step = steps(dish).get(index(dish));
        if (step.optInt("min") <= 0) return null;
        return with(with(with(with(new JSONObject(), "kind", "timer"), "id", dish.optInt("id")), "p", step.optInt("p")), "minutes", step.optInt("min"));
    }

    /** Takes a cooking picture from the phone. Gives back the places made here that the phone has not heard of yet, to send again. */
    List<JSONObject> takeCook(String text) {
        List<JSONObject> again = new ArrayList<>();
        JSONObject fresh;
        try { fresh = new JSONObject(text); } catch (JSONException unreadable) { return again; }
        if (fresh.optLong("at") < cook.optLong("at")) return again;   // an older picture that arrived late
        boolean there = false;
        for (JSONObject dish : list(fresh.optJSONArray("dishes"))) {
            if (dish.optInt("id") == shown) there = true;
            for (JSONObject mine : dishes()) {
                if (mine.optInt("id") != dish.optInt("id") || mine.optLong("at") <= dish.optLong("at")) continue;
                with(with(with(dish, "step", mine.optInt("step")), "cs", mine.optJSONArray("cs")), "at", mine.optLong("at"));
                again.add(place(dish));
            }
        }
        // The watch shows the dish the phone shows, until the person picks another here.
        if (!there || fresh.optInt("active") != cook.optInt("active")) shown = fresh.optInt("active");
        cook = fresh;
        return again;
    }

    // ---------- groceries ----------

    static final class Line {
        final int id;
        final String text;
        final boolean done;
        final String aisle;
        Line(int id, String text, boolean done, String aisle) { this.id = id; this.text = text; this.done = done; this.aisle = aisle; }
    }

    /** The list as shown: the phone's, with checks made here that it has not shown back yet. */
    private List<Line> lines() {
        List<Line> found = new ArrayList<>();
        for (JSONObject line : list(home.optJSONArray("groceries"))) {
            JSONObject mine = checks.optJSONObject(String.valueOf(line.optInt("id")));
            boolean done = mine == null ? line.optBoolean("done") : mine.optBoolean("done");
            found.add(new Line(line.optInt("id"), line.optString("text"), done, line.optString("group")));
        }
        return found;
    }

    /** The lines still to buy, those of one aisle together, aisles in the order the phone sent them. */
    List<Line> open() {
        List<String> aisles = new ArrayList<>();
        for (Line line : lines()) if (!line.done && !aisles.contains(line.aisle)) aisles.add(line.aisle);
        List<Line> found = new ArrayList<>();
        for (String aisle : aisles) for (Line line : lines()) if (!line.done && line.aisle.equals(aisle)) found.add(line);
        return found;
    }

    List<Line> checked() {
        List<Line> found = new ArrayList<>();
        for (Line line : lines()) if (line.done) found.add(line);
        return found;
    }

    /** Whether someone is signed in on the phone, so there is a list to add to. */
    boolean mayAdd() { return !home.optString("who").isEmpty(); }

    /** Checks a line off, or puts it back. `n` is a name for the message that no other has. */
    void check(int id, boolean done, long now, String n) {
        with(checks, String.valueOf(id), with(with(new JSONObject(), "done", done), "at", now));
        queue(with(with(with(new JSONObject(), "kind", "grocery"), "id", id), "done", done), now, n);
    }

    /** Adds a line the person typed or spoke. */
    void add(String text, long now, String n) {
        if (text.trim().isEmpty() || !mayAdd()) return;
        queue(with(with(new JSONObject(), "kind", "addGrocery"), "text", text.trim()), now, n);
    }

    private void queue(JSONObject message, long now, String n) {
        queue.put(with(with(with(message, "at", now), "n", n), "who", home.optString("who")));
    }

    /** What the phone has not said it got yet. The pages ignore anything older than a day, so it is dropped here too. */
    List<JSONObject> unsent(long now) {
        JSONArray left = new JSONArray();
        for (JSONObject message : list(queue)) if (now - message.optLong("at") < DAY) left.put(message);
        queue = left;
        return list(queue);
    }

    /** Lines this person added here that the phone has not got yet. */
    List<String> adding() {
        List<String> found = new ArrayList<>();
        for (JSONObject message : list(queue)) if ("addGrocery".equals(message.optString("kind")) && message.optString("who").equals(home.optString("who"))) found.add(message.optString("text"));
        return found;
    }

    /** The phone got this one. */
    void got(String n) {
        JSONArray left = new JSONArray();
        for (JSONObject message : list(queue)) if (!message.optString("n").equals(n)) left.put(message);
        queue = left;
    }

    /** Takes the grocery list from the phone. */
    void takeHome(String text, long now) {
        JSONObject fresh;
        try { fresh = new JSONObject(text); } catch (JSONException unreadable) { return; }
        if (fresh.optLong("at") < home.optLong("at")) return;   // an older picture that arrived late
        // Another person is signed in on the phone now, or nobody: the checks held here are not theirs. What still waits to
        // be sent carries the stamp of whoever made it, and the phone's pages drop what is not for the person signed in.
        if (!fresh.optString("who").equals(home.optString("who"))) checks = new JSONObject();
        List<String> waiting = new ArrayList<>();
        for (JSONObject message : unsent(now)) if ("grocery".equals(message.optString("kind"))) waiting.add(String.valueOf(message.optInt("id")));
        for (Iterator<String> ids = checks.keys(); ids.hasNext();) {
            String id = ids.next();
            JSONObject mine = checks.optJSONObject(id);
            JSONObject seen = null;
            for (JSONObject line : list(fresh.optJSONArray("groceries"))) if (String.valueOf(line.optInt("id")).equals(id)) seen = line;
            // Held while it still waits to be sent. After that, a list made after the check already knows about it.
            boolean over = seen == null || seen.optBoolean("done") == mine.optBoolean("done")
                || (!waiting.contains(id) && (fresh.optLong("at") > mine.optLong("at") + 3000 || now - mine.optLong("at") > 10 * MINUTE));
            if (over) ids.remove();
        }
        home = fresh;
    }
}
