package com.campusexpress.notify;

import android.app.Notification;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 免 root 通知监听：
 *  - 只处理白名单包名的通知；
 *  - 只在内存里解析，提取取件码与地点；
 *  - 只把结构化字段 POST 给 relay，绝不上传通知原文；
 *  - 不写日志、不落盘通知内容。
 */
public class NotificationRelayService extends NotificationListenerService {

    private static final String TAG = "NotifyRelay";

    /** 包名前缀白名单；需要覆盖更多 App 时在这里追加 */
    private static final String[] PACKAGE_PREFIXES = {
            "com.cainiao",              // 菜鸟 / 菜鸟裹裹
            "com.taobao",               // 淘宝
            "com.jingdong",             // 京东
            "com.sf",                   // 顺丰速运
            "com.fengchao",             // 丰巢
            "com.xunmeng.pinduoduo",    // 拼多多
            "com.ss.android.ugc.aweme", // 抖音
    };

    private static final long DEDUPE_WINDOW_MS = 10 * 60 * 1000L;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    /** 简单的 LRU 去重，避免同一条通知反复更新时重复上报 */
    private final Map<String, Long> recent = new LinkedHashMap<String, Long>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) {
            return size() > 300;
        }
    };

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            handle(sbn);
        } catch (Throwable t) {
            // 只记异常类型，不打印通知内容
            Log.w(TAG, "handle failed: " + t.getClass().getSimpleName());
        }
    }

    private void handle(StatusBarNotification sbn) {
        if (sbn == null || sbn.getNotification() == null) return;

        String pkg = sbn.getPackageName();
        if (!isAllowedPackage(pkg)) return;

        String text = collectText(sbn);
        if (text.isEmpty() || text.length() > 4000) return;

        List<String> codes = PickupCodeExtractor.extractCodes(text);
        if (codes.isEmpty()) return;

        String place = PickupCodeExtractor.extractPlace(text);
        long now = System.currentTimeMillis();

        List<String> fresh = new ArrayList<>();
        synchronized (recent) {
            for (String code : codes) {
                String key = pkg + "|" + code;
                Long last = recent.get(key);
                if (last != null && now - last < DEDUPE_WINDOW_MS) continue;
                recent.put(key, now);
                fresh.add(code);
            }
        }
        if (fresh.isEmpty()) return;

        SharedPreferences sp = getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE);
        String url = sp.getString(MainActivity.KEY_URL, "").trim();
        String token = sp.getString(MainActivity.KEY_TOKEN, "").trim();
        if (url.isEmpty() || token.isEmpty()) return;

        String payload = buildPayload(fresh, place, pkg, now);
        if (payload == null) return;

        executor.execute(() -> post(url, token, payload));
    }

    private static boolean isAllowedPackage(String pkg) {
        for (String prefix : PACKAGE_PREFIXES) {
            if (pkg != null && pkg.startsWith(prefix)) return true;
        }
        return false;
    }

    /** 只拼接通知里可见的文本，用于本次解析；不保存、不上传 */
    private static String collectText(StatusBarNotification sbn) {
        Bundle extras = sbn.getNotification().extras;
        if (extras == null) return "";

        StringBuilder sb = new StringBuilder(256);
        append(sb, extras.getCharSequence(Notification.EXTRA_TITLE));
        append(sb, extras.getCharSequence(Notification.EXTRA_TEXT));
        append(sb, extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        append(sb, extras.getCharSequence(Notification.EXTRA_SUB_TEXT));

        CharSequence[] lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (lines != null) {
            for (CharSequence line : lines) append(sb, line);
        }
        return sb.toString().trim();
    }

    private static void append(StringBuilder sb, CharSequence value) {
        if (value == null) return;
        String s = value.toString().trim();
        if (!s.isEmpty()) {
            if (sb.length() > 0) sb.append(' ');
            sb.append(s);
        }
    }

    private static String buildPayload(List<String> codes, String place, String pkg, long now) {
        try {
            JSONArray items = new JSONArray();
            for (int i = 0; i < codes.size(); i++) {
                JSONObject item = new JSONObject();
                item.put("code", codes.get(i));
                item.put("source", sourceName(pkg));
                item.put("place", "—".equals(place) ? "" : place);
                item.put("receivedAt", now + i);
                item.put("status", "PENDING");
                items.put(item);
            }
            JSONObject root = new JSONObject();
            root.put("items", items);
            return root.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private static String sourceName(String pkg) {
        if (pkg.startsWith("com.cainiao")) return "菜鸟驿站";
        if (pkg.startsWith("com.taobao")) return "淘宝";
        if (pkg.startsWith("com.jingdong")) return "京东";
        if (pkg.startsWith("com.fengchao")) return "丰巢";
        if (pkg.startsWith("com.sf")) return "顺丰";
        if (pkg.startsWith("com.xunmeng.pinduoduo")) return "拼多多";
        if (pkg.startsWith("com.ss.android.ugc.aweme")) return "抖音";
        return "通知";
    }

    private void post(String url, String token, String payload) {
        HttpURLConnection conn = null;
        try {
            String endpoint = url.replaceAll("/+$", "") + "/api/ingest";
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(10_000);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Authorization", "Bearer " + token);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload.getBytes(StandardCharsets.UTF_8));
            }

            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) {
                Log.w(TAG, "relay HTTP " + status);
            } else {
                Log.i(TAG, "synced");
            }
        } catch (Exception e) {
            Log.w(TAG, "relay unreachable: " + e.getClass().getSimpleName());
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}