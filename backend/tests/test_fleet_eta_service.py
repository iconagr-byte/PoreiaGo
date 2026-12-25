"""Fleet ETA service tests."""

from __future__ import annotations

import asyncio
import unittest
from uuid import UUID

TENANT = UUID("00000000-0000-0000-0000-000000000001")


class FleetEtaServiceTests(unittest.TestCase):
    def test_fetch_fleet_etas_empty_fleet(self):
        async def run() -> None:
            from travel_platform.telemetry.fleet_eta_service import fetch_fleet_etas

            result = await fetch_fleet_etas(TENANT)
            self.assertEqual(result["tenant_id"], str(TENANT))
            self.assertIn("items", result)
            self.assertIsInstance(result["items"], list)

        asyncio.run(run())

    def test_fetch_fleet_etas_skips_non_integer_trip_id(self):
        async def run() -> None:
            from types import SimpleNamespace
            from unittest.mock import AsyncMock, patch

            from travel_platform.telemetry.fleet_eta_service import fetch_fleet_etas

            rental_pin = SimpleNamespace(
                trip_id="rent-booking-uuid",
                vehicle_id="veh-1",
                vehicle_code="NKB-4821",
                speed_kmh=42,
            )
            live = SimpleNamespace(
                list_active_for_admin_async=AsyncMock(return_value=[rental_pin]),
                vehicle_meta_async=AsyncMock(return_value={}),
                _vehicles={},
            )
            with patch(
                "travel_platform.telemetry.fleet_eta_service.get_live_fleet",
                return_value=live,
            ):
                result = await fetch_fleet_etas(TENANT)
            self.assertEqual(result["items"], [])
            self.assertEqual(result["item_count"], 0)

        asyncio.run(run())

    def test_fetch_fleet_etas_list_failure_returns_empty(self):
        async def run() -> None:
            from unittest.mock import AsyncMock, patch

            from travel_platform.telemetry.fleet_eta_service import fetch_fleet_etas

            live = type("Live", (), {})()
            live.list_active_for_admin_async = AsyncMock(side_effect=RuntimeError("redis down"))
            with patch(
                "travel_platform.telemetry.fleet_eta_service.get_live_fleet",
                return_value=live,
            ):
                result = await fetch_fleet_etas(TENANT)
            self.assertEqual(result["items"], [])
            self.assertEqual(result["tenant_id"], str(TENANT))

        asyncio.run(run())


if __name__ == "__main__":
    unittest.main()
