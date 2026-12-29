package com.campusexpress.notify;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.provider.Settings;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;

/**
 * 极简配置页：填 relay 地址和 token，并引导开启「通知使用权」。
 * 不申请任何账号、存储、短信权限。
 */
public class MainActivity extends Activity {

    public static final String PREFS = "relay";
    public static final String KEY_URL = "relay_url";
    public static final String KEY_TOKEN = "relay_token";

    private EditText urlInput;
    private EditText tokenInput;
    private TextView statusView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        urlInput = findViewById(R.id.relay_url);
        tokenInput = findViewById(R.id.relay_token);
        statusView = findViewById(R.id.listener_status);

        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        urlInput.setText(sp.getString(KEY_URL, "http://192.168.1.10:8787"));
        tokenInput.setText(sp.getString(KEY_TOKEN, ""));

        Button save = findViewById(R.id.save);
        save.setOnClickListener(v -> saveConfig());

        Button openSettings = findViewById(R.id.open_settings);
        openSettings.setOnClickListener(v -> {
            try {
                startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
            } catch (Exception e) {
                Toast.makeText(this, "无法打开通知使用权设置", Toast.LENGTH_SHORT).show();
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        updateStatus();
    }

    private void saveConfig() {
        String url = urlInput.getText().toString().trim();
        String token = tokenInput.getText().toString().trim();
        if (url.isEmpty() || token.isEmpty()) {
            Toast.makeText(this, "地址和 token 都要填", Toast.LENGTH_SHORT).show();
            return;
        }
        getSharedPreferences(PREFS, MODE_PRIVATE)
                .edit()
                .putString(KEY_URL, url)
                .putString(KEY_TOKEN, token)
                .apply();
        Toast.makeText(this, "已保存，收到取件通知时会自动同步", Toast.LENGTH_SHORT).show();
    }

    private void updateStatus() {
        boolean enabled = isListenerEnabled();
        statusView.setText(enabled ? "通知使用权：已开启" : "通知使用权：未开启（点下方按钮去开启）");
    }

    private boolean isListenerEnabled() {
        String flat = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        return flat != null && flat.contains(getPackageName());
    }
}