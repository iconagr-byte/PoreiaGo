"""teltonika last-known → trip_coordinates backfill."""

from __future__ import annotations

import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

from travel_platform.telemetry.teltonika_history_backfill import backfill_teltonika_last_known


class TeltonikaHistoryBackfillTests(unittest.IsolatedAsyncioTestCase):
    async def test_inserts_when_missing(self):
        session = AsyncMock()
        session.execute = AsyncMock(
            side_effect=[MagicMock(scalar=MagicMock(return_value=None)), MagicMock()]
        )
        session.commit = AsyncMock()
        session.rollback = AsyncMock()
        device = {
            "enabled": True,
            "tenant_id": "97798681-2f60-4398-b1f6-9eb38dc341b0",
            "vehicle_code": "EEX5670",
            "imei": "861076085468260",
            "last_seen_at": datetime(2026, 11, 29, 20, 18, 18, tzinfo=timezone.utc),
            "last_speed_kmh": 0,
            "last_hw_lat": 40.7838833,
            "last_hw_lng": 22.4108113,
        }
        with patch(
            "travel_platform.telemetry.teltonika.device_store.list_devices",
            return_value=[device],
        ), patch(
            "travel_platform.telemetry.teltonika.device_store.live_map_fix",
            return_value=(40.7838833, 22.4108113),
        ):
            n = await backfill_teltonika_last_known(session)
        self.assertEqual(n, 1)
        session.commit.assert_awaited()

    async def test_skips_when_row_exists(self):
        session = AsyncMock()
        session.execute = AsyncMock(
            return_value=MagicMock(scalar=MagicMock(return_value=1)),
        )
        session.commit = AsyncMock()
        device = {
            "enabled": True,
            "tenant_id": "97798681-2f60-4398-b1f6-9eb38dc341b0",
            "vehicle_code": "EEX5670",
            "imei": "861076085468260",
            "last_seen_at": datetime(2026, 11, 29, 20, 18, 18, tzinfo=timezone.utc),
            "last_hw_lat": 40.78,
            "last_hw_lng": 22.41,
        }
        with patch(
            "travel_platform.telemetry.teltonika.device_store.list_devices",
            return_value=[device],
        ), patch(
            "travel_platform.telemetry.teltonika.device_store.live_map_fix",
            return_value=(40.78, 22.41),
        ):
            n = await backfill_teltonika_last_known(session)
        self.assertEqual(n, 0)
        session.commit.assert_not_awaited()

    async def test_uses_hw_coords_when_live_map_fix_none(self):
        session = AsyncMock()
        session.execute = AsyncMock(
            side_effect=[MagicMock(scalar=MagicMock(return_value=None)), MagicMock()]
        )
        session.commit = AsyncMock()
        device = {
            "enabled": True,
            "tenant_id": "97798681-2f60-4398-b1f6-9eb38dc341b0",
            "vehicle_code": "EEX5670",
            "imei": "861076085468260",
            "last_seen_at": "2026-11-29T20:18:18.055108+00:00",
            "last_hw_lat": 40.7838833,
            "last_hw_lng": 22.4108113,
        }
        with patch(
            "travel_platform.telemetry.teltonika.device_store.list_devices",
            return_value=[device],
        ), patch(
            "travel_platform.telemetry.teltonika.device_store.live_map_fix",
            return_value=None,
        ):
            n = await backfill_teltonika_last_known(session)
        self.assertEqual(n, 1)


if __name__ == "__main__":
    unittest.main()
