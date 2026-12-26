package com.rovatics.arcade;

import android.app.Activity;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Google Play Billing for the games that sell something (only flavors that list src/ads in their source sets).
 * The page talks to this through window.RovaticsBilling (contract: games/dh-store.js in the CrowdRush repo):
 *     available() -> boolean        prices() -> JSON string {"remove_ads":"₹129.00", ...}
 *     purchase(sku, token)          restore(token)
 *     consume(purchaseId)  (coin packs)      acknowledge(purchaseId)  (remove_ads)
 * Answers go back to the page as window.__dhBillingResult(token, status, sku, purchaseId), status being
 * "purchased" | "owned" (found by restore) | "cancelled" | "failed" | "done" (restore finished).
 * The purchase id is Google's purchase token. The page pays out and saves FIRST, then calls consume/acknowledge, so a crash in between can never
 * lose a purchase: Google keeps an unconsumed / unacknowledged purchase and restore() reports it again (an unacknowledged one is refunded after 3 days).
 * Products (create them in Play Console as in-app products): remove_ads (one-time), coins_500, coins_1500, coins_4000 (all consumed after payout).
 */
public final class BillingBridge {
    private static final String TAG = "BillingBridge";
    private static final String[] SKUS = { "remove_ads", "coins_500", "coins_1500", "coins_4000" };
    private final Activity activity;
    private final WebView web;
    private BillingClient client;
    private boolean ready;
    private final Map<String, ProductDetails> details = new HashMap<>();
    private String buyToken = "";            // the page's token for the purchase that is on screen now

    private BillingBridge(Activity a, WebView w) { activity = a; web = w; }

    /** Called by MainActivity (by reflection) right after the page's bridges are set up. */
    public static void install(Activity activity, WebView web) {
        BillingBridge b = new BillingBridge(activity, web);
        web.addJavascriptInterface(b.new Js(), "RovaticsBilling");
        activity.runOnUiThread(b::connect);
    }

    private void connect() {
        client = BillingClient.newBuilder(activity)
                .setListener((result, purchases) -> onPurchases(result, purchases))
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .build();
        client.startConnection(new BillingClientStateListener() {
            @Override public void onBillingSetupFinished(BillingResult r) {
                ready = r.getResponseCode() == BillingClient.BillingResponseCode.OK;
                Log.d(TAG, "billing setup: " + r.getResponseCode() + " " + r.getDebugMessage());
                if (ready) loadDetails();
            }
            @Override public void onBillingServiceDisconnected() { ready = false; }   // reconnected on the next call
        });
    }
    private boolean ensure() {
        if (client == null) { connect(); return false; }
        if (!ready && !client.isReady()) { client.startConnection(new BillingClientStateListener() {
            @Override public void onBillingSetupFinished(BillingResult r) { ready = r.getResponseCode() == BillingClient.BillingResponseCode.OK; if (ready) loadDetails(); }
            @Override public void onBillingServiceDisconnected() { ready = false; }
        }); return false; }
        return true;
    }
    private void loadDetails() {
        List<QueryProductDetailsParams.Product> list = new ArrayList<>();
        for (String s : SKUS) list.add(QueryProductDetailsParams.Product.newBuilder().setProductId(s).setProductType(BillingClient.ProductType.INAPP).build());
        client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(list).build(), (result, found) -> {
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) { Log.d(TAG, "details: " + result.getDebugMessage()); return; }
            for (ProductDetails d : found.getProductDetailsList()) details.put(d.getProductId(), d);   // Billing 8: the answer is a QueryProductDetailsResult
        });
    }

    private void send(String token, String status, String sku, String id) {
        final String js = "window.__dhBillingResult && window.__dhBillingResult(" + JSONObject.quote(token) + "," + JSONObject.quote(status) + "," + JSONObject.quote(sku) + "," + JSONObject.quote(id) + ")";
        activity.runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    private void onPurchases(BillingResult result, List<Purchase> purchases) {
        int code = result.getResponseCode();
        if (code == BillingClient.BillingResponseCode.OK && purchases != null) {
            for (Purchase p : purchases) {
                String sku = p.getProducts().isEmpty() ? "" : p.getProducts().get(0);
                if (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) send(buyToken, "purchased", sku, p.getPurchaseToken());
                else send(buyToken, "failed", sku, "");   // pending (slow payment): not paid out now; restore() reports it once it completes
            }
        } else if (code == BillingClient.BillingResponseCode.USER_CANCELED) send(buyToken, "cancelled", "", "");
        else if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) send(buyToken, "failed", "", "");   // restore picks it up
        else send(buyToken, "failed", "", "");
    }

    public final class Js {
        @JavascriptInterface public boolean available() { return true; }
        @JavascriptInterface public String prices() {
            JSONObject o = new JSONObject();
            try {
                for (Map.Entry<String, ProductDetails> e : details.entrySet()) {
                    ProductDetails.OneTimePurchaseOfferDetails d = e.getValue().getOneTimePurchaseOfferDetails();
                    if (d != null) o.put(e.getKey(), d.getFormattedPrice());
                }
            } catch (Exception ex) { /* partial list is fine */ }
            return o.toString();
        }
        @JavascriptInterface public void purchase(String sku, String token) {
            activity.runOnUiThread(() -> {
                buyToken = token;
                ProductDetails d = details.get(sku);
                if (!ensure() || d == null) { if (client != null && client.isReady()) loadDetails(); send(token, "failed", sku, ""); return; }
                List<BillingFlowParams.ProductDetailsParams> one = new ArrayList<>();
                one.add(BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(d).build());
                BillingResult r = client.launchBillingFlow(activity, BillingFlowParams.newBuilder().setProductDetailsParamsList(one).build());
                if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) send(token, "failed", sku, "");
            });
        }
        @JavascriptInterface public void restore(String token) {
            activity.runOnUiThread(() -> {
                if (!ensure()) { send(token, "failed", "", ""); return; }
                client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(), (result, list) -> {
                    if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) { send(token, "failed", "", ""); return; }
                    for (Purchase p : list) {
                        if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED || p.getProducts().isEmpty()) continue;
                        send(token, "owned", p.getProducts().get(0), p.getPurchaseToken());
                    }
                    send(token, "done", "", "");
                });
            });
        }
        @JavascriptInterface public void consume(String purchaseId) {
            activity.runOnUiThread(() -> {
                if (!ensure()) return;
                client.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(purchaseId).build(), (r, t) -> Log.d(TAG, "consume: " + r.getResponseCode()));
            });
        }
        @JavascriptInterface public void acknowledge(String purchaseId) {
            activity.runOnUiThread(() -> {
                if (!ensure()) return;
                client.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(purchaseId).build(), r -> Log.d(TAG, "acknowledge: " + r.getResponseCode()));
            });
        }
    }
}
