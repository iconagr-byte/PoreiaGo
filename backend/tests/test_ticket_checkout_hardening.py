"""Step 2 ticket checkout hardening — fare quote, pending capture, Stripe PI, rate limits."""

from __future__ import annotations

import os
import unittest
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from api.admin_booking_mapper import booking_to_admin_dict
from app.core.public_rate_limit import (
    GUEST_BOOKING_MAX_CALLS,
    enforce_guest_booking_rate_limit,
    reset_public_rate_limits_for_tests,
)
from app.models.booking import Booking, BookingStatus, PaymentStatus
from app.services.booking_payment_service import BookingPaymentService
from app.services.ticket_fare_service import quote_ticket_fare, resolve_seat_price
from app.services.ticket_stripe import create_ticket_payment_intent, ticket_checkout_config
from travel_platform.operations.tenant_trip_catalog_store import replace_tenant_catalog
from travel_platform.payments.bank_deposit_confirm import validate_confirm_request
from travel_platform.payments.payment_security import is_pending_bank_transfer_booking
from travel_platform.settings.payment_settings_store import write_payment_settings
from travel_platform.settings.seat_pricing_store import write_seat_pricing


TENANT = str(uuid4())
TRIP_ID = 91001


def _seed_catalog(price: float = 40.0) -> None:
    replace_tenant_catalog(
        TENANT,
        [
            {
                "id": TRIP_ID,
                "title": "Καλαμάτα",
                "price": price,
                "vehicleType": "Luxury Coach",
                "status": "published",
                "availableSeats": 40,
                "totalSeats": 50,
            }
        ],
    )
    write_seat_pricing(
        {
            "layouts": {
                "luxury-coach": {
                    "standard_mode": "trip_price",
                    "vip_mode": "markup",
                    "vip_markup_pct": 25,
                }
            }
        },
        TENANT,
    )
    write_payment_settings(
        {
            "deposit": {"enabled": True, "percent": 30},
            "methods": {
                "card": {"enabled": True, "label": "Κάρτα"},
                "bank_transfer": {"enabled": True, "label": "Τράπεζα"},
            },
            "bank_accounts": [
                {
                    "id": "b1",
                    "bank_name": "Eurobank",
                    "beneficiary": "Office",
                    "iban": "GR1601101250000000012300695",
                    "enabled": True,
                    "is_default": True,
                }
            ],
        },
        TENANT,
    )


class TicketFareQuoteTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self._prev_data = os.environ.get("POREIAGO_DATA_DIR")
        self._tmpdir = self.enterContext(__import__("tempfile").TemporaryDirectory())
        os.environ["POREIAGO_DATA_DIR"] = self._tmpdir
        _seed_catalog(40)

    def tearDown(self):
        if self._prev_data is None:
            os.environ.pop("POREIAGO_DATA_DIR", None)
        else:
            os.environ["POREIAGO_DATA_DIR"] = self._prev_data

    async def test_quotes_standard_and_vip_seats_plus_extras(self):
        quote = await quote_ticket_fare(
            tenant_id=TENANT,
            external_trip_id=TRIP_ID,
            seats=["5A", "1A"],
            extras=[{"formKey": "extra_luggage"}],
            payment_plan="full",
            extras_catalog=[
                {
                    "id": "extra_luggage",
                    "formKey": "extra_luggage",
                    "title": "Επιπλέον αποσκευή",
                    "eur": 5,
                    "priceMode": "per_booking",
                    "visible": True,
                }
            ],
        )
        # 5A standard 40 + 1A VIP 50 + luggage 5
        self.assertEqual(quote.seat_subtotal, Decimal("90.00"))
        self.assertEqual(quote.extras_total, Decimal("5.00"))
        self.assertEqual(quote.total, Decimal("95.00"))
        self.assertEqual(quote.amount_due, Decimal("95.00"))

    async def test_deposit_plan_uses_server_percent(self):
        quote = await quote_ticket_fare(
            tenant_id=TENANT,
            external_trip_id=TRIP_ID,
            seats=["5A"],
            payment_plan="deposit",
            extras_catalog=[],
        )
        self.assertEqual(quote.total, Decimal("40.00"))
        self.assertEqual(quote.amount_due, Decimal("12.00"))
        self.assertEqual(quote.balance_due, Decimal("28.00"))
        self.assertEqual(quote.deposit_percent, 30)

    async def test_unknown_extra_rejected(self):
        with self.assertRaises(HTTPException) as ctx:
            await quote_ticket_fare(
                tenant_id=TENANT,
                external_trip_id=TRIP_ID,
                seats=["5A"],
                extras=[{"formKey": "not_a_real_extra"}],
                extras_catalog=[],
            )
        self.assertEqual(ctx.exception.status_code, 400)

    def test_vip_markup_matches_storefront_rule(self):
        price, tier = resolve_seat_price(
            "1B",
            layout_config={"vip_mode": "markup", "vip_markup_pct": 25, "seat_overrides": {}},
            trip_base_price=Decimal("40.00"),
            vip_rows={1, 2},
        )
        self.assertEqual(tier, "vip")
        self.assertEqual(price, Decimal("50.00"))


class GuestBookingPendingSettlementTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        reset_public_rate_limits_for_tests()
        self._prev_data = os.environ.get("POREIAGO_DATA_DIR")
        self._tmpdir = self.enterContext(__import__("tempfile").TemporaryDirectory())
        os.environ["POREIAGO_DATA_DIR"] = self._tmpdir
        _seed_catalog(40)

    def tearDown(self):
        reset_public_rate_limits_for_tests()
        if self._prev_data is None:
            os.environ.pop("POREIAGO_DATA_DIR", None)
        else:
            os.environ["POREIAGO_DATA_DIR"] = self._prev_data

    async def _create(self, payload: dict):
        from app.api.bookings import create_guest_booking
        from app.api.schemas import GuestBookingCreate

        captured: dict = {}

        class _FakeSession:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            async def execute(self, *args, **kwargs):
                result = MagicMock()
                result.scalar_one_or_none.return_value = None
                return result

            def add(self, row):
                captured["row"] = row

            async def flush(self):
                row = captured["row"]
                if getattr(row, "id", None) is None:
                    row.id = uuid4()

            async def commit(self):
                return None

            async def rollback(self):
                return None

            async def scalar(self, *args, **kwargs):
                return captured.get("row")

        body = GuestBookingCreate(**payload)
        request = MagicMock()
        request.headers = {"host": "office.example", "User-Agent": "test"}
        request.state = SimpleNamespace(tenant_id=TENANT)
        request.client = SimpleNamespace(host="203.0.113.10")

        with patch("app.api.bookings._resolve_guest_tenant", new=AsyncMock(return_value=uuid4())), patch(
            "app.api.bookings.AsyncSessionLocal", return_value=_FakeSession()
        ), patch("app.api.bookings.apply_tenant_rls", new=AsyncMock()), patch(
            "app.services.ensure_bookings_schema.ensure_bookings_schema", new=AsyncMock()
        ), patch(
            "app.api.bookings.load_occupied_seats_for_trip", new=AsyncMock(return_value=set())
        ), patch(
            "app.api.bookings._schedule_guest_booking_side_effects"
        ) as scheduled, patch(
            "app.services.ticket_fare_service.load_trip_extras_catalog",
            new=AsyncMock(return_value=[]),
        ):
            # Tenant used by fare quote must match seeded catalog.
            with patch("app.api.bookings._resolve_guest_tenant", new=AsyncMock(return_value=TENANT)):
                response = await create_guest_booking(body, request)
        return response, captured.get("row"), scheduled

    async def test_tampered_client_amounts_never_mark_paid(self):
        response, row, scheduled = await self._create(
            {
                "tenant_id": TENANT,
                "passenger_name": "Μαρία",
                "passenger_email": "maria@example.com",
                "amount_eur": "1.00",
                "total_eur": "1.00",
                "external_trip_id": TRIP_ID,
                "seats": ["5A"],
                "seat_label": "5A",
                "payment_method": "card",
                "payment_plan": "full",
            }
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(row.amount_paid, Decimal("0"))
        self.assertEqual(row.payment_status, PaymentStatus.PENDING)
        self.assertEqual(row.status, BookingStatus.PENDING)
        self.assertEqual(row.total_price, Decimal("40.00"))
        kwargs = scheduled.call_args.kwargs
        self.assertEqual(kwargs["paid_now"], 0.0)

    async def test_bank_transfer_and_cash_stay_pending(self):
        for method in ("bank_transfer", "cash_office", "cash_on_bus"):
            reset_public_rate_limits_for_tests()
            response, row, scheduled = await self._create(
                {
                    "tenant_id": TENANT,
                    "passenger_name": "Νίκος",
                    "passenger_email": "nikos@example.com",
                    "amount_eur": "40.00",
                    "total_eur": "40.00",
                    "external_trip_id": TRIP_ID,
                    "seats": ["6A"],
                    "seat_label": "6A",
                    "payment_method": method,
                    "payment_plan": "full",
                }
            )
            self.assertEqual(response.status_code, 201, method)
            self.assertEqual(row.amount_paid, Decimal("0"), method)
            self.assertEqual(row.payment_status, PaymentStatus.PENDING, method)
            self.assertEqual(row.status, BookingStatus.PENDING, method)
            self.assertEqual(scheduled.call_args.kwargs["paid_now"], 0.0, method)

    async def test_rate_limit_guest_booking(self):
        request = MagicMock()
        request.headers = {}
        request.client = SimpleNamespace(host="198.51.100.20")
        for _ in range(GUEST_BOOKING_MAX_CALLS):
            enforce_guest_booking_rate_limit(request)
        with self.assertRaises(HTTPException) as ctx:
            enforce_guest_booking_rate_limit(request)
        self.assertEqual(ctx.exception.status_code, 429)

        from app.api.bookings import router as bookings_router

        app = FastAPI()
        app.include_router(bookings_router, prefix="/api/v1")
        client = TestClient(app)
        reset_public_rate_limits_for_tests()
        payload = {
            "tenant_id": TENANT,
            "passenger_name": "Rate Limit",
            "passenger_email": "rate@example.com",
            "amount_eur": "40.00",
            "total_eur": "40.00",
            "external_trip_id": TRIP_ID,
            "seats": ["7A"],
            "payment_method": "bank_transfer",
        }
        with patch("app.api.bookings._resolve_guest_tenant", new=AsyncMock(return_value=TENANT)), patch(
            "app.api.bookings.quote_ticket_fare",
            new=AsyncMock(
                return_value=SimpleNamespace(
                    total=Decimal("40.00"),
                    amount_due=Decimal("40.00"),
                    payment_plan="full",
                    deposit_percent=30,
                    seat_subtotal=Decimal("40.00"),
                    extra_lines=[],
                    extras_total=Decimal("0.00"),
                    trip_title="Καλαμάτα",
                )
            ),
        ), patch("app.api.bookings.AsyncSessionLocal") as session_factory:
            session = MagicMock()
            session.__aenter__ = AsyncMock(return_value=session)
            session.__aexit__ = AsyncMock(return_value=False)
            session.add = MagicMock()
            session.flush = AsyncMock()
            session.commit = AsyncMock()
            session.rollback = AsyncMock()
            session.scalar = AsyncMock(return_value=None)
            session.execute = AsyncMock(return_value=MagicMock(scalar_one_or_none=MagicMock(return_value=None)))
            session_factory.return_value = session
            last = None
            for _ in range(GUEST_BOOKING_MAX_CALLS + 1):
                last = client.post("/api/v1/bookings/guest", json=payload)
            self.assertIsNotNone(last)
            self.assertEqual(last.status_code, 429)


class TicketStripeIntentTests(unittest.TestCase):
    def test_unconfigured_stripe_is_not_ready(self):
        with patch.dict(os.environ, {"STRIPE_SECRET_KEY": "", "STRIPE_PUBLISHABLE_KEY": ""}, clear=False):
            cfg = ticket_checkout_config()
            self.assertFalse(cfg["checkout_ready"])
            with self.assertRaises(HTTPException) as ctx:
                create_ticket_payment_intent(
                    booking_id=str(uuid4()),
                    tenant_id=TENANT,
                    amount_eur=Decimal("40.00"),
                    reference_code="BK-TEST",
                    payment_plan="full",
                )
            self.assertEqual(ctx.exception.status_code, 503)

    def test_creates_intent_with_server_amount_and_metadata(self):
        fake_intent = SimpleNamespace(id="pi_ticket_1", client_secret="sec_ticket_1")
        with patch.dict(
            os.environ,
            {"STRIPE_SECRET_KEY": "sk_test_x", "STRIPE_PUBLISHABLE_KEY": "pk_test_x"},
            clear=False,
        ), patch("stripe.PaymentIntent.create", return_value=fake_intent) as created:
            result = create_ticket_payment_intent(
                booking_id="11111111-1111-1111-1111-111111111111",
                tenant_id=TENANT,
                amount_eur=Decimal("12.00"),
                reference_code="BK-DEP",
                payment_plan="deposit",
            )
        self.assertEqual(result["client_secret"], "sec_ticket_1")
        self.assertEqual(result["amount_cents"], 1200)
        kwargs = created.call_args.kwargs
        self.assertEqual(kwargs["amount"], 1200)
        self.assertEqual(kwargs["currency"], "eur")
        self.assertEqual(kwargs["metadata"]["booking_id"], "11111111-1111-1111-1111-111111111111")
        self.assertEqual(kwargs["metadata"]["tenant_id"], TENANT)
        self.assertEqual(kwargs["metadata"]["purpose"], "ticket")
        self.assertTrue(str(kwargs["idempotency_key"]).startswith("ticket-pi:"))


class TicketWebhookSettlementTests(unittest.IsolatedAsyncioTestCase):
    async def test_webhook_capture_marks_pending_booking_paid(self):
        booking = Booking(
            id=uuid4(),
            tenant_id=uuid4(),
            passenger_name="Test",
            reference_code="BK-PAY",
            total_price=Decimal("40"),
            amount_paid=Decimal("0"),
            amount_eur=Decimal("40"),
            status=BookingStatus.PENDING,
            payment_status=PaymentStatus.PENDING,
            metadata_json={},
        )
        session = AsyncMock()
        session.add = MagicMock()
        session.flush = AsyncMock()

        async def _execute(stmt):
            result = MagicMock()
            stmt_text = str(stmt)
            if "fiscal_invoices" in stmt_text:
                result.scalar_one_or_none.return_value = None
                result.scalar_one.return_value = 0
            else:
                result.scalar_one_or_none.return_value = booking
            return result

        session.execute = AsyncMock(side_effect=_execute)
        with patch("app.services.booking_payment_service.apply_tenant_rls", new_callable=AsyncMock):
            result = await BookingPaymentService(session).handle_payment_intent_succeeded(
                {
                    "id": "pi_settle_1",
                    "amount_received": 4000,
                    "metadata": {
                        "booking_id": str(booking.id),
                        "tenant_id": str(booking.tenant_id),
                        "purpose": "ticket",
                    },
                }
            )
        self.assertEqual(result.status, "captured")
        self.assertEqual(booking.amount_paid, Decimal("40.00"))
        self.assertEqual(booking.payment_status, PaymentStatus.PAID)
        self.assertEqual(booking.status, BookingStatus.PAID)


class BankConfirmAfterPendingCreateTests(unittest.TestCase):
    def test_pending_bank_booking_can_be_confirmed(self):
        booking = Booking(
            id=uuid4(),
            tenant_id=uuid4(),
            passenger_name="Τράπεζα",
            passenger_email="bank@example.com",
            reference_code="BK-BANK1",
            total_price=Decimal("40"),
            amount_paid=Decimal("0"),
            amount_eur=Decimal("40"),
            status=BookingStatus.PENDING,
            payment_status=PaymentStatus.PENDING,
            metadata_json={
                "payment_method": "bank_transfer",
                "payment_status": "PENDING (Bank Transfer)",
                "total_eur": 40,
                "amount_paid": 0,
                "balance_due": 40,
            },
        )
        booking.created_at = None
        admin = booking_to_admin_dict(booking)
        self.assertEqual(admin["status"], "Εκκρεμής")
        self.assertTrue(is_pending_bank_transfer_booking(admin))
        validate_confirm_request(
            admin,
            {"confirmed_amount": admin["balanceDue"], "reference_code": admin["pnr"]},
        )


if __name__ == "__main__":
    unittest.main()
