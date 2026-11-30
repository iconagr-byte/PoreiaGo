"""Fleet KPIs — aggregates από trip_coordinates, Redis trails & live buffer."""

from __future__ import annotations

import logging
from collections import defaultdict
from math import asin, cos, radians, sin, sqrt
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from travel_platform.telemetry.alerts import TelemetryAlertBus
from travel_platform.telemetry.processor import get_live_fleet

logger = logging.getLogger(__name__)

DEFAULT_DAYS = 30
SLOW_SPEED_KMH = 8.0
EARTH_RADIUS_M = 6_371_000.0
# Cap point load for distance / top-trips — never dump the whole GPS table.
_DISTANCE_SAMPLE_CAP = 8_000


def _parse_ts(value: str | datetime | None) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        ts = value
    else:
        try:
            ts = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except (TypeError, ValueError):
            return None
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return ts


def count_alerts_since(
    tenant_id: str,
    *,
    from_time: datetime,
    to_time: datetime | None = None,
    limit: int = 300,
) -> dict[str, Any]:
    """Μετράει alerts από in-memory bus (τελευταία N)."""
    by_type: dict[str, int] = defaultdict(int)
    total = 0
    for row in TelemetryAlertBus.list_recent(tenant_id, limit=limit):
        created = _parse_ts(row.get("created_at"))
        if created is None:
            continue
        if created < from_time:
            continue
        if to_time and created > to_time:
            continue
        alert_type = str(row.get("alert_type") or "UNKNOWN")
        by_type[alert_type] += 1
        total += 1
    return {"total": total, "by_type": dict(by_type)}


def _haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    d_lat = radians(lat2 - lat1)
    d_lng = radians(lng2 - lng1)
    p1 = radians(lat1)
    p2 = radians(lat2)
    h = sin(d_lat / 2) ** 2 + cos(p1) * cos(p2) * sin(d_lng / 2) ** 2
    return 2 * EARTH_RADIUS_M * asin(min(1.0, sqrt(h)))


def _safe_point_distance_km(points: list[dict[str, Any]]) -> float:
    total_m = 0.0
    for i in range(1, len(points)):
        a = points[i - 1]
        b = points[i]
        try:
            lat1 = float(a["lat"])
            lng1 = float(a["lng"])
            lat2 = float(b["lat"])
            lng2 = float(b["lng"])
        except (KeyError, TypeError, ValueError):
            continue
        # Cap single-hop jumps (GPS glitches / overnight holes).
        hop = _haversine_m(lat1, lng1, lat2, lng2)
        if hop > 50_000:
            continue
        total_m += hop
    return total_m / 1000.0


def _trip_bucket_key(row: dict[str, Any]) -> str:
    trip_id = row.get("trip_id")
    if trip_id is not None:
        return f"trip:{trip_id}"
    vehicle_id = row.get("vehicle_id")
    driver_id = row.get("driver_id")
    day = str(row.get("day") or "")
    return f"loose:{vehicle_id or driver_id or 'unknown'}:{day}"


def _day_key(value: Any) -> str:
    if value is None:
        return ""
    if hasattr(value, "isoformat"):
        try:
            return str(value.isoformat())[:10]
        except Exception:
            pass
    text_value = str(value)
    return text_value[:10]


def _in_window(recorded_at: Any, from_time: datetime, to_time: datetime | None) -> bool:
    ts = _parse_ts(recorded_at)
    if ts is None:
        return False
    if ts < from_time:
        return False
    if to_time and ts > to_time:
        return False
    return True


def _build_payload_from_points(
    tenant_id: UUID,
    *,
    from_time: datetime,
    to_time: datetime | None,
    days: int,
    point_rows: list[dict[str, Any]],
    active_drivers_now: int | None = None,
    error: str | None = None,
) -> dict[str, Any]:
    if active_drivers_now is None:
        live = get_live_fleet()
        active = len(live.list_active(tenant_id))
    else:
        active = int(active_drivers_now)
    alerts = count_alerts_since(str(tenant_id), from_time=from_time, to_time=to_time)

    gps_points = len(point_rows)
    drivers_with_gps = len({str(r["driver_id"]) for r in point_rows if r.get("driver_id") is not None})
    trips_tracked = len({int(r["trip_id"]) for r in point_rows if r.get("trip_id") is not None})
    speeds = [float(r.get("speed_kmh") or 0) for r in point_rows]
    avg_speed = round(sum(speeds) / len(speeds), 1) if speeds else 0.0
    slow_pct = (
        round((100.0 * sum(1 for s in speeds if s < SLOW_SPEED_KMH) / len(speeds)), 1) if speeds else 0.0
    )

    by_day: dict[str, dict[str, Any]] = {}
    by_trip: dict[str, list[dict[str, Any]]] = defaultdict(list)
    named_trips: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for row in point_rows:
        day = _day_key(row.get("day") or row.get("recorded_at"))
        if not day:
            continue
        bucket = by_day.setdefault(day, {"day": day, "gps_points": 0, "drivers": set(), "trips": set()})
        bucket["gps_points"] += 1
        if row.get("driver_id") is not None:
            bucket["drivers"].add(str(row["driver_id"]))
        if row.get("trip_id") is not None:
            bucket["trips"].add(int(row["trip_id"]))
            named_trips[int(row["trip_id"])].append(row)
        by_trip[_trip_bucket_key({**row, "day": day})].append(row)

    total_distance_km = 0.0
    for rows in by_trip.values():
        rows.sort(key=lambda r: str(r.get("recorded_at") or ""))
        total_distance_km += _safe_point_distance_km(rows)

    daily = []
    for day in sorted(by_day.keys()):
        row = by_day[day]
        daily.append(
            {
                "day": day,
                "gps_points": int(row["gps_points"]),
                "drivers": len(row["drivers"]),
                "trips": len(row["trips"]),
            },
        )

    top_trips = []
    for trip_id, rows in named_trips.items():
        rows.sort(key=lambda r: str(r.get("recorded_at") or ""))
        first = rows[0].get("recorded_at")
        last = rows[-1].get("recorded_at")
        top_trips.append(
            {
                "trip_id": int(trip_id),
                "distance_km": round(_safe_point_distance_km(rows), 2),
                "point_count": len(rows),
                "first_at": first.isoformat() if hasattr(first, "isoformat") else (str(first) if first else None),
                "last_at": last.isoformat() if hasattr(last, "isoformat") else (str(last) if last else None),
            },
        )
    top_trips.sort(key=lambda r: r["distance_km"], reverse=True)

    return {
        "tenant_id": str(tenant_id),
        "from_time": from_time.isoformat(),
        "to_time": to_time.isoformat() if to_time else None,
        "days": days,
        "summary": {
            "active_drivers_now": active,
            "gps_points": gps_points,
            "trips_tracked": trips_tracked,
            "drivers_with_gps": drivers_with_gps,
            "total_distance_km": round(total_distance_km, 2),
            "avg_speed_kmh": avg_speed,
            "slow_motion_pct": slow_pct,
            "alerts_total": alerts["total"],
            "alerts_route_deviation": alerts["by_type"].get("ROUTE_DEVIATION", 0),
            "alerts_driver_online": alerts["by_type"].get("DRIVER_ONLINE", 0),
            "alerts_driver_offline": alerts["by_type"].get("DRIVER_OFFLINE", 0),
        },
        "daily": daily,
        "top_trips": top_trips[:10],
        "alerts_by_type": alerts["by_type"],
        "error": error,
    }


def _empty_payload(
    tenant_id: UUID,
    *,
    from_time: datetime,
    to_time: datetime | None,
    days: int,
    active_drivers_now: int | None = None,
    error: str | None = None,
) -> dict[str, Any]:
    return _build_payload_from_points(
        tenant_id,
        from_time=from_time,
        to_time=to_time,
        days=days,
        point_rows=[],
        active_drivers_now=active_drivers_now,
        error=error,
    )


def _merge_aggregate_with_samples(
    tenant_id: UUID,
    *,
    from_time: datetime,
    to_time: datetime | None,
    days: int,
    summary_row: dict[str, Any] | None,
    daily_rows: list[dict[str, Any]],
    sample_rows: list[dict[str, Any]],
    active_drivers_now: int | None = None,
) -> dict[str, Any]:
    """Prefer SQL aggregate counts; use sampled points for distance / top trips."""
    payload = _build_payload_from_points(
        tenant_id,
        from_time=from_time,
        to_time=to_time,
        days=days,
        point_rows=sample_rows,
        active_drivers_now=active_drivers_now,
        error=None,
    )
    if not summary_row:
        return payload

    gps_points = int(summary_row.get("gps_points") or 0)
    drivers = int(summary_row.get("drivers_with_gps") or 0)
    trips = int(summary_row.get("trips_tracked") or 0)
    avg_speed = float(summary_row.get("avg_speed_kmh") or 0.0)
    slow_pct = float(summary_row.get("slow_motion_pct") or 0.0)

    # Keep distance from samples; override volume KPIs from exact aggregates.
    payload["summary"]["gps_points"] = gps_points
    payload["summary"]["drivers_with_gps"] = drivers
    payload["summary"]["trips_tracked"] = trips
    if gps_points > 0:
        payload["summary"]["avg_speed_kmh"] = round(avg_speed, 1)
        payload["summary"]["slow_motion_pct"] = round(slow_pct, 1)

    if daily_rows:
        payload["daily"] = [
            {
                "day": _day_key(row.get("day")),
                "gps_points": int(row.get("gps_points") or 0),
                "drivers": int(row.get("drivers") or 0),
                "trips": int(row.get("trips") or 0),
            }
            for row in daily_rows
            if _day_key(row.get("day"))
        ]
    return payload


async def _query_db_points(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    from_time: datetime,
    to_time: datetime | None,
) -> tuple[dict[str, Any] | None, list[dict[str, Any]], list[dict[str, Any]]]:
    """Return (summary_aggregate, daily_rows, sampled_points)."""
    params: dict[str, Any] = {
        "tenant_id": str(tenant_id),
        "from_time": from_time,
        "slow_speed": SLOW_SPEED_KMH,
    }
    to_clause = ""
    if to_time is not None:
        params["to_time"] = to_time
        to_clause = "AND recorded_at <= :to_time"
    sample_cap = int(_DISTANCE_SAMPLE_CAP)

    summary_sql = f"""
        SELECT
            COUNT(*)::bigint AS gps_points,
            COUNT(DISTINCT COALESCE(driver_id::text, NULLIF(raw_payload->>'driver_id', '')))::int AS drivers_with_gps,
            COUNT(DISTINCT trip_id)::int AS trips_tracked,
            COALESCE(AVG(speed_kmh), 0)::float AS avg_speed_kmh,
            CASE
              WHEN COUNT(*) = 0 THEN 0
              ELSE (100.0 * SUM(CASE WHEN speed_kmh < :slow_speed THEN 1 ELSE 0 END) / COUNT(*))
            END::float AS slow_motion_pct
        FROM trip_coordinates
        WHERE tenant_id = CAST(:tenant_id AS uuid)
          AND recorded_at >= :from_time
          {to_clause}
    """
    daily_sql = f"""
        SELECT
            (date_trunc('day', recorded_at AT TIME ZONE 'UTC'))::date AS day,
            COUNT(*)::int AS gps_points,
            COUNT(DISTINCT COALESCE(driver_id::text, NULLIF(raw_payload->>'driver_id', '')))::int AS drivers,
            COUNT(DISTINCT trip_id)::int AS trips
        FROM trip_coordinates
        WHERE tenant_id = CAST(:tenant_id AS uuid)
          AND recorded_at >= :from_time
          {to_clause}
        GROUP BY 1
        ORDER BY 1
    """
    # Even-span sample for distance / top trips (same idea as route history).
    sample_sql = f"""
        SELECT
            trip_id,
            driver_id,
            vehicle_id,
            recorded_at,
            speed_kmh,
            lat,
            lng,
            day
        FROM (
            SELECT
                trip_id,
                COALESCE(driver_id::text, NULLIF(raw_payload->>'driver_id', '')) AS driver_id,
                COALESCE(
                    vehicle_id::text,
                    NULLIF(raw_payload->>'bus_plate', ''),
                    NULLIF(raw_payload->>'vehicle_code', '')
                ) AS vehicle_id,
                recorded_at,
                speed_kmh,
                ST_Y(geom::geometry) AS lat,
                ST_X(geom::geometry) AS lng,
                (date_trunc('day', recorded_at AT TIME ZONE 'UTC'))::date AS day,
                ROW_NUMBER() OVER (ORDER BY recorded_at ASC) AS rn,
                COUNT(*) OVER () AS cnt
            FROM trip_coordinates
            WHERE tenant_id = CAST(:tenant_id AS uuid)
              AND recorded_at >= :from_time
              {to_clause}
        ) ranked
        WHERE rn = 1
           OR rn = cnt
           OR (
             {sample_cap} > 2
             AND MOD(
               (rn - 1)::bigint,
               GREATEST(1, CEIL((cnt - 1)::numeric / GREATEST(1, {sample_cap} - 1)))::bigint
             ) = 0
           )
        ORDER BY recorded_at ASC
        LIMIT {sample_cap}
    """

    summary = (await session.execute(text(summary_sql), params)).mappings().first()
    daily = (await session.execute(text(daily_sql), params)).mappings().all()
    samples = []
    if summary and int(summary.get("gps_points") or 0) > 0:
        try:
            samples = (await session.execute(text(sample_sql), params)).mappings().all()
        except Exception as exc:
            logger.warning("fleet KPIs sample query failed: %s", exc)
    return (
        dict(summary) if summary else None,
        [dict(r) for r in daily],
        [
            {
                "trip_id": row.get("trip_id"),
                "driver_id": row.get("driver_id"),
                "vehicle_id": row.get("vehicle_id"),
                "recorded_at": row.get("recorded_at"),
                "speed_kmh": row.get("speed_kmh"),
                "lat": row.get("lat"),
                "lng": row.get("lng"),
                "day": row.get("day"),
            }
            for row in samples
        ],
    )


def _append_fallback_point(
    points: list[dict[str, Any]],
    seen_keys: set[tuple[Any, float, float]],
    *,
    lat: float,
    lng: float,
    recorded_at: Any,
    speed_kmh: Any = None,
    trip_id: Any = None,
    driver_id: Any = None,
    vehicle_id: Any = None,
) -> None:
    key = (str(recorded_at or ""), round(lat, 5), round(lng, 5))
    if key in seen_keys:
        return
    seen_keys.add(key)
    points.append(
        {
            "trip_id": trip_id,
            "driver_id": driver_id,
            "vehicle_id": vehicle_id,
            "recorded_at": recorded_at,
            "speed_kmh": speed_kmh,
            "lat": lat,
            "lng": lng,
            "day": _day_key(recorded_at),
        },
    )


async def _fallback_live_points(
    tenant_id: UUID,
    *,
    from_time: datetime,
    to_time: datetime | None,
) -> list[dict[str, Any]]:
    """Build KPI points from Redis trails + in-memory buffer when PostGIS is empty/down.

    Must include parked / offline plate trails — offices often open Δείκτες στόλου
    with 0 ενεργοί τώρα while Redis still holds the day's GPS (36h TTL).
    """
    points: list[dict[str, Any]] = []
    seen_keys: set[tuple[Any, float, float]] = set()

    # Pending flush buffer (near-real-time).
    try:
        from travel_platform.telemetry.coordinate_buffer import peek_matching

        pending = peek_matching(
            tenant_id=str(tenant_id),
            from_time=from_time,
            to_time=to_time,
            limit=_DISTANCE_SAMPLE_CAP,
        )
        for row in pending or []:
            try:
                lat = float(row.lat)
                lng = float(row.lng)
            except (TypeError, ValueError):
                continue
            _append_fallback_point(
                points,
                seen_keys,
                lat=lat,
                lng=lng,
                recorded_at=row.recorded_at,
                speed_kmh=row.speed_kmh,
                trip_id=row.trip_id,
                driver_id=row.driver_id,
                vehicle_id=row.vehicle_id,
            )
    except Exception:
        logger.debug("KPI buffer fallback skipped", exc_info=True)

    # Full Redis SCAN for this tenant (active + parked + plate-stable rings).
    try:
        from travel_platform.telemetry.live_fleet_trail_redis import (
            load_all_tenant_trails,
            load_trail,
            load_trail_by_plate,
            load_trails_matching_plate,
        )

        trails: list[list[dict[str, Any]]] = []
        try:
            all_pts = await load_all_tenant_trails(
                str(tenant_id),
                limit_per_key=4000,
                max_keys=80,
            )
            if all_pts:
                trails.append(all_pts)
        except Exception:
            logger.debug("KPI tenant trail SCAN skipped", exc_info=True)

        # Also pull known office plates (Teltonika + memory meta) so plate keys
        # are hit even when Redis SCAN is unavailable.
        plates: set[str] = set()
        known_vids: list[str] = []
        live = get_live_fleet()
        vehicles = []
        try:
            vehicles = await live.list_active_for_admin_async(tenant_id)
        except Exception:
            try:
                vehicles = live.list_active(tenant_id)
            except Exception:
                vehicles = []

        for vehicle in vehicles or []:
            vid = str(getattr(vehicle, "vehicle_id", "") or "").strip()
            if vid:
                known_vids.append(vid)
            plate = (
                getattr(vehicle, "vehicle_code", None)
                or getattr(vehicle, "bus_plate", None)
                or getattr(vehicle, "plate", None)
            )
            if plate:
                plates.add(str(plate).strip())

        # Stale in-memory pins (not currently "active") still carry plates.
        try:
            for vid, meta in list(getattr(live, "_vehicles", {}).items()):
                if str((meta or {}).get("tenant_id") or "") != str(tenant_id):
                    continue
                known_vids.append(str(vid))
                plate = (
                    (meta or {}).get("bus_plate")
                    or (meta or {}).get("vehicle_code")
                    or (meta or {}).get("plate")
                )
                if plate:
                    plates.add(str(plate).strip())
        except Exception:
            pass

        try:
            from travel_platform.telemetry.teltonika.device_store import list_devices

            for row in list_devices(str(tenant_id)) or []:
                plate = row.get("vehicle_code") or row.get("bus_plate") or row.get("plate")
                if plate:
                    plates.add(str(plate).strip())
        except Exception:
            logger.debug("KPI Teltonika plate collect skipped", exc_info=True)

        for plate in plates:
            if not plate:
                continue
            try:
                trails.append(
                    await load_trails_matching_plate(
                        str(tenant_id),
                        plate,
                        known_vehicle_ids=known_vids,
                        limit=4000,
                    )
                    or [],
                )
            except Exception:
                try:
                    trails.append(await load_trail_by_plate(str(tenant_id), plate, limit=4000) or [])
                except Exception:
                    pass

        for vid in known_vids:
            if not vid:
                continue
            try:
                trails.append(await load_trail(str(tenant_id), vid, limit=4000) or [])
            except Exception:
                pass

        for trail in trails:
            for p in trail:
                if not _in_window(p.get("t") or p.get("recorded_at"), from_time, to_time):
                    continue
                try:
                    lat = float(p["lat"])
                    lng = float(p["lng"])
                except (KeyError, TypeError, ValueError):
                    continue
                recorded_at = p.get("t") or p.get("recorded_at")
                _append_fallback_point(
                    points,
                    seen_keys,
                    lat=lat,
                    lng=lng,
                    recorded_at=recorded_at,
                    speed_kmh=p.get("s") if p.get("s") is not None else p.get("speed_kmh"),
                    trip_id=p.get("trip_id"),
                    driver_id=p.get("driver_id"),
                    vehicle_id=p.get("vehicle_id") or p.get("bus_plate") or p.get("vehicle_code"),
                )
                if len(points) >= _DISTANCE_SAMPLE_CAP:
                    return points
    except Exception:
        logger.debug("KPI Redis trail fallback skipped", exc_info=True)

    return points


async def _resolve_active_now(tenant_id: UUID) -> int:
    live = get_live_fleet()
    try:
        rows = await live.list_active_for_admin_async(tenant_id)
        return len(rows or [])
    except Exception:
        try:
            return len(live.list_active(tenant_id) or [])
        except Exception:
            return 0


async def fetch_fleet_kpis(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    from_time: datetime | None = None,
    to_time: datetime | None = None,
    days: int = DEFAULT_DAYS,
) -> dict[str, Any]:
    effective_days = max(0, min(int(days), 365))
    effective_from = from_time
    if effective_from is None and effective_days > 0:
        effective_from = datetime.now(timezone.utc) - timedelta(days=effective_days)
    if effective_from is None:
        effective_from = datetime.now(timezone.utc) - timedelta(days=DEFAULT_DAYS)

    active_now = await _resolve_active_now(tenant_id)

    db_error: str | None = None
    summary_row: dict[str, Any] | None = None
    daily_rows: list[dict[str, Any]] = []
    sample_rows: list[dict[str, Any]] = []

    for attempt in range(2):
        try:
            summary_row, daily_rows, sample_rows = await _query_db_points(
                session,
                tenant_id=tenant_id,
                from_time=effective_from,
                to_time=to_time,
            )
            db_error = None
            break
        except Exception as exc:
            logger.warning("fleet KPIs query failed (attempt %s): %s", attempt + 1, exc)
            db_error = "database_unavailable"
            try:
                await session.rollback()
            except Exception:
                pass
            if attempt == 0:
                try:
                    from travel_platform.telemetry.ensure_gps_schema import (
                        ensure_trip_coordinates_schema,
                    )

                    await ensure_trip_coordinates_schema(session)
                except Exception:
                    logger.debug("KPI schema ensure skipped", exc_info=True)

    gps_from_db = int((summary_row or {}).get("gps_points") or 0)
    if gps_from_db > 0:
        return _merge_aggregate_with_samples(
            tenant_id,
            from_time=effective_from,
            to_time=to_time,
            days=effective_days,
            summary_row=summary_row,
            daily_rows=daily_rows,
            sample_rows=sample_rows,
            active_drivers_now=active_now,
        )

    # DB empty or down → show Redis / buffer history so the office still sees km.
    fallback_points = await _fallback_live_points(
        tenant_id,
        from_time=effective_from,
        to_time=to_time,
    )
    if fallback_points:
        return _build_payload_from_points(
            tenant_id,
            from_time=effective_from,
            to_time=to_time,
            days=effective_days,
            point_rows=fallback_points,
            active_drivers_now=active_now,
            # Soft: do not keep the permanent "σε προετοιμασία" banner when we have data.
            error=None,
        )

    if sample_rows:
        return _merge_aggregate_with_samples(
            tenant_id,
            from_time=effective_from,
            to_time=to_time,
            days=effective_days,
            summary_row=summary_row,
            daily_rows=daily_rows,
            sample_rows=sample_rows,
            active_drivers_now=active_now,
        )

    # Truly empty — never stick a permanent "database prep" banner; empty KPIs are enough.
    return _empty_payload(
        tenant_id,
        from_time=effective_from,
        to_time=to_time,
        days=effective_days,
        active_drivers_now=active_now,
        error=None,
    )
