package living.lifeis.watch;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

import java.util.List;

/** The watch's own rules, with no watch and no phone. */
public class KeptTest {
    private static final long NOW = 1_800_000_000_000L;

    private static String cook(long at, int step, long placed) {
        return "{\"at\":" + at + ",\"active\":7,\"dishes\":[{\"id\":7,\"title\":\"Tomato soup\",\"step\":" + step + ",\"cs\":[],\"at\":" + placed
            + ",\"steps\":[{\"p\":1,\"text\":\"Chop\"},{\"p\":2,\"text\":\"Simmer\",\"min\":12},{\"p\":4,\"text\":\"Serve\"}]}],\"timers\":[]}";
    }

    private static String home(long at, String who, boolean onionsDone) {
        return "{\"at\":" + at + ",\"who\":\"" + who + "\",\"groceries\":[{\"id\":1,\"text\":\"Onions\",\"done\":" + onionsDone + ",\"group\":\"Produce\"},"
            + "{\"id\":2,\"text\":\"Milk\",\"done\":false,\"group\":\"Dairy\"},{\"id\":3,\"text\":\"Garlic\",\"done\":false,\"group\":\"Produce\"}]}";
    }

    @Test public void stepsMoveAndStopAtTheEnds() {
        Kept kept = new Kept();
        kept.takeCook(cook(NOW, 1, NOW));
        assertEquals("Step 1 of 3", kept.count(kept.dish(NOW)));
        assertNull(kept.move(-1, NOW));
        JSONObject told = kept.move(1, NOW);
        assertEquals("place", told.optString("kind"));
        assertEquals(2, told.optInt("step"));
        assertEquals("[1]", told.optJSONArray("cs").toString());
        assertTrue(told.optLong("at") > NOW);
        assertEquals(12, kept.timer(NOW).optInt("minutes"));
        kept.move(1, NOW + 5);
        assertNull(kept.move(1, NOW + 6));
        assertEquals("[1]", kept.move(-1, NOW + 7).optJSONArray("cs").toString());
    }

    @Test public void theNewerPlaceWins() {
        Kept kept = new Kept();
        kept.takeCook(cook(NOW, 1, NOW));
        kept.move(1, NOW + 1000);
        // The phone has not heard yet: the watch stays where it is and says so again.
        List<JSONObject> again = kept.takeCook(cook(NOW + 2000, 1, NOW));
        assertEquals(1, again.size());
        assertEquals(2, again.get(0).optInt("step"));
        // The phone moved later: the watch follows.
        assertTrue(kept.takeCook(cook(NOW + 3000, 4, NOW + 2500)).isEmpty());
        assertEquals("Step 3 of 3", kept.count(kept.dish(NOW + 3000)));
        // A late, older picture changes nothing.
        kept.takeCook(cook(NOW + 100, 1, NOW + 9000));
        assertEquals("Step 3 of 3", kept.count(kept.dish(NOW + 3000)));
    }

    @Test public void oldCookingGoesAway() {
        Kept kept = new Kept();
        kept.takeCook(cook(NOW, 1, NOW));
        assertNull(kept.dish(NOW + Kept.OLD_COOKING + 1));
    }

    @Test public void timersStayAMinuteAfterTheyEnd() {
        Kept kept = new Kept();
        kept.takeCook("{\"at\":1,\"dishes\":[],\"timers\":[{\"id\":\"b\",\"ends\":" + (NOW + 5000) + "},{\"id\":\"a\",\"ends\":" + NOW + "},{\"id\":\"c\",\"ends\":" + (NOW - 70_000) + "}]}");
        assertEquals(2, kept.timers(NOW + 10).size());
        assertEquals("a", kept.timers(NOW + 10).get(0).optString("id"));
    }

    @Test public void aislesStayTogether() {
        Kept kept = new Kept();
        kept.takeHome(home(NOW, "me", false), NOW);
        assertEquals("Onions", kept.open().get(0).text);
        assertEquals("Garlic", kept.open().get(1).text);
        assertEquals("Milk", kept.open().get(2).text);
    }

    @Test public void aCheckMadeAwayFromThePhoneIsHeldUntilItIsSent() {
        Kept kept = new Kept();
        kept.takeHome(home(NOW, "me", false), NOW);
        kept.check(1, true, NOW + 10, "n1");
        // Kept through a restart, and through a list that does not know about it yet.
        kept = Kept.from(kept.text());
        kept.takeHome(home(NOW + 3_600_000, "me", false), NOW + 3_600_000);
        assertEquals("Onions", kept.checked().get(0).text);
        assertEquals("me", kept.unsent(NOW + 3_600_000).get(0).optString("who"));
        kept.got("n1");
        assertTrue(kept.unsent(NOW + 3_600_000).isEmpty());
        // Sent, and the phone still says no: the phone is right.
        kept.takeHome(home(NOW + 3_700_000, "me", false), NOW + 3_700_000);
        assertTrue(kept.checked().isEmpty());
    }

    @Test public void addedLinesWaitAndGetOldAfterADay() {
        Kept kept = new Kept();
        kept.add("Bread", NOW, "early");
        assertTrue("nobody is signed in on the phone", kept.adding().isEmpty());
        kept.takeHome(home(NOW, "me", false), NOW);
        kept.add("  ", NOW, "blank");
        kept.add(" Bread ", NOW, "n2");
        assertEquals("[Bread]", kept.adding().toString());
        assertTrue(kept.unsent(NOW + 25 * 3_600_000L).isEmpty());
    }

    @Test public void anotherPersonStartsClean() {
        Kept kept = new Kept();
        kept.takeHome(home(NOW, "me", false), NOW);
        kept.check(1, true, NOW, "n1");
        kept.add("Bread", NOW, "n2");
        kept.takeHome(home(NOW + 1, "someone", false), NOW + 1);
        assertTrue(kept.checked().isEmpty());
        assertTrue("another person's added line does not show", kept.adding().isEmpty());
        assertEquals("me", kept.unsent(NOW + 1).get(0).optString("who"));
        kept.takeHome("{\"at\":" + (NOW + 2) + ",\"groceries\":[]}", NOW + 2);
        assertTrue(kept.open().isEmpty());
        assertFalse(kept.mayAdd());
    }

    @Test public void unreadableTextChangesNothing() {
        Kept kept = Kept.from("not json");
        kept.takeHome(home(NOW, "me", false), NOW);
        kept.takeHome("{", NOW + 5);
        kept.takeCook("");
        assertEquals(3, kept.open().size());
    }
}
