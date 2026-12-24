"""Public trip catalog hides past departures."""

from __future__ import annotations

import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

from api.site_appearance_router import _trip_is_past, get_public_office_trips


class PublicTripScheduleTests(unittest.TestCase):
    def test_past_departure_is_detected_in_utc(self):
        now = datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc)
        self.assertTrue(_trip_is_past({"departureTime": "2026-12-05T05:30:00.000Z"}, now))
        self.assertFalse(_trip_is_past({"departureTime": "2026-12-26T08:00:00Z"}, now))
        self.assertFalse(_trip_is_past({"departureTime": ""}, now))


class PublicTripsFilterTests(unittest.IsolatedAsyncioTestCase):
    async def test_past_trip_is_omitted_from_public_catalog(self):
        req = MagicMock()
        req.headers = {}
        rows = [
            {
                "id": 91001,
                "title": "Ημερήσια στα Μετέωρα",
                "destination": "Μετέωρα",
                "departureTime": "2027-12-26T08:00:00Z",
                "price": 45.0,
                "availableSeats": 12,
                "totalSeats": 30,
                "vehicleType": "Luxury Coach",
                "currency": "EUR",
            },
            {
                "id": 1794939482941,
                "title": "Ημερήσια Εκδρομή Μπίτολα",
                "destination": "Μπίτολα",
                "departureTime": "2026-12-05T05:30:00.000Z",
                "price": 45.0,
                "availableSeats": 57,
                "totalSeats": 57,
                "vehicleType": "Luxury Coach",
                "currency": "EUR",
            },
        ]
        with (
            patch(
                "travel_platform.operations.achillio_seed_trips.refresh_achillio_seed_and_heal_bookings",
                new=AsyncMock(return_value={"refreshed": False}),
            ),
            patch(
                "travel_platform.operations.tenant_trip_catalog_store.list_tenant_trips",
                return_value=rows,
            ),
            patch(
                "app.core.database.AsyncSessionLocal",
            ) as session_cls,
            patch(
                "app.services.seat_occupancy.load_occupied_seats_for_trip",
                new=AsyncMock(return_value=set()),
            ),
        ):
            session = AsyncMock()
            session_cls.return_value.__aenter__.return_value = session
            session_cls.return_value.__aexit__.return_value = None
            out = await get_public_office_trips(
                req,
                host="www.achilliotravel.com",
                tenant_id="11111111-1111-1111-1111-111111111111",
            )
        self.assertEqual([row.id for row in out], [91001])
        self.assertEqual(out[0].availableSeats, 30)


if __name__ == "__main__":
    unittest.main()
