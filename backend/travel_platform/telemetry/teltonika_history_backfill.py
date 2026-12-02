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


async def backfill_teltonika_last_known(session: AsyncSession) -> int:
    """Insert missing last-known pins into trip_coordinates. Returns insert count."""
    try:
        from travel_platform.telemetry.teltonika.device_store import (
            list_devices,
            live_map_fix,
        )
    except Exception as exc:
        logger.warning("teltonika backfill import failed: %s", exc)
        return 0

    inserted = 0
    for device in list_devices() or []:
        if not device.get("enabled"):
            continue
        tid = str(device.get("tenant_id") or "").strip()
        plate = str(device.get("vehicle_code") or "").strip()
        imei = "".join(ch for ch in str(device.get("imei") or "") if ch.isdigit())
        if not tid or (not plate and not imei):
            continue
        fix = live_map_fix(device)
        recorded = _parse_seen(device.get("last_seen_at"))
        if not fix or recorded is None:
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
                            raw_payload->>'imei' = :imei
                            OR UPPER(regexp_replace(
                                  COALESCE(raw_payload->>'vehicle_code',''),
                                  '[^0-9A-Za-z]', '', 'g'
                                ))
                              = UPPER(regexp_replace(:plate, '[^0-9A-Za-z]', '', 'g'))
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
            inserted += 1
        except Exception as exc:
            await session.rollback()
            logger.warning(
                "teltonika last-known backfill skipped plate=%s: %s",
                plate or imei,
                exc,
            )
            continue
    if inserted:
        try:
            await session.commit()
        except Exception as exc:
            await session.rollback()
            logger.warning("teltonika last-known backfill commit failed: %s", exc)
            return 0
    logger.info("teltonika last-known backfill inserted=%s", inserted)
    return inserted
