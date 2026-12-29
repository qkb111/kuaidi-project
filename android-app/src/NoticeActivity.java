package campus.parcel.pickuptest;

import android.app.Activity;
import android.content.*;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.widget.*;
import java.util.List;

public class NoticeActivity extends Activity {
    private LinearLayout layout;
    private TextView records;
    private final SharedPreferences.OnSharedPreferenceChangeListener changed = (p,k) -> renderRecords();
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView scroll = new ScrollView(this);
        layout = new LinearLayout(this); layout.setOrientation(LinearLayout.VERTICAL);
        int pad = (int)(16 * getResources().getDisplayMetrics().density);
        layout.setOnApplyWindowInsetsListener((v,i) -> {
            v.setPadding(pad, pad+i.getSystemWindowInsetTop(), pad, pad+i.getSystemWindowInsetBottom()); return i;
        });
        scroll.addView(layout); setContentView(scroll);
    }
    @Override protected void onResume() {
        super.onResume(); layout.removeAllViews();
        TextView title = new TextView(this); title.setText("通知里的取件码"); title.setTextSize(24); layout.addView(title);
        TextView info = new TextView(this); layout.addView(info);
        boolean enabled = ParcelNotifications.enabled(this);
        info.setText((enabled ? "通知使用权已开启。" : "需开启「通知使用权」。") +
            "仅识别物流平台和系统短信通知中的货架码，本机保留最近七天。包裹可能已取走。");
        Button settings = new Button(this); settings.setText(enabled ? "管理通知使用权" : "开启通知使用权");
        settings.setOnClickListener(v -> openSettings()); layout.addView(settings);
        Button back = new Button(this); back.setText("返回取件码"); back.setOnClickListener(v -> finish()); layout.addView(back);
        records = new TextView(this); records.setTextSize(19); layout.addView(records); renderRecords();
        getSharedPreferences(ParcelNotifications.STORE,MODE_PRIVATE).registerOnSharedPreferenceChangeListener(changed);
    }
    @Override protected void onPause() {
        getSharedPreferences(ParcelNotifications.STORE,MODE_PRIVATE).unregisterOnSharedPreferenceChangeListener(changed);
        super.onPause();
    }
    private void renderRecords() {
        List<String> codes = ParcelNotifications.recent(this);
        records.setText(codes.isEmpty() ? "还没有识别到取件通知。" : android.text.TextUtils.join("\n",codes));
    }
    private void openSettings() {
        if (Build.VERSION.SDK_INT >= 30) {
            Intent detail = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS);
            detail.putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                new ComponentName(this, ParcelNotifications.class).flattenToString());
            try { startActivity(detail); return; } catch (ActivityNotFoundException ignored) {}
        }
        try { startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)); }
        catch (ActivityNotFoundException ignored) {
            Toast.makeText(this,"请在系统设置中搜索「通知使用权」。",Toast.LENGTH_LONG).show();
        }
    }
}
