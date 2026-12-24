"""Step 4 fiscal pipeline hardening — transmitter lock, webhook, rental MARK, retry, AFM."""

from __future__ import annotations

import os
import unittest
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.models.aade import AadeSubmissionStatus
from app.models.fiscal_invoice import FiscalInvoiceKind, FiscalInvoiceStatus
from app.services.booking_payment_service import PaymentCaptureResult
from core.exceptions import FiscalAPIError
from travel_platform.compliance.fiscal_models import FiscalDocumentCategory
from travel_platform.compliance.greek_afm import is_valid_greek_afm
from travel_platform.compliance.prosvasis_strategy import ProsvasisStrategy

ROOT = Path(__file__).resolve().parents[2]


class GreekAfmValidatorTests(unittest.TestCase):
    def test_mod11_accepts_known_valid_and_rejects_digit_only_dummies(self):
        self.assertTrue(is_valid_greek_afm("094259216"))
        self.assertTrue(is_valid_greek_afm("099999999"))
        self.assertTrue(is_valid_greek_afm("EL094259216"))
        self.assertFalse(is_valid_greek_afm("123456789"))
        self.assertFalse(is_valid_greek_afm("987654321"))
        self.assertFalse(is_valid_greek_afm("000000000"))
        self.assertFalse(is_valid_greek_afm("12345"))


class SingleTransmitterContractTests(unittest.TestCase):
    def test_transmit_submission_locks_the_row(self):
        src = (ROOT / "backend" / "app" / "services" / "fiscal_transmission_service.py").read_text(
            encoding="utf-8"
        )
        self.assertIn(".with_for_update()", src)
        self.assertIn("AadeSubmissionStatus.PROCESSING", src)

    def test_enqueue_does_not_rpush_redis_list(self):
        src = (ROOT / "backend" / "app" / "services" / "aade_queue_service.py").read_text(
            encoding="utf-8"
        )
        self.assertNotIn("rpush", src)
        self.assertNotIn("aade_queue_key", src)

    def test_legacy_consumer_does_not_transmit(self):
        src = (ROOT / "backend" / "app" / "workers" / "aade_consumer.py").read_text(encoding="utf-8")
        self.assertNotIn("FiscalTransmissionService", src)
        self.assertNotIn(".transmit_submission(", src)
        self.assertIn("transmit_aade_document", src)

    def test_compose_does_not_start_aade_worker(self):
        for rel in ("docker-compose.yml", "docker-compose.olympus.yml"):
            text = (ROOT / rel).read_text(encoding="utf-8")
            self.assertNotIn("aade-worker:", text)
            self.assertNotIn("app.workers.aade_consumer", text)

    def test_guest_booking_does_not_enqueue_aade(self):
        src = (ROOT / "backend" / "app" / "api" / "bookings.py").read_text(encoding="utf-8")
        self.assertNotIn('idempotency_key=f"guest-', src)
        self.assertNotIn("AadeQueueService", src)
        self.assertNotIn("enqueue_invoice", src)


class TransmitSubmissionLockTests(unittest.IsolatedAsyncioTestCase):
    async def test_duplicate_transmit_returns_cached_mark_without_reissue(self):
        from app.services.fiscal_transmission_service import FiscalTransmissionService

        submission_id = uuid4()
        submission = SimpleNamespace(
            id=submission_id,
            tenant_id=uuid4(),
            booking_id=uuid4(),
            status=AadeSubmissionStatus.ACCEPTED,
            mark="400000000000999",
            aade_uid="uid-cached",
            payload_json={"provider": "prosvasis"},
        )
        submission_result = MagicMock()
        submission_result.scalar_one_or_none.return_value = submission
        session = AsyncMock()
        session.execute = AsyncMock(return_value=submission_result)

        svc = FiscalTransmissionService(session)
        with patch("travel_platform.compliance.fiscal_factory.FiscalFactory.from_tenant_settings") as factory:
            first = await svc.transmit_submission(submission_id)
            second = await svc.transmit_submission(submission_id)

        self.assertTrue(first["cached"])
        self.assertTrue(second["cached"])
        self.assertEqual(first["mark"], "400000000000999")
        self.assertEqual(second["mark"], first["mark"])
        factory.assert_not_called()
        self.assertEqual(session.execute.await_count, 2)

    async def test_locked_query_is_used_before_provider_call(self):
        from app.models.booking import PaymentStatus
        from app.services.fiscal_transmission_service import FiscalTransmissionService

        submission_id = uuid4()
        tenant_id = uuid4()
        booking_id = uuid4()
        submission = SimpleNamespace(
            id=submission_id,
            tenant_id=tenant_id,
            booking_id=booking_id,
            status=AadeSubmissionStatus.QUEUED,
            mark=None,
            aade_uid=None,
            payload_json={"amount_eur": "10", "vat_rate": "24", "line_items": [{"description": "Trip"}]},
        )
        booking = SimpleNamespace(
            id=booking_id,
            reference_code="BK-LOCK",
            passenger_name="Lock",
            passenger_email="lock@example.com",
            passenger_vat_id=None,
            payment_status=PaymentStatus.PAID,
            metadata_json={},
            fiscal_mark=None,
        )
        invoice = SimpleNamespace(
            id=uuid4(),
            tenant_id=tenant_id,
            booking_id=booking_id,
            amount=Decimal("10.00"),
            invoice_kind=FiscalInvoiceKind.FULL_PAYMENT,
            status=FiscalInvoiceStatus.QUEUED,
            aade_submission_id=submission_id,
            aade_mark=None,
            metadata_json={},
            error_message=None,
        )
        tenant = SimpleNamespace(settings_json='{"fiscal":{"provider":"native_aade"}}')

        submission_result = MagicMock()
        submission_result.scalar_one_or_none.return_value = submission
        booking_result = MagicMock()
        booking_result.scalar_one_or_none.return_value = booking
        invoice_result = MagicMock()
        invoice_result.scalar_one_or_none.return_value = invoice
        tenant_result = MagicMock()
        tenant_result.scalar_one_or_none.return_value = tenant
        apply_row = MagicMock()
        apply_row.one_or_none.return_value = (invoice, booking)

        session = AsyncMock()
        session.execute = AsyncMock(
            side_effect=[submission_result, booking_result, invoice_result, tenant_result, apply_row],
        )
        session.flush = AsyncMock()

        factory = MagicMock()
        factory.provider.value = "native_aade"
        factory.issue_invoice = AsyncMock(
            return_value={"success": True, "mark": "MARK-LOCK-1", "uid": "uid-lock", "provider": "native_aade"}
        )

        with (
            patch(
                "app.services.fiscal_transmission_service.load_native_aade_credentials",
                new_callable=AsyncMock,
                return_value={},
            ),
            patch(
                "app.services.fiscal_transmission_service.FiscalFactory.from_tenant_settings",
                return_value=factory,
            ),
        ):
            svc = FiscalTransmissionService(session)
            svc._queue = AsyncMock()
            result = await svc.transmit_submission(submission_id)

        self.assertEqual(result["mark"], "MARK-LOCK-1")
        factory.issue_invoice.assert_awaited_once()
        first_sql = str(session.execute.await_args_list[0].args[0]).lower()
        self.assertIn("for update", first_sql)


class DuplicateWebhookFiscalDispatchTests(unittest.TestCase):
    def setUp(self) -> None:
        from app.api.payments_webhook import router

        app = FastAPI()
        app.include_router(router, prefix="/api/v1")
        self.client = TestClient(app)

    def _event(self) -> dict:
        return {
            "type": "payment_intent.succeeded",
            "data": {
                "object": {
                    "id": "pi_dup_1",
                    "metadata": {
                        "booking_id": str(uuid4()),
                        "tenant_id": str(uuid4()),
                    },
                }
            },
        }

    def test_duplicate_webhook_does_not_redispatch_fiscal(self):
        invoice_id = uuid4()
        booking_id = uuid4()
        session = AsyncMock()
        session.__aenter__.return_value = session
        session.__aexit__.return_value = False

        with (
            patch("app.api.payments_webhook._verify_stripe_event", return_value=self._event()),
            patch("app.api.payments_webhook.AsyncSessionLocal", return_value=session),
            patch(
                "app.api.payments_webhook.BookingPaymentService.handle_payment_intent_succeeded",
                new_callable=AsyncMock,
                return_value=PaymentCaptureResult(
                    status="duplicate",
                    booking_id=booking_id,
                    fiscal_invoice_id=invoice_id,
                ),
            ),
            patch("app.api.payments_webhook.dispatch_fiscal_receipt") as dispatch,
        ):
            response = self.client.post(
                "/api/v1/payments/webhook",
                content=b"{}",
                headers={"stripe-signature": "sig_test"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "duplicate")
        dispatch.assert_not_called()

    def test_new_capture_dispatches_fiscal(self):
        invoice_id = uuid4()
        booking_id = uuid4()
        session = AsyncMock()
        session.__aenter__.return_value = session
        session.__aexit__.return_value = False

        with (
            patch("app.api.payments_webhook._verify_stripe_event", return_value=self._event()),
            patch("app.api.payments_webhook.AsyncSessionLocal", return_value=session),
            patch(
                "app.api.payments_webhook.BookingPaymentService.handle_payment_intent_succeeded",
                new_callable=AsyncMock,
                return_value=PaymentCaptureResult(
                    status="captured",
                    booking_id=booking_id,
                    fiscal_invoice_id=invoice_id,
                ),
            ),
            patch("app.api.payments_webhook.dispatch_fiscal_receipt") as dispatch,
        ):
            response = self.client.post(
                "/api/v1/payments/webhook",
                content=b"{}",
                headers={"stripe-signature": "sig_test"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "captured")
        dispatch.assert_called_once_with(str(invoice_id))


class RentalFiscalMarkHonestyTests(unittest.TestCase):
    def setUp(self) -> None:
        import tempfile
        from pathlib import Path

        import travel_platform.rental.rental_store as store

        self.store = store
        self.tmp = tempfile.TemporaryDirectory()
        self._patch = patch.object(store, "STORE_FILE", Path(self.tmp.name) / "rental_store.json")
        self._patch.start()
        self._pg = patch("travel_platform.rental.rental_pg_sync.sync_booking_to_pg")
        self._pg_v = patch("travel_platform.rental.rental_pg_sync.sync_vehicle_to_pg")
        self._pg.start()
        self._pg_v.start()
        self.tid = "22222222-2222-2222-2222-222222222222"
        self._plate = 0

    def tearDown(self) -> None:
        self._pg.stop()
        self._pg_v.stop()
        self._patch.stop()
        self.tmp.cleanup()

    def _booking(self) -> dict:
        self._plate += 1
        vehicle = self.store.upsert_vehicle(
            self.tid,
            {
                "plate_number": f"FIS{self._plate:04d}",
                "category": "CAR",
                "model": "Yaris",
                "seating_capacity": 5,
                "daily_rate_eur": 40,
                "current_status": "AVAILABLE",
            },
        )
        return self.store.create_booking(
            self.tid,
            {
                "vehicle_id": vehicle["id"],
                "client_name": "Νίκος",
                "client_email": "nikos@example.com",
                "start_time": "2026-10-01T10:00:00+00:00",
                "end_time": "2026-10-02T10:00:00+00:00",
                "pickup_location": "Γραφείο",
                "payment_method": "bank_transfer",
                "payment_plan": "full",
                "channel": "DESK",
            },
        )

    def test_production_does_not_fabricate_local_mark_as_issued(self):
        from travel_platform.rental.rental_fiscal import mark_rental_receipt

        booking = self._booking()
        with (
            patch.dict(os.environ, {"AADE_MODE": "production"}, clear=False),
            patch("travel_platform.rental.rental_fiscal._run_aade_attempt", return_value=None),
        ):
            marked = mark_rental_receipt(booking, kind="aade_receipt", amount=40.0)

        self.assertEqual(marked["fiscal_status"], "pending")
        self.assertFalse(marked.get("fiscal_mark"))
        self.assertNotEqual(marked["fiscal_status"], "issued")
        self.assertFalse(str(marked.get("fiscal_mark") or "").startswith("LOCAL-"))

    def test_production_refuses_local_or_stub_mark_as_issued(self):
        from travel_platform.rental.rental_fiscal import mark_rental_receipt

        booking = self._booking()
        with patch.dict(os.environ, {"AADE_MODE": "production"}, clear=False):
            marked = mark_rental_receipt(
                booking,
                kind="aade_receipt",
                amount=40.0,
                mark="LOCAL-FAKE123",
            )
        self.assertEqual(marked["fiscal_status"], "pending")
        self.assertFalse(marked.get("fiscal_mark"))

        booking2 = self._booking()
        with patch.dict(os.environ, {"AADE_MODE": "production"}, clear=False):
            marked2 = mark_rental_receipt(
                booking2,
                kind="aade_receipt",
                amount=40.0,
                mark="MARK-STUB-RENT",
            )
        self.assertEqual(marked2["fiscal_status"], "pending")
        self.assertFalse(marked2.get("fiscal_mark"))

    def test_stub_mode_records_stub_status_not_issued(self):
        from travel_platform.rental.rental_fiscal import mark_rental_receipt

        booking = self._booking()
        with (
            patch.dict(os.environ, {"AADE_MODE": "stub"}, clear=False),
            patch(
                "travel_platform.rental.rental_fiscal._run_aade_attempt",
                return_value="MARK-STUB-RENT12",
            ),
        ):
            marked = mark_rental_receipt(booking, kind="aade_receipt", amount=40.0)

        self.assertEqual(marked["fiscal_status"], "stub")
        self.assertEqual(marked["fiscal_mark"], "MARK-STUB-RENT12")
        self.assertEqual(marked["fiscal_kind"], "stub_receipt")
        self.assertNotEqual(marked["fiscal_status"], "issued")


class FiscalAutoRetryTerminalTests(unittest.IsolatedAsyncioTestCase):
    async def test_skips_retryable_false_failures(self):
        from app.services.fiscal_auto_retry_service import FiscalAutoRetryService

        tenant_id = uuid4()
        invoice = SimpleNamespace(
            id=uuid4(),
            tenant_id=tenant_id,
            status=FiscalInvoiceStatus.FAILED,
            amount=Decimal("40"),
            error_message="Τιμολόγιο χωρίς έγκυρο ΑΦΜ πελάτη",
            metadata_json={"retryable": False, "fiscal_terminal_failure": True},
            updated_at=SimpleNamespace(),
        )
        inv_result = MagicMock()
        inv_result.scalars.return_value.all.return_value = [invoice]
        session = AsyncMock()
        session.execute = AsyncMock(return_value=inv_result)

        retry_mock = AsyncMock()
        with (
            patch("app.services.fiscal_auto_retry_service.apply_tenant_rls", new_callable=AsyncMock),
            patch("app.services.fiscal_auto_retry_service.FiscalRetryService") as retry_cls,
        ):
            retry_cls.return_value.retry_invoice = retry_mock
            stats = await FiscalAutoRetryService(session, max_retries=3).run_for_tenant(tenant_id)

        self.assertEqual(stats["skipped"], 1)
        self.assertEqual(stats["retried"], 0)
        retry_mock.assert_not_awaited()

    async def test_still_retries_transient_failures(self):
        from app.services.fiscal_auto_retry_service import FiscalAutoRetryService

        tenant_id = uuid4()
        invoice_id = uuid4()
        invoice = SimpleNamespace(
            id=invoice_id,
            tenant_id=tenant_id,
            status=FiscalInvoiceStatus.FAILED,
            amount=Decimal("40"),
            error_message="Prosvasis GO connection error",
            metadata_json={"retryable": True},
            updated_at=SimpleNamespace(),
        )
        inv_result = MagicMock()
        inv_result.scalars.return_value.all.return_value = [invoice]
        session = AsyncMock()
        session.execute = AsyncMock(return_value=inv_result)
        session.flush = AsyncMock()

        retry_mock = AsyncMock()
        with (
            patch("app.services.fiscal_auto_retry_service.apply_tenant_rls", new_callable=AsyncMock),
            patch("app.services.fiscal_auto_retry_service.FiscalRetryService") as retry_cls,
        ):
            retry_cls.return_value.retry_invoice = retry_mock
            stats = await FiscalAutoRetryService(session, max_retries=3).run_for_tenant(tenant_id)

        self.assertEqual(stats["retried"], 1)
        retry_mock.assert_awaited_once()


class ProsvasisAfmMod11Tests(unittest.IsolatedAsyncioTestCase):
    async def test_invoice_rejects_nine_digit_afm_that_fails_mod11(self):
        from datetime import date

        from travel_platform.compliance.fiscal_models import BookingFiscalData, PlatformPaymentMethod
        from travel_platform.compliance.fiscal_tenant_config import ProsvasisTenantConfig

        client = AsyncMock()
        data = BookingFiscalData(
            issuer_vat="123456789",
            series="ΤΠΥ",
            serial_number=1,
            issue_date=date(2026, 12, 12),
            document_category=FiscalDocumentCategory.INVOICE,
            gross_amount=Decimal("124.00"),
            booking_reference="BK-AFM",
            payment_method=PlatformPaymentMethod.CREDIT_CARD,
            counterpart_vat="123456789",
            counterpart_name="ACME ΑΕ",
        )
        cfg = ProsvasisTenantConfig(
            api_url="https://go.s1cloud.net",
            app_id="703",
            s1code="user",
            bearer_token="tok",
            series_retail=7001,
            series_invoice=7021,
        )
        with self.assertRaises(FiscalAPIError) as ctx:
            await ProsvasisStrategy(client=client).transmit(data, cfg)
        self.assertFalse(ctx.exception.details.get("retryable"))
        client.post.assert_not_awaited()

    async def test_invoice_accepts_valid_mod11_afm(self):
        from datetime import date

        from travel_platform.compliance.fiscal_models import BookingFiscalData, PlatformPaymentMethod
        from travel_platform.compliance.fiscal_tenant_config import ProsvasisTenantConfig

        listing = {
            "success": True,
            "fields": [{"name": "ZOOMINFO"}, {"name": "CUSTOMER.CODE"}, {"name": "CUSTOMER.AFM"}],
            "rows": [["CUSTOMER;245", "0001", "094259216"]],
        }
        saldoc = {"success": True, "id": 11}
        mark = {"success": True, "data": {"mark": 400000000000123, "uid": "U1"}}

        def _resp(payload):
            r = MagicMock()
            r.json.return_value = payload
            r.raise_for_status = MagicMock()
            return r

        client = AsyncMock()
        client.post = AsyncMock(side_effect=[_resp(listing), _resp(saldoc), _resp(mark)])
        data = BookingFiscalData(
            issuer_vat="123456789",
            series="ΤΠΥ",
            serial_number=1,
            issue_date=date(2026, 12, 12),
            document_category=FiscalDocumentCategory.INVOICE,
            gross_amount=Decimal("124.00"),
            booking_reference="BK-AFM-OK",
            payment_method=PlatformPaymentMethod.CREDIT_CARD,
            counterpart_vat="094259216",
            counterpart_name="ACME ΑΕ",
        )
        cfg = ProsvasisTenantConfig(
            api_url="https://go.s1cloud.net",
            app_id="703",
            s1code="user",
            bearer_token="tok",
            series_retail=7001,
            series_invoice=7021,
        )
        result = await ProsvasisStrategy(client=client).transmit(data, cfg)
        self.assertEqual(result["mark"], "400000000000123")
        self.assertIn("CUSTOMER.AFM=094259216", client.post.await_args_list[0].kwargs["json"]["filters"])


class FiscalReceiptWorkerRetryablePersistTests(unittest.IsolatedAsyncioTestCase):
    async def test_terminal_provider_error_persists_retryable_false(self):
        from app.workers.fiscal_receipt_worker import process_fiscal_receipt

        invoice_id = uuid4()
        tenant_id = uuid4()
        booking_id = uuid4()
        submission_id = uuid4()
        invoice = SimpleNamespace(
            id=invoice_id,
            tenant_id=tenant_id,
            booking_id=booking_id,
            invoice_kind=FiscalInvoiceKind.FULL_PAYMENT,
            status=FiscalInvoiceStatus.QUEUED,
            aade_submission_id=submission_id,
            aade_mark=None,
            amount=Decimal("40"),
            metadata_json={},
            error_message=None,
        )
        tenant = SimpleNamespace(settings_json="{}")
        booking = SimpleNamespace(id=booking_id, reference_code="BK-TERM")

        inv_result = MagicMock()
        inv_result.scalar_one_or_none.return_value = invoice
        tenant_result = MagicMock()
        tenant_result.scalar_one_or_none.return_value = tenant
        booking_result = MagicMock()
        booking_result.scalar_one_or_none.return_value = booking

        session = AsyncMock()
        session.execute = AsyncMock(side_effect=[inv_result, tenant_result, booking_result])
        session.flush = AsyncMock()
        session.refresh = AsyncMock()

        factory = MagicMock()
        factory.provider.value = "prosvasis"

        queued = SimpleNamespace(
            id=invoice_id,
            tenant_id=tenant_id,
            booking_id=booking_id,
            invoice_kind=FiscalInvoiceKind.FULL_PAYMENT,
            status=FiscalInvoiceStatus.QUEUED,
            aade_submission_id=submission_id,
            aade_mark=None,
            amount=Decimal("40"),
            metadata_json={},
            error_message=None,
        )

        with (
            patch("app.workers.fiscal_receipt_worker.apply_tenant_rls", new_callable=AsyncMock),
            patch(
                "app.workers.fiscal_receipt_worker.load_native_aade_credentials",
                new_callable=AsyncMock,
                return_value={},
            ),
            patch(
                "app.workers.fiscal_receipt_worker.FiscalFactory.from_tenant_settings",
                return_value=factory,
            ),
            patch("app.workers.fiscal_receipt_worker.FiscalInvoiceService") as inv_svc,
            patch("app.workers.fiscal_receipt_worker.FiscalTransmissionService") as tx_svc,
            patch("api.admin_booking_mapper.local_id_from_reference", return_value="1"),
            patch("travel_platform.payments.fiscal_audit.record_fiscal_audit"),
        ):
            inv_svc.return_value.issue_to_aade = AsyncMock(return_value=queued)
            tx_svc.return_value.transmit_submission = AsyncMock(
                side_effect=FiscalAPIError(
                    "Τιμολόγιο χωρίς έγκυρο ΑΦΜ πελάτη",
                    details={"retryable": False},
                )
            )
            result = await process_fiscal_receipt(session, invoice_id)

        self.assertEqual(result["status"], "failed")
        self.assertIs(queued.metadata_json.get("retryable"), False)
        self.assertTrue(queued.metadata_json.get("fiscal_terminal_failure"))


if __name__ == "__main__":
    unittest.main()
