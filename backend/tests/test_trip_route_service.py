"""trip_route_service — PostGIS route playback queries."""

from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import UUID

from travel_platform.telemetry.trip_route_service import (
    _as_utc_aware,
    _as_utc_naive,
    _downsample_span,
    _in_time_window,
    _row_to_point,
    fetch_trip_route,
    fetch_vehicle_route,
)

DEMO_TENANT = "00000000-0000-0000-0000-000000000001"


class TripRoutePointTests(unittest.TestCase):
    def test_row_to_point_maps_coordinates(self):
        row = {
            "id": 7,
            "trip_id": 42,
            "driver_id": None,
            "vehicle_id": None,
            "recorded_at": datetime(2026, 6, 9, 12, 0, tzinfo=timezone.utc),
            "speed_kmh": 55.5,
            "heading_deg": 90.0,
            "lat": 38.246,
            "lng": 21.735,
        }
        point = _row_to_point(row)
        self.assertEqual(point["id"], 7)
        self.assertAlmostEqual(point["lat"], 38.246)
        self.assertAlmostEqual(point["lng"], 21.735)
        self.assertEqual(point["speed_kmh"], 55.5)

    def test_downsample_span_keeps_first_and_last(self):
        points = [{"i": i, "recorded_at": f"t{i}"} for i in range(100)]
        sampled = _downsample_span(points, 10)
        self.assertEqual(len(sampled), 10)
        self.assertEqual(sampled[0]["i"], 0)
        self.assertEqual(sampled[-1]["i"], 99)
        # Mid samples must spread across the day — not the last 10 only.
        mid_idxs = [p["i"] for p in sampled[1:-1]]
        self.assertLess(min(mid_idxs), 40)
        self.assertGreater(max(mid_idxs), 60)

    def test_downsample_span_time_even_with_dense_parking(self):
        """Parked jitter must not starve morning/afternoon driving samples."""
        base = datetime(2026, 11, 29, 6, 0, tzinfo=timezone.utc)
        points = []
        # Morning drive: 10 points over 1h
        for i in range(10):
            points.append(
                {
                    "i": i,
                    "recorded_at": (base + timedelta(minutes=i * 6)).isoformat(),
                    "lat": 39.7 + i * 0.01,
                    "lng": 21.6,
                },
            )
        # Parked: 200 points over 4h at same spot
        park = base + timedelta(hours=1)
        for i in range(200):
            points.append(
                {
                    "i": 10 + i,
                    "recorded_at": (park + timedelta(minutes=i)).isoformat(),
                    "lat": 39.8,
                    "lng": 21.6,
                },
            )
        # Afternoon drive: 10 points
        aft = park + timedelta(hours=4)
        for i in range(10):
            points.append(
                {
                    "i": 210 + i,
                    "recorded_at": (aft + timedelta(minutes=i * 6)).isoformat(),
                    "lat": 39.8 - i * 0.01,
                    "lng": 21.7,
                },
            )
        sampled = _downsample_span(points, 20)
        self.assertEqual(sampled[0]["i"], 0)
        self.assertEqual(sampled[-1]["i"], 219)
        morning = [p for p in sampled if p["i"] < 10]
        afternoon = [p for p in sampled if p["i"] >= 210]
        self.assertGreaterEqual(len(morning), 2)
        self.assertGreaterEqual(len(afternoon), 2)

    def test_as_utc_naive_strips_offset(self):
        aware = datetime(2026, 11, 28, 22, 0, tzinfo=timezone.utc)
        naive = _as_utc_naive(aware)
        self.assertIsNone(naive.tzinfo)
        self.assertEqual(naive.hour, 22)

    def test_as_utc_aware_keeps_timestamptz_bounds(self):
        aware = datetime(2026, 11, 27, 19, 0, tzinfo=timezone.utc)
        out = _as_utc_aware(aware)
        self.assertEqual(out.tzinfo, timezone.utc)
        self.assertEqual(out.hour, 19)
        naive = datetime(2026, 11, 28, 10, 0)
        stamped = _as_utc_aware(naive)
        self.assertEqual(stamped.tzinfo, timezone.utc)
        self.assertEqual(stamped.hour, 10)

    def test_in_time_window_accepts_yesterday_iso(self):
        yesterday = datetime.now(timezone.utc) - timedelta(days=1)
        start = yesterday.replace(hour=0, minute=0, second=0, microsecond=0)
        end = yesterday.replace(hour=23, minute=59, second=59, microsecond=999000)
        mid = yesterday.replace(hour=12, minute=0, second=0, microsecond=0)
        self.assertTrue(_in_time_window(mid.isoformat(), start, end))
        self.assertFalse(
            _in_time_window((start - timedelta(hours=1)).isoformat(), start, end),
        )


class FetchTripRouteTests(unittest.IsolatedAsyncioTestCase):
    async def test_fetch_returns_empty_on_db_error(self):
        session = AsyncMock()
        session.execute = AsyncMock(side_effect=RuntimeError("no table"))
        with (
            patch("travel_platform.telemetry.coordinate_buffer.peek_matching", return_value=[]),
            patch(
                "travel_platform.telemetry.live_fleet_trail_redis.load_trails_for_tenant",
                new_callable=AsyncMock,
                return_value={},
            ),
            patch("travel_platform.telemetry.processor.get_live_fleet") as mock_live,
        ):
            mock_live.return_value.list_active_for_admin_async = AsyncMock(return_value=[])
            result = await fetch_trip_route(
                session,
                tenant_id=__import__("uuid").UUID(DEMO_TENANT),
                trip_id=1,
            )
        self.assertEqual(result["point_count"], 0)
        self.assertEqual(result["points"], [])
        self.assertEqual(result["error"], "database_unavailable")

    async def test_fetch_maps_rows(self):
        row = {
            "id": 1,
            "trip_id": 5,
            "driver_id": None,
            "vehicle_id": None,
            "recorded_at": datetime(2026, 6, 9, 10, 0, tzinfo=timezone.utc),
            "speed_kmh": 40,
            "heading_deg": None,
            "lat": 38.1,
            "lng": 23.7,
        }

        mapping = MagicMock()
        mapping.all.return_value = [row]

        result_mock = MagicMock()
        result_mock.mappings.return_value = mapping
        result_mock.scalar.return_value = 1

        session = AsyncMock()
        # count → select
        session.execute = AsyncMock(side_effect=[result_mock, result_mock])

        with (
            patch("travel_platform.telemetry.coordinate_buffer.peek_matching", return_value=[]),
            patch(
                "travel_platform.telemetry.live_fleet_trail_redis.load_trails_for_tenant",
                new_callable=AsyncMock,
                return_value={},
            ),
            patch("travel_platform.telemetry.processor.get_live_fleet") as mock_live,
        ):
            mock_live.return_value.list_active_for_admin_async = AsyncMock(return_value=[])
            payload = await fetch_trip_route(
                session,
                tenant_id=__import__("uuid").UUID(DEMO_TENANT),
                trip_id=5,
                limit=100,
            )
        self.assertEqual(payload["point_count"], 1)
        self.assertEqual(payload["trip_id"], 5)
        self.assertAlmostEqual(payload["points"][0]["lat"], 38.1)
        self.assertFalse(payload.get("truncated"))


class FetchVehicleRouteTests(unittest.IsolatedAsyncioTestCase):
    async def test_fetch_vehicle_passes_naive_bounds_and_imei(self):
        yesterday = datetime(2026, 11, 28, 12, 0, tzinfo=timezone.utc)
        row = {
            "id": 9,
            "trip_id": None,
            "driver_id": None,
            "vehicle_id": "11111111-1111-1111-1111-111111111111",
            "recorded_at": yesterday,
            "speed_kmh": 40,
            "heading_deg": None,
            "lat": 38.2,
            "lng": 23.8,
            "raw_payload": {"imei": "861076085468260", "bus_plate": "EEX1234"},
        }
        mapping = MagicMock()
        mapping.all.return_value = [row]
        result_mock = MagicMock()
        result_mock.mappings.return_value = mapping
        result_mock.scalar.return_value = 1

        expand_mapping = MagicMock()
        expand_mapping.all.return_value = [{"vid": "11111111-1111-1111-1111-111111111111"}]
        expand_mock = MagicMock()
        expand_mock.mappings.return_value = expand_mapping

        session = AsyncMock()
        # expand → count → select
        session.execute = AsyncMock(side_effect=[expand_mock, result_mock, result_mock])

        live = MagicMock()
        live.find_vehicle_id.return_value = None
        live.vehicle_meta_async = AsyncMock(return_value={})

        with (
            patch("travel_platform.telemetry.processor.get_live_fleet", return_value=live),
            patch(
                "travel_platform.telemetry.trip_route_service._resolve_plate_imei",
                return_value="861076085468260",
            ),
            patch("travel_platform.telemetry.coordinate_buffer.peek_matching", return_value=[]),
            patch(
                "travel_platform.telemetry.live_fleet_trail_redis.load_trail",
                new_callable=AsyncMock,
                return_value=[],
            ),
        ):
            payload = await fetch_vehicle_route(
                session,
                tenant_id=UUID(DEMO_TENANT),
                vehicle_id="by-plate",
                vehicle_code="EEX-1234",
                from_time=datetime(2026, 11, 27, 22, 0, tzinfo=timezone.utc),
                to_time=datetime(2026, 11, 28, 21, 59, 59, tzinfo=timezone.utc),
                limit=500,
            )

        self.assertEqual(payload["point_count"], 1)
        self.assertAlmostEqual(payload["points"][0]["lat"], 38.2)
        # Bounds sent to SQL must be timezone-aware UTC (TIMESTAMPTZ column).
        count_params = session.execute.await_args_list[1].args[1]
        self.assertEqual(count_params["from_time"].tzinfo, timezone.utc)
        self.assertEqual(
            count_params["from_time"],
            datetime(2026, 11, 27, 22, 0, tzinfo=timezone.utc),
        )
        self.assertEqual(count_params["imei"], "861076085468260")


if __name__ == "__main__":
    unittest.main()
