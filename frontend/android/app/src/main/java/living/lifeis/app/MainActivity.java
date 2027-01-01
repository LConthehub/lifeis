package living.lifeis.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Our own plugins are registered before the bridge starts.
        registerPlugin(LifeIsBilling.class);
        registerPlugin(LifeIsPrint.class);
        registerPlugin(LifeIsWidget.class);
        registerPlugin(LifeIsSharedIn.class);
        registerPlugin(LifeIsCooking.class);
        registerPlugin(LifeIsListen.class);
        registerPlugin(LifeIsReview.class);
        super.onCreate(savedInstanceState);
    }
}
