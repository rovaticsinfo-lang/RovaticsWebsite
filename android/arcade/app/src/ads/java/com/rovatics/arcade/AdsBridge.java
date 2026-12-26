package com.rovatics.arcade;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.annotation.NonNull;

import com.google.ads.mediation.admob.AdMobAdapter;
import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.RequestConfiguration;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;

import java.util.Arrays;
import java.util.ArrayList;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;

/**
 * Google AdMob for the games that opt in (only the product flavors that list src/ads in their source sets; the others do not even contain the ads SDK).
 * The page talks to this through window.RovaticsAds (see games/dh-ads.js in the CrowdRush repo):
 *     isReady(kind)  load(kind, nonPersonalised)  show(kind, token, nonPersonalised)  setAudience(band)  setConsent(personalised)
 * setAudience('u13' | 'teen' | 'adult') comes first: under 13 is tagged child-directed (max content rating G), 13 to 17 is tagged under the age of consent (rating T).
 * In the EEA / UK, Google's consent form (UMP, configured under AdMob > Privacy & messaging) is shown before the first ad request; no ad is requested until
 * the SDK says ads may be requested.
 * kind is "rewarded" or "interstitial". When an ad ends, the page is told with window.__dhAdResult(token, status), status being
 * "rewarded" (watched to the end), "closed" (dismissed early, or an interstitial that finished) or "failed" (no ad / error).
 * Ad unit ids are in res/values/ads.xml of the flavor. They are Google's TEST ids until the real ones are pasted in.
 * MainActivity installs this by name (reflection), so the other flavors compile without it.
 */
public final class AdsBridge {
    private static final String TAG = "AdsBridge";
    private final Activity activity;
    private final WebView web;
    private RewardedAd rewarded;
    private InterstitialAd interstitial;
    private boolean loadingRewarded, loadingInterstitial, started, sdkReady;
    private String audience = "adult";
    private boolean nonPersonalised = true;   // until the player has chosen in the game

    private AdsBridge(Activity a, WebView w) { activity = a; web = w; }

    /** Called by MainActivity (by reflection) right after the page's bridges are set up. */
    public static void install(Activity activity, WebView web) {
        web.addJavascriptInterface(new AdsBridge(activity, web).new Js(), "RovaticsAds");
    }

    private String unit(String name) {
        int id = activity.getResources().getIdentifier(name, "string", activity.getPackageName());
        return id == 0 ? "" : activity.getString(id);
    }
    private AdRequest request() {
        AdRequest.Builder b = new AdRequest.Builder();
        if (nonPersonalised) { Bundle x = new Bundle(); x.putString("npa", "1"); b.addNetworkExtrasBundle(AdMobAdapter.class, x); }
        return b.build();
    }
    /** Request settings: the age band (child-directed / under-age tagging, content rating) and the developer's own test phones. */
    private void applyConfig() {
        RequestConfiguration.Builder b = new RequestConfiguration.Builder();
        // Phones listed in res/values/ads.xml (admob_test_devices) always get TEST ads, even with the real ad unit ids, so you can develop with
        // the real ids without ever counting (or clicking) a live ad. The id of a phone is printed in logcat as "Use RequestConfiguration...setTestDeviceIds".
        String raw = unit("admob_test_devices").trim();
        if (!raw.isEmpty()) b.setTestDeviceIds(new ArrayList<>(Arrays.asList(raw.split("\\s*,\\s*"))));
        if ("u13".equals(audience)) {
            b.setTagForChildDirectedTreatment(RequestConfiguration.TAG_FOR_CHILD_DIRECTED_TREATMENT_TRUE)
             .setTagForUnderAgeOfConsent(RequestConfiguration.TAG_FOR_UNDER_AGE_OF_CONSENT_TRUE)
             .setMaxAdContentRating(RequestConfiguration.MAX_AD_CONTENT_RATING_G);
        } else if ("teen".equals(audience)) {
            b.setTagForChildDirectedTreatment(RequestConfiguration.TAG_FOR_CHILD_DIRECTED_TREATMENT_FALSE)
             .setTagForUnderAgeOfConsent(RequestConfiguration.TAG_FOR_UNDER_AGE_OF_CONSENT_TRUE)
             .setMaxAdContentRating(RequestConfiguration.MAX_AD_CONTENT_RATING_T);
        } else {
            b.setTagForChildDirectedTreatment(RequestConfiguration.TAG_FOR_CHILD_DIRECTED_TREATMENT_FALSE)
             .setTagForUnderAgeOfConsent(RequestConfiguration.TAG_FOR_UNDER_AGE_OF_CONSENT_FALSE);
        }
        MobileAds.setRequestConfiguration(b.build());
    }
    /** Asks for consent where the law requires it (UMP), then starts the ads SDK once ads may be requested. */
    private void start() {
        if (started) return;
        started = true;
        applyConfig();
        final ConsentInformation ci = UserMessagingPlatform.getConsentInformation(activity);
        if (ci.canRequestAds()) initSdk();   // consent was already settled in an earlier session
        ConsentRequestParameters params = new ConsentRequestParameters.Builder().setTagForUnderAgeOfConsent(!"adult".equals(audience)).build();
        ci.requestConsentInfoUpdate(activity, params,
            () -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity, formError -> { if (formError != null) Log.d(TAG, "consent form: " + formError.getMessage()); if (ci.canRequestAds()) initSdk(); }),
            error -> { Log.d(TAG, "consent info: " + error.getMessage()); if (ci.canRequestAds()) initSdk(); });
    }
    private void initSdk() {
        if (sdkReady) return;
        sdkReady = true;
        MobileAds.initialize(activity, status -> { Log.d(TAG, "ads ready"); activity.runOnUiThread(() -> { loadRewarded(); loadInterstitial(); }); });
    }
    private void result(String token, String status) {
        final String js = "window.__dhAdResult && window.__dhAdResult('" + token.replaceAll("[^A-Za-z0-9_-]", "") + "','" + status + "')";
        activity.runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    private void loadRewarded() {
        if (!sdkReady || rewarded != null || loadingRewarded) return;
        loadingRewarded = true;
        RewardedAd.load(activity, unit("admob_rewarded"), request(), new RewardedAdLoadCallback() {
            @Override public void onAdLoaded(@NonNull RewardedAd ad) { rewarded = ad; loadingRewarded = false; }
            @Override public void onAdFailedToLoad(@NonNull LoadAdError e) { rewarded = null; loadingRewarded = false; Log.d(TAG, "rewarded: " + e.getMessage()); }
        });
    }
    private void loadInterstitial() {
        if (!sdkReady || interstitial != null || loadingInterstitial) return;
        loadingInterstitial = true;
        InterstitialAd.load(activity, unit("admob_interstitial"), request(), new InterstitialAdLoadCallback() {
            @Override public void onAdLoaded(@NonNull InterstitialAd ad) { interstitial = ad; loadingInterstitial = false; }
            @Override public void onAdFailedToLoad(@NonNull LoadAdError e) { interstitial = null; loadingInterstitial = false; Log.d(TAG, "interstitial: " + e.getMessage()); }
        });
    }

    /** What the page can call. Runs on a WebView thread, so everything touching ads goes to the UI thread. */
    public final class Js {
        @JavascriptInterface public boolean isReady(String kind) {
            return "rewarded".equals(kind) ? rewarded != null : "interstitial".equals(kind) && interstitial != null;
        }
        @JavascriptInterface public void setAudience(String band) {
            activity.runOnUiThread(() -> { audience = "u13".equals(band) || "teen".equals(band) ? band : "adult"; if (started) applyConfig(); });
        }
        @JavascriptInterface public void setConsent(boolean personalised) {
            activity.runOnUiThread(() -> { nonPersonalised = !personalised; start(); loadRewarded(); loadInterstitial(); });
        }
        @JavascriptInterface public void load(String kind, boolean npa) {
            activity.runOnUiThread(() -> {
                nonPersonalised = npa; start();
                if ("rewarded".equals(kind)) loadRewarded(); else if ("interstitial".equals(kind)) loadInterstitial();
            });
        }
        @JavascriptInterface public void show(String kind, String token, boolean npa) {
            activity.runOnUiThread(() -> {
                nonPersonalised = npa; start();
                if ("rewarded".equals(kind)) showRewarded(token);
                else if ("interstitial".equals(kind)) showInterstitial(token);
                else result(token, "failed");
            });
        }
    }

    private void showRewarded(String token) {
        final RewardedAd ad = rewarded;
        if (ad == null) { loadRewarded(); result(token, "failed"); return; }
        rewarded = null;
        final boolean[] earned = { false };
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() { result(token, earned[0] ? "rewarded" : "closed"); loadRewarded(); }
            @Override public void onAdFailedToShowFullScreenContent(@NonNull AdError e) { result(token, "failed"); loadRewarded(); }
        });
        ad.show(activity, item -> earned[0] = true);
    }
    private void showInterstitial(String token) {
        final InterstitialAd ad = interstitial;
        if (ad == null) { loadInterstitial(); result(token, "failed"); return; }
        interstitial = null;
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() { result(token, "closed"); loadInterstitial(); }
            @Override public void onAdFailedToShowFullScreenContent(@NonNull AdError e) { result(token, "failed"); loadInterstitial(); }
        });
        ad.show(activity);
    }
}
