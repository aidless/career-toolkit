#!/usr/bin/env bash
# 部署 career-toolkit PWA（静态）+ telemetry API 到 ecs-hz 的 wanxiangapp.xyz/career/。
# 幂等：可反复执行。只在 nginx 追加 /career/ 与 /career/api/ 两个 location，
# 不碰根 /、/portfolio/、/oneperson/。动 nginx 前备份，nginx -t 失败自动回滚。
# 本机由主会话统一执行；本脚本本身只写入、不运行。
# 用法：bash career-toolkit/deploy_career.sh
set -euo pipefail

HOST="${HOST:-ecs-hz}"
PORT="${PORT:-8131}"
ROOT="$(cd "$(dirname "$0")" && pwd)"
SRC="$ROOT/web"
SRV="$ROOT/server"
REMOTE_WEB=/var/www/career
REMOTE_SRV=/var/www/career-server
CONF=/etc/nginx/sites-enabled/wanxiang-ssl
BASE=https://wanxiangapp.xyz
TS="$(date -u +%Y%m%dT%H%M%S)"

echo "== 0. 本地前置检查"
[ -f "$SRC/index.html" ] || { echo "缺 $SRC/index.html"; exit 2; }
[ -f "$SRV/app.py" ] || { echo "缺 $SRV/app.py"; exit 2; }
[ -f "$SRV/schema.sql" ] || { echo "缺 $SRV/schema.sql"; exit 2; }
if grep -qE '(href|src)="/[^/]' "$SRC/index.html"; then
  echo "发现根绝对路径资源引用，子路径部署会 404，先修再用"; exit 2
fi
echo "  静态资源：$(find "$SRC" -type f | wc -l) 个文件，$(du -sh "$SRC" | cut -f1)"

echo "== 1. 打包并上传"
tar czf /tmp/career-web.tgz -C "$SRC" .
tar czf /tmp/career-server.tgz -C "$SRV" app.py schema.sql selftest.py
scp -o BatchMode=yes -o ConnectTimeout=10 /tmp/career-web.tgz /tmp/career-server.tgz "$HOST:/tmp/"

echo "== 2. 远端：静态文件 + systemd service（restart，不只 enable）"
ssh -o BatchMode=yes "$HOST" bash -s <<REMOTE
set -e
mkdir -p $REMOTE_WEB $REMOTE_SRV/data
tar xzf /tmp/career-web.tgz -C $REMOTE_WEB
tar xzf /tmp/career-server.tgz -C $REMOTE_SRV
chmod -R a+rX $REMOTE_WEB
chmod 644 $REMOTE_SRV/app.py $REMOTE_SRV/schema.sql
chown -R www-data:www-data $REMOTE_SRV/data
cat > /etc/systemd/system/career-api.service <<'UNIT'
[Unit]
Description=Career toolkit telemetry API (stdlib only)
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/career-server
Environment=PORT=$PORT
Environment=CAREER_EVENTS_DB=/var/www/career-server/data/events.db
ExecStart=/usr/bin/python3 /var/www/career-server/app.py
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable career-api
systemctl restart career-api
systemctl is-active --quiet career-api
sleep 1
curl -fsS http://127.0.0.1:$PORT/api/healthz
echo
echo "  career-api active on :$PORT"
REMOTE

echo "== 3. nginx locations（先备份，nginx -t 失败自动回滚）"
ssh -o BatchMode=yes "$HOST" bash -s <<REMOTE
set -e
CONF=$CONF
TS=$TS
mkdir -p /root/backups
if grep -q "location /career/api/" "\$CONF"; then
  echo "  /career/ 相关 location 已存在，跳过追加"
else
  cp "\$CONF" "/root/backups/wanxiang-ssl.bak-\$TS-before-career"
  cp "\$CONF" "/tmp/wanxiang-ssl.career.rollback"
  python3 - "\$CONF" <<'PY'
import sys
p = sys.argv[1]
s = open(p, encoding="utf-8").read()
block = '''
    # ── Career toolkit PWA + telemetry API ──
    location /career/api/ {
        proxy_pass http://127.0.0.1:$PORT/api/;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
    location /career/ {
        alias /var/www/career/;
        index index.html;
        try_files \$uri \$uri/ =404;
    }
'''
i = s.rstrip().rfind("}")
assert i > 0, "找不到配置末尾 }，拒绝写入"
s = s[:i] + block + s[i:]
open(p, "w", encoding="utf-8").write(s)
print("  /career/ 与 /career/api/ 已追加")
PY
  if ! nginx -t 2>&1; then
    echo "  nginx -t 失败，回滚配置"
    cp /tmp/wanxiang-ssl.career.rollback "\$CONF"
    nginx -t
    exit 3
  fi
  systemctl reload nginx
fi
nginx -t 2>&1 | tail -2
REMOTE

echo "== 4. 公网验活（curl --retry 3）"
check() {
  local path="$1" code=""
  code=$(curl -sS -o /dev/null -w '%{http_code}' --retry 3 --retry-delay 1 \
         --retry-connrefused --max-time 15 "$BASE$path" || true)
  echo "  $code  $BASE$path"
  [ "$code" = "200" ] || return 1
}
check /career/
check /career/stats.html
check /career/api/healthz

echo "== 5. 回归确认：既有路由未受影响"
check /portfolio/
check /
check /oneperson/
echo "DEPLOY OK — $BASE/career/"
