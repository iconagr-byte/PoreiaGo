"""Step 5 — refunds, disputes, accounting integrity, partner webhook security."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.models.booking import Booking, BookingStatus, PaymentStatus
from app.models.fiscal_invoice import FiscalInvoiceKind, FiscalInvoiceStatus
from app.services.booking_payment_service import BookingPaymentService, PaymentCaptureResult
from app.services.booking_refund_service import BookingRefundService
from app.services.ensure_bookings_schema import _HEAL_STATEMENTS
from travel_platform.growth.webhook_signing import resolve_partner_webhook_secret
from travel_platform.growth.webhook_url_safety import (
    UnsafeWebhookUrlError,
    validate_partner_webhook_url,
)
from travel_platform.payments.bank_deposit_confirm import build_confirm_patch
from travel_platform.settings.payment_audit_store import append_payment_audit, list_payment_audit

ROOT = Path(__file__).resolve().parents[2]


def _booking(**kwargs) -> Booking:
    defaults = dict(
        id=uuid4(),
        tenant_id=uuid4(),
        passenger_name="Test",
        reference_code="BK-S5",
        total_price=Decimal("80.00"),
        amount_paid=Decimal("80.00"),
        amount_eur=Decimal("80.00"),
        status=BookingStatus.PAID,
        payment_status=PaymentStatus.PAID,
        metadata_json={"last_stripe_payment_intent": "pi_paid_1"},
        currency="EUR",
    )
    defaults.update(kwargs)
    return Booking(**defaults)


def _session_for_booking(booking: Booking, invoices=None):
    session = AsyncMock()
    session.add = MagicMock()
    session.flush = AsyncMock()
    session.commit = AsyncMock()
    session.rollback = AsyncMock()
    invoices = invoices or []

    async def _execute(stmt):
        result = MagicMock()
        text = str(stmt).lower()
        if "count" in text:
            result.scalar_one.return_value = 0
            result.scalar_one_or_none.return_value = 0
            return result
        if "fiscal_invoice" in text:
            result.scalar_one_or_none.return_value = None
            result.scalars.return_value.all.return_value = invoices
            return result
        result.scalar_one_or_none.return_value = booking
        result.scalars.return_value.all.return_value = [booking]
        return result

    session.execute = AsyncMock(side_effect=_execute)
    return session


class TicketCancelRefundTests(unittest.IsolatedAsyncioTestCase):
    async def test_cancel_refunds_captured_pi_and_marks_refunded(self):
        booking = _booking()
        invoice = SimpleNamespace(
            stripe_payment_intent_id="pi_paid_1",
            invoice_kind=FiscalInvoiceKind.FULL_PAYMENT,
            amount=Decimal("80.00"),
        )
        session = _session_for_booking(booking, invoices=[invoice])

        with (
            patch.dict(os.environ, {"STRIPE_SECRET_KEY": "sk_test_x"}, clear=False),
            patch(
                "app.services.booking_refund_service.create_idempotent_refund",
                return_value=SimpleNamespace(
                    ok=True, refund_id="re_1", error=None, skipped=None, already_refunded=False
                ),
            ) as refund,
        ):
            outcome = await BookingRefundService(session).refund_cancelled_booking(booking)

        self.assertEqual(outcome.status, "refunded")
        self.assertEqual(booking.status, BookingStatus.REFUNDED)
        self.assertEqual(booking.amount_paid, Decimal("0.00"))
        refund.assert_called_once()
        self.assertEqual(refund.call_args.kwargs["payment_intent_id"], "pi_paid_1")
        self.assertTrue(
            str(refund.call_args.kwargs["idempotency_key"]).startswith("ticket-cancel-refund:")
        )

    async def test_cancel_without_stripe_keeps_refund_pending(self):
        booking = _booking()
        session = _session_for_booking(booking, invoices=[])
        with patch.dict(os.environ, {"STRIPE_SECRET_KEY": ""}, clear=False):
            outcome = await BookingRefundService(session).refund_cancelled_booking(booking)
        self.assertEqual(outcome.status, "stripe_unconfigured")
        self.assertEqual(booking.status, BookingStatus.PAID)
        self.assertTrue((booking.metadata_json or {}).get("refund_pending"))

    def test_admin_cancel_calls_refund_service(self):
        src = (ROOT / "backend" / "api" / "admin_bookings_router.py").read_text(encoding="utf-8")
        self.assertIn("refund_cancelled_booking", src)
        self.assertIn("fiscalCreditNoteError", src)
        self.assertIn("ALERT fiscal credit note creation failed", src)


class LateWebhookRefundTests(unittest.TestCase):
    def setUp(self) -> None:
        from app.api.payments_webhook import router

        app = FastAPI()
        app.include_router(router, prefix="/api/v1")
        self.client = TestClient(app)

    def test_late_succeeded_webhook_auto_refunds_cancelled_booking(self):
        booking_id = uuid4()
        session = AsyncMock()
        session.__aenter__.return_value = session
        session.__aexit__.return_value = False
        event = {
            "type": "payment_intent.succeeded",
            "data": {
                "object": {
                    "id": "pi_late_3ds",
                    "amount_received": 4500,
                    "metadata": {"booking_id": str(booking_id), "tenant_id": str(uuid4())},
                }
            },
        }
        refund_outcome = SimpleNamespace(status="refunded", refund_ids=["re_late"], errors=[])
        with (
            patch("app.api.payments_webhook._verify_stripe_event", return_value=event),
            patch("app.api.payments_webhook.AsyncSessionLocal", return_value=session),
            patch(
                "app.api.payments_webhook.BookingPaymentService.handle_payment_intent_succeeded",
                new_callable=AsyncMock,
                return_value=PaymentCaptureResult(
                    status="booking_cancelled",
                    booking_id=booking_id,
                    stripe_payment_intent_id="pi_late_3ds",
                ),
            ),
            patch(
                "app.api.payments_webhook.BookingRefundService.refund_late_capture",
                new_callable=AsyncMock,
                return_value=refund_outcome,
            ) as refund,
        ):
            response = self.client.post(
                "/api/v1/payments/webhook",
                content=b"{}",
                headers={"stripe-signature": "sig_test"},
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "booking_cancelled")
        self.assertEqual(response.json()["refund_status"], "refunded")
        refund.assert_awaited()


class ChargeRefundDisputeWebhookTests(unittest.TestCase):
    def setUp(self) -> None:
        from app.api.payments_webhook import router

        app = FastAPI()
        app.include_router(router, prefix="/api/v1")
        self.client = TestClient(app)

    def _post(self, event: dict):
        session = AsyncMock()
        session.__aenter__.return_value = session
        session.__aexit__.return_value = False
        with (
            patch("app.api.payments_webhook._verify_stripe_event", return_value=event),
            patch("app.api.payments_webhook.AsyncSessionLocal", return_value=session),
            patch("app.api.payments_webhook.dispatch_fiscal_receipt"),
        ):
            return self.client.post(
                "/api/v1/payments/webhook",
                content=b"{}",
                headers={"stripe-signature": "sig_test"},
            )

    def test_charge_refunded_is_handled(self):
        event = {
            "type": "charge.refunded",
            "data": {"object": {"id": "ch_1", "payment_intent": "pi_paid_1", "amount_refunded": 8000}},
        }
        with patch(
            "app.api.payments_webhook.BookingRefundService.handle_charge_refunded",
            new_callable=AsyncMock,
            return_value={"handled": True, "status": "reconciled", "credit_invoice_ids": []},
        ) as handler:
            response = self._post(event)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["handled"])
        handler.assert_awaited()

    def test_charge_dispute_created_updated_closed_are_handled(self):
        for event_type in (
            "charge.dispute.created",
            "charge.dispute.updated",
            "charge.dispute.closed",
        ):
            event = {
                "type": event_type,
                "data": {"object": {"id": "dp_1", "payment_intent": "pi_paid_1", "status": "needs_response"}},
            }
            with patch(
                "app.api.payments_webhook.BookingRefundService.handle_charge_dispute",
                new_callable=AsyncMock,
                return_value={"handled": True, "status": "dispute_recorded", "credit_invoice_ids": []},
            ) as handler:
                response = self._post(event)
            self.assertEqual(response.status_code, 200, event_type)
            self.assertTrue(response.json()["handled"], event_type)
            handler.assert_awaited()


class ChargeRefundReconcileTests(unittest.IsolatedAsyncioTestCase):
    async def test_charge_refunded_reduces_amount_paid_and_marks_refunded(self):
        tenant_id = uuid4()
        booking = _booking(tenant_id=tenant_id, amount_paid=Decimal("80.00"))
        invoice = SimpleNamespace(
            id=uuid4(),
            tenant_id=tenant_id,
            booking_id=booking.id,
            amount=Decimal("80.00"),
            stripe_payment_intent_id="pi_paid_1",
        )
        session = AsyncMock()
        session.flush = AsyncMock()

        async def _execute(stmt):
            result = MagicMock()
            text = str(stmt).lower()
            if "fiscal_invoice" in text:
                result.scalar_one_or_none.return_value = invoice
                return result
            result.scalar_one_or_none.return_value = booking
            return result

        session.execute = AsyncMock(side_effect=_execute)
        with (
            patch("app.services.booking_refund_service.apply_tenant_rls", new_callable=AsyncMock),
            patch.object(
                BookingRefundService,
                "_issue_credit_notes",
                new_callable=AsyncMock,
                return_value=[],
            ),
        ):
            result = await BookingRefundService(session).handle_charge_refunded(
                {
                    "id": "ch_1",
                    "payment_intent": "pi_paid_1",
                    "amount_refunded": 8000,
                    "refunded": True,
                }
            )
        self.assertTrue(result["handled"])
        self.assertEqual(booking.amount_paid, Decimal("0.00"))
        self.assertEqual(booking.status, BookingStatus.REFUNDED)

    async def test_dispute_closed_lost_records_alert_state(self):
        tenant_id = uuid4()
        booking = _booking(tenant_id=tenant_id)
        invoice = SimpleNamespace(
            id=uuid4(),
            tenant_id=tenant_id,
            booking_id=booking.id,
            amount=Decimal("80.00"),
            stripe_payment_intent_id="pi_paid_1",
        )
        session = AsyncMock()
        session.flush = AsyncMock()

        async def _execute(stmt):
            result = MagicMock()
            text = str(stmt).lower()
            if "fiscal_invoice" in text:
                result.scalar_one_or_none.return_value = invoice
                return result
            result.scalar_one_or_none.return_value = booking
            return result

        session.execute = AsyncMock(side_effect=_execute)
        with (
            patch("app.services.booking_refund_service.apply_tenant_rls", new_callable=AsyncMock),
            patch.object(
                BookingRefundService,
                "_issue_credit_notes",
                new_callable=AsyncMock,
                return_value=[],
            ),
        ):
            result = await BookingRefundService(session).handle_charge_dispute(
                "charge.dispute.closed",
                {
                    "id": "dp_lost",
                    "status": "lost",
                    "payment_intent": "pi_paid_1",
                    "charge": "ch_1",
                    "amount": 8000,
                    "reason": "fraudulent",
                },
            )
        self.assertEqual(result["status"], "dispute_lost")
        self.assertEqual(booking.status, BookingStatus.REFUNDED)
        self.assertIn("dp_lost", (booking.metadata_json or {}).get("stripe_disputes") or {})


class OverCaptureRefundTests(unittest.IsolatedAsyncioTestCase):
    async def test_second_pi_refunds_excess_above_remaining_balance(self):
        booking = _booking(
            total_price=Decimal("80.00"),
            amount_paid=Decimal("70.00"),
            status=BookingStatus.CONFIRMED,
            payment_status=PaymentStatus.PARTIAL,
            metadata_json={},
        )
        session = _session_for_booking(booking)
        with (
            patch("app.services.booking_payment_service.apply_tenant_rls", new_callable=AsyncMock),
            patch(
                "app.services.booking_refund_service.BookingRefundService.refund_excess_capture",
                new_callable=AsyncMock,
                return_value=SimpleNamespace(status="excess_refunded", refund_ids=["re_ex"], errors=[]),
            ) as excess,
        ):
            result = await BookingPaymentService(session).handle_payment_intent_succeeded(
                {
                    "id": "pi_over",
                    "amount_received": 7000,
                    "metadata": {
                        "booking_id": str(booking.id),
                        "tenant_id": str(booking.tenant_id),
                    },
                }
            )
        self.assertEqual(result.status, "captured")
        self.assertEqual(result.amount_captured, Decimal("10.00"))
        self.assertEqual(result.excess_amount, Decimal("60.00"))
        self.assertEqual(booking.amount_paid, Decimal("80.00"))
        excess.assert_awaited()
        self.assertEqual(excess.call_args.kwargs["excess_cents"], 6000)
        self.assertEqual(excess.call_args.kwargs["payment_intent_id"], "pi_over")


class IdempotencyLockAndSchemaTests(unittest.IsolatedAsyncioTestCase):
    def test_heal_sql_adds_partial_unique_stripe_pi_index(self):
        blob = "\n".join(_HEAL_STATEMENTS)
        self.assertIn("uq_fiscal_invoices_stripe_pi_not_null", blob)
        self.assertIn("WHERE stripe_payment_intent_id IS NOT NULL", blob)

    def test_capture_locks_booking_before_idempotency_lookup(self):
        src = (ROOT / "backend" / "app" / "services" / "booking_payment_service.py").read_text(
            encoding="utf-8"
        )
        lock_at = src.find(".with_for_update()")
        dup_at = src.find("await self._lookup_duplicate")
        self.assertGreater(lock_at, 0)
        self.assertGreater(dup_at, lock_at)
        self.assertIn("IntegrityError", src)

    async def test_duplicate_after_lock_returns_existing_invoice(self):
        booking = _booking(amount_paid=Decimal("0"), status=BookingStatus.PENDING)
        existing = SimpleNamespace(
            id=uuid4(),
            booking_id=booking.id,
            amount=Decimal("80.00"),
        )
        session = AsyncMock()
        session.add = MagicMock()
        session.flush = AsyncMock()

        async def _execute(stmt):
            result = MagicMock()
            text = str(stmt).lower()
            if "fiscal_invoice" in text:
                result.scalar_one_or_none.return_value = existing
                return result
            result.scalar_one_or_none.return_value = booking
            return result

        session.execute = AsyncMock(side_effect=_execute)
        with patch("app.services.booking_payment_service.apply_tenant_rls", new_callable=AsyncMock):
            result = await BookingPaymentService(session).handle_payment_intent_succeeded(
                {
                    "id": "pi_dup",
                    "amount_received": 8000,
                    "metadata": {
                        "booking_id": str(booking.id),
                        "tenant_id": str(booking.tenant_id),
                    },
                }
            )
        self.assertEqual(result.status, "duplicate")
        self.assertEqual(result.fiscal_invoice_id, existing.id)
        session.add.assert_not_called()


class BillingWebhookStatusTests(unittest.TestCase):
    def setUp(self) -> None:
        from app.api.billing import router

        app = FastAPI()
        app.include_router(router, prefix="/api/v1")
        self.client = TestClient(app)

    def test_processing_error_returns_500(self):
        session = AsyncMock()
        session.__aenter__.return_value = session
        session.__aexit__.return_value = False
        with (
            patch("app.api.billing.AsyncSessionLocal", return_value=session),
            patch(
                "app.api.billing.BillingService.handle_webhook_event",
                new_callable=AsyncMock,
                side_effect=RuntimeError("db down"),
            ),
        ):
            response = self.client.post(
                "/api/v1/billing/webhook",
                content=b"{}",
                headers={"stripe-signature": "sig_test"},
            )
        self.assertEqual(response.status_code, 500)

    def test_invalid_signature_stays_400(self):
        session = AsyncMock()
        session.__aenter__.return_value = session
        session.__aexit__.return_value = False
        import stripe

        with (
            patch("app.api.billing.AsyncSessionLocal", return_value=session),
            patch(
                "app.api.billing.BillingService.handle_webhook_event",
                new_callable=AsyncMock,
                side_effect=stripe.error.SignatureVerificationError("bad", "sig"),
            ),
        ):
            response = self.client.post(
                "/api/v1/billing/webhook",
                content=b"{}",
                headers={"stripe-signature": "sig_test"},
            )
        self.assertEqual(response.status_code, 400)

    def test_missing_tenant_checkout_is_logged(self):
        src = (ROOT / "backend" / "app" / "services" / "billing_service.py").read_text(encoding="utf-8")
        self.assertIn("ALERT checkout.session.completed missing tenant", src)
        self.assertIn("classified no-op", src)


class PendingFiscalCancelTests(unittest.IsolatedAsyncioTestCase):
    async def test_pending_invoice_is_suppressed_on_cancel(self):
        from app.services.fiscal_credit_note_service import FiscalCreditNoteService

        tenant_id = uuid4()
        booking_id = uuid4()
        booking = SimpleNamespace(
            id=booking_id,
            tenant_id=tenant_id,
            reference_code="BK-PEND",
            metadata_json={},
            passenger_vat_id=None,
            status=BookingStatus.CANCELLED,
        )
        pending = SimpleNamespace(
            id=uuid4(),
            tenant_id=tenant_id,
            booking_id=booking_id,
            status=FiscalInvoiceStatus.PENDING,
            aade_mark=None,
            aade_submission_id=None,
            amount=Decimal("40"),
            currency="EUR",
            invoice_kind=FiscalInvoiceKind.FULL_PAYMENT,
            idempotency_key="pi-pend",
            metadata_json={},
            error_message=None,
        )
        booking_result = MagicMock()
        booking_result.scalar_one_or_none.return_value = booking
        inv_result = MagicMock()
        inv_result.scalars.return_value.all.return_value = [pending]
        session = AsyncMock()
        session.execute = AsyncMock(side_effect=[booking_result, inv_result])
        session.flush = AsyncMock()

        with patch("app.services.fiscal_credit_note_service.apply_tenant_rls", new_callable=AsyncMock):
            ids = await FiscalCreditNoteService(session).create_for_cancelled_booking(
                tenant_id=tenant_id,
                booking_id=booking_id,
            )
        self.assertEqual(ids, [])
        self.assertEqual(pending.status, FiscalInvoiceStatus.FAILED)
        self.assertTrue((pending.metadata_json or {}).get("cancelled_before_issue"))
        self.assertEqual(pending.error_message, "Cancelled before fiscal issuance")


class DurableAuditLogTests(unittest.TestCase):
    def test_audit_log_keeps_more_than_500_entries_and_logs_write_errors(self):
        with tempfile.TemporaryDirectory() as tmp:
            audit_file = Path(tmp) / "payment_audit.json"
            with patch("travel_platform.settings.payment_audit_store._AUDIT_FILE", audit_file):
                for i in range(505):
                    append_payment_audit(action="cash_payment_recorded", booking_id=f"B-{i}")
                rows = json.loads(audit_file.read_text(encoding="utf-8"))
                self.assertEqual(len(rows), 505)
                listed = list_payment_audit(limit=50)
                self.assertEqual(len(listed), 50)

            src = (ROOT / "backend" / "travel_platform" / "settings" / "payment_audit_store.py").read_text(
                encoding="utf-8"
            )
            self.assertNotIn("_MAX_ENTRIES", src)
            self.assertIn("ALERT payment audit write failed", src)


class AmountPaidSyncTests(unittest.TestCase):
    def test_admin_amount_paid_patch_updates_column(self):
        from api.admin_booking_mapper import apply_patch_to_booking

        booking = _booking(amount_paid=Decimal("10.00"), total_price=Decimal("80.00"))
        apply_patch_to_booking(booking, {"amountPaid": 35.5})
        self.assertEqual(booking.amount_paid, Decimal("35.50"))
        self.assertEqual(booking.payment_status, PaymentStatus.PARTIAL)
        self.assertEqual((booking.metadata_json or {}).get("amount_paid"), 35.5)
        self.assertEqual((booking.metadata_json or {}).get("balance_due"), 44.5)

    def test_bank_confirm_patch_is_cumulative_with_prior_amount_paid(self):
        booking = {
            "price": 200.0,
            "balanceDue": 140.0,
            "amountPaid": 60.0,
            "paymentPlan": "deposit",
            "depositPercent": 30,
            "notes": "",
        }
        patch = build_confirm_patch(booking)
        self.assertEqual(patch["amountPaid"], 200.0)
        self.assertEqual(patch["balanceDue"], 0.0)

    def test_bank_confirm_first_deposit_still_uses_balance_due(self):
        booking = {
            "price": 200.0,
            "balanceDue": 60.0,
            "paymentPlan": "deposit",
            "depositPercent": 30,
        }
        patch = build_confirm_patch(booking)
        self.assertEqual(patch["amountPaid"], 60.0)
        self.assertEqual(patch["balanceDue"], 140.0)


class PartnerWebhookSecurityTests(unittest.TestCase):
    def test_production_refuses_default_dev_secret(self):
        with patch.dict(
            os.environ,
            {"ENVIRONMENT": "production", "WEBHOOK_SIGNING_SECRET": ""},
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                resolve_partner_webhook_secret()
        with patch.dict(
            os.environ,
            {"ENVIRONMENT": "production", "WEBHOOK_SIGNING_SECRET": "dev-webhook-secret"},
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                resolve_partner_webhook_secret()

    def test_dev_allows_default_secret(self):
        with patch.dict(
            os.environ,
            {"ENVIRONMENT": "development", "WEBHOOK_SIGNING_SECRET": ""},
            clear=False,
        ):
            self.assertEqual(resolve_partner_webhook_secret(), "dev-webhook-secret")

    def test_ssrf_blocks_loopback_private_link_local_and_metadata(self):
        blocked = [
            "https://127.0.0.1/hook",
            "https://localhost/hook",
            "https://10.0.0.8/hook",
            "https://192.168.1.20/hook",
            "https://172.16.0.4/hook",
            "https://169.254.169.254/latest/meta-data",
            "https://[::1]/hook",
        ]
        for url in blocked:
            with self.assertRaises(UnsafeWebhookUrlError, msg=url):
                validate_partner_webhook_url(url, production=True)

    def test_production_requires_https(self):
        with self.assertRaises(UnsafeWebhookUrlError):
            validate_partner_webhook_url("http://example.com/hook", production=True)

    def test_public_https_url_is_allowed_when_resolved_public(self):
        fake_addrinfo = [(None, None, None, None, ("8.8.8.8", 0))]
        with patch("travel_platform.growth.webhook_url_safety.socket.getaddrinfo", return_value=fake_addrinfo):
            url = validate_partner_webhook_url("https://hooks.example.com/poreiago", production=True)
        self.assertEqual(url, "https://hooks.example.com/poreiago")

    def test_register_subscription_validates_url(self):
        src = (ROOT / "backend" / "travel_platform" / "growth" / "partner_store.py").read_text(
            encoding="utf-8"
        )
        self.assertIn("validate_partner_webhook_url", src)
        api_src = (ROOT / "backend" / "travel_platform" / "growth" / "partner_api.py").read_text(
            encoding="utf-8"
        )
        self.assertIn("validate_partner_webhook_url", api_src)
        self.assertNotIn('or "dev-webhook-secret"', api_src)


if __name__ == "__main__":
    unittest.main()
