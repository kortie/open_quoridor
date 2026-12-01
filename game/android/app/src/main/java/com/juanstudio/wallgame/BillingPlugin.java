package com.juanstudio.wallgame;

import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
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
import java.util.Collections;
import java.util.List;

/**
 * Google Play Billing for the in-app "coffee" donation. Donations are consumable
 * products: every completed purchase is consumed right away so it can be bought again
 * (consuming also acknowledges it, otherwise Play refunds it after three days).
 *
 * JS: Billing.purchase({ productId }) resolves { status: "purchased" | "pending" | "cancelled" }.
 */
@CapacitorPlugin(name = "Billing")
public class BillingPlugin extends Plugin implements PurchasesUpdatedListener {

    private BillingClient client;
    /** The purchase() call waiting for onPurchasesUpdated. Only one flow runs at a time. */
    private PluginCall pendingCall;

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
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        String productId = call.getString("productId");
        if (productId == null) {
            call.reject("productId is required");
            return;
        }
        if (pendingCall != null) {
            call.reject("A purchase is already in progress", "busy");
            return;
        }
        withConnection(call, () -> queryAndLaunch(call, productId));
    }

    private void queryAndLaunch(PluginCall call, String productId) {
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
            .setProductList(Collections.singletonList(
                QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(productId)
                    .setProductType(BillingClient.ProductType.INAPP)
                    .build()))
            .build();

        client.queryProductDetailsAsync(params, (result, details) -> {
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK || details.getProductDetailsList().isEmpty()) {
                call.reject("Product not available: " + result.getDebugMessage(), "unavailable");
                return;
            }
            BillingFlowParams flow = BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(
                    BillingFlowParams.ProductDetailsParams.newBuilder()
                        .setProductDetails(details.getProductDetailsList().get(0))
                        .build()))
                .build();

            getActivity().runOnUiThread(() -> {
                pendingCall = call;
                BillingResult launch = client.launchBillingFlow(getActivity(), flow);
                if (launch.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                    pendingCall = null;
                    call.reject("Could not start purchase: " + launch.getDebugMessage(), "failed");
                }
            });
        });
    }

    @Override
    public void onPurchasesUpdated(BillingResult result, List<Purchase> purchases) {
        PluginCall call = pendingCall;
        pendingCall = null;
        int code = result.getResponseCode();

        if (code == BillingClient.BillingResponseCode.OK && purchases != null) {
            boolean completed = false;
            for (Purchase p : purchases) {
                if (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                    consume(p);
                    completed = true;
                }
            }
            resolve(call, completed ? "purchased" : "pending");
        } else if (code == BillingClient.BillingResponseCode.USER_CANCELED) {
            resolve(call, "cancelled");
        } else {
            // ITEM_ALREADY_OWNED means an earlier donation was never consumed: clear it so
            // the next attempt goes through.
            if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) consumeOwned();
            if (call != null) call.reject("Purchase failed: " + result.getDebugMessage(), "failed");
        }
    }

    private static void resolve(PluginCall call, String status) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("status", status);
        call.resolve(ret);
    }

    /** Runs the action once the client is connected, connecting first if needed. */
    private void withConnection(PluginCall call, Runnable action) {
        if (client.isReady()) {
            action.run();
            return;
        }
        client.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult result) {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    // Donations that finished while the app was closed (e.g. pending payments).
                    consumeOwned();
                    action.run();
                } else {
                    call.reject("Billing unavailable: " + result.getDebugMessage(), "unavailable");
                }
            }

            @Override
            public void onBillingServiceDisconnected() {
                // Reconnected on the next purchase().
            }
        });
    }

    private void consumeOwned() {
        client.queryPurchasesAsync(
            QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
            (result, purchases) -> {
                if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) return;
                for (Purchase p : purchases) {
                    if (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) consume(p);
                }
            });
    }

    private void consume(Purchase purchase) {
        client.consumeAsync(
            ConsumeParams.newBuilder().setPurchaseToken(purchase.getPurchaseToken()).build(),
            (result, token) -> {});
    }
}
