"""Tests for fiscal transmission service helpers."""

from __future__ import annotations

import hashlib
import unittest
from datetime import date
from decimal import Decimal
from uuid import UUID, uuid4

from app.models.booking import Booking, PaymentStatus
from app.models.fiscal_invoice import FiscalInvoice, FiscalInvoiceKind, FiscalInvoiceStatus
from app.services.fiscal_transmission_service import (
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


if __name__ == "__main__":
    unittest.main()
