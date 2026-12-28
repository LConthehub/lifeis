package living.lifeis.tv;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.crypto.SecretKey;

/**
 * The little web server on the TV: it answers the phone on the home network and nothing else. Three addresses:
 *   GET  /hello   says this is the Life Is TV app and its name (sends nothing of the person's).
 *   POST /pair    a phone proves it knows the pairing code on the screen and gets the long key, locked with that code.
 *   POST /update  takes {"iv":..., "ct":...}, opens it with the long key, and hands the words to the listener.
 * Pairing: the code on the screen is short and lives 10 minutes with 5 tries (Main), and is only used to carry the long
 * key to the phone, so a code seen by someone later opens nothing. The long key is never sent unlocked. Plain Java, so
 * a computer can test it (tv/tests).
 */
final class Hub {
  interface Owner {
    /** The code on screen while pairing is open, or null when it is closed or has run out. */
    String pairingCode();
    /** The long key made when the first phone paired, or null. */
    byte[] key();
    /** A phone paired: keep this long key, close pairing. */
    void paired(byte[] key);
    /** A phone tried a wrong pairing code. */
    void badTry();
    /** The newest copy number taken so far. A copy that is not newer is turned away. */
    long lastSeq();
    /** A copy opened. `words` is {"seq":..., "data":{...}}. */
    void got(String words, long seq);
    /** What the phone shows in its list of TVs. */
    String name();
    /** Remote buttons pressed while cooking since the phone last asked, as a JSON list like ["next","ok"]. Empties it. */
    String takeButtons();
  }

  static final int MAX_BODY = 6 * 1024 * 1024;
  private static final Pattern IV = Pattern.compile("\"iv\"\\s*:\\s*\"([A-Za-z0-9+/=]+)\"");
  private static final Pattern CT = Pattern.compile("\"ct\"\\s*:\\s*\"([A-Za-z0-9+/=]+)\"");
  private static final Pattern SEQ = Pattern.compile("\"seq\"\\s*:\\s*(\\d+)");

  private final int port;
  private final Owner owner;
  private volatile boolean running = true;
  private ServerSocket server;
  private String pairKeyFor = "";
  private SecretKey pairKey;
  private final java.security.SecureRandom random = new java.security.SecureRandom();

  Hub(int port, Owner owner) { this.port = port; this.owner = owner; }

  void start() {
    Thread t = new Thread(new Runnable() { public void run() { serve(); } }, "hub");
    t.setDaemon(true);
    t.start();
  }

  void stop() { running = false; try { if (server != null) server.close(); } catch (Exception e) { /* closing */ } }

  private void serve() {
    try {
      server = new ServerSocket(port);
      while (running) {
        final Socket s = server.accept();
        new Thread(new Runnable() { public void run() { handle(s); } }).start();
      }
    } catch (Exception e) { /* stopped, or the port is taken */ }
  }

  private synchronized SecretKey pairKeyNow(String code) throws Exception {
    if (!code.equals(pairKeyFor)) { pairKey = Lock.keyFor(code); pairKeyFor = code; }
    return pairKey;
  }

  private static String json(String s) { return s.replace("\\", "\\\\").replace("\"", "\\\"").replaceAll("[\\r\\n]", " "); }

  private void handle(Socket socket) {
    try {
      Socket c = socket;
      c.setSoTimeout(8000);
      InputStream in = c.getInputStream();
      String head = readHead(in);
      if (head == null) { c.close(); return; }
      String[] first = head.split("\r\n")[0].split(" ");
      String method = first.length > 0 ? first[0] : "";
      String path = first.length > 1 ? first[1] : "/";
      int length = 0;
      Matcher m = Pattern.compile("(?im)^content-length:\\s*(\\d+)").matcher(head);
      if (m.find()) length = Integer.parseInt(m.group(1));
      int status = 404; String body = "{\"error\":\"not here\"}";
      if (method.equals("OPTIONS")) { status = 204; body = ""; }
      else if (method.equals("GET") && path.equals("/hello")) {
        status = 200;
        body = "{\"app\":\"lifeis-tv\",\"v\":2,\"name\":\"" + json(owner.name()) + "\",\"pairing\":" + (owner.pairingCode() != null) + ",\"paired\":" + (owner.key() != null) + "}";
      }
      else if (method.equals("POST") && (path.equals("/update") || path.equals("/pair") || path.equals("/buttons"))) {
        if (length <= 0 || length > MAX_BODY) { status = 413; body = "{\"error\":\"too big\"}"; }
        else {
          String text = new String(readBody(in, length), StandardCharsets.UTF_8);
          String[] outcome = path.equals("/pair") ? pair(text) : path.equals("/buttons") ? buttons(text) : update(text);
          status = Integer.parseInt(outcome[0]);
          body = status == 200 ? outcome[1] : "{\"error\":\"" + (status == 403 ? "wrong code" : status == 409 ? "old copy" : "bad copy") + "\"}";
          if (status == 403) Thread.sleep(400); // slows anyone guessing
        }
      }
      byte[] out = body.getBytes(StandardCharsets.UTF_8);
      OutputStream o = c.getOutputStream();
      o.write(("HTTP/1.1 " + status + " X\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\n"
          + "Access-Control-Allow-Headers: Content-Type\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
          + "Content-Length: " + out.length + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
      o.write(out); o.flush(); c.close();
    } catch (Exception e) { try { socket.close(); } catch (Exception ignore) { /* gone */ } }
  }

  /** A phone pairs: it locked a hello with the pairing code. Right code: the long key comes back locked with the same code. */
  private String[] pair(String text) {
    try {
      String code = owner.pairingCode();
      if (code == null) return new String[] { "403", "" };
      Matcher iv = IV.matcher(text); Matcher ct = CT.matcher(text);
      if (!iv.find() || !ct.find()) return new String[] { "400", "" };
      byte[] ivBytes = Lock.unbase64(iv.group(1));
      if (ivBytes.length != 12) return new String[] { "400", "" };
      SecretKey pk = pairKeyNow(code);
      if (Lock.open(pk, ivBytes, Lock.unbase64(ct.group(1))) == null) { owner.badTry(); return new String[] { "403", "" }; }
      byte[] k = owner.key();
      if (k == null) { k = new byte[32]; random.nextBytes(k); }
      byte[] iv2 = new byte[12]; random.nextBytes(iv2);
      String locked = Lock.base64(Lock.close(pk, iv2, Lock.base64(k)));
      owner.paired(k);
      return new String[] { "200", "{\"iv\":\"" + Lock.base64(iv2) + "\",\"ct\":\"" + locked + "\"}" };
    } catch (Exception e) { return new String[] { "400", "" }; }
  }

  /** The phone asks, locked with the long key, which remote buttons were pressed. The answer is locked the same way. */
  private String[] buttons(String text) {
    try {
      byte[] k = owner.key();
      if (k == null) return new String[] { "403", "" };
      Matcher iv = IV.matcher(text); Matcher ct = CT.matcher(text);
      if (!iv.find() || !ct.find()) return new String[] { "400", "" };
      byte[] ivBytes = Lock.unbase64(iv.group(1));
      if (ivBytes.length != 12) return new String[] { "400", "" };
      javax.crypto.SecretKey key = Lock.fromBytes(k);
      if (Lock.open(key, ivBytes, Lock.unbase64(ct.group(1))) == null) return new String[] { "403", "" };
      byte[] iv2 = new byte[12]; random.nextBytes(iv2);
      String locked = Lock.base64(Lock.close(key, iv2, owner.takeButtons()));
      return new String[] { "200", "{\"iv\":\"" + Lock.base64(iv2) + "\",\"ct\":\"" + locked + "\"}" };
    } catch (Exception e) { return new String[] { "400", "" }; }
  }

  /** Opens a locked copy with the long key. */
  private String[] update(String text) {
    try {
      byte[] k = owner.key();
      if (k == null) return new String[] { "403", "" };
      Matcher iv = IV.matcher(text); Matcher ct = CT.matcher(text);
      if (!iv.find() || !ct.find()) return new String[] { "400", "" };
      byte[] ivBytes = Lock.unbase64(iv.group(1));
      if (ivBytes.length != 12) return new String[] { "400", "" };
      String words = Lock.open(Lock.fromBytes(k), ivBytes, Lock.unbase64(ct.group(1)));
      if (words == null) return new String[] { "403", "" };
      Matcher s = SEQ.matcher(words);
      if (!s.find()) return new String[] { "400", "" };
      long seq = Long.parseLong(s.group(1));
      if (seq <= owner.lastSeq()) return new String[] { "409", "" };
      owner.got(words, seq);
      return new String[] { "200", "{\"ok\":true}" };
    } catch (Exception e) { return new String[] { "400", "" }; }
  }

  private static String readHead(InputStream in) throws Exception {
    ByteArrayOutputStream b = new ByteArrayOutputStream();
    int last4 = 0, n;
    while ((n = in.read()) != -1) {
      b.write(n);
      last4 = (last4 << 8) | n;
      if (last4 == 0x0D0A0D0A) return b.toString("UTF-8");
      if (b.size() > 16384) return null;
    }
    return null;
  }

  private static byte[] readBody(InputStream in, int length) throws Exception {
    byte[] data = new byte[length];
    int got = 0;
    while (got < length) { int n = in.read(data, got, length - got); if (n < 0) break; got += n; }
    return data;
  }
}
