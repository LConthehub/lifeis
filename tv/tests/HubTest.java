package living.lifeis.tv;

import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

/** Run on a computer, not on a TV: opens the Hub on a port and prints what it got. The phone side is tests/cross.mjs. */
public class HubTest {
  public static void main(String[] args) throws Exception {
    final String code = args[0];
    int port = Integer.parseInt(args[1]);
    final AtomicLong seq = new AtomicLong(0);
    final AtomicReference<String> words = new AtomicReference<>("");
    Hub hub = new Hub(port, new Hub.Owner() {
      public String code() { return code; }
      public long lastSeq() { return seq.get(); }
      public void got(String w, long s) { words.set(w); seq.set(s); System.out.println("GOT " + w); }
    });
    hub.start();
    System.out.println("READY");
    Thread.sleep(Long.parseLong(args[2]));
    hub.stop();
  }
}
