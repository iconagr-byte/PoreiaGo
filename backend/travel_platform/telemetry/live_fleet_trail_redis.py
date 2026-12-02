"""
Redis (or in-memory) ring buffer of live vehicle GPS trails.

Every driver GPS tick appends a point so the admin map can draw the full path
while the vehicle is active, and shift-end can flush the path into history.

Trails are dual-keyed:
  - vehicle UUID (legacy / live pin id — ephemeral across restarts)
  - normalized plate (stable across UUID rotation — full-day history)
"""

from __future__ import annotations

import json
import logging
import math
import os
from datetime import datetime, timezone
from typing import Any

logger = logging.getLogger(__name__)

_TRAIL_PREFIX = "fleet:trail:"
_PLATE_PREFIX = "fleet:trail:plate:"
_redis = None
_memory: dict[str, list[dict[str, Any]]] = {}


def _max_points() -> int:
    # ~100k × 3 m min-move ≈ 300 km — a full mainland day, not just ~60 km.
    try:
        return max(200, int(os.getenv("FLEET_TRAIL_MAX_POINTS", "100000")))
    except ValueError:
        return 100000


def _min_move_m() -> float:
    try:
        return max(0.5, float(os.getenv("FLEET_TRAIL_MIN_MOVE_M", "3")))
    except ValueError:
        return 3.0


def _ttl_seconds() -> int:
    # Safety buffer only — durable history is PostGIS (kept forever until admin purge).
    # 365 days so a flush outage cannot erase months of Redis trails before snapshot.
    try:
        return max(3600, int(os.getenv("FLEET_TRAIL_TTL_SEC", "31536000")))
    except ValueError:
        return 31536000


def _normalize_plate(value: str | None) -> str | None:
    raw = str(value or "").strip()
    if not raw:
        return None
    try:
        from travel_platform.telemetry.tracker_priority import normalize_vehicle_plate

        return normalize_vehicle_plate(raw) or None
    except Exception:
        folded = "".join(ch for ch in raw.upper() if ch.isalnum())
        return folded or None


async def _get_redis():
    global _redis
    if _redis is not None:
        return _redis
    try:
        import redis.asyncio as aioredis

        url = os.getenv("REDIS_URL", os.getenv("CELERY_BROKER_URL", "redis://localhost:6379/0"))
        client = aioredis.from_url(url, decode_responses=True)
        await client.ping()
        _redis = client
        return _redis
    except Exception as exc:
        logger.debug("Fleet trail Redis unavailable: %s", exc)
        return None


def _trail_key(tenant_id: str, vehicle_id: str) -> str:
    return f"{_TRAIL_PREFIX}{tenant_id}:{vehicle_id}"


def _plate_trail_key(tenant_id: str, plate_norm: str) -> str:
    return f"{_PLATE_PREFIX}{tenant_id}:{plate_norm}"


def _haversine_m(a: dict[str, Any], b: dict[str, Any]) -> float:
    try:
        lat1, lng1 = float(a["lat"]), float(a["lng"])
        lat2, lng2 = float(b["lat"]), float(b["lng"])
    except (KeyError, TypeError, ValueError):
        return 9999.0
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lng2 - lng1)
    h = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def _point_payload(
    *,
    lat: float,
    lng: float,
    speed_kmh: float | None = None,
    heading_deg: float | None = None,
    recorded_at: datetime | str | None = None,
    trip_id: int | None = None,
    driver_id: str | None = None,
    vehicle_code: str | None = None,
) -> dict[str, Any]:
    if isinstance(recorded_at, datetime):
        ts = recorded_at.astimezone(timezone.utc).isoformat()
    elif recorded_at:
        ts = str(recorded_at)
    else:
        ts = datetime.now(timezone.utc).isoformat()
    plate = str(vehicle_code or "").strip() or None
    return {
        "lat": round(float(lat), 6),
        "lng": round(float(lng), 6),
        "s": round(float(speed_kmh or 0), 1),
        "h": round(float(heading_deg), 1) if heading_deg is not None else None,
        "t": ts,
        "trip_id": trip_id,
        "driver_id": str(driver_id) if driver_id else None,
        "vehicle_code": plate,
        "bus_plate": plate,
    }


def _should_append(last: dict[str, Any] | None, nxt: dict[str, Any]) -> bool:
    if not last:
        return True
    return _haversine_m(last, nxt) >= _min_move_m()


async def _append_to_key(key: str, point: dict[str, Any]) -> bool:
    """Append one point to a Redis/memory list key. Returns True when stored."""
    max_n = _max_points()
    ttl = _ttl_seconds()
    r = await _get_redis()
    if r:
        try:
            raw_last = await r.lindex(key, -1)
            last = json.loads(raw_last) if raw_last else None
            if not _should_append(last if isinstance(last, dict) else None, point):
                await r.expire(key, ttl)
                return False
            pipe = r.pipeline()
            pipe.rpush(key, json.dumps(point, default=str))
            pipe.ltrim(key, -max_n, -1)
            pipe.expire(key, ttl)
            await pipe.execute()
            return True
        except Exception as exc:
            logger.warning("Redis trail append failed key=%s: %s", key, exc)

    pts = _memory.setdefault(key, [])
    last = pts[-1] if pts else None
    if not _should_append(last, point):
        return False
    pts.append(point)
    if len(pts) > max_n:
        del pts[: len(pts) - max_n]
    return True


async def append_trail_point(
    tenant_id: str,
    vehicle_id: str,
    *,
    lat: float,
    lng: float,
    speed_kmh: float | None = None,
    heading_deg: float | None = None,
    recorded_at: datetime | str | None = None,
    trip_id: int | None = None,
    driver_id: str | None = None,
    vehicle_code: str | None = None,
) -> bool:
    """Append one GPS point to vehicle + plate trails (deduped by min move)."""
    tid = str(tenant_id or "").strip()
    vid = str(vehicle_id or "").strip()
    if not tid or not vid:
        return False
    if not (-90 <= float(lat) <= 90 and -180 <= float(lng) <= 180):
        return False

    point = _point_payload(
        lat=lat,
        lng=lng,
        speed_kmh=speed_kmh,
        heading_deg=heading_deg,
        recorded_at=recorded_at,
        trip_id=trip_id,
        driver_id=driver_id,
        vehicle_code=vehicle_code,
    )
    wrote = await _append_to_key(_trail_key(tid, vid), point)

    plate_norm = _normalize_plate(vehicle_code)
    if plate_norm:
        # Stable key — survives ephemeral vehicle UUID rotation after deploys.
        plate_wrote = await _append_to_key(_plate_trail_key(tid, plate_norm), point)
        wrote = wrote or plate_wrote

    return wrote


async def _load_key(key: str, *, limit: int | None = None) -> list[dict[str, Any]]:
    cap = limit or _max_points()
    r = await _get_redis()
    if r:
        try:
            raw_list = await r.lrange(key, -cap, -1)
            out: list[dict[str, Any]] = []
            for raw in raw_list or []:
                try:
                    row = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                if isinstance(row, dict) and row.get("lat") is not None and row.get("lng") is not None:
                    out.append(row)
            return out
        except Exception as exc:
            logger.debug("Redis trail load failed key=%s: %s", key, exc)

    pts = _memory.get(key) or []
    return pts[-cap:]


async def load_trail(
    tenant_id: str,
    vehicle_id: str,
    *,
    limit: int | None = None,
) -> list[dict[str, Any]]:
    tid = str(tenant_id or "").strip()
    vid = str(vehicle_id or "").strip()
    if not tid or not vid:
        return []
    return await _load_key(_trail_key(tid, vid), limit=limit)


async def load_trail_by_plate(
    tenant_id: str,
    vehicle_code: str | None,
    *,
    limit: int | None = None,
) -> list[dict[str, Any]]:
    tid = str(tenant_id or "").strip()
    plate_norm = _normalize_plate(vehicle_code)
    if not tid or not plate_norm:
        return []
    return await _load_key(_plate_trail_key(tid, plate_norm), limit=limit)


def _point_plate_norm(point: dict[str, Any]) -> str | None:
    return _normalize_plate(
        point.get("bus_plate") or point.get("vehicle_code") or point.get("plate"),
    )


async def load_trails_matching_plate(
    tenant_id: str,
    vehicle_code: str | None,
    *,
    known_vehicle_ids: list[str] | None = None,
    limit: int | None = None,
) -> list[dict[str, Any]]:
    """Merge plate-stable trail + any orphaned vehicle-UUID trails for this plate.

    After API restarts the live UUID changes; older Redis lists under previous
    UUIDs still hold morning GPS. SCAN recovers them so Route History is not cut.
    """
    tid = str(tenant_id or "").strip()
    plate_norm = _normalize_plate(vehicle_code)
    if not tid:
        return []

    buckets: list[list[dict[str, Any]]] = []
    if plate_norm:
        plate_pts = await load_trail_by_plate(tid, plate_norm, limit=limit)
        if plate_pts:
            buckets.append(plate_pts)

    for vid in known_vehicle_ids or []:
        if not str(vid).strip():
            continue
        pts = await load_trail(tid, str(vid).strip(), limit=limit)
        if pts:
            buckets.append(pts)

    # Recover orphaned UUID trails left behind after vehicle-id rotation.
    if plate_norm:
        r = await _get_redis()
        if r:
            try:
                pattern = f"{_TRAIL_PREFIX}{tid}:*"
                cursor = 0
                scanned = 0
                while scanned < 200:
                    cursor, keys = await r.scan(cursor=cursor, match=pattern, count=50)
                    scanned += 1
                    for key in keys or []:
                        # Skip plate keys (different prefix) and already-loaded vids.
                        suffix = str(key).split(f"{_TRAIL_PREFIX}{tid}:", 1)[-1]
                        if not suffix or suffix in {str(v) for v in (known_vehicle_ids or [])}:
                            continue
                        pts = await _load_key(str(key), limit=min(limit or _max_points(), 5000))
                        if not pts:
                            continue
                        # Match by embedded plate. Unlabeled legacy rings (pre plate-stamp)
                        # are kept too — time-window filter later drops out-of-range tips.
                        # Skipping them when a plate trail already exists hid «Χθες».
                        labeled = [_point_plate_norm(p) for p in pts[-20:]]
                        labeled = [p for p in labeled if p]
                        if labeled and not any(p == plate_norm for p in labeled):
                            continue
                        buckets.append(pts)
                    if cursor == 0:
                        break
            except Exception:
                logger.debug("Redis trail SCAN recovery skipped", exc_info=True)

        # Memory fallback orphans.
        prefix = f"{_TRAIL_PREFIX}{tid}:"
        for key, pts in list(_memory.items()):
            if not key.startswith(prefix):
                continue
            suffix = key[len(prefix) :]
            if suffix in {str(v) for v in (known_vehicle_ids or [])}:
                continue
            if not pts:
                continue
            labeled = [_point_plate_norm(p) for p in pts[-20:]]
            labeled = [p for p in labeled if p]
            if labeled and not any(p == plate_norm for p in labeled):
                continue
            buckets.append(list(pts))

    if not buckets:
        return []

    # Dedupe by (t, lat, lng) and sort chronologically.
    merged: list[dict[str, Any]] = []
    seen: set[tuple[Any, ...]] = set()
    for bucket in buckets:
        for p in bucket:
            try:
                lat, lng = float(p["lat"]), float(p["lng"])
            except (KeyError, TypeError, ValueError):
                continue
            key = (str(p.get("t") or ""), round(lat, 6), round(lng, 6))
            if key in seen:
                continue
            seen.add(key)
            merged.append(p)

    def _ts(p: dict[str, Any]) -> float:
        raw = p.get("t")
        if not raw:
            return 0.0
        try:
            text = str(raw).replace("Z", "+00:00")
            return datetime.fromisoformat(text).timestamp()
        except Exception:
            return 0.0

    merged.sort(key=_ts)
    cap = limit or _max_points()
    if len(merged) > cap:
        # Even-span keep first/last so the full day still draws.
        n = len(merged)
        selected = {0, n - 1}
        for i in range(1, cap - 1):
            selected.add(min(n - 1, max(0, int(round(i * (n - 1) / (cap - 1))))))
        merged = [merged[i] for i in sorted(selected)]
    return merged


async def load_trails_for_tenant(
    tenant_id: str,
    vehicle_ids: list[str],
    *,
    limit: int | None = None,
) -> dict[str, list[dict[str, Any]]]:
    out: dict[str, list[dict[str, Any]]] = {}
    for vid in vehicle_ids:
        trail = await load_trail(tenant_id, vid, limit=limit)
        if trail:
            out[str(vid)] = trail
    return out


async def load_all_tenant_trails(
    tenant_id: str,
    *,
    limit_per_key: int | None = 4000,
    max_keys: int = 80,
) -> list[dict[str, Any]]:
    """Load every vehicle + plate trail for a tenant (online or parked).

    Fleet KPIs previously only walked *active* live pins — with 0 ενεργοί
    the dashboard stayed at zeros even though Redis still held plate trails
    (36h TTL). SCAN both key spaces and merge.
    """
    tid = str(tenant_id or "").strip()
    if not tid:
        return []

    buckets: list[list[dict[str, Any]]] = []
    seen_keys: set[str] = set()
    per_key = limit_per_key or _max_points()

    async def _consume(key: str) -> None:
        if key in seen_keys:
            return
        seen_keys.add(key)
        pts = await _load_key(key, limit=per_key)
        if pts:
            buckets.append(pts)

    # Memory first (tests / Redis-down path).
    for prefix in (f"{_PLATE_PREFIX}{tid}:", f"{_TRAIL_PREFIX}{tid}:"):
        for key in list(_memory.keys()):
            if key.startswith(prefix):
                await _consume(key)

    r = await _get_redis()
    if r:
        plate_pattern = f"{_PLATE_PREFIX}{tid}:*"
        uid_pattern = f"{_TRAIL_PREFIX}{tid}:*"
        for pattern in (plate_pattern, uid_pattern):
            try:
                cursor = 0
                scanned = 0
                while scanned < 200 and len(seen_keys) < max_keys:
                    cursor, keys = await r.scan(cursor=cursor, match=pattern, count=50)
                    scanned += 1
                    for key in keys or []:
                        text_key = str(key)
                        # On the UUID pass skip plate keys (already scanned above).
                        if pattern == uid_pattern and text_key.startswith(_PLATE_PREFIX):
                            continue
                        await _consume(text_key)
                        if len(seen_keys) >= max_keys:
                            break
                    if cursor == 0:
                        break
            except Exception:
                logger.debug("Redis tenant trail SCAN skipped pattern=%s", pattern, exc_info=True)

    if not buckets:
        return []

    merged: list[dict[str, Any]] = []
    seen_pts: set[tuple[Any, ...]] = set()
    for bucket in buckets:
        for p in bucket:
            try:
                lat, lng = float(p["lat"]), float(p["lng"])
            except (KeyError, TypeError, ValueError):
                continue
            key = (str(p.get("t") or p.get("recorded_at") or ""), round(lat, 6), round(lng, 6))
            if key in seen_pts:
                continue
            seen_pts.add(key)
            merged.append(p)

    def _ts(p: dict[str, Any]) -> float:
        raw = p.get("t") or p.get("recorded_at")
        if not raw:
            return 0.0
        try:
            return datetime.fromisoformat(str(raw).replace("Z", "+00:00")).timestamp()
        except Exception:
            return 0.0

    merged.sort(key=_ts)
    return merged


async def drain_trail(tenant_id: str, vehicle_id: str) -> list[dict[str, Any]]:
    """Return all points and delete the vehicle trail key (shift end → history)."""
    tid = str(tenant_id or "").strip()
    vid = str(vehicle_id or "").strip()
    if not tid or not vid:
        return []
    key = _trail_key(tid, vid)
    points = await load_trail(tid, vid)
    r = await _get_redis()
    if r:
        try:
            await r.delete(key)
        except Exception:
            pass
    _memory.pop(key, None)
    return points


async def drain_plate_trail(tenant_id: str, vehicle_code: str | None) -> list[dict[str, Any]]:
    """Drain the stable plate trail (call with vehicle drain on shift end)."""
    tid = str(tenant_id or "").strip()
    plate_norm = _normalize_plate(vehicle_code)
    if not tid or not plate_norm:
        return []
    key = _plate_trail_key(tid, plate_norm)
    points = await _load_key(key)
    r = await _get_redis()
    if r:
        try:
            await r.delete(key)
        except Exception:
            pass
    _memory.pop(key, None)
    return points


async def delete_trail(tenant_id: str, vehicle_id: str) -> None:
    await drain_trail(tenant_id, vehicle_id)


def clear_memory_trails_for_tests() -> None:
    _memory.clear()


def trail_points_for_api(points: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Compact shape for LiveVehicleResponse (map-friendly)."""
    out: list[dict[str, Any]] = []
    for p in points or []:
        try:
            out.append(
                {
                    "lat": float(p["lat"]),
                    "lng": float(p["lng"]),
                    "t": p.get("t"),
                    "s": p.get("s"),
                    "h": p.get("h"),
                }
            )
        except (KeyError, TypeError, ValueError):
            continue
    return out
