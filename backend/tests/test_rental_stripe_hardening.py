"""Step 3 rental Stripe wiring, webhook safety, multi-PI ledger, and refunds."""

from __future__ import annotations

import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

import travel_platform.rental.rental_store as store
from app.services.booking_payment_service import PaymentCaptureResult
from travel_platform.rental.rental_stripe import (
    create_rental_payment_intent,
    rental_amount_due_now,
    rental_checkout_config,
)


TENANT = "11111111-1111-1111-1111-111111111111"


def _intent(**kwargs):
    payload = {
        "id": "pi_default",
        "status": "succeeded",
        "currency": "eur",
        "amount": 3000,
        "amount_received": 3000,
        "metadata": {},
    }
    payload.update(kwargs)
    return payload


class RentalStripeHardeningTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "rental_store.json"
        self._patch = patch.object(store, "STORE_FILE", self.path)
        self._patch.start()
        self.tid = TENANT
        self._pg = patch("travel_platform.rental.rental_pg_sync.sync_booking_to_pg")
        self._pg_v = patch("travel_platform.rental.rental_pg_sync.sync_vehicle_to_pg")
        self._pg.start()
        self._pg_v.start()
        self._fiscal = patch(
            "travel_platform.rental.rental_fiscal.mark_rental_receipt",
            side_effect=lambda booking, **kw: booking,
        )
        self._fiscal.start()

    def tearDown(self) -> None:
        self._fiscal.stop()
        self._pg.stop()
        self._pg_v.stop()
        self._patch.stop()
        self.tmp.cleanup()

    def _vehicle(self, plate: str = "STP-01"):
        return store.upsert_vehicle(
            self.tid,
            {
                "plate_number": plate,
                "category": "CAR",
                "model": "Yaris",
                "seating_capacity": 5,
                "daily_rate_eur": 50,
                "current_status": "AVAILABLE",
            },
        )

    def _booking(self, *, plan: str = "full", method: str = "card", plate: str = "STP-01"):
        vehicle = self._vehicle(plate)
        start = datetime.now(timezone.utc) + timedelta(days=6)
        return store.create_booking(
            self.tid,
            {
                "vehicle_id": vehicle["id"],
                "client_name": "Νίκος",
                "client_email": "nikos@example.com",
                "start_time": start.isoformat(),
                "end_time": (start + timedelta(days=2)).isoformat(),
                "pickup_location": "Office",
                "channel": "DESK",
                "payment_plan": plan,
                "payment_method": method,
                "deposit_percent": 30,
            },
        )

    def test_unconfigured_stripe_hides_card_checkout(self) -> None:
        with patch.dict(os.environ, {"STRIPE_SECRET_KEY": "", "STRIPE_PUBLISHABLE_KEY": ""}, clear=False):
            cfg = rental_checkout_config()
        self.assertFalse(cfg["checkout_ready"])
        self.assertEqual(cfg["publishable_key"], "")

    def test_payment_intent_requires_stripe_and_uses_deposit_amount(self) -> None:
        booking = self._booking(plan="deposit", plate="STP-DEP")
        self.assertEqual(str(booking["payment_status"]).upper(), "PENDING")
        self.assertEqual(float(booking["amount_paid"]), 0.0)
        self.assertEqual(rental_amount_due_now(booking), round(float(booking["total_cost"]) * 0.3, 2))

        with patch.dict(os.environ, {"STRIPE_SECRET_KEY": "", "STRIPE_PUBLISHABLE_KEY": ""}, clear=False):
            with self.assertRaises(Exception) as ctx:
                create_rental_payment_intent(booking, tenant_id=self.tid)
        self.assertEqual(getattr(ctx.exception, "status_code", None), 503)

        fake_intent = SimpleNamespace(id="pi_dep_1", client_secret="sec_dep")
        with patch.dict(
            os.environ,
            {"STRIPE_SECRET_KEY": "sk_test_x", "STRIPE_PUBLISHABLE_KEY": "pk_test_x"},
            clear=False,
        ):
            with patch("stripe.PaymentIntent.create", return_value=fake_intent) as create:
                result = create_rental_payment_intent(booking, tenant_id=self.tid)
        self.assertFalse(result["demo"])
        self.assertEqual(result["payment_intent_id"], "pi_dep_1")
        kwargs = create.call_args.kwargs
        self.assertEqual(kwargs["currency"], "eur")
        self.assertEqual(kwargs["metadata"]["purpose"], "rental")
        self.assertEqual(kwargs["metadata"]["rental_booking_id"], booking["id"])
        self.assertNotIn("booking_id", kwargs["metadata"])
        expected_cents = int(round(rental_amount_due_now(booking) * 100))
        self.assertEqual(kwargs["amount"], expected_cents)
        saved = store.get_booking(self.tid, booking["id"])
        self.assertEqual(saved["payment_intent_id"], "pi_dep_1")
        self.assertIn("pi_dep_1", saved.get("payment_intent_ids") or [])

    def test_multi_pi_accumulates_idempotently_and_confirms(self) -> None:
        booking = self._booking(plan="deposit", plate="STP-MULTI")
        total = float(booking["total_cost"])
        deposit = round(total * 0.3, 2)
        balance = round(total - deposit, 2)
        store.record_rental_payment_intent(self.tid, booking["id"], "pi_deposit")
        store.record_rental_payment_intent(self.tid, booking["id"], "pi_balance")

        intents = {
            "pi_deposit": _intent(
                id="pi_deposit",
                amount=int(deposit * 100),
                amount_received=int(deposit * 100),
                metadata={
                    "rental_booking_id": booking["id"],
                    "tenant_id": self.tid,
                    "purpose": "rental",
                },
            ),
            "pi_balance": _intent(
                id="pi_balance",
                amount=int(balance * 100),
                amount_received=int(balance * 100),
                metadata={
                    "rental_booking_id": booking["id"],
                    "tenant_id": self.tid,
                    "purpose": "rental",
                },
            ),
        }

        with patch.dict(os.environ, {"STRIPE_SECRET_KEY": "sk_test_x"}, clear=False):
            with patch("stripe.PaymentIntent.retrieve", side_effect=lambda pi: intents[pi]):
                first = store.confirm_payment_from_intent(
                    self.tid, booking["id"], payment_intent_id="pi_deposit"
                )
                duplicate = store.confirm_payment_from_intent(
                    self.tid, booking["id"], payment_intent_id="pi_deposit"
                )
                second = store.confirm_payment_from_intent(
                    self.tid, booking["id"], payment_intent_id="pi_balance"
                )

        self.assertEqual(float(first["amount_paid"]), deposit)
        self.assertEqual(str(first["payment_status"]).lower(), "partial")
        self.assertEqual(str(first["rental_status"]).upper(), "CONFIRMED")
        self.assertEqual(float(duplicate["amount_paid"]), deposit)
        self.assertEqual(float(second["amount_paid"]), total)
        self.assertEqual(str(second["payment_status"]).lower(), "paid")
        self.assertEqual(len(second.get("captured_payment_intents") or []), 2)

    def test_webhook_pi_id_is_used_instead_of_overwritten_booking_pi(self) -> None:
        booking = self._booking(plan="full", plate="STP-M11")
        store.record_rental_payment_intent(self.tid, booking["id"], "pi_old")
        store.record_rental_payment_intent(self.tid, booking["id"], "pi_new")
        stale = store.get_booking(self.tid, booking["id"])
        self.assertEqual(stale["payment_intent_id"], "pi_new")

        retrieved: list[str] = []

        def _retrieve(pi_id):
            retrieved.append(pi_id)
            return _intent(
                id=pi_id,
                amount=int(float(booking["total_cost"]) * 100),
                amount_received=int(float(booking["total_cost"]) * 100),
                metadata={
                    "rental_booking_id": booking["id"],
                    "tenant_id": self.tid,
                    "purpose": "rental",
                },
            )

        with patch.dict(os.environ, {"STRIPE_SECRET_KEY": "sk_test_x"}, clear=False):
            with patch("stripe.PaymentIntent.retrieve", side_effect=_retrieve):
                updated = store.confirm_payment_from_intent(
                    self.tid, booking["id"], payment_intent_id="pi_old"
                )
        self.assertEqual(retrieved, ["pi_old"])
        self.assertEqual(updated["captured_payment_intents"][0]["id"], "pi_old")

    def test_cancel_refunds_all_captured_payment_intents(self) -> None:
        booking = self._booking(plan="deposit", plate="STP-REF")
        store.patch_booking_fields(
            self.tid,
            booking["id"],
            {
                "amount_paid": float(booking["total_cost"]),
                "payment_status": "paid",
                "payment_intent_id": "pi_balance",
                "captured_payment_intents": [
                    {"id": "pi_deposit", "amount": 30.0},
                    {"id": "pi_balance", "amount": 70.0},
                ],
            },
        )
        store.update_booking_status(self.tid, booking["id"], "CONFIRMED")

        refunded: list[str] = []

        def _refund(**kwargs):
            refunded.append(kwargs["payment_intent"])
            if kwargs["payment_intent"] == "pi_deposit":
                raise Exception("Charge has already been refunded")
            return SimpleNamespace(id=f"re_{kwargs['payment_intent']}")

        with patch.dict(os.environ, {"STRIPE_SECRET_KEY": "sk_test_x"}, clear=False):
            with patch("stripe.Refund.create", side_effect=_refund):
                cancelled = store.cancel_booking_for_customer(
                    self.tid,
                    booking["id"],
                    email="nikos@example.com",
                )
        self.assertEqual(cancelled["rental_status"], "CANCELLED")
        self.assertEqual(sorted(refunded), ["pi_balance", "pi_deposit"])
        row = store.get_booking(self.tid, booking["id"])
        self.assertEqual(str(row["payment_status"]).lower(), "refunded")
        self.assertEqual(float(row["amount_paid"]), 0.0)

    def test_damage_deposit_hold_rejects_unverified_intent(self) -> None:
        booking = self._booking(plan="full", plate="STP-HOLD")
        store.patch_booking_fields(
            self.tid,
            booking["id"],
            {
                "damage_deposit_eur": 400.0,
                "damage_deposit_intent_id": "pi_hold",
                "damage_deposit_status": "pending_hold",
            },
        )
        bad = _intent(
            id="pi_hold",
            status="requires_payment_method",
            amount=40000,
            amount_received=0,
            metadata={
                "rental_booking_id": booking["id"],
                "purpose": "damage_deposit",
            },
        )
        with patch.dict(os.environ, {"STRIPE_SECRET_KEY": "sk_test_x"}, clear=False):
            with patch("stripe.PaymentIntent.retrieve", return_value=bad):
                with self.assertRaises(ValueError):
                    store.hold_damage_deposit_from_intent(self.tid, booking["id"], "pi_hold")
        row = store.get_booking(self.tid, booking["id"])
        self.assertEqual(row["damage_deposit_status"], "pending_hold")

        forged = _intent(
            id="pi_hold",
            status="requires_capture",
            amount=100,
            amount_received=0,
            metadata={
                "rental_booking_id": booking["id"],
                "purpose": "damage_deposit",
            },
        )
        with patch.dict(os.environ, {"STRIPE_SECRET_KEY": "sk_test_x"}, clear=False):
            with patch("stripe.PaymentIntent.retrieve", return_value=forged):
                with self.assertRaises(ValueError):
                    store.hold_damage_deposit_from_intent(self.tid, booking["id"], "pi_hold")

        good = _intent(
            id="pi_hold",
            status="requires_capture",
            amount=40000,
            amount_received=0,
            metadata={
                "rental_booking_id": booking["id"],
                "purpose": "damage_deposit",
            },
        )
        with patch.dict(os.environ, {"STRIPE_SECRET_KEY": "sk_test_x"}, clear=False):
            with patch("stripe.PaymentIntent.retrieve", return_value=good):
                held = store.hold_damage_deposit_from_intent(self.tid, booking["id"], "pi_hold")
        self.assertEqual(held["damage_deposit_status"], "held")


class RentalWebhookSafetyTests(unittest.TestCase):
    def setUp(self) -> None:
        from app.api.payments_webhook import router

        app = FastAPI()
        app.include_router(router, prefix="/api/v1")
        self.client = TestClient(app)

    def _post(self, event: dict):
        with patch("app.api.payments_webhook._verify_stripe_event", return_value=event):
            return self.client.post(
                "/api/v1/payments/webhook",
                content=b"{}",
                headers={"stripe-signature": "sig_test"},
            )

    def test_rental_error_does_not_fall_through_to_ticket_capture(self) -> None:
        event = {
            "type": "payment_intent.succeeded",
            "data": {
                "object": {
                    "id": "pi_rent_fail",
                    "metadata": {
                        "rental_booking_id": "rent-missing",
                        "booking_id": str(uuid4()),
                        "tenant_id": TENANT,
                        "purpose": "rental",
                    },
                }
            },
        }
        ticket = AsyncMock(
            return_value=PaymentCaptureResult(status="captured", booking_id=uuid4())
        )
        with patch(
            "travel_platform.rental.rental_store.confirm_payment_from_intent",
            side_effect=RuntimeError("store down"),
        ):
            with patch(
                "app.api.payments_webhook.BookingPaymentService.handle_payment_intent_succeeded",
                new=ticket,
            ):
                res = self._post(event)
        self.assertEqual(res.status_code, 500)
        ticket.assert_not_called()

    def test_damage_deposit_webhook_verifies_before_hold(self) -> None:
        event = {
            "type": "payment_intent.amount_capturable_updated",
            "data": {
                "object": {
                    "id": "pi_forged",
                    "metadata": {
                        "rental_booking_id": "rent-1",
                        "tenant_id": TENANT,
                        "purpose": "damage_deposit",
                    },
                }
            },
        }
        with patch(
            "travel_platform.rental.rental_store.hold_damage_deposit_from_intent",
            side_effect=ValueError("Damage deposit amount mismatch"),
        ) as hold:
            with patch(
                "travel_platform.rental.rental_store.set_damage_deposit_status"
            ) as mark:
                res = self._post(event)
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertFalse(body["handled"])
        self.assertEqual(body["status"], "rental_verification_failed")
        hold.assert_called_once()
        mark.assert_not_called()

    def test_missing_metadata_is_not_handled_true(self) -> None:
        event = {
            "type": "payment_intent.succeeded",
            "data": {"object": {"id": "pi_orphan", "amount_received": 2500, "metadata": {}}},
        }
        with patch(
            "app.api.payments_webhook.BookingPaymentService.handle_payment_intent_succeeded",
            new=AsyncMock(return_value=PaymentCaptureResult(status="ignored_missing_metadata")),
        ):
            with patch("app.api.payments_webhook.AsyncSessionLocal") as session_cls:
                session = AsyncMock()
                session_cls.return_value.__aenter__.return_value = session
                session_cls.return_value.__aexit__.return_value = False
                res = self._post(event)
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertFalse(body["handled"])
        self.assertEqual(body["status"], "missing_metadata")


if __name__ == "__main__":
    unittest.main()
