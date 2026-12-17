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

import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The one-time purchases, through Google Play Billing and nothing else. Two products:
 *
 *   unlock_life_is  "Unlock Life Is", $14.99: unlocks Life Is on this phone.
 *   add_windows     "Add the Windows version", $5: lets the phone make a code for one Windows PC
 *                   (frontend/src/device/pcCode.js). PAUSED (Dec 15, 2026): nothing offers it and it is
 *                   not set up in Google Play. The code below stays so it can come back.
 *
 * Two calls reach the pages (frontend/src/device/unlock.js):
 *
 *   buy({ product })  "unlock" or "windows". Opens Google Play's own purchase screen, acknowledges the purchase,
 *                     and answers { purchased: true } (or false if the person backed out or it is still pending).
 *   query()           asks Google Play which purchases this account holds, for "Restore my purchase" and the
 *                     quiet re-check. Answers { purchased, windows }: whether each product is owned and paid for.
 *                     A refunded purchase is no longer listed, so its answer turns false and the pages lock again.
 *
 * A purchase that was pending and completes later (paying in cash at a store) arrives with no purchase screen waiting.
 * It is acknowledged at once, and the page is told with a "purchaseCompleted" event so it can ask query() and unlock.
 *
 * If Google Play cannot be reached, the call is rejected (never answered false), so the pages keep what they
 * last knew. No server of ours is involved, and nothing about the person is sent by this code.
 */
@CapacitorPlugin(name = "LifeIsBilling")
public class LifeIsBilling extends Plugin implements PurchasesUpdatedListener {
    /** The products' ids in Google Play Console. */
    static final String UNLOCK_ID = "unlock_life_is";
    static final String WINDOWS_ID = "add_windows";

    @Nullable private BillingClient client;
    /** The buy() call waiting for Google Play's answer, if any, and the product it is for. */
    @Nullable private PluginCall waitingToBuy;
    @Nullable private String waitingFor;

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
        whenConnected(call, () -> ownedProducts(call, owned -> {
            JSObject answer = new JSObject();
            answer.put("purchased", owned.contains(UNLOCK_ID));
            answer.put("windows", owned.contains(WINDOWS_ID));
            call.resolve(answer);
        }));
    }

    @PluginMethod
    public void buy(PluginCall call) {
        final String wanted = "windows".equals(call.getString("product", "unlock")) ? WINDOWS_ID : UNLOCK_ID;
        if (waitingToBuy != null) { call.reject("A purchase is already open."); return; }
        final Activity activity = getActivity();
        if (activity == null) { call.reject("Google Play could not be opened."); return; }
        whenConnected(call, () -> {
            QueryProductDetailsParams.Product product = QueryProductDetailsParams.Product.newBuilder()
                .setProductId(wanted)
                .setProductType(BillingClient.ProductType.INAPP)
                .build();
            QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder().setProductList(List.of(product)).build();
            client.queryProductDetailsAsync(params, (result, listed) -> {
                // Since Billing 8 the products come inside a result, beside any Google Play could not find.
                List<ProductDetails> details = listed == null ? null : listed.getProductDetailsList();
                if (result.getResponseCode() != BillingClient.BillingResponseCode.OK || details == null || details.isEmpty()) {
                    call.reject("Google Play does not list this purchase yet.");
                    return;
                }
                ProductDetails found = details.get(0);
                BillingFlowParams.ProductDetailsParams one = BillingFlowParams.ProductDetailsParams.newBuilder()
                    .setProductDetails(found)
                    .build();
                BillingFlowParams flow = BillingFlowParams.newBuilder().setProductDetailsParamsList(List.of(one)).build();
                waitingToBuy = call;
                waitingFor = wanted;
                // Must run on the main thread, which is where this callback arrives.
                BillingResult started = client.launchBillingFlow(activity, flow);
                if (started.getResponseCode() == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
                    waitingToBuy = null;
                    ownedProducts(call, owned -> answer(call, owned.contains(wanted)));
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
        final String wanted = waitingFor;
        waitingToBuy = null;
        waitingFor = null;
        if (call == null || wanted == null) {
            // No purchase screen is waiting: this is a purchase that was pending (cash at a store, say) and has now gone
            // through. Acknowledge it here, since Google refunds one not acknowledged within three days, and tell the page.
            if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && purchases != null) {
                for (Purchase purchase : purchases) {
                    if (purchase.getPurchaseState() != Purchase.PurchaseState.PURCHASED) continue;
                    if (!purchase.getProducts().contains(UNLOCK_ID) && !purchase.getProducts().contains(WINDOWS_ID)) continue;
                    acknowledge(purchase, () -> notifyListeners("purchaseCompleted", new JSObject()));
                }
            }
            return;
        }
        int code = result.getResponseCode();
        if (code == BillingClient.BillingResponseCode.USER_CANCELED) { answer(call, false); return; }
        if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) { ownedProducts(call, owned -> answer(call, owned.contains(wanted))); return; }
        if (code != BillingClient.BillingResponseCode.OK || purchases == null) { call.reject("The purchase did not go through."); return; }
        for (Purchase purchase : purchases) {
            if (purchase.getProducts().contains(wanted) && purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                acknowledge(purchase, () -> answer(call, true));
                return;
            }
        }
        // Still pending (for example, paying in cash at a store): not bought yet.
        answer(call, false);
    }

    /** Asks Google Play which of our products this account holds, acknowledging any not yet acknowledged. */
    private void ownedProducts(PluginCall call, OwnedAnswer then) {
        final BillingClient billing = client;
        if (billing == null) { call.reject("Google Play is not available."); return; }
        QueryPurchasesParams params = QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build();
        billing.queryPurchasesAsync(params, (result, purchases) -> {
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                call.reject("Google Play could not be reached just now.");
                return;
            }
            final Set<String> owned = new HashSet<>();
            for (Purchase purchase : purchases) {
                if (purchase.getPurchaseState() != Purchase.PurchaseState.PURCHASED) continue;
                for (String id : purchase.getProducts()) {
                    if (id.equals(UNLOCK_ID) || id.equals(WINDOWS_ID)) {
                        owned.add(id);
                        acknowledge(purchase, () -> { });
                    }
                }
            }
            then.done(owned);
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
        void done(Set<String> owned);
    }
}
