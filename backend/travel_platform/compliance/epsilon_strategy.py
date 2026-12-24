"""
Epsilon Smart fiscal adapter — e-Shop InsertDocuments API.

Official contract (Epsilon Smart e-Shop API manual):
* auth is a JWT Bearer from myAccount LoginToSubscription; the JWT expires in 30 minutes
  and this adapter has no login/refresh flow — offices paste a static JWT;
* InsertDocuments returns EshopApiDocRel {RefDocCode, SmartDocId, ErrorMessage} and
  never a myDATA MARK. MARK is assigned later inside Epsilon Smart after myDATA
  transmission;
* EshopSale has no credit-note type, no credited MARK, and IsRetail is only 0/1.

Safety rules:
* a document is only reported as issued when a real numeric myDATA MARK is present;
  SmartDocId is stored as provider_document_id, never as MARK;
* credit notes are refused — sending them as a sale would create a duplicate sale;
* if SmartDocId is already recorded, a retry never posts InsertDocuments again;
* smart_url must be HTTPS on *.epsilonnet.gr so the JWT cannot be sent elsewhere;
* the e-Shop API uses Authorization: Bearer only (no Ocp-Apim / X-Subscription-Key).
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
    deep_find_first,
    format_amount_float,
)
from travel_platform.compliance.fiscal_mappings import (
    map_payment_to_epsilon,
    map_vat_category_to_epsilon_status,
)
from travel_platform.compliance.fiscal_models import (
    BookingFiscalData,
    FiscalDocumentCategory,
    FiscalProvider,
)
from travel_platform.compliance.fiscal_tenant_config import EpsilonTenantConfig

logger = logging.getLogger(__name__)

DEFAULT_EPSILON_SMART_URL = "https://epsilonsmart.epsilonnet.gr"
ALLOWED_HOST_SUFFIX = ".epsilonnet.gr"
EPSILON_INSERT_DOCUMENTS_PATH = "api/Eshop/InsertDocuments"
CREDIT_NOTE_CATEGORIES = (
    FiscalDocumentCategory.CREDIT_NOTE_RETAIL,
    FiscalDocumentCategory.CREDIT_NOTE_INVOICE,
)
_MARK_KEYS = {"Mark", "mark", "MyDataMark", "myDataMark", "AadeMark"}


def validate_smart_url(url: str | None) -> str:
    """Only https://*.epsilonnet.gr hosts; never another server or a private address."""
    raw = (url or DEFAULT_EPSILON_SMART_URL).strip().rstrip("/")
    parts = urlsplit(raw)
    host = (parts.hostname or "").lower()
    if (
        parts.scheme != "https"
        or parts.username
        or parts.password
        or parts.port not in (None, 443)
        or parts.path not in ("", "/")
        or parts.query
        or not (host == ALLOWED_HOST_SUFFIX[1:] or host.endswith(ALLOWED_HOST_SUFFIX))
    ):
        raise FiscalAPIError(
            "Epsilon Smart URL πρέπει να είναι https://<name>.epsilonnet.gr "
            "(π.χ. https://epsilonsmart.epsilonnet.gr)",
        )
    return f"https://{host}"


def _numeric_mark(value: Any) -> str | None:
    text = str(value or "").strip()
    return text if text.isdigit() else None


class EpsilonStrategy:
    def __init__(
        self,
        *,
        timeout: float = 45.0,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._timeout = timeout
        self._client = client

    def build_json_payload(
        self,
        data: BookingFiscalData,
        config: EpsilonTenantConfig,
    ) -> list[dict[str, Any]]:
        if data.document_category in CREDIT_NOTE_CATEGORIES:
            raise FiscalAPIError(
                "Epsilon Smart e-Shop API δεν υποστηρίζει πιστωτικά. "
                "Εκδώστε το πιστωτικό απευθείας στο Epsilon Smart — "
                "η αποστολή ως πώληση θα δημιουργούσε διπλή πώληση στο myDATA.",
                details={
                    "provider": FiscalProvider.EPSILON.value,
                    "retryable": False,
                    "unsupported": "credit_note",
                },
            )
        amounts = compute_invoice_amounts(data.gross_amount, data.vat_rate_percent)
        is_retail = data.document_category == FiscalDocumentCategory.RETAIL_RECEIPT
        payment_method = map_payment_to_epsilon(data.resolved_payment_method)
        vat_status = map_vat_category_to_epsilon_status(data.vat_category)
        item_code = (
            (config.retail_item_code if is_retail else config.wholesale_item_code)
            or data.service_item_code
            or "TRAVEL-TICKET"
        )
        ref_code = data.booking_reference or f"{data.series}-{data.serial_number}"
        doc_dt = datetime.combine(data.issue_date, datetime.min.time()).strftime("%Y-%m-%dT%H:%M:%S.000")

        line: dict[str, Any] = {
            "ItemCode": item_code,
            "VATPercent": float(data.vat_rate_percent),
            "Qty": 1,
            "VATVal": format_amount_float(amounts.vat),
        }
        if is_retail:
            line["Price"] = format_amount_float(amounts.gross)
            line["TotalVal"] = format_amount_float(amounts.gross)
        else:
            line["Price"] = format_amount_float(amounts.net)
            line["NetVal"] = format_amount_float(amounts.net)

        document: dict[str, Any] = {
            "DocDateTime": doc_dt,
            "IsRetail": 1 if is_retail else 0,
            "VatStatus": vat_status,
            "RefDocCode": ref_code,
            "PaymentMethod": payment_method,
            "Justification": data.line_description or "Booking Travel ticket",
            "Lines": [line],
        }

        if data.customer_name:
            document["CustName"] = data.customer_name
        elif not is_retail:
            document["CustName"] = data.counterpart_name or "Booking customer"
        else:
            document["CustName"] = data.counterpart_name or "Λιανική πώληση"

        if data.counterpart_vat:
            document["CustTIN"] = data.counterpart_vat
        if data.customer_email:
            document["CustEmail"] = data.customer_email
        if data.customer_phone:
            document["CustPhone1"] = data.customer_phone

        return [document]

    @classmethod
    def parse_response_json(cls, payload: Any, *, ref_doc_code: str) -> FiscalProviderResult:
        relations: list[dict[str, Any]]
        if isinstance(payload, list):
            relations = [item for item in payload if isinstance(item, dict)]
        elif isinstance(payload, dict):
            api_result = payload.get("ApiResult")
            if isinstance(api_result, list):
                relations = [item for item in api_result if isinstance(item, dict)]
            else:
                relations = [payload]
        else:
            raise FiscalAPIError("Epsilon Smart returned an unexpected response type")

        matched = next(
            (rel for rel in relations if str(rel.get("RefDocCode") or "") == ref_doc_code),
            relations[0] if relations else None,
        )
        if not matched:
            raise FiscalAPIError("Epsilon Smart response missing document relation")

        error_message = matched.get("ErrorMessage")
        if error_message:
            raise FiscalAPIError(str(error_message), details={"provider": FiscalProvider.EPSILON.value})

        smart_doc_id = str(
            matched.get("SmartDocId")
            or matched.get("smartDocId")
            or deep_find_first(matched, {"SmartDocId", "DocumentId", "id"})
            or "",
        ).strip()
        mark = _numeric_mark(
            deep_find_first(matched, _MARK_KEYS)
            or deep_find_first(payload if isinstance(payload, dict) else matched, _MARK_KEYS)
        )
        if mark:
            return build_success_result(
                provider=FiscalProvider.EPSILON.value,
                mark=mark,
                uid=smart_doc_id or mark,
                document_id=smart_doc_id or mark,
                raw=matched if isinstance(matched, dict) else {"relations": relations},
            )

        # Official InsertDocuments success body is SmartDocId only — never treat the GUID as MARK.
        if smart_doc_id:
            raise FiscalAPIError(
                "Epsilon Smart δημιούργησε το παραστατικό "
                f"(SmartDocId {smart_doc_id}) αλλά το InsertDocuments δεν επιστρέφει myDATA MARK. "
                "Το MARK εκδίδεται μέσα στο Epsilon Smart μετά τη διαβίβαση. "
                "Μην ξαναστείλετε το παραστατικό — ελέγξτε το MARK στο Epsilon Smart / myDATA.",
                details={
                    "provider": FiscalProvider.EPSILON.value,
                    "provider_document_id": smart_doc_id,
                    "retryable": False,
                    "reconciliation": True,
                },
            )
        raise FiscalAPIError("Epsilon Smart response missing SmartDocId / MARK")

    async def transmit(
        self,
        data: BookingFiscalData,
        config: EpsilonTenantConfig,
    ) -> FiscalProviderResult:
        if data.document_category in CREDIT_NOTE_CATEGORIES:
            raise FiscalAPIError(
                "Epsilon Smart e-Shop API δεν υποστηρίζει πιστωτικά. "
                "Εκδώστε το πιστωτικό απευθείας στο Epsilon Smart — "
                "η αποστολή ως πώληση θα δημιουργούσε διπλή πώληση στο myDATA.",
                details={
                    "provider": FiscalProvider.EPSILON.value,
                    "retryable": False,
                    "unsupported": "credit_note",
                },
            )
        prior_doc_id = (data.provider_document_id or "").strip()
        if prior_doc_id:
            raise FiscalAPIError(
                "Epsilon Smart: το παραστατικό έχει ήδη SmartDocId "
                f"{prior_doc_id}. Το InsertDocuments δεν επιστρέφει MARK και δεν υπάρχει "
                "ασφαλής επανάληψη χωρίς διπλή καταχώρηση. Ελέγξτε το MARK στο Epsilon Smart / myDATA.",
                details={
                    "provider": FiscalProvider.EPSILON.value,
                    "provider_document_id": prior_doc_id,
                    "retryable": False,
                    "reconciliation": True,
                },
            )
        if not config.bearer_token:
            raise FiscalAPIError("Epsilon Smart JWT bearer token missing")

        documents = self.build_json_payload(data, config)
        ref_code = documents[0]["RefDocCode"]
        base = validate_smart_url(config.smart_url)
        url = f"{base}/{EPSILON_INSERT_DOCUMENTS_PATH}"
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Authorization": f"Bearer {config.bearer_token}",
        }

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self._timeout, follow_redirects=False)
        try:
            logger.info("Epsilon Smart InsertDocuments → %s ref=%s", url, ref_code)
            response = await client.post(url, json=documents, headers=headers)
            if response.status_code >= 400:
                try:
                    problem = response.json()
                except ValueError:
                    problem = {"detail": response.text[:1000]}
                api_result = problem.get("ApiResult") if isinstance(problem, dict) else None
                if isinstance(api_result, list) and api_result:
                    return self.parse_response_json(problem, ref_doc_code=ref_code)
                detail = problem.get("detail") or problem.get("title") or response.text[:1000]
                raise FiscalAPIError(
                    f"Epsilon Smart HTTP {response.status_code}: {detail}",
                    details={"status_code": response.status_code},
                )
            payload = response.json()
            return self.parse_response_json(payload, ref_doc_code=ref_code)
        except FiscalAPIError:
            raise
        except httpx.HTTPError as exc:
            raise FiscalAPIError(f"Epsilon Smart HTTP client error: {exc}") from exc
        finally:
            if owns_client:
                await client.aclose()
