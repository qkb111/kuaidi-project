package campus.parcel.pickuptest;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

public class HomeActivity extends Activity {
    private static final String DOMAIN = "appassets.androidplatform.net";
    private static final String BASE = "https://" + DOMAIN + "/site/";
    private static final String HOME = BASE + "index.html";
    private static final Set<String> FILES = new HashSet<>(Arrays.asList(
        "index.html", "map.html", "main-station.html", "style.css"));
    private WebView page;
    private LinearLayout toolbar;
    private String identityUrl;
    private boolean identity;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(getAssets().open("identity-url.txt"), "UTF-8"))) {
            identityUrl = reader.readLine();
        } catch (IOException e) { throw new IllegalStateException("Missing identity URL", e); }
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);
        root.setOnApplyWindowInsetsListener((v, i) -> {
            v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(),
                    i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
            return i;
        });
        toolbar = new LinearLayout(this);
        root.addView(toolbar);
        Button back = new Button(this);
        back.setText("返回首页"); back.setOnClickListener(v -> openHome()); toolbar.addView(back);
        Button retry = new Button(this);
        retry.setText("重新打开身份码"); retry.setOnClickListener(v -> page.loadUrl(identityUrl)); toolbar.addView(retry);
        page = new WebView(this);
        root.addView(page, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        CookieManager.getInstance().setAcceptCookie(true);
        page.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (!DOMAIN.equals(u.getHost())) return null;
                String path = u.getPath();
                if (path != null && path.startsWith("/site/") && FILES.contains(path.substring(6))) {
                    String mime = path.endsWith(".css") ? "text/css" : path.endsWith(".js") ? "application/javascript" : "text/html";
                    try { return new WebResourceResponse(mime, "UTF-8", getAssets().open(path.substring(1))); }
                    catch (IOException ignored) { /* Return a local 404. */ }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri u = request.getUrl();
                if (!"https".equals(u.getScheme())) return true;
                String url = u.toString();
                if (!identity && (PickupActivity.SOURCE.equals(url) || (BASE+"pickup.html").equals(url))) {
                    PendingPage.reserve();
                    startActivity(new Intent(HomeActivity.this, PickupActivity.class)); return true;
                }
                if (!identity && (BASE+"barcode.html").equals(url)) {
                    PendingPage.discard();
                    identity = true; toolbar.setVisibility(View.VISIBLE); page.loadUrl(identityUrl); return true;
                }
                if (identity) {
                    String h = u.getHost();
                    return h == null || !(h.equals("taobao.com") || h.endsWith(".taobao.com") ||
                                          h.equals("cainiao.com") || h.endsWith(".cainiao.com"));
                }
                if (DOMAIN.equals(u.getHost()) && !HOME.equals(url)) PendingPage.discard();
                return !DOMAIN.equals(u.getHost());
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (identity) CookieManager.getInstance().flush();
                else if (HOME.equals(url) && hasWindowFocus()) PendingPage.prepare(HomeActivity.this);
            }
        });
        openHome();
    }
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused && page != null && !identity && HOME.equals(page.getUrl())) PendingPage.prepare(this);
    }
    @Override protected void onStop() { PendingPage.leaveHome(); super.onStop(); }
    private void openHome() {
        identity = false; toolbar.setVisibility(View.GONE);
        page.loadUrl(HOME);
    }
    @Override public void onBackPressed() {
        if (!identity && (BASE+"main-station.html").equals(page.getUrl())) page.loadUrl(BASE+"map.html");
        else if (identity || !HOME.equals(page.getUrl())) openHome();
        else super.onBackPressed();
    }
    @Override protected void onDestroy() {
        ((LinearLayout)page.getParent()).removeView(page); page.destroy(); super.onDestroy();
    }
}
