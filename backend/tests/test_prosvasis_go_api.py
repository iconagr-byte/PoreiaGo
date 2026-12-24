"""Prosvasis GO (ENTERSOFTONE GO API) adapter: invoice vs receipt, MARK, idempotency, host allowlist."""

from __future__ import annotations

import unittest
from datetime import date
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock

from core.exceptions import FiscalAPIError
from travel_platform.compliance.fiscal_models import (
    BookingFiscalData,
    FiscalDocumentCategory,
    PlatformPaymentMethod,
)
from travel_platform.compliance.fiscal_tenant_config import ProsvasisTenantConfig
from travel_platform.compliance.prosvasis_strategy import ProsvasisStrategy, validate_api_url


def _data(**kw):
    base = dict(
        issuer_vat="123456789",
        series="ΑΠΥ",
        serial_number=1,
        issue_date=date(2026, 12, 12),
        document_category=FiscalDocumentCategory.RETAIL_RECEIPT,
        gross_amount=Decimal("124.00"),
        booking_reference="BK-1",
        payment_method=PlatformPaymentMethod.CREDIT_CARD,
        customer_name="Maria",
        customer_email="maria@example.com",
    )
    base.update(kw)
    return BookingFiscalData(**base)


def _cfg(**kw):
    base = dict(
        api_url="https://go.s1cloud.net",
        app_id="703",
        s1code="user",
        bearer_token="tok",
        series_retail=7001,
        series_invoice=7021,
    )
    base.update(kw)
    return ProsvasisTenantConfig(**base)


def _resp(payload):
    r = MagicMock()
    r.json.return_value = payload
    r.raise_for_status = MagicMock()
    return r


def _client(*payloads):
    c = AsyncMock()
    c.post = AsyncMock(side_effect=[_resp(p) for p in payloads])
    return c


MARK_OK = {"success": True, "data": {"mark": 400000000000123, "uid": "U1", "authenticationCode": "A1"}}


class ProsvasisGoTests(unittest.IsolatedAsyncioTestCase):
    async def test_receipt_uses_retail_series_and_default_customer(self):
        c = _client({"success": True, "id": 10}, MARK_OK)
        result = await ProsvasisStrategy(client=c).transmit(_data(), _cfg())
        body = c.post.await_args_list[0].kwargs["json"]
        self.assertTrue(c.post.await_args_list[0].args[0].endswith("/s1services/set/saldoc"))
        self.assertEqual(body["data"]["SALDOC"][0]["SERIES"], 7001)
        self.assertEqual(body["data"]["SALDOC"][0]["TRDR"], 1)
        self.assertNotIn("TRDR_CUSTOMER_AFM", body["data"]["SALDOC"][0])
        self.assertTrue(c.post.await_args_list[1].args[0].endswith("/s1services/einvoice"))
        self.assertEqual(c.post.await_args_list[1].kwargs["json"]["key"], "10")
        self.assertEqual(result["mark"], "400000000000123")
        self.assertEqual(result["authentication_code"], "A1")

    async def test_invoice_finds_customer_by_afm_and_uses_invoice_series(self):
        listing = {
            "success": True,
            "fields": [{"name": "ZOOMINFO"}, {"name": "CUSTOMER.CODE"}, {"name": "CUSTOMER.AFM"}],
            "rows": [["CUSTOMER;245", "0001", "099999999"]],
        }
        c = _client(listing, {"success": True, "id": 11}, MARK_OK)
        data = _data(
            document_category=FiscalDocumentCategory.INVOICE,
            counterpart_vat="099999999",
            counterpart_name="ACME ΑΕ",
        )
        await ProsvasisStrategy(client=c).transmit(data, _cfg())
        self.assertIn("CUSTOMER.AFM=099999999", c.post.await_args_list[0].kwargs["json"]["filters"])
        saldoc = c.post.await_args_list[1].kwargs["json"]["data"]["SALDOC"][0]
        self.assertEqual(saldoc["SERIES"], 7021)
        self.assertEqual(saldoc["TRDR"], 245)

    async def test_invoice_creates_customer_when_missing(self):
        c = _client(
            {"success": True, "fields": [], "rows": []},
            {"success": True, "id": 300},
            {"success": True, "id": 12},
            MARK_OK,
        )
        data = _data(
            document_category=FiscalDocumentCategory.INVOICE,
            counterpart_vat="099999999",
            counterpart_name="ACME ΑΕ",
            counterpart_tax_office="ΦΑΕ ΑΘΗΝΩΝ",
            counterpart_address="Οδός 1",
        )
        await ProsvasisStrategy(client=c).transmit(data, _cfg())
        cust = c.post.await_args_list[1].kwargs["json"]["data"]["CUSTOMER"][0]
        self.assertEqual(cust["AFM"], "099999999")
        self.assertEqual(cust["IRSDATA"], "ΦΑΕ ΑΘΗΝΩΝ")
        self.assertEqual(c.post.await_args_list[2].kwargs["json"]["data"]["SALDOC"][0]["TRDR"], 300)

    async def test_invoice_without_valid_afm_is_refused(self):
        c = _client()
        data = _data(document_category=FiscalDocumentCategory.INVOICE, counterpart_vat=None)
        with self.assertRaises(FiscalAPIError):
            await ProsvasisStrategy(client=c).transmit(data, _cfg())
        c.post.assert_not_awaited()

    async def test_missing_mark_is_an_error_with_document_id(self):
        c = _client({"success": True, "id": 13}, {"success": True, "data": {"status": "PENDING"}})
        with self.assertRaises(FiscalAPIError) as ctx:
            await ProsvasisStrategy(client=c).transmit(_data(), _cfg())
        self.assertEqual(ctx.exception.details["provider_document_id"], "13")

    async def test_retry_with_document_id_never_creates_a_second_document(self):
        c = _client(MARK_OK)
        result = await ProsvasisStrategy(client=c).transmit(_data(provider_document_id="13"), _cfg())
        self.assertEqual(c.post.await_count, 1)
        self.assertTrue(c.post.await_args_list[0].args[0].endswith("/s1services/einvoice"))
        self.assertEqual(result["document_id"], "13")

    def test_credit_note_payload_does_not_invent_credited_mark_field(self):
        payload = ProsvasisStrategy().build_json_payload(
            _data(
                document_category=FiscalDocumentCategory.CREDIT_NOTE_RETAIL,
                credited_mark="400001234567890",
                line_description="Πιστωτικό — MARK 400001234567890",
            ),
            _cfg(series_credit_retail=7031),
        )
        saldoc = payload["data"]["SALDOC"][0]
        self.assertEqual(saldoc["SERIES"], 7031)
        self.assertIn("400001234567890", saldoc["REMARKS"])
        self.assertNotIn("credited_mark", saldoc)
        self.assertNotIn("MARK", saldoc)
        self.assertNotIn("CORRELATEDMARK", saldoc)

    async def test_credit_note_without_credit_series_is_refused(self):
        c = _client()
        with self.assertRaises(FiscalAPIError):
            await ProsvasisStrategy(client=c).transmit(
                _data(document_category=FiscalDocumentCategory.CREDIT_NOTE_RETAIL), _cfg()
            )
        c.post.assert_not_awaited()

    async def test_credentials_not_sent_to_other_hosts(self):
        c = _client()
        with self.assertRaises(FiscalAPIError):
            await ProsvasisStrategy(client=c).transmit(_data(), _cfg(api_url="https://evil.example.com"))
        c.post.assert_not_awaited()

    def test_api_url_allowlist(self):
        self.assertEqual(validate_api_url("https://go.s1cloud.net/"), "https://go.s1cloud.net")
        for bad in (
            "http://go.s1cloud.net",
            "https://go.s1cloud.net.evil.com",
            "https://user:pw@go.s1cloud.net",
            "https://169.254.169.254",
            "https://go.s1cloud.net:8443",
            "https://go.s1cloud.net/x",
        ):
            with self.assertRaises(FiscalAPIError, msg=bad):
                validate_api_url(bad)


if __name__ == "__main__":
    unittest.main()
