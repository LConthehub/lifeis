package living.lifeis.tv;

import java.nio.charset.StandardCharsets;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Opens what the phone locked (frontend/src/tvScreen.js makes it). The key comes from the code the TV shows: PBKDF2
 * (HMAC-SHA1, 100000 rounds, salt "lifeis-tv-1") to 256 bits, then AES-GCM with the phone's 12 byte iv. Plain Java, so
 * it is tested on a computer (tv/tests). Nothing here touches Android.
 */
final class Lock {
  static final String SALT = "lifeis-tv-1";
  static final int ROUNDS = 100000;
  static final String LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

  private Lock() {}

  static SecretKey keyFor(String code) throws Exception {
    PBEKeySpec spec = new PBEKeySpec(code.toCharArray(), SALT.getBytes(StandardCharsets.UTF_8), ROUNDS, 256);
    byte[] raw = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA1").generateSecret(spec).getEncoded();
    return new SecretKeySpec(raw, "AES");
  }

  /** The words inside, or null if the code is not the one that locked it. */
  static String open(SecretKey key, byte[] iv, byte[] locked) {
    try {
      Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
      c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
      return new String(c.doFinal(locked), StandardCharsets.UTF_8);
    } catch (Exception e) {
      return null;
    }
  }

  /** The long-term key the TV makes when a phone pairs, as a key. */
  static SecretKey fromBytes(byte[] raw) { return new SecretKeySpec(raw, "AES"); }

  /** Bytes to base64 (no padding trouble: java.util.Base64 needs a newer Android than the oldest Fire Sticks). */
  static String base64(byte[] data) {
    String chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    StringBuilder out = new StringBuilder();
    for (int i = 0; i < data.length; i += 3) {
      int b0 = data[i] & 0xFF, b1 = i + 1 < data.length ? data[i + 1] & 0xFF : 0, b2 = i + 2 < data.length ? data[i + 2] & 0xFF : 0;
      out.append(chars.charAt(b0 >> 2)).append(chars.charAt(((b0 & 3) << 4) | (b1 >> 4)));
      out.append(i + 1 < data.length ? chars.charAt(((b1 & 15) << 2) | (b2 >> 6)) : '=');
      out.append(i + 2 < data.length ? chars.charAt(b2 & 63) : '=');
    }
    return out.toString();
  }

  /** The way the phone does it, for tests. */
  static byte[] close(SecretKey key, byte[] iv, String words) throws Exception {
    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
    c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));
    return c.doFinal(words.getBytes(StandardCharsets.UTF_8));
  }

  /** Base64 to bytes (java.util.Base64 needs a newer Android than the oldest Fire Sticks). */
  static byte[] unbase64(String text) {
    String chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
    int bits = 0, have = 0;
    for (int i = 0; i < text.length(); i++) {
      int v = chars.indexOf(text.charAt(i));
      if (v < 0) continue; // padding
      bits = (bits << 6) | v; have += 6;
      if (have >= 8) { have -= 8; out.write((bits >> have) & 0xFF); }
    }
    return out.toByteArray();
  }

  /** A new code: 8 letters and numbers a person can read off a TV. */
  static String newCode() {
    java.security.SecureRandom r = new java.security.SecureRandom();
    StringBuilder b = new StringBuilder();
    for (int i = 0; i < 8; i++) b.append(LETTERS.charAt(r.nextInt(LETTERS.length())));
    return b.toString();
  }

  static String show(String code) { return code.substring(0, 4) + "-" + code.substring(4); }
}
