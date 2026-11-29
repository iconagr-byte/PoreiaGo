"""Fleet KPIs — alert counting + payload build."""

from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from travel_platform.telemetry.alerts import TelemetryAlertBus
from travel_platform.telemetry.fleet_kpis_service import (
    _build_payload_from_points,
    count_alerts_since,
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


if __name__ == "__main__":
    unittest.main()
