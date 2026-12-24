"""
Prosvasis GO (ENTERSOFTONE GO) fiscal adapter.

Follows the official ENTERSOFTONE GO API (https://go.s1cloud.net, OpenAPI at
s1sites.s1cloud.net/s1docs/goapi/docs/goapi.json):

* auth: header ``s1code`` = Username, body ``appId`` + ``token`` (per office);
* ``/s1services/set/saldoc`` creates the sales document (SERIES = numeric series id
  of the office's ΑΠΥ / ΤΠΥ series) and returns its id;
* ``/s1services/einvoice`` (key = that id) returns the myDATA MARK, UID and
  authentication code.

Safety rules:
* a document is only reported as issued when Prosvasis returns a real MARK; there is
  no fallback to the booking reference or the provider id;
* when the document was created but the MARK is not there yet, the error carries
  ``provider_document_id`` so the retry only asks /einvoice and never creates a
  second document;
* the API host must be HTTPS on *.s1cloud.net, so office credentials can't be sent
  to another server and the backend can't be pointed at internal addresses;
* credentials are never logged.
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
    format_amount,
    format_amount_float,
)
from travel_platform.compliance.fiscal_mappings import (
    DEFAULT_PROSVASIS_VAT_PROVISIONS,
    DEFAULT_PROSVASIS_VAT_STATUS,
    map_payment_to_prosvasis,
    map_vat_category_to_prosvasis_vat_id,
)
from travel_platform.compliance.fiscal_models import (
    BookingFiscalData,
    FiscalDocumentCategory,
    FiscalProvider,
)
from travel_platform.compliance.fiscal_tenant_config import ProsvasisTenantConfig
from travel_platform.compliance.greek_afm import is_valid_greek_afm, normalize_greek_afm

logger = logging.getLogger(__name__)

DEFAULT_PROSVASIS_API_URL = "https://go.s1cloud.net"
ALLOWED_HOST_SUFFIX = ".s1cloud.net"
PROSVASIS_SET_SALDOC_PATH = "/s1services/set/saldoc"
PROSVASIS_EINVOICE_PATH = "/s1services/einvoice"
PROSVASIS_LIST_CUSTOMER_PATH = "/s1services/list/customer"
PROSVASIS_SET_CUSTOMER_PATH = "/s1services/set/customer"
PROSVASIS_LOCATEINFO = (
    "SALDOC:FINDOC,CMPFINCODE,FINCODE,NETAMNT,VATAMNT,SUMAMNT,TRNDATE,SERIES;"
    "SRVLINES:LINENUM,LINEVAL,PRICE,QTY1;"
    "VATANAL:LINENUM,SUBVAL,VATVAL"
)
INVOICE_CATEGORIES = (FiscalDocumentCategory.INVOICE, FiscalDocumentCategory.CREDIT_NOTE_INVOICE)


def validate_api_url(url: str | None) -> str:
    """Only https://go.s1cloud.net-style hosts; never another server or a private address."""
    raw = (url or DEFAULT_PROSVASIS_API_URL).strip().rstrip("/")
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
            "Prosvasis GO API URL must be https://<name>.s1cloud.net (e.g. https://go.s1cloud.net)",
        )
    return f"https://{host}"


def _series_for(data: BookingFiscalData, config: ProsvasisTenantConfig) -> int:
    category = data.document_category
    if category == FiscalDocumentCategory.RETAIL_RECEIPT:
        return config.series_retail
    if category == FiscalDocumentCategory.INVOICE:
        return config.series_invoice
    credit = (
        getattr(config, "series_credit_invoice", None)
        if category == FiscalDocumentCategory.CREDIT_NOTE_INVOICE
        else getattr(config, "series_credit_retail", None)
    )
    if not credit:
        # Never issue a credit note on a sales series: that would be a second sale in myDATA.
        raise FiscalAPIError(
            "Prosvasis GO: δεν έχει οριστεί σειρά πιστωτικού για το γραφείο",
            details={"provider": FiscalProvider.PROSVASIS.value, "retryable": False},
        )
    return int(credit)


class ProsvasisStrategy:
    def __init__(
        self,
        *,
        api_url: str | None = None,
        timeout: float = 45.0,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._api_url_override = api_url
        self._timeout = timeout
        self._client = client

    # ------------------------------------------------------------------ payloads
    def build_json_payload(
        self,
        data: BookingFiscalData,
        config: ProsvasisTenantConfig,
        *,
        trdr: int | None = None,
    ) -> dict[str, Any]:
        amounts = compute_invoice_amounts(data.gross_amount, data.vat_rate_percent)
        payment_code = map_payment_to_prosvasis(data.resolved_payment_method, config.payment_codes)
        vat_id = map_vat_category_to_prosvasis_vat_id(data.vat_category, data.vat_rate_percent)
        issue_dt = datetime.combine(data.issue_date, datetime.min.time()).strftime("%Y-%m-%d %H:%M:%S")
        remarks = data.line_description or data.booking_reference or "Booking Travel"

        saldoc: dict[str, Any] = {
            "SERIES": _series_for(data, config),
            "BRANCH": config.branch,
            "TRNDATE": issue_dt,
            "TRDR": trdr or config.default_trdr,
            "PAYMENT": payment_code,
            "VATPROVISIONS": DEFAULT_PROSVASIS_VAT_PROVISIONS,
            "VATSTS": DEFAULT_PROSVASIS_VAT_STATUS,
            "NETAMNT": format_amount(amounts.net),
            "VATAMNT": format_amount(amounts.vat),
            "SUMAMNT": format_amount(amounts.gross),
            "REMARKS": remarks,
            "SHIPMENT": 1,
            "SHIPKIND": 200,
        }
        if data.booking_reference:
            saldoc["CMPFINCODE"] = data.booking_reference
        # Official ENTERSOFTONE GO set/saldoc SALDOC fields (goapi.json) do not include a
        # correlated myDATA MARK / credited_mark. Credit notes use the dedicated credit
        # SERIES; the original MARK is already copied into REMARKS via line_description.
        # Do not invent undocumented SALDOC keys such as MARK or credited_mark.
        if data.customer_email:
            saldoc["TRDR_CUSTOMER_EMAIL"] = data.customer_email
        if data.document_category in INVOICE_CATEGORIES:
            if data.counterpart_vat:
                saldoc["TRDR_CUSTOMER_AFM"] = data.counterpart_vat
            if data.counterpart_name:
                saldoc["TRDR_CUSTOMER_NAME"] = data.counterpart_name

        srvline: dict[str, Any] = {
            "LINENUM": data.line_number,
            "COMMENTS": data.line_description or remarks,
            "QTY1": 1,
            "PRICE": format_amount_float(amounts.net),
            "LINEVAL": format_amount_float(amounts.gross),
            "VAT": vat_id,
        }
        if config.service_mtrl_code or data.service_item_code:
            srvline["MTRL_SERVICE_CODE"] = data.service_item_code or config.service_mtrl_code

        return {
            "data": {
                "SALDOC": [saldoc],
                "SRVLINES": [srvline],
                "VATANAL": [
                    {
                        "LINENUM": 1,
                        "VAT": vat_id,
                        "SUBVAL": format_amount_float(amounts.net),
                        "VATVAL": format_amount_float(amounts.vat),
                        "VAT_VAT_PERCNT": float(data.vat_rate_percent),
                    },
                ],
            },
            "appId": config.app_id,
            "locateinfo": PROSVASIS_LOCATEINFO,
            "key": "",
            "token": config.bearer_token,
        }

    @staticmethod
    def build_customer_payload(data: BookingFiscalData, config: ProsvasisTenantConfig) -> dict[str, Any]:
        customer: dict[str, Any] = {"AFM": data.counterpart_vat, "NAME": data.counterpart_name or data.customer_name}
        optional = {
            "ADDRESS": data.counterpart_address,
            "CITY": data.counterpart_city,
            "ZIP": data.counterpart_zip,
            "IRSDATA": data.counterpart_tax_office,
            "EMAIL": data.customer_email,
            "PHONE01": data.customer_phone,
        }
        customer.update({k: v for k, v in optional.items() if v})
        return {"data": {"CUSTOMER": [customer]}, "appId": config.app_id, "key": "", "token": config.bearer_token}

    # ------------------------------------------------------------------ parsing
    @staticmethod
    def _raise_if_failed(payload: Any, what: str) -> dict[str, Any]:
        if not isinstance(payload, dict):
            raise FiscalAPIError(f"Prosvasis GO {what}: non-object JSON response")
        if not payload.get("success"):
            message = payload.get("error") or payload.get("message") or payload.get("caption") or "rejected"
            raise FiscalAPIError(
                f"Prosvasis GO {what}: {str(message)[:300]}",
                details={"provider": FiscalProvider.PROSVASIS.value},
            )
        return payload

    @classmethod
    def parse_saldoc_response(cls, payload: Any) -> str:
        body = cls._raise_if_failed(payload, "set/saldoc")
        document_id = str(body.get("id") or "").strip()
        if not document_id:
            raise FiscalAPIError("Prosvasis GO set/saldoc: response has no document id")
        return document_id

    @classmethod
    def parse_einvoice_response(cls, payload: Any, *, document_id: str) -> FiscalProviderResult:
        body = cls._raise_if_failed(payload, "einvoice")
        info = body.get("data") if isinstance(body.get("data"), dict) else {}
        mark = str(info.get("mark") or "").strip()
        if not mark or not mark.isdigit():
            raise FiscalAPIError(
                "Prosvasis GO: το παραστατικό δημιουργήθηκε αλλά δεν έχει ακόμη ΜΑΡΚ από την ΑΑΔΕ",
                details={
                    "provider": FiscalProvider.PROSVASIS.value,
                    "provider_document_id": document_id,
                    "status": str(info.get("status") or "")[:50],
                    "message": str(info.get("message") or "")[:300],
                    "retryable": True,
                },
            )
        result = build_success_result(
            provider=FiscalProvider.PROSVASIS.value,
            mark=mark,
            uid=str(info.get("uid") or mark),
            document_id=document_id,
            raw={
                # Keep only what we need; the raw myDataResponse XML stays at the provider.
                "series": info.get("series"),
                "number": info.get("number"),
                "dateIssued": info.get("dateIssued"),
                "status": info.get("status"),
            },
        )
        if info.get("authenticationCode"):
            result["authentication_code"] = str(info["authenticationCode"])  # type: ignore[typeddict-unknown-key]
        return result

    # Kept for callers/tests that used the old single-call parser.
    @classmethod
    def parse_response_json(cls, payload: dict[str, Any]) -> FiscalProviderResult:
        document_id = cls.parse_saldoc_response(payload)
        raise FiscalAPIError(
            "Prosvasis GO: MARK must be read from /einvoice",
            details={"provider_document_id": document_id, "retryable": True},
        )

    # ------------------------------------------------------------------ transport
    async def _post(
        self,
        client: httpx.AsyncClient,
        base: str,
        path: str,
        body: dict[str, Any],
        config: ProsvasisTenantConfig,
    ) -> Any:
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "s1code": config.s1code,
        }
        try:
            response = await client.post(f"{base}{path}", json=body, headers=headers)
            response.raise_for_status()
            return response.json()
        except httpx.HTTPStatusError as exc:
            status = exc.response.status_code if exc.response is not None else 0
            raise FiscalAPIError(f"Prosvasis GO HTTP {status} on {path}", details={"status_code": status}) from exc
        except httpx.HTTPError as exc:
            raise FiscalAPIError(f"Prosvasis GO connection error on {path}: {type(exc).__name__}") from exc
        except ValueError as exc:
            raise FiscalAPIError(f"Prosvasis GO returned invalid JSON on {path}") from exc

    async def _resolve_customer(
        self, client: httpx.AsyncClient, base: str, data: BookingFiscalData, config: ProsvasisTenantConfig
    ) -> int:
        """Find the business customer by ΑΦΜ, or create it. Retail receipts use default_trdr."""
        if data.document_category not in INVOICE_CATEGORIES:
            return config.default_trdr
        afm = normalize_greek_afm(data.counterpart_vat)
        if not is_valid_greek_afm(afm):
            raise FiscalAPIError(
                "Τιμολόγιο χωρίς έγκυρο ΑΦΜ πελάτη", details={"retryable": False},
            )
        listing = await self._post(
            client,
            base,
            PROSVASIS_LIST_CUSTOMER_PATH,
            {
                "appId": config.app_id,
                "token": config.bearer_token,
                "filters": f"CUSTOMER.AFM={afm}&CUSTOMER.AFM_TO={afm}",
            },
            config,
        )
        if isinstance(listing, dict) and listing.get("success"):
            for row in listing.get("rows") or []:
                if isinstance(row, list) and row and str(row[0]).startswith("CUSTOMER;"):
                    afm_idx = next(
                        (i for i, f in enumerate(listing.get("fields") or []) if f.get("name") == "CUSTOMER.AFM"),
                        None,
                    )
                    if afm_idx is None or str(row[afm_idx]).strip() == afm:
                        return int(str(row[0]).split(";", 1)[1])
        created = await self._post(
            client, base, PROSVASIS_SET_CUSTOMER_PATH, self.build_customer_payload(data, config), config
        )
        body = self._raise_if_failed(created, "set/customer")
        try:
            return int(body.get("id"))
        except (TypeError, ValueError) as exc:
            raise FiscalAPIError("Prosvasis GO set/customer: response has no customer id") from exc

    async def transmit(
        self,
        data: BookingFiscalData,
        config: ProsvasisTenantConfig,
    ) -> FiscalProviderResult:
        if not config.bearer_token or not config.app_id or not config.s1code:
            raise FiscalAPIError("Prosvasis GO credentials incomplete (Username / App ID / Token)")
        base = validate_api_url(self._api_url_override or getattr(config, "api_url", None))

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self._timeout, follow_redirects=False)
        try:
            document_id = (data.provider_document_id or "").strip()
            if document_id:
                logger.info("Prosvasis GO: retry MARK lookup ref=%s doc=%s", data.booking_reference, document_id)
            else:
                trdr = await self._resolve_customer(client, base, data, config)
                body = self.build_json_payload(data, config, trdr=trdr)
                logger.info("Prosvasis GO set/saldoc ref=%s category=%s", data.booking_reference, data.document_category.value)
                document_id = self.parse_saldoc_response(
                    await self._post(client, base, PROSVASIS_SET_SALDOC_PATH, body, config)
                )
            try:
                einvoice = await self._post(
                    client,
                    base,
                    PROSVASIS_EINVOICE_PATH,
                    {"appId": config.app_id, "key": document_id, "token": config.bearer_token, "service": "einvoice"},
                    config,
                )
            except FiscalAPIError as exc:
                # The document exists at Prosvasis: never create it again on retry.
                details = dict(getattr(exc, "details", None) or {})
                details.update({"provider_document_id": document_id, "retryable": True})
                raise FiscalAPIError(str(exc), details=details) from exc
            return self.parse_einvoice_response(einvoice, document_id=document_id)
        finally:
            if owns_client:
                await client.aclose()
