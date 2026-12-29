package campus.parcel.pickuptest;

import android.app.Activity;
import android.content.Context;
import android.net.Uri;
import android.os.SystemClock;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import java.util.Collections;

/** One foreground preload, handed off only to the pickup screen. All calls run on the UI thread. */
final class PendingPage {
    private static WebView prepared;
    private static long started;
    private static boolean reserved;
    static boolean allowed(Uri u) {
        String h = u.getHost();
        return "https".equals(u.getScheme()) && h != null && (h.equals("taobao.com") ||
                h.endsWith(".taobao.com") || h.equals("cainiao.com") || h.endsWith(".cainiao.com"));
    }
    static WebView create(Context c) {
        WebView page = new WebView(c.getApplicationContext());
        WebSettings s = page.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false);
        s.setAllowContentAccess(false); s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setLoadsImagesAutomatically(false); CookieManager.getInstance().setAcceptCookie(true);
        return page;
    }
    static void load(WebView page) {
        page.loadUrl(PickupActivity.SOURCE, Collections.singletonMap("Cache-Control", "no-cache"));
    }
    static void prepare(Activity owner) {
        if (prepared != null || !owner.getSharedPreferences("pickup",0).getBoolean("used",false)) return;
        FrameLayout parent = owner.findViewById(android.R.id.content);
        prepared = create(owner); started = SystemClock.elapsedRealtime(); reserved = false;
        prepared.setAlpha(0); prepared.setFocusable(false);
        prepared.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        prepared.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return r.isForMainFrame() && !allowed(r.getUrl());
            }
        });
        parent.addView(prepared, 0, new FrameLayout.LayoutParams(-1,-1)); load(prepared);
    }
    static void reserve() { reserved = prepared != null; }
    static WebView take() {
        if (!reserved || SystemClock.elapsedRealtime()-started > 30000) { discard(); return null; }
        WebView page = prepared; prepared = null; reserved = false;
        ((ViewGroup)page.getParent()).removeView(page);
        return page;
    }
    static void leaveHome() { if (!reserved) discard(); }
    static void discard() {
        if (prepared != null) {
            ((ViewGroup)prepared.getParent()).removeView(prepared);
            prepared.stopLoading(); prepared.destroy(); prepared = null;
        }
        reserved = false;
    }
}
