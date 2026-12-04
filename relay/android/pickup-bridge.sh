#!/system/bin/sh
#
# PickupCodeGrabber → campus-express relay 桥接脚本
#
# 作用：以 root 身份定时读取 PickupCodeGrabber 的本地 SQLite 库，
#       把新增的取件记录以行格式 POST 到中继服务，网页端再通过 SSE 实时收到。
#
# 运行方式（任选其一）：
#   1) Magisk：放到 /data/adb/service.d/99-pickup-bridge.sh 并 chmod 755
#   2) Termux：tsu 后手动运行，或用 Termux:Boot 开机启动
#
# 配置：/data/adb/pickup-bridge.conf（参考 config.example.sh）

set -u

CONF="${PICKUP_BRIDGE_CONF:-/data/adb/pickup-bridge.conf}"
LOG_TAG="pickup-bridge"

say() {
  if command -v log >/dev/null 2>&1; then
    log -t "$LOG_TAG" "$*"
  else
    echo "$LOG_TAG: $*"
  fi
}

[ -f "$CONF" ] && . "$CONF"

RELAY_URL="${RELAY_URL:-}"
TOKEN="${TOKEN:-}"
DB="${DB:-/data/user/0/io.github.okaidev.pickupcode/databases/pickup_records.db}"
SQLITE3="${SQLITE3:-sqlite3}"
CURL="${CURL:-curl}"
INTERVAL="${INTERVAL:-5}"
LAST_FILE="${LAST_FILE:-/data/adb/pickup-bridge.last}"

if [ -z "$RELAY_URL" ] || [ -z "$TOKEN" ]; then
  say "缺少 RELAY_URL 或 TOKEN，请在 $CONF 中配置"
  exit 1
fi

# 去掉末尾斜杠，避免拼出 //api/ingest
RELAY_URL="${RELAY_URL%/}"

# 等数据库出现（刚开机时 App 可能还没建库）
i=0
while [ ! -f "$DB" ] && [ "$i" -lt 60 ]; do
  sleep 5
  i=$((i + 1))
done

say "start: relay=$RELAY_URL db=$DB"

while true; do
  if [ ! -f "$DB" ]; then
    sleep 30
    continue
  fi

  LAST=$(cat "$LAST_FILE" 2>/dev/null || echo 0)
  case "$LAST" in ''|*[!0-9]*) LAST=0 ;; esac

  # 只取用户真实记录（is_test = 0），按 id 增量读取
  ROWS=$("$SQLITE3" -separator '|' "$DB" \
    "SELECT id, code, COALESCE(source,''), COALESCE(place,''), received_at, status \
     FROM pickup_records WHERE id > $LAST AND is_test = 0 ORDER BY id ASC LIMIT 50;" 2>/dev/null)

  if [ -n "$ROWS" ]; then
    NEW_LAST=$(printf '%s\n' "$ROWS" | tail -n 1 | cut -d'|' -f1)
    if printf '%s\n' "$ROWS" | "$CURL" -fsS --max-time 10 \
        -X POST "$RELAY_URL/api/ingest?format=lines" \
        -H "Authorization: Bearer $TOKEN" \
        -H 'Content-Type: text/plain; charset=utf-8' \
        --data-binary @- >/dev/null 2>&1; then
      echo "$NEW_LAST" > "$LAST_FILE"
      say "uploaded up to id=$NEW_LAST"
    else
      say "upload failed, will retry"
    fi
  fi

  sleep "$INTERVAL"
done