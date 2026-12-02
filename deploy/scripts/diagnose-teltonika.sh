#!/usr/bin/env bash
# Diagnose Teltonika Codec 8 TCP ingest + Achillio Travel device bindings.
# Safe to run via Actions from /tmp — pass REPO_ROOT=/opt/poreiago.
# Bump: 2026-11-19 12:02 EET dump last_hw even if live_map_fix not in container yet.
set -euo pipefail

ROOT="${REPO_ROOT:-}"
if [[ -z "$ROOT" || ! -d "$ROOT/deploy" ]]; then
  # Fallback only when script lives in-repo (…/deploy/scripts/…).
  ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
fi
cd "$ROOT"
ENV_FILE="${ENV_FILE:-$ROOT/deploy/.env.prod}"
COMPOSE=(docker compose --env-file "$ENV_FILE" -f "$ROOT/deploy/docker-compose.prod.yml")

echo "=== paths ==="
echo "ROOT=$ROOT"
echo "ENV_FILE=$ENV_FILE"
echo "cwd=$(pwd)"

echo
echo "=== git ==="
git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || true
git -C "$ROOT" log -1 --oneline 2>/dev/null || true

echo
echo "=== env (Teltonika) ==="
# Never `source` .env.prod — PEM / spaced values break bash.
env_get() {
  local key="$1"
  [[ -f "$ENV_FILE" ]] || return 0
  awk -F= -v k="$key" '
    $0 ~ "^[[:space:]]*#" { next }
    index($0, k "=") == 1 || $0 ~ "^[[:space:]]*" k "=" {
      sub(/^[^=]*=/, "", $0)
      gsub(/\r$/, "", $0)
      gsub(/^["'\'']|["'\'']$/, "", $0)
      val=$0
    }
    END { if (val != "") print val }
  ' "$ENV_FILE"
}
TELTONIKA_TCP_ENABLED="$(env_get TELTONIKA_TCP_ENABLED)"
TELTONIKA_TCP_PORT="$(env_get TELTONIKA_TCP_PORT)"
PLATFORM_INGRESS_IP="$(env_get PLATFORM_INGRESS_IP)"
echo "TELTONIKA_TCP_ENABLED=${TELTONIKA_TCP_ENABLED:-<unset>}"
echo "TELTONIKA_TCP_PORT=${TELTONIKA_TCP_PORT:-5027}"
echo "PLATFORM_INGRESS_IP=${PLATFORM_INGRESS_IP:-<unset>}"

PORT="${TELTONIKA_TCP_PORT:-5027}"
echo
echo "=== host listen :${PORT} ==="
ss -lnt "sport = :${PORT}" 2>/dev/null || netstat -lnt 2>/dev/null | grep ":${PORT}" || true
if command -v ufw >/dev/null 2>&1; then
  echo "ufw:"
  ufw status 2>/dev/null | grep -Ei "${PORT}|Status" || true
fi

echo
echo "=== docker port map ==="
"${COMPOSE[@]}" ps api-blue 2>/dev/null || true
API_CID="$("${COMPOSE[@]}" ps -q api-blue 2>/dev/null | head -1 || true)"
if [[ -n "${API_CID}" ]]; then
  docker port "$API_CID" 2>/dev/null || true
fi

echo
echo "=== device store (durable last_seen / points) ==="
echo "(Note: docker-exec get_teltonika_status counters are always 0 — fresh process.)"
echo "(Tracker pins without driver_id are allowed when IMEI/plate is bound here.)"
"${COMPOSE[@]}" exec -T api-blue python - <<'PY'
from travel_platform.telemetry.teltonika import list_devices

try:
    from travel_platform.telemetry.teltonika.device_store import live_map_fix
except ImportError:
    live_map_fix = None

rows = list_devices()
print("device_count=", len(rows))
for r in rows:
    if live_map_fix is not None:
        map_fix = live_map_fix(r)
    else:
        map_fix = (
            (r.get("last_hw_lat"), r.get("last_hw_lng"))
            if r.get("last_hw_lat") is not None
            else (r.get("last_lat"), r.get("last_lng"))
        )
    print(
        "device",
        "imei=", r.get("imei"),
        "plate=", r.get("vehicle_code"),
        "tenant=", r.get("tenant_id"),
        "enabled=", r.get("enabled"),
        "last_seen=", r.get("last_seen_at"),
        "lat=", r.get("last_lat"),
        "lng=", r.get("last_lng"),
        "hw_lat=", r.get("last_hw_lat"),
        "hw_lng=", r.get("last_hw_lng"),
        "fix_src=", r.get("last_fix_source"),
        "map_fix=", map_fix,
        "speed=", r.get("last_speed_kmh"),
        "points=", r.get("points_accepted"),
        "label=", r.get("label"),
    )
PY

echo
echo "=== TCP health probe (bogus IMEI — does NOT refresh real last_seen) ==="
"${COMPOSE[@]}" exec -T api-blue python - <<'PY'
import socket, struct
from datetime import datetime, timezone
from travel_platform.telemetry.teltonika import list_devices
from travel_platform.telemetry.teltonika.tcp_server import get_teltonika_status

# Server listening + reject path only (never login a bound IMEI — that faked online).
try:
    s = socket.create_connection(("127.0.0.1", 5027), timeout=5)
    imei = "000000000000001"
    s.sendall(struct.pack(">H", len(imei)) + imei.encode("ascii"))
    resp = s.recv(1)
    s.close()
    print(
        "PROBE_BOGUS reply=0x" + (resp.hex() if resp else "empty"),
        "REJECT_OK" if resp == b"\x00" else "UNEXPECTED",
    )
except Exception as exc:
    print("PROBE_FAIL", type(exc).__name__, str(exc)[:200])

st = get_teltonika_status()
print(
    "SERVER_STATUS",
    "listening=", st.get("listening"),
    "enabled=", st.get("enabled"),
    "active_connections=", st.get("active_connections"),
    "open_imeis=", st.get("open_imeis"),
    "accepted=", st.get("accepted_imeis"),
    "packets_ok=", st.get("packets_ok"),
)

now = datetime.now(timezone.utc)
print("DEVICE_ONLINE_WINDOW_SEC=90")
for r in list_devices():
    if not r.get("enabled"):
        continue
    seen = r.get("last_seen_at")
    age = None
    if seen:
        try:
            dt = datetime.fromisoformat(str(seen).replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            age = max(0.0, (now - dt).total_seconds())
        except Exception:
            age = None
    live = age is not None and age <= 90
    print(
        "DEVICE_LIVE_CHECK",
        "plate=", r.get("vehicle_code"),
        "imei=", r.get("imei"),
        "last_seen=", seen,
        "age_sec=", None if age is None else round(age, 1),
        "badge=", "ONLINE" if live else "OFFLINE",
        "speed=", r.get("last_speed_kmh"),
    )
PY

echo
echo "=== Achillio Travel tenant match ==="
"${COMPOSE[@]}" exec -T api-blue python - <<'PY'
import asyncio, json
from sqlalchemy import select
from app.core.database import AsyncSessionLocal
from app.models.tenant import Tenant
from app.services.tenant_modules import is_achillio_travel_office, is_poreiago_platform_office
from travel_platform.telemetry.teltonika import list_devices
from travel_platform.telemetry.processor import get_live_fleet
from uuid import UUID

async def main():
    async with AsyncSessionLocal() as session:
        rows = (await session.execute(select(Tenant))).scalars().all()
    ach = [t for t in rows if is_achillio_travel_office(t)]
    plat = [t for t in rows if is_poreiago_platform_office(t)]
    print("achillio_office_count=", len(ach))
    for t in ach:
        print(json.dumps({
            "id": str(t.id),
            "slug": t.slug,
            "subdomain": getattr(t, "subdomain", None),
            "custom_domain": getattr(t, "custom_domain", None),
            "legal_name": getattr(t, "legal_name", None),
        }, default=str))
    print("platform_office_count=", len(plat))
    for t in plat[:3]:
        print("platform", str(t.id), t.slug, getattr(t, "custom_domain", None))

    devices = list_devices()
    ach_ids = {str(t.id) for t in ach}
    plat_ids = {str(t.id) for t in plat}
    bound = [d for d in devices if str(d.get("tenant_id")) in ach_ids]
    wrong = [d for d in devices if str(d.get("tenant_id")) in plat_ids]
    other = [
        d for d in devices
        if str(d.get("tenant_id")) not in ach_ids and str(d.get("tenant_id")) not in plat_ids
    ]
    print("achillio_bound_devices=", len(bound))
    print("platform_bound_devices=", len(wrong))
    print("other_bound_devices=", len(other))
    for d in bound:
        seen = d.get("last_seen_at")
        has_fix = d.get("last_lat") is not None and d.get("last_lng") is not None
        status = "OK" if seen and has_fix else ("SEEN_NO_FIX" if seen else "WAITING")
        print(
            "ACHILLIO_GPS",
            status,
            "imei=", d.get("imei"),
            "plate=", d.get("vehicle_code"),
            "enabled=", d.get("enabled"),
            "last_seen=", seen,
            "lat=", d.get("last_lat"),
            "lng=", d.get("last_lng"),
            "points=", d.get("points_accepted"),
        )
    for d in wrong:
        print(
            "PLATFORM_GPS_MISBIND",
            "imei=", d.get("imei"),
            "plate=", d.get("vehicle_code"),
            "tenant=", d.get("tenant_id"),
            "last_seen=", d.get("last_seen_at"),
            "HINT=bound under PoreiaGo platform — re-add IMEI while logged into achilliotravel.com",
        )
    if not bound and not wrong and not other:
        print("ACHILLIO_GPS NONE — no IMEI in store at all")
    elif not bound:
        print("ACHILLIO_GPS NONE — no IMEI bound to Achillio Travel office")

    live = get_live_fleet()
    vehicles = getattr(live, "_vehicles", {}) or {}
    print("memory_vehicle_count=", len(vehicles))
    for tid in ach_ids:
        try:
            from travel_platform.telemetry.teltonika.hydrate_live import (
                hydrate_tenant_live_from_devices,
            )
            from travel_platform.telemetry.teltonika import hydrate_live as hl

            hl._last_hydrate_at.clear()
            n = await hydrate_tenant_live_from_devices(tid)
            print("achillio_hydrate_wrote=", n, "tenant=", tid)
        except Exception as exc:
            print("achillio_hydrate_error", tid, exc)
        try:
            rows = await live.list_active_for_admin_async(UUID(tid))
        except Exception as exc:
            print("achillio_live_list_error", tid, exc)
            continue
        print("achillio_live_active=", len(rows), "tenant=", tid)
        for r in rows[:20]:
            meta = live._vehicles.get(str(getattr(r, "vehicle_id", "")), {}) or {}
            print(
                "ACHILLIO_LIVE",
                getattr(r, "vehicle_id", None),
                getattr(r, "vehicle_code", None),
                getattr(r, "lat", None),
                getattr(r, "lng", None),
                getattr(r, "updated_at", None),
                "source=", meta.get("source"),
                "imei=", meta.get("imei"),
                "tracker_signal_at=", meta.get("tracker_signal_at"),
                "hydrated=", meta.get("hydrated_from_store"),
            )
        try:
            from travel_platform.telemetry.live_fleet_redis import load_live_vehicles
            from travel_platform.telemetry.office_fleet_filter import office_allows_live_driver

            remote = await load_live_vehicles(tid)
            print("achillio_redis_live=", len(remote or []), "tenant=", tid)
            for meta in (remote or [])[:20]:
                allowed = office_allows_live_driver(tid, meta.get("driver_id"), meta)
                print(
                    "ACHILLIO_REDIS",
                    meta.get("vehicle_code"),
                    meta.get("source"),
                    meta.get("lat"),
                    meta.get("lng"),
                    "allowed=", allowed,
                    "updated_at=", meta.get("updated_at"),
                )
        except Exception as exc:
            print("achillio_redis_error", tid, exc)

asyncio.run(main())
PY

echo
echo "=== trip_coordinates history (EEX5670 / last 7 days) ==="
"${COMPOSE[@]}" exec -T api-blue python - <<'PY'
import asyncio
from datetime import datetime, timedelta, timezone
from sqlalchemy import text

async def main():
    try:
        from database import AsyncSessionLocal
    except ImportError:
        from app.core.database import AsyncSessionLocal
    from travel_platform.telemetry.coordinate_buffer import pending_count
    from travel_platform.telemetry.teltonika import list_devices
    from travel_platform.telemetry.live_fleet_trail_redis import load_trails_matching_plate

    print("pending_buffer_points=", pending_count())
    devices = [d for d in (list_devices() or []) if d.get("enabled")]
    if not devices:
        print("HISTORY_CHECK no enabled Teltonika devices")
        return

    now = datetime.now(timezone.utc)
    since = now - timedelta(days=7)
    async with AsyncSessionLocal() as session:
        try:
            from travel_platform.telemetry.ensure_gps_schema import (
                ensure_trip_coordinates_schema,
            )

            ok = await ensure_trip_coordinates_schema(session)
            print("HISTORY_SCHEMA_ENSURE ok=", ok)
            if ok:
                from travel_platform.telemetry.teltonika_history_backfill import (
                    backfill_teltonika_last_known,
                )

                n = await backfill_teltonika_last_known(session)
                print("HISTORY_BACKFILL inserted=", n)
        except Exception as exc:
            print("HISTORY_SCHEMA_ENSURE_FAIL", type(exc).__name__, str(exc)[:180])
        for d in devices:
            plate = str(d.get("vehicle_code") or "").strip() or "?"
            tid = str(d.get("tenant_id") or "").strip()
            imei = str(d.get("imei") or "").strip()
            if not tid:
                print("HISTORY_SKIP plate=", plate, "no tenant")
                continue
            # Counts by UTC day for this plate / IMEI under its tenant.
            sql = text(
                """
                SELECT date_trunc('day', recorded_at AT TIME ZONE 'UTC') AS day_utc,
                       COUNT(*)::int AS n
                FROM trip_coordinates
                WHERE tenant_id = CAST(:tenant_id AS uuid)
                  AND recorded_at >= :since
                  AND (
                    UPPER(regexp_replace(COALESCE(raw_payload->>'bus_plate',''), '[^0-9A-Za-z]', '', 'g'))
                      = UPPER(regexp_replace(:plate, '[^0-9A-Za-z]', '', 'g'))
                    OR UPPER(regexp_replace(COALESCE(raw_payload->>'vehicle_code',''), '[^0-9A-Za-z]', '', 'g'))
                      = UPPER(regexp_replace(:plate, '[^0-9A-Za-z]', '', 'g'))
                    OR (:imei <> '' AND (
                      raw_payload->>'imei' = :imei
                      OR regexp_replace(COALESCE(raw_payload->>'imei',''), '[^0-9]', '', 'g') = :imei
                    ))
                  )
                GROUP BY 1
                ORDER BY 1
                """
            )
            try:
                rows = (await session.execute(
                    sql,
                    {"tenant_id": tid, "since": since, "plate": plate, "imei": imei},
                )).mappings().all()
            except Exception as exc:
                print("HISTORY_QUERY_FAIL plate=", plate, type(exc).__name__, str(exc)[:180])
                continue
            total = sum(int(r["n"] or 0) for r in rows)
            print(
                "HISTORY_7D",
                "plate=", plate,
                "tenant=", tid,
                "total=", total,
                "days=", len(rows),
                "last_seen=", d.get("last_seen_at"),
            )
            for r in rows:
                print("  DAY", r["day_utc"], "n=", r["n"])
            if total == 0:
                print("HISTORY_EMPTY plate=", plate, "— PostGIS has 0 points in last 7d")
            try:
                trail = await load_trails_matching_plate(tid, plate, limit=100000)
                print("REDIS_TRAIL plate=", plate, "points=", len(trail or []))
                if trail:
                    print(
                        "REDIS_TRAIL_SPAN",
                        "first=", (trail[0] or {}).get("t"),
                        "last=", (trail[-1] or {}).get("t"),
                    )
            except Exception as exc:
                print("REDIS_TRAIL_FAIL plate=", plate, type(exc).__name__, str(exc)[:120])

asyncio.run(main())
PY

echo
echo "=== GPS recovery scan (all-time PostGIS + Redis trail keys + backups) ==="
"${COMPOSE[@]}" exec -T api-blue python - <<'PY'
import asyncio
from sqlalchemy import text

async def main():
    try:
        from database import AsyncSessionLocal
    except ImportError:
        from app.core.database import AsyncSessionLocal
    async with AsyncSessionLocal() as session:
        try:
            total = (await session.execute(text("SELECT COUNT(*)::int FROM trip_coordinates"))).scalar()
            print("POSTGIS_TOTAL_ROWS=", total)
            rows = (await session.execute(text(
                """
                SELECT date_trunc('day', recorded_at AT TIME ZONE 'UTC') AS day_utc,
                       COUNT(*)::int AS n
                FROM trip_coordinates
                GROUP BY 1 ORDER BY 1 DESC LIMIT 14
                """
            ))).mappings().all()
            for r in rows:
                print("POSTGIS_DAY", r["day_utc"], "n=", r["n"])
            sample = (await session.execute(text(
                """
                SELECT recorded_at, ST_Y(geom) AS lat, ST_X(geom) AS lng,
                       raw_payload->>'vehicle_code' AS plate,
                       raw_payload->>'imei' AS imei,
                       raw_payload->>'source' AS source
                FROM trip_coordinates
                ORDER BY recorded_at DESC LIMIT 5
                """
            ))).mappings().all()
            for r in sample:
                print("POSTGIS_TIP", dict(r))
        except Exception as exc:
            print("POSTGIS_SCAN_FAIL", type(exc).__name__, str(exc)[:200])

    # Redis trail key inventory (do not delete — recovery only).
    try:
        import os
        import redis
        url = os.getenv("REDIS_URL") or os.getenv("CELERY_BROKER_URL") or "redis://redis:6379/0"
        r = redis.from_url(url, decode_responses=True)
        keys = list(r.scan_iter(match="fleet:trail*", count=200))
        print("REDIS_TRAIL_KEYS=", len(keys))
        for k in sorted(keys)[:40]:
            try:
                n = r.llen(k)
            except Exception:
                n = "?"
            ttl = r.ttl(k)
            print("REDIS_KEY", k, "llen=", n, "ttl=", ttl)
    except Exception as exc:
        print("REDIS_SCAN_FAIL", type(exc).__name__, str(exc)[:200])

asyncio.run(main())
PY

echo
echo "=== postgres backup files (host) ==="
ls -lah /opt/poreiago/backups/postgres 2>/dev/null | tail -20 || echo "no backup dir"
# Search recent dumps for trip_coordinates without extracting fully.
for f in $(ls -1t /opt/poreiago/backups/postgres/*.{sql,sql.gz,dump} 2>/dev/null | head -5); do
  echo "BACKUP_FILE $f"
  if [[ "$f" == *.gz ]]; then
    zgrep -c 'trip_coordinates' "$f" 2>/dev/null | awk -v f="$f" '{print "BACKUP_TRIP_COORD_HITS", f, $1}'
  else
    grep -c 'trip_coordinates' "$f" 2>/dev/null | awk -v f="$f" '{print "BACKUP_TRIP_COORD_HITS", f, $1}' || true
  fi
done || true

echo
echo "=== recent api logs (teltonika/codec/imei) ==="
"${COMPOSE[@]}" logs --tail=400 api-blue 2>&1 \
  | grep -Ei 'teltonika|codec.?8|imei|5027|gps tracker|trip_coordinates insert' \
  | tail -80 || true

echo
echo "=== done ==="

# diagnose bump 20261202T124500Z — backfill last pin + verbose skip reasons

