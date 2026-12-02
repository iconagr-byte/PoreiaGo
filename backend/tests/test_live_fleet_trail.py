"""Tests for live fleet trail ring + history flush helpers."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

import pytest

from travel_platform.telemetry import coordinate_flush_worker
from travel_platform.telemetry.coordinate_buffer import clear_buffer_for_tests, pending_count
from travel_platform.telemetry.live_fleet_trail_redis import (
    append_trail_point,
    clear_memory_trails_for_tests,
    drain_trail,
    load_trail,
    trail_points_for_api,
)
from travel_platform.telemetry.trail_history_flush import persist_vehicle_trail_to_history


@pytest.fixture(autouse=True)
def _clean():
    clear_memory_trails_for_tests()
    clear_buffer_for_tests()
    yield
    clear_memory_trails_for_tests()
    clear_buffer_for_tests()


def test_append_and_load_trail_memory():
    async def run():
        tid, vid = "tenant-a", "veh-1"
        assert await append_trail_point(tid, vid, lat=38.25, lng=21.73, speed_kmh=0)
        assert not await append_trail_point(tid, vid, lat=38.250001, lng=21.730001, speed_kmh=0)
        assert await append_trail_point(tid, vid, lat=38.26, lng=21.74, speed_kmh=40)
        trail = await load_trail(tid, vid)
        assert len(trail) == 2
        api = trail_points_for_api(trail)
        assert api[0]["lat"] == pytest.approx(38.25, abs=1e-5)
        assert api[-1]["lng"] == pytest.approx(21.74, abs=1e-5)

    asyncio.run(run())


def test_load_all_tenant_trails_includes_parked_plate_rings():
    """KPI / snapshot must see plate trails even when no live pin is active."""
    from travel_platform.telemetry.live_fleet_trail_redis import load_all_tenant_trails

    async def run():
        tid = "tenant-kpi-parked"
        assert await append_trail_point(
            tid,
            "uuid-parked",
            lat=38.25,
            lng=21.73,
            speed_kmh=30,
            vehicle_code="EEX5670",
        )
        assert await append_trail_point(
            tid,
            "uuid-parked",
            lat=38.26,
            lng=21.74,
            speed_kmh=35,
            vehicle_code="EEX5670",
        )
        pts = await load_all_tenant_trails(tid, limit_per_key=100)
        assert len(pts) >= 2
        assert pts[0]["lat"] == pytest.approx(38.25, abs=1e-5)

    asyncio.run(run())


def test_load_all_tenant_trails_redis_scan_keeps_plate_keys(monkeypatch):
    """Regression: plate keys share prefix with trail keys and must not be skipped on plate SCAN."""
    import json
    from travel_platform.telemetry import live_fleet_trail_redis as mod

    tid = "tenant-redis-scan"
    plate_key = f"fleet:trail:plate:{tid}:EEX5670"
    uid_key = f"fleet:trail:{tid}:uuid-1"
    store = {
        plate_key: [
            json.dumps({"lat": 38.25, "lng": 21.73, "s": 40, "t": "2026-11-30T08:00:00+00:00", "bus_plate": "EEX5670"}),
            json.dumps({"lat": 38.26, "lng": 21.74, "s": 45, "t": "2026-11-30T08:05:00+00:00", "bus_plate": "EEX5670"}),
        ],
        uid_key: [
            json.dumps({"lat": 38.30, "lng": 21.80, "s": 50, "t": "2026-11-30T09:00:00+00:00"}),
        ],
    }

    class _FakeRedis:
        async def scan(self, cursor=0, match=None, count=100):
            prefix = (match or "").rstrip("*")
            matched = [k for k in store if k.startswith(prefix)]
            return 0, matched

        async def lrange(self, key, start, end):
            return list(store.get(key, []))

    async def _fake_get_redis():
        return _FakeRedis()

    monkeypatch.setattr(mod, "_get_redis", _fake_get_redis)

    async def run():
        pts = await mod.load_all_tenant_trails(tid, limit_per_key=100)
        lats = [round(p["lat"], 2) for p in pts]
        assert 38.25 in lats
        assert 38.26 in lats
        assert 38.30 in lats

    asyncio.run(run())


def test_plate_trail_survives_vehicle_id_rotation():
    """Full-day history must stay on the plate key when the live UUID changes."""
    from travel_platform.telemetry.live_fleet_trail_redis import (
        load_trail_by_plate,
        load_trails_matching_plate,
    )

    async def run():
        tid = "tenant-plate"
        assert await append_trail_point(
            tid,
            "uuid-old",
            lat=39.7,
            lng=21.6,
            speed_kmh=40,
            vehicle_code="EEX-5670",
        )
        assert await append_trail_point(
            tid,
            "uuid-new",
            lat=39.75,
            lng=21.65,
            speed_kmh=50,
            vehicle_code="EEX5670",
        )
        plate_trail = await load_trail_by_plate(tid, "EEX5670")
        assert len(plate_trail) >= 2
        merged = await load_trails_matching_plate(
            tid,
            "EEX5670",
            known_vehicle_ids=["uuid-new"],
        )
        assert len(merged) >= 2
        assert merged[0]["lat"] == pytest.approx(39.7, abs=1e-5)
        assert merged[-1]["lat"] == pytest.approx(39.75, abs=1e-5)

    asyncio.run(run())


def test_process_telemetry_buffers_history_and_trail(monkeypatch):
    """Shared ingest path (Teltonika + driver) must enqueue PostGIS history + trail."""

    async def run():
        from uuid import uuid4

        from travel_platform.telemetry.processor import process_telemetry_payload

        tid = str(uuid4())
        before = pending_count()
        await process_telemetry_payload(
            {
                "tenant_id": tid,
                "vehicle_code": "EEX5670",
                "bus_plate": "EEX5670",
                "latitude": 40.52,
                "longitude": 22.20,
                "speed_kmh": 55,
                "heading_deg": 180,
                "engine_status": "on",
                "source": "teltonika",
                "imei": "861076085468260",
                "altitude_m": 90,
                "satellites": 11,
                "recorded_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        assert pending_count() == before + 1
        from travel_platform.telemetry.processor import get_live_fleet

        fleet = get_live_fleet()
        vid = fleet.find_vehicle_id(tid, "EEX5670")
        assert vid
        trail = await load_trail(tid, vid)
        assert len(trail) >= 1
        meta = fleet._vehicles.get(str(vid), {})
        assert meta.get("tracking_started_at")

    asyncio.run(run())


def test_snapshot_watermark_skips_already_copied_points():
    """Periodic Redis→buffer snapshot must not re-flood the capped deque."""
    from travel_platform.telemetry.trail_history_flush import (
        _advance_watermark,
        _filter_points_for_snapshot,
        _read_watermark,
        clear_snapshot_watermarks_for_tests,
    )

    clear_snapshot_watermarks_for_tests()
    tid, plate = "tenant-wm", "EEX5670"
    # Overnight point (~20h ago) must survive cold start (covers Redis TTL, not 3h).
    overnight = {
        "t": (datetime.now(timezone.utc) - timedelta(hours=20)).isoformat(),
        "lat": 38.05,
        "lng": 23.65,
    }
    older = {"t": "2026-12-01T08:00:00+00:00", "lat": 38.1, "lng": 23.7}
    newer = {"t": "2026-12-01T09:00:00+00:00", "lat": 38.2, "lng": 23.8}
    assert _read_watermark(tid, plate) is None
    cold = _filter_points_for_snapshot([overnight, older, newer], watermark=None)
    assert overnight in cold, "cold start must keep overnight Redis trail points"
    _advance_watermark(tid, plate, [older, newer])
    assert _read_watermark(tid, plate) == newer["t"]
    assert _filter_points_for_snapshot([older, newer], watermark=newer["t"]) == []
    brand_new = {"t": "2026-12-01T09:05:00+00:00", "lat": 38.3, "lng": 23.9}
    only_new = _filter_points_for_snapshot(
        [older, newer, brand_new],
        watermark=newer["t"],
    )
    assert only_new == [brand_new]
    clear_snapshot_watermarks_for_tests()


def test_process_telemetry_prefers_gps_recorded_at_for_history():
    """Teltonika AVL dumps must keep device GPS time in trip_coordinates."""
    from uuid import uuid4

    from travel_platform.telemetry.coordinate_buffer import drain_batch
    from travel_platform.telemetry.processor import process_telemetry_payload

    async def run():
        tid = str(uuid4())
        gps_ts = "2026-11-30T14:22:11+00:00"
        recv_ts = datetime.now(timezone.utc).isoformat()
        clear_buffer_for_tests()
        await process_telemetry_payload(
            {
                "tenant_id": tid,
                "vehicle_code": "EEX5670",
                "bus_plate": "EEX5670",
                "latitude": 40.52,
                "longitude": 22.20,
                "speed_kmh": 40,
                "engine_status": "on",
                "source": "teltonika",
                "recorded_at": recv_ts,
                "gps_recorded_at": gps_ts,
            },
        )
        batch = drain_batch(limit=10)
        assert len(batch) == 1
        assert batch[0].recorded_at.isoformat().startswith("2026-11-30T14:22:11")

    asyncio.run(run())


def test_paint_keepalive_skips_history_enqueue():
    """Hydrate/keepalive must refresh the live pin without flooding PostGIS."""
    from uuid import uuid4

    from travel_platform.telemetry.coordinate_buffer import drain_batch, pending_count
    from travel_platform.telemetry.processor import process_telemetry_payload

    async def run():
        tid = str(uuid4())
        clear_buffer_for_tests()
        before = pending_count()
        await process_telemetry_payload(
            {
                "tenant_id": tid,
                "vehicle_code": "EEX5670",
                "bus_plate": "EEX5670",
                "latitude": 40.90,
                "longitude": 26.38,
                "speed_kmh": 0,
                "engine_status": "on",
                "source": "teltonika",
                "recorded_at": datetime.now(timezone.utc).isoformat(),
                "skip_history": True,
                "paint_reason": "tcp_keepalive",
            },
        )
        assert pending_count() == before
        assert drain_batch(limit=10) == []

    asyncio.run(run())


def test_drain_trail_clears_and_persist_queues_history(monkeypatch):
    async def _noop_flush():
        return 0

    monkeypatch.setattr(coordinate_flush_worker, "flush_coordinates_batch", _noop_flush)

    async def run():
        tid, vid = "tenant-b", "veh-2"
        await append_trail_point(
            tid,
            vid,
            lat=37.98,
            lng=23.72,
            speed_kmh=10,
            trip_id=7,
            driver_id="drv-1",
            recorded_at=datetime.now(timezone.utc),
        )
        await append_trail_point(tid, vid, lat=37.99, lng=23.73, speed_kmh=20, trip_id=7)

        before = pending_count()
        n = await persist_vehicle_trail_to_history(tid, vid, trip_id=7, driver_id="drv-1")
        assert n == 2
        assert pending_count() == before + 2
        assert await load_trail(tid, vid) == []
        assert await drain_trail(tid, vid) == []

    asyncio.run(run())
