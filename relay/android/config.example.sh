# /data/adb/pickup-bridge.conf
# 复制本文件为 /data/adb/pickup-bridge.conf 后按实际情况修改。

# 中继服务地址（网页设置页里填同一个地址）
# 线上页面是 HTTPS，中继也必须 HTTPS，否则浏览器会拦截混合内容
RELAY_URL="https://relay.example.com"

# 与 relay 的 RELAY_TOKEN 保持一致（至少 16 位，建议随机生成）
TOKEN="请替换为至少16位的随机令牌"

# PickupCodeGrabber 的数据库（root 才能读）
DB="/data/user/0/io.github.okaidev.pickupcode/databases/pickup_records.db"

# sqlite3 / curl 可执行文件路径；Termux 环境可以改成完整路径
# SQLITE3="/data/data/com.termux/files/usr/bin/sqlite3"
# CURL="/data/data/com.termux/files/usr/bin/curl"
SQLITE3="sqlite3"
CURL="curl"

# 轮询间隔（秒）
INTERVAL=5