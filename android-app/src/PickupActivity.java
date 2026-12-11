package campus.parcel.pickuptest;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.SystemClock;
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
    private int expected, rounds, stable;
    private FrameLayout surface;
    private LinearLayout panel;
    private Button login, resume;
    private boolean showingLogin;
    private long queryStarted;
    private boolean warm;
    private TextView oldList;
    private final Runnable timeout = () -> showResult("查询超时，请重试。若登录已过期，可重新登录菜鸟。", true);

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
        openList();
    }
    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private TextView label(LinearLayout parent, String text, int size) {
        TextView t = new TextView(this);
        t.setText(text); t.setTextSize(size); t.setTextColor(Color.rgb(23,42,57));
        t.setPadding(dp(6),dp(8),dp(6),dp(8));
        parent.addView(t); return t;
    }
    private Button btn(LinearLayout parent, String title, Runnable action) {
        Button b = new Button(this); b.setText(title);
        b.setOnClickListener(v -> action.run()); parent.addView(b); return b;
    }
    private void closeWeb() {
        handler.removeCallbacksAndMessages(null);
        if (web != null) {
            WebView old = web; web = null;
            old.stopLoading(); surface.removeView(old); old.destroy();
        }
    }
    private void showResult(String message, boolean offerLogin) {
        closeWeb(); root.removeAllViews();
        getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        label(root, "我的待取件码", 27);
        label(root, message, 16);
        LinearLayout bar = new LinearLayout(this); root.addView(bar);
        btn(bar, "刷新取件码", this::openList);
        btn(bar, "返回首页", this::finish);
        btn(root, "通知里的取件码", this::openNotices);
        if (offerLogin) btn(root, "登录菜鸟", () -> { openList(); revealLogin(); });
        if (!seen.isEmpty()) {
            ScrollView scroll = new ScrollView(this); root.addView(scroll);
            LinearLayout rows = new LinearLayout(this); rows.setOrientation(LinearLayout.VERTICAL); scroll.addView(rows);
            for (String code : seen) label(rows, code, 24);
        }
    }
    private void openList() {
        queryStarted = SystemClock.elapsedRealtime();
        closeWeb(); root.removeAllViews(); seen.clear();
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        expected = -1; previous = ""; stable = 0; rounds = 0; showingLogin = false;
        label(root, "我的待取件码", 27);
        LinearLayout bar = new LinearLayout(this); root.addView(bar);
        btn(bar, "返回首页", this::finish);
        btn(bar, "取件通知", this::openNotices);
        resume = btn(bar, "已登录，查询取件码", this::openList);
        resume.setVisibility(View.GONE);
        surface = new FrameLayout(this);
        root.addView(surface, new LinearLayout.LayoutParams(-1, 0, 1));
        WebView prefetched = PendingPage.take();
        warm = prefetched != null;
        WebView page = warm ? prefetched : PendingPage.create(this); web = page;
        surface.addView(page, new FrameLayout.LayoutParams(-1, -1));
        // Keep a full-size viewport for lazy-loaded rows while showing only app UI.
        page.setAlpha(0); page.setFocusable(false);
        page.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL); panel.setClickable(true);
        panel.setBackgroundColor(Color.WHITE); surface.addView(panel, new FrameLayout.LayoutParams(-1, -1));
        status = label(panel, "正在查询待取件码…", 18);
        ProgressBar progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true); panel.addView(progress);
        login = btn(panel, "登录菜鸟", this::revealLogin);
        login.setVisibility(View.GONE);
        SharedPreferences cache = getSharedPreferences("pickup", MODE_PRIVATE);
        long at = cache.getLong("at",0);
        String old = cache.getString("list","");
        oldList = null;
        if (!old.isEmpty() && at <= System.currentTimeMillis() && at > System.currentTimeMillis()-3600000) {
            String time = android.text.format.DateFormat.getTimeFormat(this).format(new Date(at));
            oldList = label(panel, "上次查询 " + time + " · 正在更新\n" + old, 18);
        }
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                if (!req.isForMainFrame()) return false;
                if (PendingPage.allowed(req.getUrl())) return false;
                promptLogin();
                return true;
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (web != v) return;
                CookieManager.getInstance().flush();
                if (url.startsWith("https://login.") || url.contains("/login")) {
                    promptLogin();
                }
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (web == v && r.isForMainFrame() && !showingLogin)
                    showResult("连接菜鸟失败，请检查网络后重试。", false);
            }
        });
        if (!warm) PendingPage.load(page);
        else if (page.getUrl() != null && page.getUrl().startsWith("https://login.")) promptLogin();
        handler.postDelayed(timeout, 120_000);
        handler.postDelayed(() -> poll(page), 250);
    }
    private void openNotices() { startActivity(new Intent(this, NoticeActivity.class)); }
    private void promptLogin() {
        if (showingLogin) return;
        if (oldList != null) oldList.setVisibility(View.GONE);
        getSharedPreferences("pickup",MODE_PRIVATE).edit().remove("list").remove("at").apply();
        status.setText("菜鸟需要验证登录，完成后即可继续查询。");
        login.setVisibility(View.VISIBLE);
    }
    private void revealLogin() {
        showingLogin = true;
        resume.setVisibility(View.VISIBLE);
        handler.removeCallbacks(timeout);
        panel.setVisibility(View.GONE);
        web.setAlpha(1); web.setFocusableInTouchMode(true);
        web.getSettings().setLoadsImagesAutomatically(true);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
    }
    private boolean source(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
        return "https".equals(u.getScheme()) && HOST.equals(u.getHost()) && PATH.equals(u.getPath());
    }
    private void poll(WebView v) {
        if (web != v || showingLogin || isFinishing()) return;
        if (!source(v.getUrl())) {
            handler.postDelayed(() -> poll(v), 1000); return;
        }
        v.evaluateJavascript(reader, result -> {
            if (web != v || showingLogin || isFinishing()) return;
            if (!source(v.getUrl())) { handler.postDelayed(() -> poll(v), 1000); return; }
            try {
                JSONObject view = new JSONObject(result);
                if (view.optBoolean("login")) { promptLogin(); return; }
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
                    getSharedPreferences("pickup",MODE_PRIVATE).edit().putBoolean("used",true)
                        .putLong("at",System.currentTimeMillis()).putString("list",String.join("\n", seen)).apply();
                    android.util.Log.i("CampusPickupTime", "verified_ms=" +
                            (SystemClock.elapsedRealtime()-queryStarted) + " preloaded=" + warm);
                    showResult("本次刷新完成 · 菜鸟待取 " + expected + " 件 · 已核对 " + seen.size() + " 个取件码", false); return;
                }
                if (++rounds >= 24) {
                    showResult("未能核对完整列表 · 已读 " + seen.size() + " 个取件码 · " +
                        (expected < 0 ? "菜鸟总数未知" : "菜鸟待取 " + expected + " 件"), false); return;
                }
                if (stable >= 1 && (expected < 0 || seen.size() < expected)) {
                    v.evaluateJavascript("if(location.origin==='https://"+HOST+"'&&location.pathname==='"+PATH+"'){const box=[document.scrollingElement,...document.querySelectorAll('main,section,ul,div')].find(e=>e&&e.clientHeight>100&&e.scrollHeight-e.clientHeight-e.scrollTop>4&&(e===document.scrollingElement||/auto|scroll/.test(getComputedStyle(e).overflowY)));if(box)box.scrollTop+=box.clientHeight*0.8;}",null);
                }
            } catch (JSONException e) {
                // Login, loading and unsupported page layouts have no verified list.
            }
            // Confirm a complete snapshot quickly; allow partial lists time to load or scroll.
            int delay = expected >= 0 && seen.size() == expected ? 250 : 750;
            handler.postDelayed(() -> poll(v), delay);
        });
    }
    @Override protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); }
    @Override protected void onDestroy() { closeWeb(); super.onDestroy(); }
}
