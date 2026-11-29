"""Ανάκτηση ιστορικών GPS σημείων από trip_coordinates (PostGIS) + live buffer."""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

MAX_ROUTE_POINTS = 50_000

# Fold Greek lookalike letters in SQL so plate history matches Latin/Greek forms.
_PLATE_SQL_FOLD = """
translate(
  upper(regexp_replace(coalesce({expr}, ''), '[^0-9A-Za-zΑΒΕΖΗΙΚΜΝΟΡΤΥΧαβεζηικμνορτυχ]', '', 'g')),
  'ΑΒΕΖΗΙΚΜΝΟΡΤΥΧαβεζηικμνορτυχ',
  'ABEZHIKMNOPTYXABEZHIKMNOPTYX'
)
"""


def _plate_sql_norm(expr: str) -> str:
    return _PLATE_SQL_FOLD.format(expr=expr)


def _is_uuid(value: str | None) -> bool:
    if not value:
        return False
    try:
        UUID(str(value))
        return True
    except (ValueError, TypeError, AttributeError):
        return False


async def fetch_trip_route(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    trip_id: int,
    from_time: datetime | None = None,
    to_time: datetime | None = None,
    driver_id: UUID | str | None = None,
    limit: int = 5000,
) -> dict[str, Any]:
    """Επιστρέφει διατεταγμένα σημεία διαδρομής για playback.

    Combines PostGIS history with in-memory points still waiting to flush so
    Route History can show GPS as soon as the driver app sends it (live map path).
    """
    cap = min(max(1, limit), MAX_ROUTE_POINTS)
    driver_key = str(driver_id).strip() if driver_id else None
    driver_uuid = driver_key if _is_uuid(driver_key) else None
    params: dict[str, Any] = {
        "tenant_id": str(tenant_id),
        "trip_id": trip_id,
        "from_time": from_time,
        "to_time": to_time,
        "driver_uuid": driver_uuid,
        "driver_key": driver_key,
        "limit": cap,
    }

    sql = """
        SELECT
            id,
            trip_id,
            driver_id,
            vehicle_id,
            recorded_at,
            speed_kmh,
            heading_deg,
            ST_Y(geom::geometry) AS lat,
            ST_X(geom::geometry) AS lng
        FROM trip_coordinates
        WHERE tenant_id = CAST(:tenant_id AS uuid)
          AND trip_id = :trip_id
          AND (:from_time IS NULL OR recorded_at >= :from_time)
          AND (:to_time IS NULL OR recorded_at <= :to_time)
          AND (
            :driver_key IS NULL
            OR (:driver_uuid IS NOT NULL AND driver_id = CAST(:driver_uuid AS uuid))
            OR raw_payload->>'driver_id' = :driver_key
          )
        ORDER BY recorded_at ASC
        LIMIT :limit
    """

    points: list[dict[str, Any]] = []
    db_error = None
    try:
        result = await session.execute(text(sql), params)
        rows = result.mappings().all()
        points = [_row_to_point(row) for row in rows]
    except Exception as exc:
        logger.warning("trip_coordinates query failed: %s", exc)
        db_error = "database_unavailable"

    # Near-real-time: include GPS still in the live ingest buffer (pre-flush).
    try:
        from travel_platform.telemetry.coordinate_buffer import peek_matching

        pending = peek_matching(
            tenant_id=str(tenant_id),
            trip_id=trip_id,
            driver_id=driver_key,
            from_time=from_time,
            to_time=to_time,
            limit=cap,
        )
        if pending:
            existing_keys = {
                (p["recorded_at"], round(p["lat"], 6), round(p["lng"], 6)) for p in points
            }
            for idx, row in enumerate(pending):
                recorded = row.recorded_at
                recorded_at = recorded.isoformat() if isinstance(recorded, datetime) else str(recorded)
                key = (recorded_at, round(row.lat, 6), round(row.lng, 6))
                if key in existing_keys:
                    continue
                points.append(
                    {
                        "id": -(idx + 1),
                        "trip_id": row.trip_id,
                        "driver_id": str(row.driver_id) if row.driver_id else None,
                        "vehicle_id": str(row.vehicle_id) if row.vehicle_id else None,
                        "lat": float(row.lat),
                        "lng": float(row.lng),
                        "speed_kmh": float(row.speed_kmh or 0),
                        "heading_deg": float(row.heading_deg) if row.heading_deg is not None else None,
                        "recorded_at": recorded_at,
                        "source": "live_buffer",
                    },
                )
                existing_keys.add(key)
            points.sort(key=lambda p: p.get("recorded_at") or "")
            if len(points) > cap:
                points = points[-cap:]
    except Exception as exc:
        logger.debug("live buffer merge skipped: %s", exc)

    # Active-shift Redis trail (authoritative path while the bus is live).
    try:
        from travel_platform.telemetry.live_fleet_trail_redis import load_trails_for_tenant
        from travel_platform.telemetry.processor import get_live_fleet

        live = get_live_fleet()
        vehicles = await live.list_active_for_admin_async(tenant_id)
        vehicle_ids: list[str] = []
        for v in vehicles:
            vid = str(getattr(v, "vehicle_id", "") or "")
            if not vid:
                continue
            if getattr(v, "trip_id", None) == trip_id:
                vehicle_ids.append(vid)
                continue
            if driver_key:
                meta = await live.vehicle_meta_async(tenant_id, v.vehicle_id) or {}
                if str(meta.get("driver_id") or "") == driver_key:
                    vehicle_ids.append(vid)
        vehicle_ids = list(dict.fromkeys(vehicle_ids))

        if vehicle_ids:
            trails = await load_trails_for_tenant(str(tenant_id), vehicle_ids)
            existing_keys = {
                (p.get("recorded_at"), round(p["lat"], 6), round(p["lng"], 6)) for p in points
            }
            added = 0
            for vid, trail in trails.items():
                for p in trail:
                    recorded_at = str(p.get("t") or "")
                    try:
                        lat, lng = float(p["lat"]), float(p["lng"])
                    except (KeyError, TypeError, ValueError):
                        continue
                    key = (recorded_at, round(lat, 6), round(lng, 6))
                    if key in existing_keys:
                        continue
                    if from_time or to_time:
                        try:
                            ts = datetime.fromisoformat(recorded_at.replace("Z", "+00:00"))
                            if from_time is not None and ts < from_time:
                                continue
                            if to_time is not None and ts > to_time:
                                continue
                        except Exception:
                            pass
                    added += 1
                    points.append(
                        {
                            "id": -(10_000 + added),
                            "trip_id": trip_id,
                            "driver_id": driver_key,
                            "vehicle_id": vid,
                            "lat": lat,
                            "lng": lng,
                            "speed_kmh": float(p.get("s") or 0),
                            "heading_deg": float(p["h"]) if p.get("h") is not None else None,
                            "recorded_at": recorded_at or None,
                            "source": "live_trail",
                        },
                    )
                    existing_keys.add(key)
            points.sort(key=lambda p: p.get("recorded_at") or "")
            if len(points) > cap:
                points = points[-cap:]
    except Exception as exc:
        logger.debug("live trail merge skipped: %s", exc)

    payload: dict[str, Any] = {
        "trip_id": trip_id,
        "tenant_id": str(tenant_id),
        "point_count": len(points),
        "from_time": points[0]["recorded_at"] if points else None,
        "to_time": points[-1]["recorded_at"] if points else None,
        "points": points,
    }
    if db_error and not points:
        payload["error"] = db_error
    return payload


def _row_to_point(row: Any) -> dict[str, Any]:
    recorded = row["recorded_at"]
    if isinstance(recorded, datetime):
        recorded_at = recorded.isoformat()
    else:
        recorded_at = str(recorded)
    heading = row.get("heading_deg") if hasattr(row, "get") else row["heading_deg"]
    raw = row.get("raw_payload") if hasattr(row, "get") else None
    if isinstance(raw, str):
        try:
            import json

            raw = json.loads(raw)
        except Exception:
            raw = None
    if not isinstance(raw, dict):
        raw = {}
    altitude = raw.get("altitude_m")
    satellites = raw.get("satellites")
    return {
        "id": int(row["id"]),
        "trip_id": row.get("trip_id") if hasattr(row, "get") else row["trip_id"],
        "driver_id": str(row["driver_id"]) if row.get("driver_id") else None,
        "vehicle_id": str(row["vehicle_id"]) if row.get("vehicle_id") else None,
        "lat": float(row["lat"]),
        "lng": float(row["lng"]),
        "speed_kmh": float(row.get("speed_kmh") or 0),
        "heading_deg": float(heading) if heading is not None else None,
        "altitude_m": float(altitude) if altitude is not None else None,
        "satellites": int(satellites) if satellites is not None else None,
        "recorded_at": recorded_at,
        "source": str(raw.get("source") or "postgis"),
        "imei": str(raw["imei"]) if raw.get("imei") else None,
        "bus_plate": str(raw.get("bus_plate") or raw.get("vehicle_code") or "") or None,
    }


async def fetch_vehicle_route(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    vehicle_id: str | None = None,
    vehicle_code: str | None = None,
    from_time: datetime | None = None,
    to_time: datetime | None = None,
    limit: int = 10000,
) -> dict[str, Any]:
    """Full GPS history for a vehicle (Teltonika / driver) without requiring trip_id."""
    cap = min(max(1, limit), MAX_ROUTE_POINTS)
    vid = str(vehicle_id or "").strip() or None
    if vid and vid.lower() in {"by-plate", "none", "null"}:
        vid = None
    try:
        from travel_platform.telemetry.tracker_priority import (
            normalize_vehicle_plate,
            plate_display,
        )

        code_display = plate_display(vehicle_code) or None
        code_norm = normalize_vehicle_plate(vehicle_code) or None
    except Exception:
        code_display = str(vehicle_code or "").strip().upper() or None
        code_norm = code_display
    code = code_norm or code_display
    if not vid and not code:
        return {
            "trip_id": None,
            "vehicle_id": None,
            "vehicle_code": None,
            "tenant_id": str(tenant_id),
            "point_count": 0,
            "from_time": None,
            "to_time": None,
            "tracking_started_at": None,
            "points": [],
            "error": "vehicle_required",
        }

    # Resolve live UUID(s) for this plate so history survives ephemeral vehicle ids.
    live_vids: list[str] = []
    started = None
    try:
        from travel_platform.telemetry.processor import get_live_fleet

        live = get_live_fleet()
        if code:
            found = live.find_vehicle_id(tenant_id, code)
            if found:
                live_vids.append(str(found))
                meta = await live.vehicle_meta_async(tenant_id, found) or {}
                started = meta.get("tracking_started_at") or started
        if vid and _is_uuid(vid):
            meta = await live.vehicle_meta_async(tenant_id, vid) or {}
            started = meta.get("tracking_started_at") or started
            if str(vid) not in live_vids:
                live_vids.append(str(vid))
    except Exception:
        if vid and _is_uuid(vid):
            live_vids.append(str(vid))

    vehicle_uuid = vid if _is_uuid(vid) else None
    if not vehicle_uuid and live_vids:
        for candidate in live_vids:
            if _is_uuid(candidate):
                vehicle_uuid = candidate
                break
    params: dict[str, Any] = {
        "tenant_id": str(tenant_id),
        "vehicle_uuid": vehicle_uuid,
        "vehicle_id": vid,
        "vehicle_code": code_display,
        "vehicle_code_norm": code_norm,
        "from_time": from_time,
        "to_time": to_time,
        "limit": cap,
    }
    # Extra live UUID matches (ephemeral ids change after restart).
    live_clauses: list[str] = []
    for idx, live_vid in enumerate(live_vids or []):
        if not _is_uuid(live_vid):
            continue
        key = f"live_vid_{idx}"
        params[key] = live_vid
        live_clauses.append(f"vehicle_id = CAST(:{key} AS uuid)")
    live_sql = (" OR ".join(live_clauses)) if live_clauses else "FALSE"
    plate_bus = _plate_sql_norm("raw_payload->>'bus_plate'")
    plate_code = _plate_sql_norm("raw_payload->>'vehicle_code'")
    plate_plate = _plate_sql_norm("raw_payload->>'plate'")
    match_sql = f"""
              (
                (:vehicle_uuid IS NOT NULL AND vehicle_id = CAST(:vehicle_uuid AS uuid))
                OR ({live_sql})
                OR (:vehicle_id IS NOT NULL AND raw_payload->>'vehicle_id' = :vehicle_id)
                OR (
                  :vehicle_code_norm IS NOT NULL AND (
                    {plate_bus} = :vehicle_code_norm
                    OR {plate_code} = :vehicle_code_norm
                    OR {plate_plate} = :vehicle_code_norm
                    OR UPPER(COALESCE(raw_payload->>'bus_plate', '')) = :vehicle_code
                    OR UPPER(COALESCE(raw_payload->>'vehicle_code', '')) = :vehicle_code
                    OR UPPER(COALESCE(raw_payload->>'plate', '')) = :vehicle_code
                  )
                )
              )
    """
    sql = f"""
        SELECT * FROM (
            SELECT
                id,
                trip_id,
                driver_id,
                vehicle_id,
                recorded_at,
                speed_kmh,
                heading_deg,
                ST_Y(geom::geometry) AS lat,
                ST_X(geom::geometry) AS lng,
                raw_payload
            FROM trip_coordinates
            WHERE tenant_id = CAST(:tenant_id AS uuid)
              AND (:from_time IS NULL OR recorded_at >= :from_time)
              AND (:to_time IS NULL OR recorded_at <= :to_time)
              AND {match_sql}
            ORDER BY recorded_at DESC
            LIMIT :limit
        ) hist
        ORDER BY recorded_at ASC
    """
    points: list[dict[str, Any]] = []
    db_error = None
    total_matched = 0
    try:
        count_sql = f"""
            SELECT COUNT(*)::int AS n
            FROM trip_coordinates
            WHERE tenant_id = CAST(:tenant_id AS uuid)
              AND (:from_time IS NULL OR recorded_at >= :from_time)
              AND (:to_time IS NULL OR recorded_at <= :to_time)
              AND {match_sql}
        """
        count_result = await session.execute(text(count_sql), params)
        total_matched = int(count_result.scalar() or 0)
        result = await session.execute(text(sql), params)
        points = [_row_to_point(row) for row in result.mappings().all()]
    except Exception as exc:
        logger.warning("vehicle route query failed: %s", exc)
        db_error = "database_unavailable"

    # Merge live Redis trail for the active vehicle session(s).
    try:
        from travel_platform.telemetry.live_fleet_trail_redis import load_trail

        trail_ids = list(dict.fromkeys([*(live_vids or []), *( [vid] if vid else [])]))
        existing = {
            (p.get("recorded_at"), round(p["lat"], 6), round(p["lng"], 6)) for p in points
        }
        for trail_vid in trail_ids:
            trail = await load_trail(str(tenant_id), trail_vid, limit=cap)
            for idx, p in enumerate(trail or []):
                recorded_at = str(p.get("t") or "")
                try:
                    lat, lng = float(p["lat"]), float(p["lng"])
                except (KeyError, TypeError, ValueError):
                    continue
                key = (recorded_at, round(lat, 6), round(lng, 6))
                if key in existing:
                    continue
                if from_time or to_time:
                    try:
                        ts = datetime.fromisoformat(recorded_at.replace("Z", "+00:00"))
                        if from_time is not None and ts < from_time:
                            continue
                        if to_time is not None and ts > to_time:
                            continue
                    except Exception:
                        pass
                points.append(
                    {
                        "id": -(idx + 1),
                        "trip_id": p.get("trip_id"),
                        "driver_id": p.get("driver_id"),
                        "vehicle_id": trail_vid,
                        "lat": lat,
                        "lng": lng,
                        "speed_kmh": float(p.get("s") or 0),
                        "heading_deg": float(p["h"]) if p.get("h") is not None else None,
                        "altitude_m": None,
                        "satellites": None,
                        "recorded_at": recorded_at or None,
                        "source": "live_trail",
                        "imei": None,
                        "bus_plate": code,
                    },
                )
                existing.add(key)
        points.sort(key=lambda p: p.get("recorded_at") or "")
        if len(points) > cap:
            points = points[-cap:]
    except Exception:
        logger.debug("vehicle live trail merge skipped", exc_info=True)

    if not started:
        started = points[0]["recorded_at"] if points else None

    truncated = bool(total_matched and total_matched > len(points))
    payload: dict[str, Any] = {
        "trip_id": points[-1].get("trip_id") if points else None,
        "vehicle_id": vid or (live_vids[0] if live_vids else None),
        "vehicle_code": code,
        "tenant_id": str(tenant_id),
        "point_count": len(points),
        "total_matched": max(total_matched, len(points)),
        "truncated": truncated,
        "from_time": points[0]["recorded_at"] if points else None,
        "to_time": points[-1]["recorded_at"] if points else None,
        "tracking_started_at": started,
        "points": points,
    }
    if db_error and not points:
        payload["error"] = db_error
    return payload
