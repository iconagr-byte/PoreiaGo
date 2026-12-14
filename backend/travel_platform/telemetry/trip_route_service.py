"""Ανάκτηση ιστορικών GPS σημείων από trip_coordinates (PostGIS) + live buffer."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

MAX_ROUTE_POINTS = 50_000


def _point_sort_key(point: dict[str, Any]) -> tuple[float, str]:
    """Sort by real timestamp (not ISO string) so Redis/PostGIS merges stay chronological."""
    raw = point.get("recorded_at")
    ts = _parse_point_ts(raw)
    if ts is not None:
        try:
            return (ts.timestamp(), str(raw or ""))
        except Exception:
            pass
    return (0.0, str(raw or ""))


def _downsample_span(points: list[dict[str, Any]], cap: int) -> list[dict[str, Any]]:
    """Keep first + last + evenly spaced middles so the full day span stays visible.

    Prefers even *time* spacing when timestamps parse — dense parked GPS no longer
    starves the morning/afternoon driving legs in the sample.

    Tail truncation (`points[-cap:]`) only shows the latest highway stretch and
    hides the morning route — that is what made history look "lost".
    """
    n = len(points)
    if cap < 1:
        return []
    if n <= cap:
        return list(points)
    if cap == 1:
        return [points[-1]]
    if cap == 2:
        return [points[0], points[-1]]

    times: list[float | None] = []
    for p in points:
        ts = _parse_point_ts(p.get("recorded_at"))
        times.append(ts.timestamp() if ts is not None else None)
    usable = [t for t in times if t is not None]
    if len(usable) >= max(4, cap // 4):
        t0, t1 = min(usable), max(usable)
        span = t1 - t0
        if span > 1:
            selected: set[int] = {0, n - 1}
            # Walk targets across the time window and pick nearest unused index.
            used_idx: set[int] = {0, n - 1}
            for i in range(1, cap - 1):
                target = t0 + (span * i / (cap - 1))
                best_i = None
                best_d = None
                for idx, t in enumerate(times):
                    if t is None or idx in used_idx:
                        continue
                    d = abs(t - target)
                    if best_d is None or d < best_d:
                        best_d = d
                        best_i = idx
                if best_i is not None:
                    selected.add(best_i)
                    used_idx.add(best_i)
            return [points[i] for i in sorted(selected)]

    selected = {0, n - 1}
    for i in range(1, cap - 1):
        idx = int(round(i * (n - 1) / (cap - 1)))
        selected.add(min(n - 1, max(0, idx)))
    return [points[i] for i in sorted(selected)]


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


def _as_utc_naive(value: datetime | None) -> datetime | None:
    """Legacy helper — prefer ``_as_utc_aware`` for TIMESTAMPTZ columns."""
    if value is None:
        return None
    if not isinstance(value, datetime):
        return value
    if value.tzinfo is None:
        return value
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def _as_utc_aware(value: datetime | None) -> datetime | None:
    """Normalize query bounds for TIMESTAMPTZ (trip_coordinates.recorded_at).

    Naive values are treated as UTC. Aware values are converted to UTC.
    Passing naive Athens-local times as if they were UTC caused «Χθες» misses
    when the DB session TZ differed from the API host.
    """
    if value is None:
        return None
    if not isinstance(value, datetime):
        return value
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _parse_point_ts(value: str | datetime | None) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    try:
        raw = str(value).strip()
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        ts = datetime.fromisoformat(raw)
        return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
    except Exception:
        return None


def _in_time_window(
    recorded_at: str | datetime | None,
    from_time: datetime | None,
    to_time: datetime | None,
) -> bool:
    """Inclusive window check that tolerates aware/naive mixes."""
    if from_time is None and to_time is None:
        return True
    ts = _parse_point_ts(recorded_at)
    if ts is None:
        return True
    lo = _parse_point_ts(from_time) if from_time is not None else None
    hi = _parse_point_ts(to_time) if to_time is not None else None
    try:
        if lo is not None and ts < lo:
            return False
        if hi is not None and ts > hi:
            return False
    except TypeError:
        return True
    return True


def route_query_slices(
    from_time: datetime | None,
    to_time: datetime | None,
    *,
    max_hours: int = 26,
    max_slices: int = 31,
) -> list[tuple[datetime | None, datetime | None]]:
    """Split a multi-day window into day-sized queries.

    One window over a week of forever-kept GPS times out (or aborts the
    transaction) and the ιστορικό comes back empty. A day at a time still
    uses the (tenant, time) index and keeps every day that has points.
    """
    if from_time is None or to_time is None:
        return [(from_time, to_time)]
    if to_time <= from_time:
        return [(from_time, to_time)]
    step = timedelta(hours=max(1, max_hours))
    if (to_time - from_time) <= step:
        return [(from_time, to_time)]
    slices: list[tuple[datetime | None, datetime | None]] = []
    cursor = from_time
    while cursor < to_time and len(slices) < max_slices:
        nxt = min(cursor + step, to_time)
        slices.append((cursor, nxt))
        if nxt <= cursor:
            break
        cursor = nxt
    if slices and slices[-1][1] is not None and slices[-1][1] < to_time:
        start, _end = slices[-1]
        slices[-1] = (start, to_time)
    return slices or [(from_time, to_time)]


def _resolve_plate_imei(tenant_id: UUID, vehicle_code: str | None) -> str | None:
    if not vehicle_code:
        return None
    try:
        from travel_platform.telemetry.teltonika.device_store import (
            get_enabled_device_by_vehicle_code,
            normalize_imei,
        )

        device = get_enabled_device_by_vehicle_code(str(tenant_id), vehicle_code)
        imei = normalize_imei((device or {}).get("imei"))
        return imei or None
    except Exception:
        logger.debug("plate→imei resolve skipped", exc_info=True)
        return None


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
        "from_time": _as_utc_aware(from_time),
        "to_time": _as_utc_aware(to_time),
        "driver_uuid": driver_uuid,
        "driver_key": driver_key,
        "limit": cap,
    }

    # Evenly sample across the window (not ASC LIMIT which drops the end of the trip).
    sql = """
        SELECT
            id,
            trip_id,
            driver_id,
            vehicle_id,
            recorded_at,
            speed_kmh,
            heading_deg,
            lat,
            lng
        FROM (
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
                ROW_NUMBER() OVER (ORDER BY recorded_at ASC) AS rn,
                COUNT(*) OVER () AS cnt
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
        ) ranked
        WHERE rn = 1
           OR rn = cnt
           OR (
             :limit > 2
             AND MOD(
               (rn - 1)::bigint,
               GREATEST(1, CEIL((cnt - 1)::numeric / GREATEST(1, :limit - 1)))::bigint
             ) = 0
           )
        ORDER BY recorded_at ASC
        LIMIT :limit
    """

    points: list[dict[str, Any]] = []
    db_error = None
    total_matched = 0
    try:
        count_sql = """
            SELECT COUNT(*)::int AS n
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
        """
        count_result = await session.execute(text(count_sql), params)
        total_matched = int(count_result.scalar() or 0)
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
            points.sort(key=_point_sort_key)
            points = _downsample_span(points, cap)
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
            points.sort(key=_point_sort_key)
            points = _downsample_span(points, cap)
    except Exception as exc:
        logger.debug("live trail merge skipped: %s", exc)

    points.sort(key=_point_sort_key)
    points = _downsample_span(points, cap)
    truncated = bool(total_matched and total_matched > len(points))
    payload: dict[str, Any] = {
        "trip_id": trip_id,
        "tenant_id": str(tenant_id),
        "point_count": len(points),
        "total_matched": max(total_matched, len(points)),
        "truncated": truncated,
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

    # Teltonika IMEI survives ephemeral vehicle UUIDs — critical for prior days.
    imei = _resolve_plate_imei(tenant_id, code_norm or code_display or vid)

    from_bound = _as_utc_aware(from_time)
    to_bound = _as_utc_aware(to_time)
    params: dict[str, Any] = {
        "tenant_id": str(tenant_id),
        "vehicle_uuid": vehicle_uuid,
        "vehicle_id": vid,
        "vehicle_code": code_display,
        "vehicle_code_norm": code_norm,
        "imei": imei,
        "from_time": from_bound,
        "to_time": to_bound,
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
    plate_match_sql = f"""
                  :vehicle_code_norm IS NOT NULL AND (
                    {plate_bus} = :vehicle_code_norm
                    OR {plate_code} = :vehicle_code_norm
                    OR {plate_plate} = :vehicle_code_norm
                    OR UPPER(COALESCE(raw_payload->>'bus_plate', '')) = :vehicle_code
                    OR UPPER(COALESCE(raw_payload->>'vehicle_code', '')) = :vehicle_code
                    OR UPPER(COALESCE(raw_payload->>'plate', '')) = :vehicle_code
                  )
    """
    imei_match_sql = """
                  :imei IS NOT NULL AND (
                    raw_payload->>'imei' = :imei
                    OR regexp_replace(COALESCE(raw_payload->>'imei', ''), '[^0-9]', '', 'g') = :imei
                  )
    """
    identity_sql = f"""
              (
                (:vehicle_uuid IS NOT NULL AND vehicle_id = CAST(:vehicle_uuid AS uuid))
                OR ({live_sql})
                OR (:vehicle_id IS NOT NULL AND raw_payload->>'vehicle_id' = :vehicle_id)
                OR ({plate_match_sql})
                OR ({imei_match_sql})
              )
    """

    # Expand historical vehicle UUIDs that shared this plate/IMEI (even if some
    # older rows lack plate stamps after a live-id rotation).
    hist_vids: list[str] = []
    try:
        expand_sql = f"""
            SELECT DISTINCT vehicle_id::text AS vid
            FROM trip_coordinates
            WHERE tenant_id = CAST(:tenant_id AS uuid)
              AND vehicle_id IS NOT NULL
              AND (:from_time IS NULL OR recorded_at >= :from_time)
              AND (:to_time IS NULL OR recorded_at <= :to_time)
              AND (
                ({plate_match_sql})
                OR ({imei_match_sql})
                OR (:vehicle_uuid IS NOT NULL AND vehicle_id = CAST(:vehicle_uuid AS uuid))
                OR ({live_sql})
              )
            LIMIT 40
        """
        expand_result = await session.execute(text(expand_sql), params)
        for row in expand_result.mappings().all():
            cand = str(row.get("vid") or "").strip()
            if cand and _is_uuid(cand) and cand not in hist_vids:
                hist_vids.append(cand)
    except Exception:
        logger.debug("historical vehicle_id expand skipped", exc_info=True)
        hist_vids = []
        # A failed statement aborts the Postgres transaction. Without a
        # rollback the day queries below also fail and the week looks empty.
        try:
            await session.rollback()
        except Exception:
            logger.debug("vehicle route expand rollback skipped", exc_info=True)

    hist_clauses: list[str] = []
    for idx, hist_vid in enumerate(hist_vids):
        key = f"hist_vid_{idx}"
        params[key] = hist_vid
        hist_clauses.append(f"vehicle_id = CAST(:{key} AS uuid)")
    hist_sql = (" OR ".join(hist_clauses)) if hist_clauses else "FALSE"

    match_sql = f"""
              (
                {identity_sql}
                OR ({hist_sql})
              )
    """
    # Even span sample (not DESC LIMIT) so morning + afternoon route both draw.
    sql = f"""
        SELECT
            id,
            trip_id,
            driver_id,
            vehicle_id,
            recorded_at,
            speed_kmh,
            heading_deg,
            lat,
            lng,
            raw_payload
        FROM (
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
                raw_payload,
                ROW_NUMBER() OVER (ORDER BY recorded_at ASC) AS rn,
                COUNT(*) OVER () AS cnt
            FROM trip_coordinates
            WHERE tenant_id = CAST(:tenant_id AS uuid)
              AND (:from_time IS NULL OR recorded_at >= :from_time)
              AND (:to_time IS NULL OR recorded_at <= :to_time)
              AND {match_sql}
        ) ranked
        WHERE rn = 1
           OR rn = cnt
           OR (
             :limit > 2
             AND MOD(
               (rn - 1)::bigint,
               GREATEST(1, CEIL((cnt - 1)::numeric / GREATEST(1, :limit - 1)))::bigint
             ) = 0
           )
        ORDER BY recorded_at ASC
        LIMIT :limit
    """
    points: list[dict[str, Any]] = []
    db_error = None
    total_matched = 0
    count_sql = f"""
        SELECT COUNT(*)::int AS n
        FROM trip_coordinates
        WHERE tenant_id = CAST(:tenant_id AS uuid)
          AND (:from_time IS NULL OR recorded_at >= :from_time)
          AND (:to_time IS NULL OR recorded_at <= :to_time)
          AND {match_sql}
    """
    slices = route_query_slices(from_bound, to_bound)
    slice_cap = max(400, cap // max(1, len(slices)))
    failed_slices = 0
    for slice_from, slice_to in slices:
        slice_params = dict(params)
        slice_params["from_time"] = slice_from
        slice_params["to_time"] = slice_to
        slice_params["limit"] = slice_cap
        try:
            count_result = await session.execute(text(count_sql), slice_params)
            total_matched += int(count_result.scalar() or 0)
            result = await session.execute(text(sql), slice_params)
            points.extend(_row_to_point(row) for row in result.mappings().all())
        except Exception as exc:
            failed_slices += 1
            logger.warning("vehicle route slice failed: %s", exc)
            try:
                await session.rollback()
            except Exception:
                logger.debug("vehicle route slice rollback skipped", exc_info=True)
    if slices and failed_slices == len(slices):
        db_error = "database_unavailable"
    deduped: list[dict[str, Any]] = []
    seen_ids: set[tuple[Any, ...]] = set()
    for point in points:
        stamp = (
            point.get("id"),
            point.get("recorded_at"),
            point.get("lat"),
            point.get("lng"),
        )
        if stamp in seen_ids:
            continue
        seen_ids.add(stamp)
        deduped.append(point)
    points = deduped
    points.sort(key=_point_sort_key)
    if len(points) > cap:
        points = _downsample_span(points, cap)

    # Merge not-yet-flushed buffer points for this plate / vehicle.
    try:
        from travel_platform.telemetry.coordinate_buffer import peek_matching

        pending = peek_matching(
            tenant_id=str(tenant_id),
            from_time=from_time,
            to_time=to_time,
            limit=cap,
        )
        existing = {
            (p.get("recorded_at"), round(p["lat"], 6), round(p["lng"], 6)) for p in points
        }
        plate_keys = {x for x in (code_norm, code_display, (code_norm or "").upper()) if x}
        for idx, row in enumerate(pending or []):
            raw = row.raw if isinstance(row.raw, dict) else {}
            row_vid = str(row.vehicle_id or raw.get("vehicle_id") or "")
            row_plate = str(
                raw.get("bus_plate") or raw.get("vehicle_code") or raw.get("plate") or ""
            ).strip()
            row_imei = str(raw.get("imei") or "").strip()
            matched = False
            if vid and row_vid and row_vid == str(vid):
                matched = True
            elif row_vid and row_vid in set(live_vids) | set(hist_vids):
                matched = True
            elif plate_keys and row_plate:
                try:
                    from travel_platform.telemetry.tracker_priority import normalize_vehicle_plate

                    matched = normalize_vehicle_plate(row_plate) in {
                        normalize_vehicle_plate(p) for p in plate_keys
                    }
                except Exception:
                    matched = row_plate.upper() in {p.upper() for p in plate_keys}
            elif imei and row_imei and "".join(ch for ch in row_imei if ch.isdigit()) == imei:
                matched = True
            if not matched:
                continue
            recorded_at = (
                row.recorded_at.isoformat()
                if isinstance(row.recorded_at, datetime)
                else str(row.recorded_at or "")
            )
            if not _in_time_window(recorded_at, from_time, to_time):
                continue
            key = (recorded_at, round(float(row.lat), 6), round(float(row.lng), 6))
            if key in existing:
                continue
            points.append(
                {
                    "id": -(10_000 + idx),
                    "trip_id": row.trip_id,
                    "driver_id": row.driver_id,
                    "vehicle_id": row_vid or vid,
                    "lat": float(row.lat),
                    "lng": float(row.lng),
                    "speed_kmh": float(row.speed_kmh or 0),
                    "heading_deg": float(row.heading_deg) if row.heading_deg is not None else None,
                    "altitude_m": None,
                    "satellites": None,
                    "recorded_at": recorded_at or None,
                    "source": str(raw.get("source") or "buffer"),
                    "imei": row_imei or imei,
                    "bus_plate": row_plate or code,
                },
            )
            existing.add(key)
    except Exception:
        logger.debug("vehicle buffer merge skipped", exc_info=True)

    # Merge live Redis trails — plate-stable key + orphaned UUID keys after rotation.
    try:
        from travel_platform.telemetry.live_fleet_trail_redis import load_trails_matching_plate

        trail_ids = list(
            dict.fromkeys([*(live_vids or []), *(hist_vids or []), *([vid] if vid else [])]),
        )
        trail = await load_trails_matching_plate(
            str(tenant_id),
            code_norm or code_display or code,
            known_vehicle_ids=trail_ids,
            limit=cap,
        )
        existing = {
            (p.get("recorded_at"), round(p["lat"], 6), round(p["lng"], 6)) for p in points
        }
        for idx, p in enumerate(trail or []):
            recorded_at = str(p.get("t") or "")
            try:
                lat, lng = float(p["lat"]), float(p["lng"])
            except (KeyError, TypeError, ValueError):
                continue
            key = (recorded_at, round(lat, 6), round(lng, 6))
            if key in existing:
                continue
            if not _in_time_window(recorded_at, from_time, to_time):
                continue
            points.append(
                {
                    "id": -(idx + 1),
                    "trip_id": p.get("trip_id"),
                    "driver_id": p.get("driver_id"),
                    "vehicle_id": vid or (trail_ids[0] if trail_ids else None),
                    "lat": lat,
                    "lng": lng,
                    "speed_kmh": float(p.get("s") or 0),
                    "heading_deg": float(p["h"]) if p.get("h") is not None else None,
                    "altitude_m": None,
                    "satellites": None,
                    "recorded_at": recorded_at or None,
                    "source": "live_trail",
                    "imei": imei,
                    "bus_plate": code,
                },
            )
            existing.add(key)
        points.sort(key=_point_sort_key)
        points = _downsample_span(points, cap)
    except Exception:
        logger.debug("vehicle live trail merge skipped", exc_info=True)

    points.sort(key=_point_sort_key)
    points = _downsample_span(points, cap)

    # Offline Teltonika: when PostGIS/Redis are empty but the durable device
    # store still has a last fix inside the requested window, show that pin so
    # Route History is not a blank page after API restarts / missing table.
    if not points and (code or imei):
        try:
            from travel_platform.telemetry.teltonika.device_store import (
                get_enabled_device_by_vehicle_code,
                list_devices,
                live_map_fix,
            )

            device = None
            if code:
                device = get_enabled_device_by_vehicle_code(str(tenant_id), code)
            if not device and imei:
                for row in list_devices() or []:
                    if str(row.get("tenant_id") or "") != str(tenant_id):
                        continue
                    row_imei = "".join(
                        ch for ch in str(row.get("imei") or "") if ch.isdigit()
                    )
                    if row_imei and row_imei == imei:
                        device = row
                        break
            fix = live_map_fix(device) if device else None
            recorded = (device or {}).get("last_seen_at") if device else None
            if fix and _in_time_window(str(recorded or ""), from_time, to_time):
                lat_f, lng_f = fix
                recorded_at = (
                    recorded.isoformat()
                    if isinstance(recorded, datetime)
                    else str(recorded or "")
                )
                points.append(
                    {
                        "id": -1,
                        "trip_id": None,
                        "driver_id": None,
                        "vehicle_id": vid or (live_vids[0] if live_vids else None),
                        "lat": lat_f,
                        "lng": lng_f,
                        "speed_kmh": float(device.get("last_speed_kmh") or 0),
                        "heading_deg": None,
                        "altitude_m": None,
                        "satellites": None,
                        "recorded_at": recorded_at or None,
                        "source": "teltonika_last_known",
                        "imei": str(device.get("imei") or imei or "") or None,
                        "bus_plate": str(device.get("vehicle_code") or code or "")
                        or None,
                    }
                )
                total_matched = max(total_matched, 1)
        except Exception:
            logger.debug("teltonika last-known fallback skipped", exc_info=True)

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
        "sample": "span" if truncated else "full",
        "from_time": points[0]["recorded_at"] if points else None,
        "to_time": points[-1]["recorded_at"] if points else None,
        "tracking_started_at": started,
        "points": points,
    }
    if db_error and not points:
        payload["error"] = db_error
    return payload
