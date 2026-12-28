package living.lifeis.watch;

import android.os.Handler;
import android.os.Looper;

import com.google.android.gms.wearable.MessageEvent;
import com.google.android.gms.wearable.WearableListenerService;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Hears from the phone, whether the watch app is open or not. Google Play services starts it for each message. */
public class FromPhone extends WearableListenerService {
    @Override
    public void onMessageReceived(MessageEvent event) {
        CountDownLatch done = new CountDownLatch(1);
        new Handler(Looper.getMainLooper()).post(() -> {
            try { Link.of(this).take(event.getPath(), event.getData()); } finally { done.countDown(); }
        });
        // The watch may close the app as soon as this returns, so it waits until the message is saved.
        try { done.await(5, TimeUnit.SECONDS); } catch (InterruptedException stopped) { Thread.currentThread().interrupt(); }
    }
}
