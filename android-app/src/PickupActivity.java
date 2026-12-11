package campus.parcel.pickuptest;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.*;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.util.*;

public class PickupActivity extends Activity {
    private static final String HOST = "pages-fast.m.taobao.com";
    private static final String PATH = "/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home";
    static final String SOURCE = "https://" + HOST + PATH;
    private final Handler handler = new Handler();
    private final Set<String> seen = new LinkedHashSet<>();
    private LinearLayout root;
    private TextView status;
    private WebView web;
    private String reader;
    private String previous;
    private int expected, rounds, waitingRounds, stable;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try (BufferedReader in = new BufferedReader(new InputStreamReader(getAssets().open("pending.js"), "UTF-8"))) {
            StringBuilder script = new StringBuilder();
            String line;
            while ((line = in.readLine()) != null) script.append(line).append('\n');
            reader = script.toString();
        } catch (IOException e) { throw new IllegalStateException("Missing packaged reader", e); }
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);
        root.setOnApplyWindowInsetsListener((v, i) -> {
            root.setPadding(dp(14), i.getSystemWindowInsetTop()+dp(10), dp(14), i.getSystemWindowInsetBottom());
            return i;
        });
        setContentView(root);
        openList(true);
    }
    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private TextView label(LinearLayout parent, String text, int size) {
        TextView t = new TextView(this);
        t.setText(text); t.setTextSize(size); t.setTextColor(Color.rgb(23,42,57));
        t.setPadding(dp(6),dp(8),dp(6),dp(8));
        parent.addView(t); return t;
    }
    private void btn(LinearLayout parent, String title, Runnable action) {
        Button b = new Button(this); b.setText(title);
        b.setOnClickListener(v -> action.run()); parent.addView(b);
    }
    private void closeWeb() {
        handler.removeCallbacksAndMessages(null);
        if (web != null) {
            WebView old = web; web = null;
            old.stopLoading(); root.removeView(old); old.destroy();
        }
    }
    private void home(String message) {
        closeWeb(); root.removeAllViews();
        label(root, "我的待取件码", 27);
        btn(root, "返回首页", this::finish);
        btn(root, "刷新取件码", () -> openList(true));
        label(root, message == null ? "点击查询菜鸟当前的待取件。首次使用请在官方页面登录。" : message, 16);
        if (message != null) btn(root, "核对菜鸟原页", () -> openList(false));
        if (message != null && !seen.isEmpty()) {
            ScrollView scroll = new ScrollView(this); root.addView(scroll);
            LinearLayout rows = new LinearLayout(this); rows.setOrientation(LinearLayout.VERTICAL); scroll.addView(rows);
            for (String code : seen) label(rows, code, 24);
        }
    }
    private void openList(boolean collect) {
        closeWeb(); root.removeAllViews(); seen.clear();
        expected = -1; previous = ""; stable = 0; rounds = 0; waitingRounds = 0;
        LinearLayout bar = new LinearLayout(this); root.addView(bar);
        btn(bar, "返回首页", this::finish); btn(bar, "重新查询", () -> openList(collect));
        status = label(root, "正在打开菜鸟待取件页…", 15);
        WebView page = new WebView(this); web = page;
        root.addView(page, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        WebSettings s = page.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false); s.setAllowContentAccess(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        CookieManager.getInstance().setAcceptCookie(true);
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                if (!req.isForMainFrame()) return false;
                Uri u = req.getUrl(); String h = u.getHost();
                if ("https".equals(u.getScheme()) && h != null &&
                    (h.equals("taobao.com") || h.endsWith(".taobao.com") ||
                     h.equals("cainiao.com") || h.endsWith(".cainiao.com"))) return false;
                status.setText("当前登录流程请求打开其他应用或网站，请选择官方网页登录方式。");
                return true;
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (web != v) return;
                CookieManager.getInstance().flush();
                handler.removeCallbacksAndMessages(null);
                if (source(url)) {
                    if (!collect) { status.setText("菜鸟原页 · 可直接核对待取件"); return; }
                    status.setText("正在核对菜鸟待取件列表。如页面要求登录，请先完成登录。");
                    handler.postDelayed(() -> poll(v), 900);
                } else {
                    status.setText("请在下方官方页面完成登录，再返回待取件列表或点「重新查询」。");
                }
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (web == v && r.isForMainFrame()) status.setText("网页加载失败，请点「重新查询」。");
            }
        });
        page.loadUrl(SOURCE);
    }
    private boolean source(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
        return "https".equals(u.getScheme()) && HOST.equals(u.getHost()) && PATH.equals(u.getPath());
    }
    private void poll(WebView v) {
        if (web != v || !source(v.getUrl()) || isFinishing()) return;
        v.evaluateJavascript(reader, result -> {
            if (web != v || !source(v.getUrl())) return;
            try {
                JSONObject view = new JSONObject(result);
                int total = view.getInt("total");
                if (total >= 0 && expected != total) { seen.clear(); rounds = 0; expected = total; }
                JSONArray codes = view.getJSONArray("codes");
                for (int j=0; j<codes.length(); j++) {
                    String code = codes.getString(j);
                    seen.add(code);
                }
                stable = result.equals(previous) ? stable+1 : 0; previous = result;
                if (stable >= 1 && total == expected && seen.size() == expected &&
                    (expected > 0 || view.optBoolean("empty"))) {
                    CookieManager.getInstance().flush();
                    home("本次刷新完成 · 菜鸟待取 " + expected + " 件 · 已核对 " + seen.size() + " 个取件码"); return;
                }
                if (++rounds >= 24) {
                    home("未能核对完整列表 · 已读 " + seen.size() + " 个取件码 · " +
                        (expected < 0 ? "菜鸟总数未知" : "菜鸟待取 " + expected + " 件")); return;
                }
                if (stable >= 1 && (expected < 0 || seen.size() < expected)) {
                    v.evaluateJavascript("if(location.origin==='https://"+HOST+"'&&location.pathname==='"+PATH+"'){const box=[document.scrollingElement,...document.querySelectorAll('main,section,ul,div')].find(e=>e&&e.clientHeight>100&&e.scrollHeight-e.clientHeight-e.scrollTop>4&&(e===document.scrollingElement||/auto|scroll/.test(getComputedStyle(e).overflowY)));if(box)box.scrollTop+=box.clientHeight*0.8;}",null);
                }
            } catch (JSONException e) {
                // Login, loading and unsupported page layouts have no verified list.
                if (++waitingRounds == 15) status.setText("尚未读到待取件列表，请查看下方菜鸟页面。");
                if (waitingRounds >= 180) return;
            }
            handler.postDelayed(() -> poll(v), 1100);
        });
    }
    @Override protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); }
    @Override protected void onDestroy() { closeWeb(); super.onDestroy(); }
}
