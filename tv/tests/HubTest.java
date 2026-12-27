package living.lifeis.tv;

import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Run on a computer, not on a TV: opens the Hub on a port with a pairing code that gives up after 5 wrong tries (as Main
 * does) and prints what happens. The phone side is tests/cross.mjs. A third argument "expired" starts with no code.
 */
public class HubTest {
  public static void main(String[] args) throws Exception {
    final String code = args[0];
    int port = Integer.parseInt(args[1]);
    final AtomicInteger tries = new AtomicInteger(0);
    final AtomicLong seq = new AtomicLong(0);
    final AtomicReference<byte[]> key = new AtomicReference<>(null);
    final boolean expired = args.length > 3 && args[3].equals("expired");
    Hub hub = new Hub(port, new Hub.Owner() {
      public String pairingCode() { return expired || tries.get() >= 5 ? null : code; }
      public byte[] key() { return key.get(); }
      public void paired(byte[] k) { key.set(k); System.out.println("PAIRED"); }
      public void badTry() { System.out.println("BADTRY " + tries.incrementAndGet()); }
      public long lastSeq() { return seq.get(); }
      public void got(String w, long s) { seq.set(s); System.out.println("GOT " + w); }
      public String name() { return "Test TV"; }
      public String takeButtons() { return "[\"next\",\"ok\"]"; }
    });
    hub.start();
    System.out.println("READY");
    Thread.sleep(Long.parseLong(args[2]));
    hub.stop();
  }
}
