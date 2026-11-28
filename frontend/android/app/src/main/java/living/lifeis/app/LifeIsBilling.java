package living.lifeis.app;

import android.app.Activity;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.List;

/**
 * The one-time unlock, through Google Play Billing and nothing else. Two calls reach the pages
 * (frontend/src/device/unlock.js):
 *
 *   buy()   opens Google Play's own purchase screen for the one product, acknowledges the purchase, and answers
 *           { purchased: true } (or { purchased: false } if the person backed out or it is still pending).
 *   query() asks Google Play which purchases this account already holds, for "Restore my purchase" and for the
 *           quiet re-check. Answers { purchased: true } only when the product is owned and paid for. A refunded
 *           purchase is no longer listed, so the answer turns false and the pages lock again.
 *
 * If Google Play cannot be reached, the call is rejected (never answered false), so the pages keep what they
 * last knew. No server of ours is involved, and nothing about the person is sent by this code.
 */
@CapacitorPlugin(name = "LifeIsBilling")
public class LifeIsBilling extends Plugin implements PurchasesUpdatedListener {
    /** The product's id in Google Play Console (its name there is "Unlock Life Is"). */
    static final String PRODUCT_ID = "unlock_life_is";

    @Nullable private BillingClient client;
    /** The buy() call waiting for Google Play's answer, if any. */
    @Nullable private PluginCall waitingToBuy;

    @Override
    public void load() {
        client = BillingClient.newBuilder(getContext())
            .setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .build();
    }

    @Override
    protected void handleOnDestroy() {
        if (client != null) client.endConnection();
        client = null;
    }

    /** Runs `then` once connected to Google Play, or rejects the call. */
    private void whenConnected(PluginCall call, Runnable then) {
        final BillingClient billing = client;
        if (billing == null) { call.reject("Google Play is not available."); return; }
        if (billing.isReady()) { then.run(); return; }
        billing.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(@NonNull BillingResult result) {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) then.run();
                else call.reject("Google Play could not be reached just now.");
            }

            @Override
            public void onBillingServiceDisconnected() {
                // The next call connects again.
            }
        });
    }

    @PluginMethod
    public void query(PluginCall call) {
        whenConnected(call, () -> ownedProduct(call, owned -> {
            JSObject answer = new JSObject();
            answer.put("purchased", owned);
            call.resolve(answer);
        }));
    }

    @PluginMethod
    public void buy(PluginCall call) {
        if (waitingToBuy != null) { call.reject("A purchase is already open."); return; }
        final Activity activity = getActivity();
        if (activity == null) { call.reject("Google Play could not be opened."); return; }
        whenConnected(call, () -> {
            QueryProductDetailsParams.Product product = QueryProductDetailsParams.Product.newBuilder()
                .setProductId(PRODUCT_ID)
                .setProductType(BillingClient.ProductType.INAPP)
                .build();
            QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder().setProductList(List.of(product)).build();
            client.queryProductDetailsAsync(params, (result, details) -> {
                if (result.getResponseCode() != BillingClient.BillingResponseCode.OK || details == null || details.isEmpty()) {
                    call.reject("Google Play does not list Unlock Life Is yet.");
                    return;
                }
                ProductDetails found = details.get(0);
                BillingFlowParams.ProductDetailsParams one = BillingFlowParams.ProductDetailsParams.newBuilder()
                    .setProductDetails(found)
                    .build();
                BillingFlowParams flow = BillingFlowParams.newBuilder().setProductDetailsParamsList(List.of(one)).build();
                waitingToBuy = call;
                // Must run on the main thread, which is where this callback arrives.
                BillingResult started = client.launchBillingFlow(activity, flow);
                if (started.getResponseCode() == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
                    waitingToBuy = null;
                    ownedProduct(call, owned -> answer(call, owned));
                } else if (started.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                    waitingToBuy = null;
                    call.reject("Google Play could not start the purchase.");
                }
            });
        });
    }

    /** Google Play's answer after the purchase screen closes. */
    @Override
    public void onPurchasesUpdated(@NonNull BillingResult result, @Nullable List<Purchase> purchases) {
        final PluginCall call = waitingToBuy;
        waitingToBuy = null;
        if (call == null) return;
        int code = result.getResponseCode();
        if (code == BillingClient.BillingResponseCode.USER_CANCELED) { answer(call, false); return; }
        if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) { ownedProduct(call, owned -> answer(call, owned)); return; }
        if (code != BillingClient.BillingResponseCode.OK || purchases == null) { call.reject("The purchase did not go through."); return; }
        for (Purchase purchase : purchases) {
            if (purchase.getProducts().contains(PRODUCT_ID) && purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                acknowledge(purchase, () -> answer(call, true));
                return;
            }
        }
        // Still pending (for example, paying in cash at a store): not unlocked yet.
        answer(call, false);
    }

    /** Asks Google Play whether this account holds the product, acknowledging it if that was not yet done. */
    private void ownedProduct(PluginCall call, OwnedAnswer then) {
        final BillingClient billing = client;
        if (billing == null) { call.reject("Google Play is not available."); return; }
        QueryPurchasesParams params = QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build();
        billing.queryPurchasesAsync(params, (result, purchases) -> {
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                call.reject("Google Play could not be reached just now.");
                return;
            }
            for (Purchase purchase : purchases) {
                if (purchase.getProducts().contains(PRODUCT_ID) && purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                    acknowledge(purchase, () -> then.done(true));
                    return;
                }
            }
            then.done(false);
        });
    }

    /** Google refunds a purchase that is not acknowledged within three days, so it is always done. */
    private void acknowledge(Purchase purchase, Runnable then) {
        final BillingClient billing = client;
        if (purchase.isAcknowledged() || billing == null) { then.run(); return; }
        AcknowledgePurchaseParams params = AcknowledgePurchaseParams.newBuilder().setPurchaseToken(purchase.getPurchaseToken()).build();
        // Whatever the result, the purchase is real; an acknowledge that failed is tried again by the next query().
        billing.acknowledgePurchase(params, result -> then.run());
    }

    private void answer(PluginCall call, boolean purchased) {
        JSObject answer = new JSObject();
        answer.put("purchased", purchased);
        call.resolve(answer);
    }

    private interface OwnedAnswer {
        void done(boolean owned);
    }
}
