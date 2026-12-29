# 通知同步中继（relay）

把手机通知里的取件码实时送到网页。

## 它解决什么问题

`PickupCodeGrabber`（LSPosed 模块）能从短信和 App 通知里提取取件码，但它**只在手机本地存 SQLite**，没有网络导出。本目录提供一个最小中继服务：

```
手机通知
   │ PickupCodeGrabber 提取并写入本地库
   ▼
/data/user/0/io.github.okaidev.pickupcode/databases/pickup_records.db
   │ root 桥接脚本增量读取（不修改 App）
   ▼
POST /api/ingest  ──▶  relay 服务  ──SSE──▶  notify.html
```

## 目录

```
relay/
├── server.js                # Node 18+，零依赖，SSE + 持久化 + token 鉴权
├── package.json
├── test/smoke.mjs           # 自测：鉴权、去重、行格式、SSE、CORS、持久化
└── android/
    ├── pickup-bridge.sh     # 手机端 root 桥接脚本
    └── config.example.sh    # 配置示例
```

## 一、本地跑起来（5 分钟）

```bash
cd relay
RELAY_TOKEN="$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")"
echo "把下面这个 token 记下来：$RELAY_TOKEN"
RELAY_TOKEN="$RELAY_TOKEN" node server.js
```

另开一个终端验证：

```bash
curl -s http://127.0.0.1:8787/api/health
# {"ok":true,"records":0,"clients":0}

curl -s -X POST 'http://127.0.0.1:8787/api/ingest?format=lines' \
  -H "Authorization: Bearer $RELAY_TOKEN" \
  -H 'Content-Type: text/plain' \
  --data-binary '1|582462|菜鸟驿站|南区店|1763000000000|PENDING'
# {"ok":true,"accepted":1,...}
```

浏览器打开网页（在项目根目录）：

```bash
python -m http.server 8000
# 访问 http://localhost:8000/notify.html
```

在页面「连接设置」里填：

- 中继地址：`http://localhost:8787`
- 访问令牌：上面生成的 `RELAY_TOKEN`

状态灯变绿后，再 POST 一条，页面就会自动出现新的取件码。

## 二、部署到公网（网页是 HTTPS，中继也必须 HTTPS）

任选一种：

**A. Cloudflare Tunnel（不用买服务器，适合演示）**

```bash
cloudflared tunnel --url http://127.0.0.1:8787
```

它会给你一个 `https://xxx.trycloudflare.com` 地址，填进网页即可。注意这个临时地址重启会变。

**B. VPS + Caddy（长期使用）**

`Caddyfile`：

```
relay.example.com {
    reverse_proxy 127.0.0.1:8787
    header {
        Access-Control-Allow-Origin https://qkb111.github.io
    }
}
```

然后 `caddy run`，把 `https://relay.example.com` 填进网页。

> 中继只监听本机时，记得用防火墙挡住 8787，只暴露 443。

## 三、手机端

前提：手机已经装好 `PickupCodeGrabber`（需要 Magisk/KernelSU + LSPosed），并在设置里打开「🔔 通知取件提取」。

桥接需要读取 App 的数据库，所以需要 root，并且手机上有 `sqlite3` 和 `curl`。

### 方式 1：Termux（最容易）

```bash
pkg install sqlite curl tsu
tsu            # 进入 root
# 把 relay/android/pickup-bridge.sh 和配置放到 /data/adb/
curl -fsSL -o /data/adb/pickup-bridge.sh \
  https://raw.githubusercontent.com/qkb111/kuaidi-project/feature/notification-relay/relay/android/pickup-bridge.sh
chmod 755 /data/adb/pickup-bridge.sh
cp /data/adb/pickup-bridge.conf.example /data/adb/pickup-bridge.conf   # 没有就手写
vi /data/adb/pickup-bridge.conf
sh /data/adb/pickup-bridge.sh
```

配置内容（`/data/adb/pickup-bridge.conf`）：

```sh
RELAY_URL="https://relay.example.com"
TOKEN="和网页里填的 token 一样"
SQLITE3="sqlite3"
CURL="curl"
INTERVAL=5
```

Termux 里长期运行建议：

```bash
termux-wake-lock
nohup tsu -c "sh /data/adb/pickup-bridge.sh" >/data/adb/pickup-bridge.log 2>&1 &
```

或用 Termux:Boot 放开机脚本。

### 方式 2：Magisk service.d（开机自启）

```bash
adb push relay/android/pickup-bridge.sh /data/local/tmp/
adb shell su -c "mkdir -p /data/adb/service.d && cp /data/local/tmp/pickup-bridge.sh /data/adb/service.d/99-pickup-bridge.sh && chmod 755 /data/adb/service.d/99-pickup-bridge.sh"
```

Magisk 以 root 运行该脚本；确保 `sqlite3`、`curl` 在 PATH 里，或在配置里写绝对路径（Termux 的路径也可用）。

### 验证

```bash
adb shell su -c "sh /data/adb/pickup-bridge.sh"   # 先看日志
adb shell su -c "logcat -s pickup-bridge"          # 看到 uploaded up to id=... 即成功
```

网页「通知同步」页应出现新码。也可以直接查中继：

```bash
curl -s "https://relay.example.com/api/records?token=$TOKEN"
```

## 四、接口

| 接口 | 方法 | 说明 |
| --- | --- | --- |
| `/api/health` | GET | 健康检查，无需鉴权 |
| `/api/ingest` | POST | 写入，`Authorization: Bearer <token>` |
| `/api/stream` | GET | SSE，token 放 `?token=`（EventSource 不能带请求头） |
| `/api/records` | GET | 拉全量记录，便于轮询兜底 |

写入支持两种格式：

- `Content-Type: application/json`：`{"items":[{"code":"582462","source":"菜鸟驿站","place":"南区店","receivedAt":1763000000000,"status":"PENDING"}]}`
- `Content-Type: text/plain`（手机脚本用）：每行 `id|code|source|place|received_at|status`

另外支持「原文模式」，适合 iOS 快捷指令——直接把整条通知文本交给服务端解析：

```bash
curl -s -X POST 'http://127.0.0.1:8787/api/ingest?format=text' \
  -H "Authorization: Bearer $RELAY_TOKEN" \
  -H 'Content-Type: text/plain' \
  --data-binary '【丰巢】凭22-2-3579到华润万家旁丰巢柜取件'
# {"ok":true,"accepted":1,...}
```

解析引擎与网页共用 `js/pickup-parser.js`（移植自 PickupCodeGrabber，MIT），
规则版本 v14，识别效果与网页粘贴一致。

去重键：`source|code|place`。重复上报不会产生多条，只刷新时间。

## 五、安全与边界

- 只处理**本人设备**上的取件码；令牌不要发到公开群。
- 令牌至少 16 位；建议用 `openssl rand -hex 24` 生成。
- 中继不落库任何账号信息，只存 `code/source/place/time/status`。
- 手机端脚本只读 App 数据库，不修改 App、不劫持网络。
- 若平台协议禁止自动化，请只在本人设备上使用，并优先用 App 自带的「导出」做备份。

## 六、常见问题

**读不到数据库**：确认路径是 `/data/user/0/io.github.okaidev.pickupcode/databases/pickup_records.db`，用 `su -c ls` 检查；WAL 模式下 `sqlite3` 只读也能看到已提交数据。

**`sqlite3: not found`**：Termux 里 `pkg install sqlite`；Magisk 环境可在配置里写 Termux 的绝对路径。

**网页连不上**：HTTPS 页面只能连 HTTPS 中继；检查 `ALLOWED_ORIGINS` 是否包含 `https://qkb111.github.io`。

**一直显示未连接**：`curl` 带 token 访问 `/api/stream` 看是否 401；中继日志里不应出现 token。

**重复记录**：桥接脚本上传失败会重试，服务端按 `source|code|place` 去重，重试是安全的。

## 七、自测

```bash
cd relay
node test/smoke.mjs
# relay smoke test: 8/8 passed
```