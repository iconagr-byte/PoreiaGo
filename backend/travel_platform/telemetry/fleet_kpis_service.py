"""Fleet KPIs — aggregates από trip_coordinates, live fleet & alerts."""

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
        total_m += _haversine_m(lat1, lng1, lat2, lng2)
    return total_m / 1000.0


def _trip_bucket_key(row: dict[str, Any]) -> str:
    trip_id = row.get("trip_id")
    if trip_id is not None:
        return f"trip:{trip_id}"
    vehicle_id = row.get("vehicle_id")
    driver_id = row.get("driver_id")
    day = str(row.get("day") or "")
    return f"loose:{vehicle_id or driver_id or 'unknown'}:{day}"


def _build_payload_from_points(
    tenant_id: UUID,
    *,
    from_time: datetime,
    to_time: datetime | None,
    days: int,
    point_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    live = get_live_fleet()
    active = len(live.list_active(tenant_id))
    alerts = count_alerts_since(str(tenant_id), from_time=from_time, to_time=to_time)

    gps_points = len(point_rows)
    drivers_with_gps = len({str(r["driver_id"]) for r in point_rows if r.get("driver_id") is not None})
    trips_tracked = len({int(r["trip_id"]) for r in point_rows if r.get("trip_id") is not None})
    speeds = [float(r.get("speed_kmh") or 0) for r in point_rows]
    avg_speed = round(sum(speeds) / len(speeds), 1) if speeds else 0.0
    slow_pct = round((100.0 * sum(1 for s in speeds if s < SLOW_SPEED_KMH) / len(speeds)), 1) if speeds else 0.0

    by_day: dict[str, dict[str, Any]] = {}
    by_trip: dict[str, list[dict[str, Any]]] = defaultdict(list)
    named_trips: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for row in point_rows:
        day = str(row["day"])
        bucket = by_day.setdefault(day, {"day": day, "gps_points": 0, "drivers": set(), "trips": set()})
        bucket["gps_points"] += 1
        if row.get("driver_id") is not None:
            bucket["drivers"].add(str(row["driver_id"]))
        if row.get("trip_id") is not None:
            bucket["trips"].add(int(row["trip_id"]))
            named_trips[int(row["trip_id"])].append(row)
        by_trip[_trip_bucket_key(row)].append(row)

    total_distance_km = 0.0
    for rows in by_trip.values():
        rows.sort(key=lambda r: r["recorded_at"])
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
        rows.sort(key=lambda r: r["recorded_at"])
        top_trips.append(
            {
                "trip_id": int(trip_id),
                "distance_km": round(_safe_point_distance_km(rows), 2),
                "point_count": len(rows),
                "first_at": rows[0]["recorded_at"].isoformat() if rows else None,
                "last_at": rows[-1]["recorded_at"].isoformat() if rows else None,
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
        "error": None,
    }


def _empty_payload(
    tenant_id: UUID,
    *,
    from_time: datetime,
    to_time: datetime | None,
    days: int,
    error: str | None = None,
) -> dict[str, Any]:
    live = get_live_fleet()
    active = len(live.list_active(tenant_id))
    alerts = count_alerts_since(str(tenant_id), from_time=from_time, to_time=to_time)
    return {
        "tenant_id": str(tenant_id),
        "from_time": from_time.isoformat(),
        "to_time": to_time.isoformat() if to_time else None,
        "days": days,
        "summary": {
            "active_drivers_now": active,
            "gps_points": 0,
            "trips_tracked": 0,
            "drivers_with_gps": 0,
            "total_distance_km": 0.0,
            "avg_speed_kmh": 0.0,
            "slow_motion_pct": 0.0,
            "alerts_total": alerts["total"],
            "alerts_route_deviation": alerts["by_type"].get("ROUTE_DEVIATION", 0),
            "alerts_driver_online": alerts["by_type"].get("DRIVER_ONLINE", 0),
            "alerts_driver_offline": alerts["by_type"].get("DRIVER_OFFLINE", 0),
        },
        "daily": [],
        "top_trips": [],
        "alerts_by_type": alerts["by_type"],
        "error": error,
    }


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

    params: dict[str, Any] = {
        "tenant_id": str(tenant_id),
        "from_time": effective_from,
        "to_time": to_time,
        "slow_speed": SLOW_SPEED_KMH,
    }

    points_sql = """
        SELECT
            trip_id,
            driver_id,
            vehicle_id,
            recorded_at,
            speed_kmh,
            ST_Y(geom::geometry) AS lat,
            ST_X(geom::geometry) AS lng,
            (date_trunc('day', recorded_at AT TIME ZONE 'UTC'))::date AS day
        FROM trip_coordinates
        WHERE tenant_id = CAST(:tenant_id AS uuid)
          AND recorded_at >= :from_time
          AND (:to_time IS NULL OR recorded_at <= :to_time)
        ORDER BY recorded_at ASC
    """

    try:
        point_rows = (await session.execute(text(points_sql), params)).mappings().all()
    except Exception as exc:
        logger.warning("fleet KPIs query failed: %s", exc)
        return _empty_payload(
            tenant_id,
            from_time=effective_from,
            to_time=to_time,
            days=effective_days,
            error="database_unavailable",
        )

    normalized_rows = [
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
        for row in point_rows
    ]

    return _build_payload_from_points(
        tenant_id,
        from_time=effective_from,
        to_time=to_time,
        days=effective_days,
        point_rows=normalized_rows,
    )
