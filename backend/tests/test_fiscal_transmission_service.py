"""Tests for fiscal transmission service helpers."""

from __future__ import annotations

import hashlib
import unittest
from datetime import date
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import UUID, uuid4

from app.models.aade import AadeSubmissionStatus
from app.models.booking import Booking, PaymentStatus
from app.models.fiscal_invoice import FiscalInvoice, FiscalInvoiceKind, FiscalInvoiceStatus
from app.services.fiscal_transmission_service import (
    FiscalTransmissionService,
    build_booking_fiscal_data,
    infer_platform_payment_method,
    resolve_document_series,
    stable_serial_number,
)
from core.exceptions import FiscalAPIError
from travel_platform.compliance.fiscal_models import FiscalDocumentCategory, PlatformPaymentMethod


class FiscalTransmissionHelperTests(unittest.TestCase):
    def test_infer_credit_card_from_metadata(self):
        booking = Booking(
            passenger_name="Test",
            reference_code="BK-1",
            total_price=Decimal("100"),
            amount_paid=Decimal("100"),
            amount_eur=Decimal("100"),
            metadata_json={"payment_method": "Credit Card (Stripe)"},
        )
        self.assertEqual(
            infer_platform_payment_method(booking, {}),
            PlatformPaymentMethod.CREDIT_CARD,
        )

    def test_build_booking_fiscal_data_retail_receipt(self):
        booking = Booking(
            passenger_name="Maria",
            passenger_email="maria@example.com",
            reference_code="BK-99",
            total_price=Decimal("124"),
            amount_paid=Decimal("124"),
            amount_eur=Decimal("124"),
            payment_status=PaymentStatus.PAID,
            metadata_json={"trip_title": "Μετέωρα", "payment_method": "cash"},
        )
        invoice = FiscalInvoice(
            tenant_id=uuid4(),
            booking_id=uuid4(),
            invoice_kind=FiscalInvoiceKind.FULL_PAYMENT,
            status=FiscalInvoiceStatus.PENDING,
            amount=Decimal("124.00"),
            idempotency_key="idem-1",
        )
        payload = {"vat_rate": 24, "amount_eur": 124.0, "line_items": [{"description": "x"}]}

        data = build_booking_fiscal_data(
            booking=booking,
            invoice=invoice,
            payload=payload,
            tenant_settings_json='{"fiscal":{"issuer_vat":"998877665","series_retail":"ΑΠΥ"}}',
        )
        self.assertEqual(data.issuer_vat, "998877665")
        self.assertEqual(data.series, "ΑΠΥ")
        self.assertEqual(data.document_category, FiscalDocumentCategory.RETAIL_RECEIPT)
        self.assertEqual(data.resolved_payment_method, PlatformPaymentMethod.CASH)
        self.assertEqual(data.gross_amount, Decimal("124.00"))

    def test_stable_serial_number_is_deterministic(self):
        invoice_id = uuid4()
        self.assertEqual(
            stable_serial_number(invoice_id),
            stable_serial_number(invoice_id),
        )

    def test_stable_serial_number_is_sha256_and_in_provider_range(self):
        invoice_id = UUID("12345678-1234-5678-1234-567812345678")
        digest = hashlib.sha256(str(invoice_id).encode("utf-8")).hexdigest()
        expected = int(digest[:16], 16) % 999_999 + 1
        serial = stable_serial_number(invoice_id)
        self.assertEqual(serial, expected)
        self.assertGreaterEqual(serial, 1)
        self.assertLessEqual(serial, 999_999)
        source = __import__("inspect").getsource(stable_serial_number)
        self.assertIn("hashlib.sha256", source)
        self.assertNotIn("hash(str(", source)

    def test_softone_credit_note_requires_credit_series(self):
        settings = '{"fiscal":{"provider":"softone","series_retail":"ΑΠΥ","series_invoice":"ΤΠΥ"}}'
        with self.assertRaises(FiscalAPIError) as ctx:
            resolve_document_series(settings, document_category=FiscalDocumentCategory.CREDIT_NOTE_RETAIL)
        self.assertIn("series_credit_retail", str(ctx.exception))
        with self.assertRaises(FiscalAPIError):
            resolve_document_series(settings, document_category=FiscalDocumentCategory.CREDIT_NOTE_INVOICE)

    def test_softone_credit_note_uses_configured_credit_series(self):
        settings = (
            '{"fiscal":{"provider":"impact","series_retail":"ΑΠΥ","series_invoice":"ΤΠΥ",'
            '"series_credit_retail":"ΠΛΣ","series_credit_invoice":"ΠΛΤ"}}'
        )
        self.assertEqual(
            resolve_document_series(settings, document_category=FiscalDocumentCategory.CREDIT_NOTE_RETAIL),
            "ΠΛΣ",
        )
        self.assertEqual(
            resolve_document_series(settings, document_category=FiscalDocumentCategory.CREDIT_NOTE_INVOICE),
            "ΠΛΤ",
        )

    def test_native_aade_credit_note_does_not_fall_back_to_sales_series(self):
        settings = '{"fiscal":{"provider":"native_aade","series_retail":"ΑΠΥ","series_invoice":"ΤΠΥ"}}'
        self.assertEqual(
            resolve_document_series(settings, document_category=FiscalDocumentCategory.CREDIT_NOTE_RETAIL),
            "ΠΛΣ",
        )
        self.assertEqual(
            resolve_document_series(settings, document_category=FiscalDocumentCategory.CREDIT_NOTE_INVOICE),
            "ΠΛΤ",
        )

    def test_build_booking_fiscal_data_carries_issuer_and_credited_mark(self):
        booking = Booking(
            passenger_name="Maria",
            passenger_email="maria@example.com",
            reference_code="BK-99",
            total_price=Decimal("124"),
            amount_paid=Decimal("124"),
            amount_eur=Decimal("124"),
            payment_status=PaymentStatus.PAID,
            metadata_json={"trip_title": "Μετέωρα", "payment_method": "cash"},
        )
        invoice = FiscalInvoice(
            tenant_id=uuid4(),
            booking_id=uuid4(),
            invoice_kind=FiscalInvoiceKind.CREDIT_NOTE,
            status=FiscalInvoiceStatus.PENDING,
            amount=Decimal("124.00"),
            idempotency_key="idem-credit",
            metadata_json={"credited_mark": "400001234567890"},
        )
        data = build_booking_fiscal_data(
            booking=booking,
            invoice=invoice,
            payload={},
            tenant_settings_json=(
                '{"fiscal":{"provider":"softone","issuer_vat":"094259216",'
                '"series_credit_retail":"ΠΛΣ","series_retail":"ΑΠΥ"}}'
            ),
            tenant_legal_name="Demo Travel SA",
        )
        self.assertEqual(data.issuer_name, "Demo Travel SA")
        self.assertEqual(data.credited_mark, "400001234567890")
        self.assertEqual(data.series, "ΠΛΣ")
        self.assertEqual(data.document_category, FiscalDocumentCategory.CREDIT_NOTE_RETAIL)


class EpsilonTransmissionGuardTests(unittest.IsolatedAsyncioTestCase):
    def _session_bundle(self, *, payload):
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
            payload_json=payload,
        )
        booking = SimpleNamespace(
            id=booking_id,
            reference_code="BK-EPS",
            passenger_name="Maria",
            passenger_email="maria@example.com",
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
        tenant = SimpleNamespace(settings_json='{"fiscal":{"provider":"epsilon"}}')
        submission_result = MagicMock()
        submission_result.scalar_one_or_none.return_value = submission
        booking_result = MagicMock()
        booking_result.scalar_one_or_none.return_value = booking
        invoice_result = MagicMock()
        invoice_result.scalar_one_or_none.return_value = invoice
        tenant_result = MagicMock()
        tenant_result.scalar_one_or_none.return_value = tenant
        session = AsyncMock()
        session.execute = AsyncMock(
            side_effect=[submission_result, booking_result, invoice_result, tenant_result],
        )
        session.flush = AsyncMock()
        return submission_id, session

    async def test_epsilon_retry_passes_existing_smart_doc_id(self):
        submission_id, session = self._session_bundle(
            payload={
                "amount_eur": "10",
                "vat_rate": "24",
                "line_items": [{"description": "Trip"}],
                "provider_document_id": "smart-doc-1",
            }
        )
        factory = MagicMock()
        factory.provider.value = "epsilon"
        factory.issue_invoice = AsyncMock(
            side_effect=FiscalAPIError(
                "already recorded",
                details={"provider_document_id": "smart-doc-1", "retryable": False},
            )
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
            with self.assertRaises(FiscalAPIError):
                await svc.transmit_submission(submission_id)

        fiscal_data = factory.issue_invoice.await_args.args[0]
        self.assertEqual(fiscal_data.provider_document_id, "smart-doc-1")

    async def test_epsilon_non_numeric_mark_is_not_issued(self):
        submission_id, session = self._session_bundle(
            payload={"amount_eur": "10", "vat_rate": "24", "line_items": [{"description": "Trip"}]}
        )
        factory = MagicMock()
        factory.provider.value = "epsilon"
        factory.issue_invoice = AsyncMock(
            return_value={
                "success": True,
                "mark": "1621fa94-3e8e-43a8-b0af-946314e8cfe7",
                "uid": "1621fa94-3e8e-43a8-b0af-946314e8cfe7",
                "document_id": "1621fa94-3e8e-43a8-b0af-946314e8cfe7",
                "provider": "epsilon",
            }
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
            patch(
                "app.services.fiscal_transmission_service._remember_provider_document_id",
                new_callable=AsyncMock,
            ) as remember,
            patch(
                "app.services.fiscal_transmission_service.apply_transmission_result",
                new_callable=AsyncMock,
            ) as apply_result,
        ):
            svc = FiscalTransmissionService(session)
            svc._queue = AsyncMock()
            with self.assertRaises(FiscalAPIError) as ctx:
                await svc.transmit_submission(submission_id)

        self.assertIn("MARK", str(ctx.exception))
        remember.assert_awaited()
        apply_result.assert_not_awaited()
        svc._queue.mark_accepted.assert_not_called()


if __name__ == "__main__":
    unittest.main()
