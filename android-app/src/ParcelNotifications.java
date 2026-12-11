package campus.parcel.pickuptest;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.provider.Telephony;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.text.Normalizer;
import java.util.*;
import java.util.regex.*;

public class ParcelNotifications extends NotificationListenerService {
    static final String STORE = "arrival_notices";
    private static final long WEEK = 7L * 86400000;
    private static final Set<String> SOURCES = new HashSet<>(Arrays.asList("com.cainiao.wireless",
        "com.taobao.taobao", "com.jingdong.app.mall", "com.xunmeng.pinduoduo", "com.ss.android.ugc.aweme"));
    private static final Pattern CODE = Pattern.compile("(?<![0-9-])[0-9]{1,3}-[0-9]{1,2}-[0-9]{4,5}(?![0-9-])");
    private static final Pattern ARRIVAL = Pattern.compile("取件码|取货码|自提码|提货码|驿站|待取件|到站|快递柜|凭码取");
    private static final Pattern EXCLUDE = Pattern.compile("验证码|校验码|已取件|已签收|取件成功|上门取件|退货取件");

    static boolean enabled(Context c) {
        ComponentName service = new ComponentName(c, ParcelNotifications.class);
        if (android.os.Build.VERSION.SDK_INT >= 27)
            return c.getSystemService(NotificationManager.class).isNotificationListenerAccessGranted(service);
        String listeners = android.provider.Settings.Secure.getString(c.getContentResolver(),"enabled_notification_listeners");
        for (String item : listeners == null ? new String[0] : listeners.split(":"))
            if (service.equals(ComponentName.unflattenFromString(item))) return true;
        return false;
    }
    @Override public void onListenerConnected() {
        super.onListenerConnected();
        StatusBarNotification[] active = getActiveNotifications();
        if (active != null) for (StatusBarNotification n : active) onNotificationPosted(n);
    }
    @Override public void onNotificationPosted(StatusBarNotification n) {
        if (n == null || (!SOURCES.contains(n.getPackageName()) &&
                !n.getPackageName().equals(Telephony.Sms.getDefaultSmsPackage(this)))) return;
        if (n.getPostTime() < System.currentTimeMillis() - WEEK) return;
        Notification notification = n.getNotification();
        if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        Bundle data = notification.extras;
        if (data == null) return;
        String title = String.valueOf(data.getCharSequence(Notification.EXTRA_TITLE, ""));
        Set<String> codes = new LinkedHashSet<>();
        for (String key : Arrays.asList(Notification.EXTRA_TEXT, Notification.EXTRA_BIG_TEXT)) {
            collect(title, data.getCharSequence(key, ""), codes);
        }
        CharSequence[] lines = data.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (lines != null) for (CharSequence line : lines) collect(title, line, codes);
        if (codes.isEmpty()) return;
        SharedPreferences pref = getSharedPreferences(STORE, MODE_PRIVATE);
        SharedPreferences.Editor edit = pref.edit();
        for (String code : codes) edit.putLong(code, Math.max(n.getPostTime(), pref.getLong(code, 0)));
        edit.apply();
        recent(this);
    }
    private static void collect(String title, CharSequence body, Set<String> codes) {
        String text = Normalizer.normalize(title + " " + body, Normalizer.Form.NFKC).replace('–','-');
        if (!ARRIVAL.matcher(text).find() || EXCLUDE.matcher(text).find()) return;
        Matcher m = CODE.matcher(text);
        while (m.find()) codes.add(m.group());
    }
    static List<String> recent(Context c) {
        SharedPreferences pref = c.getSharedPreferences(STORE, MODE_PRIVATE);
        Map<String, ?> entries = pref.getAll();
        List<String> list = new ArrayList<>(entries.keySet());
        list.sort((a,b) -> Long.compare((Long)entries.get(b), (Long)entries.get(a)));
        SharedPreferences.Editor edit = pref.edit();
        long cutoff = System.currentTimeMillis() - WEEK;
        List<String> kept = new ArrayList<>();
        for (String code : list) {
            if (kept.size() < 50 && (Long)entries.get(code) >= cutoff) kept.add(code);
            else edit.remove(code);
        }
        edit.apply(); return kept;
    }
}
