#!/usr/bin/env bash
# Watches GitHub Pages until "Enforce HTTPS" is ticked and the subdomain serves
# a valid certificate, rewriting a self-refreshing status page each cycle.
#
#   ./scripts/watch-https.sh            # poll every 60s, notify on success
#   ./scripts/watch-https.sh 30         # poll every 30s
#
# Exits 0 once HTTPS works, 1 if it gives up after MAX_CYCLES.

set -uo pipefail

REPO="scorpionlegend/adopt-mega-servers"
DOMAIN="app.adoptmegaservers.fans"
INTERVAL="${1:-60}"
MAX_CYCLES="${2:-240}"
OUT="${TMPDIR:-/tmp}/ams-https-status.html"

cycle=0
while [ "$cycle" -lt "$MAX_CYCLES" ]; do
  cycle=$((cycle + 1))
  now=$(date "+%Y-%m-%d %H:%M:%S")

  enforced=$(gh api "repos/$REPO/pages" --jq '.https_enforced' 2>/dev/null || echo "unknown")
  cert=$(gh api "repos/$REPO/pages" --jq '.has_custom_certificate' 2>/dev/null || echo "unknown")
  code=$(curl -s -o /dev/null -w "%{http_code}" -m 20 "https://$DOMAIN/" 2>/dev/null || true)
  [ -z "$code" ] && code="000"
  cn=$(echo | openssl s_client -connect "$DOMAIN:443" -servername "$DOMAIN" 2>/dev/null \
        | grep -m1 "subject=" | sed 's/.*CN *= *//' || true)
  [ -z "$cn" ] && cn="none"

  ok=no
  if [ "$enforced" = "true" ] && [ "$code" = "200" ] && [ "$cn" = "$DOMAIN" ]; then
    ok=yes
  fi

  if [ "$ok" = "yes" ]; then
    state="LIVE"; color="#16a34a"; bg="#f0fdf4"; border="#86efac"
    headline="HTTPS is live"
    detail="Enforce HTTPS is ticked and $DOMAIN serves its own certificate."
  else
    state="WAITING"; color="#b45309"; bg="#fffbeb"; border="#fcd34d"
    headline="Waiting for Enforce HTTPS"
    detail="The box is not ticked yet, or the certificate has not been issued."
  fi

  cat > "$OUT" <<HTML
<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="refresh" content="15">
<title>$state - $DOMAIN</title>
<style>
  :root { color-scheme: light }
  body { margin:0; min-height:100vh; display:grid; place-items:center;
         font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
         background:#f8fafc; color:#0f172a; padding:24px }
  .card { width:min(560px,100%); background:$bg; border:2px solid $border;
          border-radius:18px; padding:28px 30px; box-shadow:0 10px 30px rgba(15,23,42,.08) }
  .pill { display:inline-flex; align-items:center; gap:9px; font-weight:700;
          font-size:13px; letter-spacing:.08em; color:$color; text-transform:uppercase }
  .dot { width:11px; height:11px; border-radius:50%; background:$color;
         box-shadow:0 0 0 4px ${color}22 }
  h1 { margin:14px 0 6px; font-size:26px; letter-spacing:-.02em }
  p.sub { margin:0 0 22px; color:#475569; font-size:14.5px }
  dl { display:grid; grid-template-columns:auto 1fr; gap:10px 18px; margin:0;
       font-size:14px; border-top:1px solid $border; padding-top:18px }
  dt { color:#64748b }
  dd { margin:0; font-weight:600; font-variant-numeric:tabular-nums; word-break:break-all }
  .foot { margin-top:20px; font-size:12.5px; color:#94a3b8 }
</style></head>
<body><div class="card">
  <span class="pill"><span class="dot"></span>$state</span>
  <h1>$headline</h1>
  <p class="sub">$detail</p>
  <dl>
    <dt>Enforce HTTPS</dt><dd>$enforced</dd>
    <dt>Custom certificate</dt><dd>$cert</dd>
    <dt>https://$DOMAIN</dt><dd>$code</dd>
    <dt>Certificate CN</dt><dd>$cn</dd>
    <dt>Checked</dt><dd>$now</dd>
    <dt>Cycle</dt><dd>$cycle of $MAX_CYCLES</dd>
  </dl>
  <p class="foot">Refreshes every 15s. Stop with Ctrl+C in the terminal running watch-https.sh.</p>
</div></body></html>
HTML

  echo "[$now] cycle $cycle  enforced=$enforced  cert=$cert  https=$code  cn=$cn  -> $state"

  if [ "$ok" = "yes" ]; then
    osascript -e "display notification \"$DOMAIN now serves HTTPS\" with title \"Enforce HTTPS is on\"" 2>/dev/null || true
    echo "HTTPS is live: https://$DOMAIN/"
    exit 0
  fi

  sleep "$INTERVAL"
done

echo "Gave up after $MAX_CYCLES cycles; still waiting on https://$DOMAIN/"
exit 1
