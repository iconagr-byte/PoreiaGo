"""Fleet KPIs — alert counting + payload build."""

from __future__ import annotations

import asyncio
import unittest
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from unittest.mock import AsyncMock, patch

from travel_platform.telemetry.alerts import TelemetryAlertBus
from travel_platform.telemetry.fleet_kpis_service import (
    _build_payload_from_points,
    _fallback_live_points,
    count_alerts_since,
)
from travel_platform.telemetry.live_fleet_trail_redis import (
    append_trail_point,
    clear_memory_trails_for_tests,
)


class FleetKpisTests(unittest.TestCase):
    def setUp(self):
        TelemetryAlertBus._recent.clear()

    def test_count_alerts_since_filters_by_time(self):
        now = datetime.now(timezone.utc)
        TelemetryAlertBus.push_driver_shift(
            alert_type="DRIVER_ONLINE",
            tenant_id="t1",
            message="online",
            metadata={"trip_id": 1},
        )
        counts = count_alerts_since("t1", from_time=now - timedelta(hours=1))
        self.assertEqual(counts["total"], 1)
        self.assertEqual(counts["by_type"]["DRIVER_ONLINE"], 1)

    def test_count_alerts_ignores_old(self):
        now = datetime.now(timezone.utc)
        TelemetryAlertBus._recent.appendleft(
            {
                "id": "old",
                "alert_type": "ROUTE_DEVIATION",
                "tenant_id": "t1",
                "created_at": (now - timedelta(days=10)).isoformat(),
            },
        )
        counts = count_alerts_since("t1", from_time=now - timedelta(days=1))
        self.assertEqual(counts["total"], 0)

    def test_build_payload_from_points_computes_km(self):
        now = datetime.now(timezone.utc)
        tenant = uuid4()
        points = [
            {
                "trip_id": 42,
                "driver_id": str(uuid4()),
                "vehicle_id": str(uuid4()),
                "recorded_at": now - timedelta(minutes=20),
                "speed_kmh": 40,
                "lat": 38.25,
                "lng": 21.73,
                "day": (now - timedelta(minutes=20)).date(),
            },
            {
                "trip_id": 42,
                "driver_id": str(uuid4()),
                "vehicle_id": str(uuid4()),
                "recorded_at": now - timedelta(minutes=10),
                "speed_kmh": 55,
                "lat": 38.26,
                "lng": 21.74,
                "day": (now - timedelta(minutes=10)).date(),
            },
        ]
        payload = _build_payload_from_points(
            tenant,
            from_time=now - timedelta(days=1),
            to_time=None,
            days=1,
            point_rows=points,
        )
        self.assertEqual(payload["summary"]["gps_points"], 2)
        self.assertEqual(payload["summary"]["trips_tracked"], 1)
        self.assertGreater(payload["summary"]["total_distance_km"], 0)
        self.assertIsNone(payload["error"])
        self.assertEqual(len(payload["daily"]), 1)
        self.assertEqual(payload["top_trips"][0]["trip_id"], 42)

    def test_fallback_reads_parked_plate_trails_when_zero_active(self):
        """Δείκτες στόλου must not stay at 0 just because no bus is online now."""
        clear_memory_trails_for_tests()
        now = datetime.now(timezone.utc)
        tenant = uuid4()

        async def seed_and_load():
            await append_trail_point(
                str(tenant),
                "parked-uuid",
                lat=38.25,
                lng=21.73,
                speed_kmh=42,
                vehicle_code="EEX5670",
                recorded_at=now - timedelta(hours=2),
            )
            await append_trail_point(
                str(tenant),
                "parked-uuid",
                lat=38.27,
                lng=21.75,
                speed_kmh=48,
                vehicle_code="EEX5670",
                recorded_at=now - timedelta(hours=1),
            )
            with patch(
                "travel_platform.telemetry.fleet_kpis_service.get_live_fleet",
            ) as mock_live:
                fleet = mock_live.return_value
                fleet.list_active_for_admin_async = AsyncMock(return_value=[])
                fleet.list_active = lambda *_a, **_k: []
                fleet._vehicles = {}
                return await _fallback_live_points(
                    tenant,
                    from_time=now - timedelta(days=1),
                    to_time=None,
                )

        try:
            points = asyncio.run(seed_and_load())
            self.assertGreaterEqual(len(points), 2)
            payload = _build_payload_from_points(
                tenant,
                from_time=now - timedelta(days=1),
                to_time=None,
                days=1,
                point_rows=points,
            )
            self.assertGreaterEqual(payload["summary"]["gps_points"], 2)
            self.assertGreater(payload["summary"]["total_distance_km"], 0)
        finally:
            clear_memory_trails_for_tests()

    def test_fetch_fleet_kpis_omits_null_to_time_and_reports_active_now(self):
        """Default days=30 query (to_time=None) must not bind NULL to_time and must use async active count."""
        from travel_platform.telemetry.fleet_kpis_service import fetch_fleet_kpis

        now = datetime.now(timezone.utc)
        tenant = uuid4()
        executed_sql: list[tuple[str, dict]] = []

        class _FakeResult:
            def __init__(self, rows):
                self._rows = rows

            def mappings(self):
                return self

            def first(self):
                return self._rows[0] if self._rows else None

            def all(self):
                return list(self._rows)

        class _FakeSession:
            async def execute(self, stmt, params):
                sql = str(stmt)
                executed_sql.append((sql, dict(params)))
                if "COUNT(*)::bigint AS gps_points" in sql:
                    return _FakeResult([
                        {
                            "gps_points": 2,
                            "drivers_with_gps": 1,
                            "trips_tracked": 0,
                            "avg_speed_kmh": 45.0,
                            "slow_motion_pct": 0.0,
                        }
                    ])
                if "GROUP BY 1" in sql:
                    return _FakeResult([
                        {"day": now.date(), "gps_points": 2, "drivers": 1, "trips": 0}
                    ])
                return _FakeResult([
                    {
                        "trip_id": None,
                        "driver_id": None,
                        "vehicle_id": "EEX5670",
                        "recorded_at": now - timedelta(minutes=15),
                        "speed_kmh": 40.0,
                        "lat": 38.25,
                        "lng": 21.73,
                        "day": now.date(),
                    },
                    {
                        "trip_id": None,
                        "driver_id": None,
                        "vehicle_id": "EEX5670",
                        "recorded_at": now - timedelta(minutes=5),
                        "speed_kmh": 50.0,
                        "lat": 38.27,
                        "lng": 21.75,
                        "day": now.date(),
                    },
                ])

            async def rollback(self):
                pass

        async def run():
            with patch(
                "travel_platform.telemetry.fleet_kpis_service.get_live_fleet",
            ) as mock_live:
                fleet = mock_live.return_value
                fleet.list_active_for_admin_async = AsyncMock(return_value=[{"vehicle_id": "v1"}])
                fleet.list_active = lambda *_a, **_k: []
                return await fetch_fleet_kpis(
                    _FakeSession(),
                    tenant_id=tenant,
                    days=30,
                )

        payload = asyncio.run(run())
        self.assertEqual(payload["summary"]["active_drivers_now"], 1)
        self.assertEqual(payload["summary"]["gps_points"], 2)
        self.assertGreater(payload["summary"]["total_distance_km"], 0)
        for sql, params in executed_sql:
            self.assertNotIn("to_time", params)
            self.assertNotIn(":to_time", sql)


if __name__ == "__main__":
    unittest.main()
