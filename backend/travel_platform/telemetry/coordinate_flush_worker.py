"""Background worker — flush buffered GPS points to trip_coordinates (PostGIS).

LOCK: Excursion GPS is recorded on the server (Teltonika TCP / driver app),
not in the office browser. Closing a laptop does not stop history. Failed
DB commits are re-queued so points are not silently discarded.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
from uuid import UUID

from sqlalchemy import text

from travel_platform.telemetry.coordinate_buffer import drain_batch, pending_count, requeue_batch

logger = logging.getLogger(__name__)

FLUSH_INTERVAL_SEC = float(os.getenv("TELEMETRY_COORD_FLUSH_SEC", "15"))
# Back off when PostGIS is down so we do not spin-burn the CPU while requeueing.
_COMMIT_FAIL_BACKOFF_SEC = float(os.getenv("TELEMETRY_COORD_FAIL_BACKOFF_SEC", "8"))


def _as_uuid_or_none(value: object) -> str | None:
    """Driver/vehicle ids from Master QR / legacy JWTs are often not UUIDs."""
    if value is None:
        return None
    text_value = str(value).strip()
    if not text_value:
        return None
    try:
        return str(UUID(text_value))
    except (ValueError, TypeError, AttributeError):
        return None


def _flush_session_factory():
    """Prefer root ``database`` — same engine as Route History / schema ensure.

    ``app.core.database`` usually shares DATABASE_URL, but KPI/history reads go
    through ``core.dependencies.get_tenant_db`` → root ``database``.
    """
    try:
        from database import AsyncSessionLocal

        return AsyncSessionLocal
    except ImportError:
        from app.core.database import AsyncSessionLocal

        return AsyncSessionLocal


async def flush_coordinates_batch() -> int:
    # Drain faster when the snapshot / Teltonika burst fills the buffer.
    base = int(os.getenv("TELEMETRY_COORD_BATCH", "500"))
    pending = pending_count()
    limit = base * 4 if pending >= base * 2 else base
    batch = drain_batch(limit=limit)
    if not batch:
        return 0

    AsyncSessionLocal = _flush_session_factory()

    inserted = 0
    async with AsyncSessionLocal() as session:
        for row in batch:
            try:
                await session.execute(
                    text(
                        """
                        INSERT INTO trip_coordinates (
                            tenant_id, trip_id, driver_id, vehicle_id,
                            recorded_at, speed_kmh, heading_deg, geom, raw_payload
                        ) VALUES (
                            CAST(:tenant_id AS uuid),
                            :trip_id,
                            CAST(:driver_id AS uuid),
                            CAST(:vehicle_id AS uuid),
                            :recorded_at,
                            :speed_kmh,
                            :heading_deg,
                            ST_SetSRID(ST_MakePoint(:lng, :lat), 4326),
                            CAST(:raw_payload AS jsonb)
                        )
                        """,
                    ),
                    {
                        "tenant_id": row.tenant_id,
                        "trip_id": row.trip_id,
                        "driver_id": _as_uuid_or_none(row.driver_id),
                        "vehicle_id": _as_uuid_or_none(row.vehicle_id),
                        "recorded_at": row.recorded_at,
                        "speed_kmh": row.speed_kmh,
                        "heading_deg": row.heading_deg,
                        "lat": row.lat,
                        "lng": row.lng,
                        "raw_payload": json.dumps(row.raw, default=str),
                    },
                )
                inserted += 1
            except Exception as exc:
                # Bad row (schema / cast) — skip permanently; do not block the fleet.
                logger.warning("trip_coordinates insert skipped: %s", exc)
        try:
            await session.commit()
        except Exception:
            await session.rollback()
            restored = requeue_batch(batch)
            logger.exception(
                "trip_coordinates batch commit failed — requeued=%s pending=%s",
                restored,
                pending_count(),
            )
            return 0
    return inserted


async def coordinate_flush_loop() -> None:
    logger.info(
        "trip_coordinates flush worker started (interval=%ss) — durable without office browser",
        FLUSH_INTERVAL_SEC,
    )
    while True:
        fail_backoff = False
        try:
            before = pending_count()
            # Multiple batches when backlog is high so older days reach PostGIS
            # before Redis TTL (~36h) expires.
            rounds = 6 if before >= 2000 else 1
            count = 0
            for _ in range(rounds):
                n = await flush_coordinates_batch()
                count += n
                if not n:
                    break
            if count:
                logger.debug("Flushed %s trip_coordinates rows", count)
            elif before and pending_count() >= before:
                # Drain happened but nothing committed and batch was requeued.
                fail_backoff = True
        except Exception:
            logger.exception("coordinate flush loop error")
            fail_backoff = True
        # Tight loop while backlog exists (still respect fail backoff).
        if fail_backoff:
            sleep_for = _COMMIT_FAIL_BACKOFF_SEC
        elif pending_count() > 0:
            sleep_for = min(FLUSH_INTERVAL_SEC, 2.0)
        else:
            sleep_for = FLUSH_INTERVAL_SEC
        await asyncio.sleep(sleep_for)


def start_coordinate_flush_worker() -> None:
    asyncio.create_task(coordinate_flush_loop())
