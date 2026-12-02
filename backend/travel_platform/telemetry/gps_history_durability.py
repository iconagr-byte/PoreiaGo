"""
Platform LOCK — excursion GPS history durability.

Recording does NOT depend on any office laptop / admin browser being open.

Pipeline (all offices / tenants):
  Teltonika TCP :5027  ─┐
  Driver app GPS        ─┼─► process_telemetry_payload
                         ├─► in-memory buffer → PostGIS trip_coordinates (every ~15s)
                         └─► Redis live trail  → incremental watermark snapshot (~2min)

Auto-purge is disabled (keep forever until YOU delete). Manual delete only via
admin purge API. Failed PostGIS commits re-queue the batch — points are not
silently dropped. Snapshots only enqueue NEW Redis points (watermark) so the
capped buffer cannot drop older days before they reach PostGIS. Redis is only a
safety buffer (default 365d); PostGIS is the permanent store.
"""

from __future__ import annotations

import os

from travel_platform.telemetry.coordinate_buffer import pending_count

# Hard locks — do not weaken without an explicit product decision.
GPS_HISTORY_DURABLE_WITHOUT_BROWSER = True
GPS_AUTO_PURGE_DISABLED = True
GPS_KEEP_FOREVER_DEFAULT = True


def history_durability_status(*, tenant_id: str | None = None) -> dict:
    """Machine-readable lock status for admin / ops."""
    flush_sec = float(os.getenv("TELEMETRY_COORD_FLUSH_SEC", "15"))
    snapshot_sec = float(os.getenv("FLEET_TRAIL_SNAPSHOT_SEC", "120"))
    trail_ttl_sec = int(os.getenv("FLEET_TRAIL_TTL_SEC", "31536000"))
    return {
        "durable_without_office_browser": GPS_HISTORY_DURABLE_WITHOUT_BROWSER,
        "auto_purge_disabled": GPS_AUTO_PURGE_DISABLED,
        "keep_forever_default": GPS_KEEP_FOREVER_DEFAULT,
        "flush_interval_sec": flush_sec,
        "trail_snapshot_interval_sec": snapshot_sec,
        "redis_trail_ttl_hours": round(trail_ttl_sec / 3600, 1),
        "pending_buffer_points": pending_count(),
        "tenant_id": str(tenant_id) if tenant_id else None,
        "sources": ["teltonika_tcp", "driver_app", "live_trail_snapshot"],
        "storage": "postgres_trip_coordinates",
        "note_el": (
            "Οι διαδρομές GPS αποθηκεύονται μόνιμα στον server (PostGIS). "
            "Δεν σβήνονται αυτόματα — μόνο εσύ από Ρυθμίσεις → Διαγραφή παλιού ιστορικού. "
            "Δεν χρειάζεται ανοιχτός υπολογιστής στο γραφείο."
        ),
    }
