"""Tests for GPS retention policy."""

from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4


class GpsRetentionServiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_purge_skipped_when_retention_zero(self) -> None:
        from travel_platform.telemetry.gps_retention_service import purge_tenant_gps

        session = AsyncMock()
        deleted = await purge_tenant_gps(session, tenant_id=str(uuid4()), retention_days=0)
        self.assertEqual(deleted, 0)
        session.execute.assert_not_called()

    async def test_purge_executes_delete(self) -> None:
        from travel_platform.telemetry.gps_retention_service import purge_tenant_gps

        tid = str(uuid4())
        session = AsyncMock()
        result = MagicMock()
        result.rowcount = 42
        session.execute = AsyncMock(return_value=result)

        deleted = await purge_tenant_gps(session, tenant_id=tid, retention_days=30)
        self.assertEqual(deleted, 42)
        session.execute.assert_awaited_once()
        params = session.execute.await_args.args[1]
        self.assertEqual(params["tenant_id"], tid)
        cutoff = params["cutoff"]
        self.assertIsInstance(cutoff, datetime)
        self.assertLess(cutoff, datetime.now(timezone.utc))

    async def test_purge_without_days_is_noop_when_keep_forever_locked(self) -> None:
        """Tenant cannot enable auto retention — omitted days → keep forever (0)."""
        from travel_platform.telemetry.gps_retention_service import purge_tenant_gps
        from travel_platform.telemetry.settings_store import update_telemetry_settings

        tid = str(uuid4())
        update_telemetry_settings({"gps_retention_days": 14}, tenant_id=tid)

        session = AsyncMock()
        deleted = await purge_tenant_gps(session, tenant_id=tid)
        self.assertEqual(deleted, 0)
        session.execute.assert_not_called()

    async def test_list_tenants_with_coordinates(self) -> None:
        from travel_platform.telemetry.gps_retention_service import list_tenants_with_coordinates

        session = AsyncMock()
        result = MagicMock()
        result.fetchall.return_value = [(str(uuid4()),), (str(uuid4()),)]
        session.execute = AsyncMock(return_value=result)

        tenants = await list_tenants_with_coordinates(session)
        self.assertEqual(len(tenants), 2)


class GpsRetentionSettingsTests(unittest.TestCase):
    def test_gps_retention_days_in_defaults(self) -> None:
        from travel_platform.telemetry.settings_store import get_telemetry_settings

        settings = get_telemetry_settings()
        self.assertEqual(settings.gps_retention_days, 0)

    def test_gps_retention_days_locked_against_overrides(self) -> None:
        from travel_platform.telemetry.settings_store import (
            get_telemetry_settings,
            update_telemetry_settings,
        )

        tid = "97798681-2f60-4398-b1f6-9eb38dc341b0"
        update_telemetry_settings({"gps_retention_days": 30}, tenant_id=tid)
        settings = get_telemetry_settings(tid)
        self.assertEqual(settings.gps_retention_days, 0)


class GpsAutoPurgeDisabledTests(unittest.IsolatedAsyncioTestCase):
    async def test_auto_purge_all_is_noop(self) -> None:
        from travel_platform.telemetry.gps_retention_service import purge_expired_gps_all

        totals = await purge_expired_gps_all()
        self.assertEqual(totals, {})


if __name__ == "__main__":
    unittest.main()
