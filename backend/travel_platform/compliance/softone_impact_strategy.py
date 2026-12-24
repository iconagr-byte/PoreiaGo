"""
SoftOne / Impact eINVOICING adapter (shared EliseCore JSON API).

Auth: POST /Authentication/login {vat, key} → accessToken
Send: POST /Invoice/json?sendMethod=A  Authorization: Bearer …

Docs: https://developers.s1ecos.com/
"""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

import httpx

from core.exceptions import FiscalAPIError
from travel_platform.compliance.fiscal_common import (
    FiscalProviderResult,
    build_success_result,
    compute_invoice_amounts,
    format_amount_float,
)
from travel_platform.compliance.fiscal_models import (
    BookingFiscalData,
    FiscalDocumentCategory,
    FiscalProvider,
    PlatformPaymentMethod,
)
from travel_platform.compliance.fiscal_tenant_config import EinvoicingTenantConfig

logger = logging.getLogger(__name__)

SOFTONE_DEFAULT_API_URL = "https://einvoice.s1ecos.gr"
IMPACT_DEFAULT_API_URL = "https://einvoiceapi.impact.gr"
SOFTONE_ALLOWED_HOSTS = frozenset({"einvoice.s1ecos.gr", "einvoice-demo.s1ecos.gr"})
IMPACT_ALLOWED_HOSTS = frozenset({"einvoiceapi.impact.gr", "einvoiceapiuat.impact.gr"})

_PAYMENT_CODES: dict[PlatformPaymentMethod, tuple[str, int]] = {
    PlatformPaymentMethod.CASH: ("ΜΕΤΡΗΤΑ", 3),
    PlatformPaymentMethod.CREDIT_CARD: ("ΚΑΡΤΑ", 7),
    PlatformPaymentMethod.BANK_TRANSFER: ("ΤΡΑΠΕΖΙΚΗ ΚΑΤΑΘΕΣΗ", 1),
    PlatformPaymentMethod.PAYPAL: ("WEB", 5),
    PlatformPaymentMethod.ON_CREDIT: ("ΕΠΙ ΠΙΣΤΩΣΕΙ", 5),
    PlatformPaymentMethod.ESHOP: ("WEB BANKING", 5),
}


def default_einvoicing_api_url(provider: str) -> str:
    return IMPACT_DEFAULT_API_URL if str(provider or "").strip().lower() == "impact" else SOFTONE_DEFAULT_API_URL


def allowed_einvoicing_hosts(provider: str) -> frozenset[str]:
    return IMPACT_ALLOWED_HOSTS if str(provider or "").strip().lower() == "impact" else SOFTONE_ALLOWED_HOSTS


def validate_einvoicing_api_url(provider: str, url: str | None) -> str:
    """HTTPS allowlist for SoftOne / Impact — blocks SSRF and API-key exfiltration."""
    provider_key = str(provider or "").strip().lower()
    if provider_key not in ("softone", "impact"):
        raise ValueError("Υποστηρίζονται μόνο softone και impact για έλεγχο API URL")
    raw = (url or default_einvoicing_api_url(provider_key)).strip().rstrip("/")
    parts = urlsplit(raw)
    host = (parts.hostname or "").lower()
    allowed = allowed_einvoicing_hosts(provider_key)
    if (
        parts.scheme != "https"
        or parts.username
        or parts.password
        or parts.port not in (None, 443)
        or parts.path not in ("", "/")
        or parts.query
        or host not in allowed
    ):
        allowed_txt = ", ".join(f"https://{item}" for item in sorted(allowed))
        raise ValueError(f"Το API URL του {provider_key} πρέπει να είναι ένα από: {allowed_txt}")
    return f"https://{host}"


def _numeric_mark(value: str | None) -> int | None:
    raw = str(value or "").strip()
    if raw.isdigit():
        return int(raw)
    return None


def resolve_einvoicing_issuer_name(
    config: EinvoicingTenantConfig,
    data: BookingFiscalData,
) -> str:
    """Issuer RegisteredName: provider setting, then office legal name. Never the customer."""
    issuer_name = str(config.issuer_name or data.issuer_name or "").strip()
    if not issuer_name:
        raise FiscalAPIError(
            "Λείπει η επωνυμία εκδότη για SoftOne/Impact. "
            "Συμπληρώστε την επωνυμία στις ρυθμίσεις παρόχου ή την επωνυμία του γραφείου.",
            details={"retryable": False, "missing": "issuer_name"},
        )
    return issuer_name


class SoftOneImpactStrategy:
    """SoftOne eINVOICING + Impact EINVOICING (same API family)."""

    def __init__(
        self,
        *,
        provider: FiscalProvider,
        timeout: float = 45.0,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        if provider not in (FiscalProvider.SOFTONE, FiscalProvider.IMPACT):
            raise ValueError(f"Unsupported einvoicing provider: {provider}")
        self._provider = provider
        self._timeout = timeout
        self._client = client

    def build_json_payload(
        self,
        data: BookingFiscalData,
        config: EinvoicingTenantConfig,
    ) -> dict[str, Any]:
        amounts = compute_invoice_amounts(data.gross_amount, data.vat_rate_percent)
        is_retail = data.document_category in (
            FiscalDocumentCategory.RETAIL_RECEIPT,
            FiscalDocumentCategory.CREDIT_NOTE_RETAIL,
        )
        is_credit = data.document_category in (
            FiscalDocumentCategory.CREDIT_NOTE_RETAIL,
            FiscalDocumentCategory.CREDIT_NOTE_INVOICE,
        )
        invoice_type_code = data.invoice_type
        if is_retail and not is_credit:
            invoice_type = "Retail Sales Receipt"
            document_type_code = "RECEIPT"
        elif is_credit and is_retail:
            invoice_type = "Credit Note Retail"
            document_type_code = "CREDIT"
        elif is_credit:
            invoice_type = "Credit Invoice"
            document_type_code = "CREDIT"
        else:
            invoice_type = "Service Rendered Invoice"
            document_type_code = "INVOICE"

        pay_label, pay_code = _PAYMENT_CODES.get(
            data.resolved_payment_method,
            ("ΜΕΤΡΗΤΑ", 3),
        )
        issued_at = datetime.combine(data.issue_date, datetime.min.time()).strftime("%Y-%m-%dT%H:%M:%S")
        issuer_name = resolve_einvoicing_issuer_name(config, data)
        counterpart_name = (data.counterpart_name or data.customer_name or "Πελάτης").strip()
        correlated_mark = _numeric_mark(data.credited_mark) if is_credit else None
        item_code = (config.item_code or data.service_item_code or "TRAVEL").strip()
        vat_pct = float(data.vat_rate_percent)
        vat_label = f"{int(vat_pct) if vat_pct == int(vat_pct) else vat_pct}%"

        issuer: dict[str, Any] = {
            "RegisteredName": issuer_name,
            "Vat": f"EL{data.issuer_vat}",
            "BranchCode": int(config.branch_code if config.branch_code is not None else data.issuer_branch or 0),
            "Address": {"CountryCode": data.issuer_country or "GR"},
        }
        counterparty: dict[str, Any] = {
            "RegisteredName": counterpart_name,
            "BranchCode": 0,
            "Address": {"CountryCode": data.counterpart_country or "GR"},
        }
        if data.counterpart_vat:
            counterparty["Vat"] = f"EL{data.counterpart_vat}"
        if data.customer_phone:
            counterparty["Phones"] = [str(data.customer_phone)]

        emails: list[str] = []
        if data.customer_email:
            emails.append(str(data.customer_email).strip())

        payload: dict[str, Any] = {
            "IAPRSignPolicy": 2,
            "CurrencyCode": data.currency or "EUR",
            "InvoiceType": invoice_type,
            "InvoiceTypeCode": invoice_type_code,
            "DocumentType": invoice_type,
            "DocumentTypeCode": document_type_code,
            "Series": str(data.series or "0"),
            "Number": str(data.serial_number),
            "DateIssued": issued_at,
            "Issuer": issuer,
            "CounterParty": counterparty,
            "DistributionDetails": {
                "InternalDocumentId": data.booking_reference or f"{data.series}-{data.serial_number}",
            },
            "PaymentDetails": {
                "PaymentMethods": [
                    {
                        "PaymentMethodType": pay_label,
                        "PaymentMethodTypeCode": pay_code,
                        "amount": format_amount_float(data.resolved_payment_amount),
                    }
                ]
            },
            "AdditionalDetails": {
                "TransmissionMethod": "A",
                "AvoidEmailGrouping": False,
                "accountingDepartmentEmails": emails,
            },
            "Details": [
                {
                    "LineNo": 1,
                    "Code": item_code,
                    "Descriptions": [data.line_description or "Υπηρεσία μεταφοράς / ενοικίασης"],
                    "MeasurementUnit": "ΤΕΜ",
                    "MeasurementUnitCode": 1,
                    "Quantity": 1,
                    "UnitPrice": format_amount_float(amounts.net),
                    "NetTotal": format_amount_float(amounts.net),
                    "Total": format_amount_float(amounts.gross),
                    "VATTotal": format_amount_float(amounts.vat),
                    "VatCategory": vat_label,
                    "VatCategoryCode": int(data.vat_category or 1),
                    "IsInformative": False,
                    "IsHidden": False,
                    "RecordTypeCode": 0,
                    "IncomeClassification": {
                        "ClassificationTypeCode": data.income_classification_type or "E3_561_003",
                        "ClassificationCategoryCode": data.income_classification_category or "category1_1",
                    },
                }
            ],
            "Summaries": {
                "TotalNetAmount": format_amount_float(amounts.net),
                "TotalVATAmount": format_amount_float(amounts.vat),
                "TotalGrossValue": format_amount_float(amounts.gross),
            },
            "VatAnalysis": [
                {
                    "Name": vat_label,
                    "Percentage": vat_pct,
                    "VatAmount": format_amount_float(amounts.vat),
                    "UnderlyingValue": format_amount_float(amounts.net),
                }
            ],
            "IsDelayedCode": 0,
        }
        if correlated_mark is not None:
            # EliseCore CorrelatedInvoices: list of original myDATA MARKs (int64).
            payload["CorrelatedInvoices"] = [correlated_mark]
        return payload

    @classmethod
    def parse_response_json(cls, payload: Any, *, provider: str) -> FiscalProviderResult:
        if not isinstance(payload, dict):
            raise FiscalAPIError(f"{provider} returned unexpected response type")
        if payload.get("success") is False:
            raise FiscalAPIError(
                str(payload.get("message") or payload.get("errorMessage") or "einvoicing failed"),
                details={"provider": provider, "raw": payload},
            )
        mark = payload.get("mark") or payload.get("Mark")
        uid = payload.get("uid") or payload.get("UID") or ""
        if mark is None or str(mark).strip() == "":
            raise FiscalAPIError(f"{provider} response missing MARK", details={"raw": payload})
        return build_success_result(
            provider=provider,
            mark=str(mark),
            uid=str(uid or mark),
            document_id=str(uid or mark),
            raw=payload,
        )

    def _validated_api_url(self, config: EinvoicingTenantConfig) -> str:
        try:
            return validate_einvoicing_api_url(self._provider.value, config.api_url)
        except ValueError as exc:
            raise FiscalAPIError(str(exc), details={"provider": self._provider.value, "retryable": False}) from exc

    async def _login(self, client: httpx.AsyncClient, config: EinvoicingTenantConfig, issuer_vat: str) -> str:
        base = self._validated_api_url(config)
        url = f"{base}/Authentication/login"
        body = {"vat": issuer_vat if issuer_vat.startswith("EL") else f"EL{issuer_vat}", "key": config.api_key}
        # Some tenants store bare AFM without EL — API accepts both; try EL-prefixed first.
        response = await client.post(url, json=body, headers={"Content-Type": "application/json", "Accept": "application/json"})
        if response.status_code >= 400:
            # retry bare vat
            body["vat"] = issuer_vat.replace("EL", "", 1) if issuer_vat.startswith("EL") else issuer_vat
            response = await client.post(url, json=body, headers={"Content-Type": "application/json", "Accept": "application/json"})
        if response.status_code >= 400:
            try:
                problem = response.json()
            except Exception:
                problem = {"message": response.text}
            raise FiscalAPIError(
                f"{self._provider.value} login failed: {problem.get('message') or response.status_code}",
                details={"provider": self._provider.value, "status": response.status_code, "raw": problem},
            )
        data = response.json()
        token = data.get("accessToken") or data.get("access_token")
        if not token:
            raise FiscalAPIError(f"{self._provider.value} login missing accessToken")
        return str(token)

    async def test_login(self, config: EinvoicingTenantConfig, issuer_vat: str) -> dict[str, Any]:
        """Validate API URL + key against /Authentication/login (no invoice issued)."""
        if not config.api_key:
            raise FiscalAPIError(f"{self._provider.value} API key missing")
        if not config.api_url:
            raise FiscalAPIError(f"{self._provider.value} API URL missing")
        api_url = self._validated_api_url(config)
        vat = str(issuer_vat or "").strip()
        if not vat:
            raise FiscalAPIError("Issuer VAT (ΑΦΜ) required for provider login")

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self._timeout)
        try:
            token = await self._login(client, config, vat)
            return {
                "ok": True,
                "provider": self._provider.value,
                "api_url": api_url,
                "token_received": bool(token),
                "message": "Επιτυχής σύνδεση στον πάροχο",
            }
        finally:
            if owns_client:
                await client.aclose()

    async def transmit(
        self,
        data: BookingFiscalData,
        config: EinvoicingTenantConfig,
    ) -> FiscalProviderResult:
        if not config.api_key:
            raise FiscalAPIError(f"{self._provider.value} API key missing")
        if not config.api_url:
            raise FiscalAPIError(f"{self._provider.value} API URL missing")
        api_url = self._validated_api_url(config)

        payload = self.build_json_payload(data, config)
        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self._timeout)
        try:
            token = await self._login(client, config, data.issuer_vat)
            url = f"{api_url}/Invoice/json"
            headers = {
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Authorization": f"Bearer {token}",
                "APIKey": config.api_key,
            }
            logger.info("%s Invoice/json → %s series=%s aa=%s", self._provider.value, url, data.series, data.serial_number)
            response = await client.post(url, params={"sendMethod": "A"}, json=payload, headers=headers)
            try:
                body = response.json()
            except Exception:
                body = {"message": response.text}
            if response.status_code >= 400 and response.status_code != 201:
                raise FiscalAPIError(
                    str(body.get("message") or body.get("errorMessage") or f"HTTP {response.status_code}"),
                    details={"provider": self._provider.value, "status": response.status_code, "raw": body},
                )
            return self.parse_response_json(body, provider=self._provider.value)
        finally:
            if owns_client:
                await client.aclose()
