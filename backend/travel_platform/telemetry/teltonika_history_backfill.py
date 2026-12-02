"""Seed trip_coordinates from durable Teltonika last-known fixes.

When PostGIS was missing for days, Redis trails expire and Route History goes
blank even though device_store still holds the last Codec pin. Insert that pin
(idempotent) so «7 ημέρες» can at least open a map marker until AVL resumes.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)


def _parse_seen(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        dt = value
    elif value:
        try:
            dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _device_fix(device: dict[str, Any]) -> tuple[float, float] | None:
    try:
        from travel_platform.telemetry.teltonika.device_store import live_map_fix

        fix = live_map_fix(device)
        if fix:
            return fix
    except Exception:
        pass
    # Fallbacks when live_map_fix is strict about last_fix_source.
    for lat_k, lng_k in (
        ("last_hw_lat", "last_hw_lng"),
        ("last_lat", "last_lng"),
        ("lat", "lng"),
        ("hw_lat", "hw_lng"),
    ):
        try:
            lat = float(device.get(lat_k))
            lng = float(device.get(lng_k))
        except (TypeError, ValueError):
            continue
        if -90 <= lat <= 90 and -180 <= lng <= 180:
            return lat, lng
    return None


async def backfill_teltonika_last_known(session: AsyncSession) -> int:
    """Insert missing last-known pins into trip_coordinates. Returns insert count."""
    try:
        from travel_platform.telemetry.teltonika.device_store import list_devices
    except Exception as exc:
        logger.warning("teltonika backfill import failed: %s", exc)
        print("BACKFILL_IMPORT_FAIL", type(exc).__name__, str(exc)[:160])
        return 0

    devices = [d for d in (list_devices() or []) if d.get("enabled")]
    print("BACKFILL_DEVICES_ENABLED=", len(devices))
    inserted = 0
    skipped = 0
    for device in devices:
        tid = str(device.get("tenant_id") or "").strip()
        plate = str(device.get("vehicle_code") or "").strip()
        imei = "".join(ch for ch in str(device.get("imei") or "") if ch.isdigit())
        if not tid or (not plate and not imei):
            skipped += 1
            print("BACKFILL_SKIP missing_tenant_or_plate imei=", imei)
            continue
        fix = _device_fix(device)
        recorded = _parse_seen(device.get("last_seen_at"))
        if not fix or recorded is None:
            skipped += 1
            print(
                "BACKFILL_SKIP no_fix_or_seen plate=",
                plate,
                "fix=",
                fix,
                "seen=",
                device.get("last_seen_at"),
            )
            continue
        lat, lng = fix
        try:
            exists = (
                await session.execute(
                    text(
                        """
                        SELECT 1
                        FROM trip_coordinates
                        WHERE tenant_id = CAST(:tenant_id AS uuid)
                          AND recorded_at = :recorded_at
                          AND (
                            (:imei <> '' AND raw_payload->>'imei' = :imei)
                            OR (
                              :plate <> ''
                              AND UPPER(regexp_replace(
                                    COALESCE(raw_payload->>'vehicle_code',''),
                                    '[^0-9A-Za-z]', '', 'g'
                                  ))
                                = UPPER(regexp_replace(:plate, '[^0-9A-Za-z]', '', 'g'))
                            )
                          )
                        LIMIT 1
                        """
                    ),
                    {
                        "tenant_id": tid,
                        "recorded_at": recorded,
                        "imei": imei,
                        "plate": plate,
                    },
                )
            ).scalar()
            if exists:
                skipped += 1
                print("BACKFILL_SKIP already_present plate=", plate)
                continue
            payload = {
                "source": "teltonika_last_known_backfill",
                "imei": imei or None,
                "vehicle_code": plate or None,
                "bus_plate": plate or None,
                "backfill": True,
            }
            await session.execute(
                text(
                    """
                    INSERT INTO trip_coordinates (
                        tenant_id, trip_id, driver_id, vehicle_id,
                        recorded_at, speed_kmh, heading_deg, geom, raw_payload
                    ) VALUES (
                        CAST(:tenant_id AS uuid),
                        NULL,
                        NULL,
                        NULL,
                        :recorded_at,
                        :speed_kmh,
                        NULL,
                        ST_SetSRID(ST_MakePoint(:lng, :lat), 4326),
                        CAST(:raw_payload AS jsonb)
                    )
                    """
                ),
                {
                    "tenant_id": tid,
                    "recorded_at": recorded,
                    "speed_kmh": float(device.get("last_speed_kmh") or 0),
                    "lat": lat,
                    "lng": lng,
                    "raw_payload": json.dumps(payload),
                },
            )
            await session.commit()
            inserted += 1
            print("BACKFILL_INSERTED plate=", plate, "at=", recorded.isoformat())
        except Exception as exc:
            await session.rollback()
            skipped += 1
            logger.warning(
                "teltonika last-known backfill skipped plate=%s: %s",
                plate or imei,
                exc,
            )
            print(
                "BACKFILL_INSERT_FAIL plate=",
                plate,
                type(exc).__name__,
                str(exc)[:200],
            )
            continue
    logger.info(
        "teltonika last-known backfill inserted=%s skipped=%s",
        inserted,
        skipped,
    )
    print("BACKFILL_DONE inserted=", inserted, "skipped=", skipped)
    return inserted
