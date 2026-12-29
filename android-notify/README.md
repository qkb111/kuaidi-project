# 免 root 通知转发 App（android-notify）

不 root 的取件码同步方案：手机通知 → 本机解析 → 只发结构化字段 → relay → 网页实时显示。

```
快递 App 通知
   │ NotificationListenerService（系统授予「通知使用权」，无需 root）
   ▼
本机解析（包名白名单 + 取件码引擎）
   │ 只发送 code / source / place / receivedAt / status
   ▼
POST /api/ingest ──▶ relay ──SSE──▶ notify.html
```

## 隐私设计（默认不上传原文）

- **权限只有 `INTERNET`**；监听能力来自系统「通知使用权」，不是普通权限，也不需要 root。
- **包名前缀白名单**：只处理菜鸟、淘宝、京东、顺丰、丰巢、拼多多、抖音；其他 App 的通知直接丢弃。
- **只在内存解析**：不保存通知原文、不写日志、不落盘；解析完立即丢弃原文。
- **只上传结构化字段**：`code` / `source` / `place` / `receivedAt` / `status`，不含标题、正文、手机号、地址原文。
- **无第三方 SDK**：没有统计、广告、崩溃上报；整个 App 只有三个 Java 文件和一个布局。
- 代码全部在本仓库，建议自己编译签名后再安装。

对比 root 方案：

| | 本 App（免 root） | PickupCodeGrabber（root） |
| --- | --- | --- |
| root | 不需要 | 必须 |
| 授权 | 通知使用权 | LSPosed 作用域 |
| 短信 | 覆盖不到 | 可 Hook 短信 |
| 通知覆盖 | 依赖 App 是否把码放进通知 | 更全、更早 |
| 隐私面 | 只看通知，本机过滤 | 系统级 Hook |

## 目录

```
android-notify/
├── app/src/main/
│   ├── AndroidManifest.xml                  # INTERNET + 通知监听服务声明
│   ├── java/com/campusexpress/notify/
│   │   ├── PickupCodeExtractor.java         # 识别引擎（纯 Java，可 JVM 单测）
│   │   ├── NotificationRelayService.java    # 白名单、解析、去重、上报
│   │   └── MainActivity.java                # 配置 relay 地址 / token
│   └── res/layout/activity_main.xml
├── tools/ExtractorTest.java                 # 49 条上游黄金用例
├── gradlew / gradlew.bat / gradle/wrapper/  # Gradle 8.9 wrapper
└── README.md
```

## 构建

要求：**JDK 17+**、**Android Studio Ladybug（2024.2）或更新**（AGP 8.7.3，compileSdk 35）。

1. Android Studio → **Open** → 选择 `android-notify/` 目录；
2. 等 Gradle Sync 完成（首次会下载 AGP 与 SDK 组件）；
3. **Build → Build App Bundle(s) / APK(s) → Build APK(s)**；
4. 产物在 `app/build/outputs/apk/debug/app-debug.apk`。

命令行（可选）：

```bash
cd android-notify
./gradlew assembleDebug        # Windows: gradlew.bat assembleDebug
```

> 本项目没有签名配置。自己用 debug 签名即可；要分发给别人，请用你自己的 keystore 签名 release 包。

## 使用

1. 安装 APK，打开 App；
2. 点 **打开通知使用权设置** → 找到「取件码通知转发」→ 允许；
3. 填 relay 地址和 token（与 `relay/README.md` 里的一致），点保存；
4. 让快递 App 发一条取件通知，网页 `notify.html` 会实时出现。

App 只在收到白名单 App 的通知时工作，不需要常驻、不需要自启动。

## 包名白名单

在 `NotificationRelayService.java` 的 `PACKAGE_PREFIXES` 里维护：

```java
"com.cainiao",              // 菜鸟 / 菜鸟裹裹
"com.taobao",               // 淘宝
"com.jingdong",             // 京东
"com.sf",                   // 顺丰速运
"com.fengchao",             // 丰巢
"com.xunmeng.pinduoduo",    // 拼多多
"com.ss.android.ugc.aweme", // 抖音
```

需要支持其他 App 时加一行前缀即可，别改成“全部 App”。

## 识别引擎与测试

`PickupCodeExtractor.java` 与网页端 `js/pickup-parser.js` 是同一套规则（上游 v14）的 Java/JS 双实现。

JVM 回归（不需要 Android SDK）：

```bash
cd android-notify
javac -encoding UTF-8 -d out \
  app/src/main/java/com/campusexpress/notify/PickupCodeExtractor.java \
  tools/ExtractorTest.java
java -cp out ExtractorTest
# pickup-extractor: 50/50 通过
```

## 部署 relay（本地 / 自建）

### A. 本地电脑 + 同一 Wi-Fi（最快）

```bash
cd relay
RELAY_TOKEN="$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")"
RELAY_TOKEN="$RELAY_TOKEN" node server.js
```

1. 查电脑局域网 IP：`ipconfig`（如 `192.168.1.10`）；
2. Windows 防火墙放行 8787（只对专用网络）；
3. 手机 App 填 `http://192.168.1.10:8787` + token；
4. 网页也用局域网访问（`http://192.168.1.10:8000`），否则 HTTPS 页面会被混合内容拦截。

### B. 自建 VPS（公网，推荐 HTTPS）

```bash
# 服务器上
RELAY_TOKEN="<随机 32 位>" ALLOWED_ORIGINS="https://qkb111.github.io" node relay/server.js
```

用 Caddy 反代并自动签发证书：

```
relay.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

systemd 示例：

```ini
[Unit]
Description=campus-express relay
After=network.target

[Service]
WorkingDirectory=/opt/kuaidi-project/relay
Environment=RELAY_TOKEN=<随机 32 位>
Environment=ALLOWED_ORIGINS=https://qkb111.github.io
ExecStart=/usr/bin/node server.js
Restart=always

[Install]
WantedBy=multi-user.target
```

手机 App 填 `https://relay.example.com`，网页「连接设置」填同一个地址。

> 不建议把 relay 直接暴露成无鉴权的公网接口；token 泄露等于别人能读你的取件码。

### C. 家庭 NAS / 树莓派

同 A，把 relay 放内网，用 Tailscale 或 WireGuard 组网访问，公网不开放端口，隐私最好。

## 限制

- **覆盖不到短信**：免 root 拿不到短信内容；只有 App 把取件码放进通知时才能抓到。
- 不同 App 的通知文案差异大，识别率取决于通知是否包含“取件码/凭”等锚点。
- 部分 ROM 会折叠通知文本，可能拿不到完整正文。
- 清后台/卸载重装后需要重新授予通知使用权。

## 安全提醒

- 只连**你自己控制**的 relay；不要用陌生人搭的公共中继。
- 公网必须 HTTPS；token 每台设备一个，泄露后立即更换。
- `usesCleartextTraffic="true"` 是为了局域网调试；正式分发可以删掉，强制 HTTPS。
- 通知使用权会暴露所有通知给本 App，请确认设备上没有其他不可信的监听类 App。