"""Map Postgres Booking rows ↔ BackOffice / wallet JSON shape."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from app.models.booking import Booking, BookingStatus, PaymentStatus

try:
    from app.models.fiscal_invoice import FiscalInvoice, FiscalInvoiceKind, FiscalInvoiceStatus
    from app.models.tenant import Tenant
    from app.services.fiscal_invoice_service import build_line_description
    from app.services.fiscal_transmission_service import resolve_issuer_vat
except ImportError:  # pragma: no cover
    FiscalInvoice = Any  # type: ignore
    FiscalInvoiceKind = Any  # type: ignore
    FiscalInvoiceStatus = None  # type: ignore
    Tenant = Any  # type: ignore

GREEK_STATUS: dict[BookingStatus, str] = {
    BookingStatus.PAID: "Επιβεβαιωμένη",
    BookingStatus.CONFIRMED: "Επιβεβαιωμένη",
    BookingStatus.PENDING: "Εκκρεμής",
    BookingStatus.BOARDED: "Ολοκληρώθηκε",
    BookingStatus.CANCELLED: "Ακυρωμένη",
    BookingStatus.REFUNDED: "Ακυρωμένη",
}

STATUS_FROM_GREEK: dict[str, BookingStatus] = {
    "επιβεβαιωμένη": BookingStatus.PAID,
    "confirmed": BookingStatus.CONFIRMED,
    "paid": BookingStatus.PAID,
    "εκκρεμής": BookingStatus.PENDING,
    "pending": BookingStatus.PENDING,
    "ολοκληρώθηκε": BookingStatus.BOARDED,
    "boarded": BookingStatus.BOARDED,
    "checked_in": BookingStatus.BOARDED,
    "ακυρωμένη": BookingStatus.CANCELLED,
    "cancelled": BookingStatus.CANCELLED,
    "refunded": BookingStatus.REFUNDED,
}


def normalize_reference(code: str) -> str:
    c = (code or "").strip().upper().replace(" ", "")
    while c.startswith("B-") and not c.startswith("BK-"):
        c = c[2:]
    if c and not c.startswith("BK-"):
        c = f"BK-{c.removeprefix('BK-').removeprefix('BK')}"
    return c


def local_id_from_reference(reference_code: str) -> str:
    """Canonical ticketing/wallet id: BK-B95F8658 → B-B95F8658 (never B-BK-…)."""
    ref = (reference_code or "").strip().upper().replace(" ", "")
    # Peel accidental B- prefixes so B-BK-HEX and B-B-HEX collapse correctly.
    while ref.startswith("B-") and not ref.startswith("BK-"):
        ref = ref[2:]
    if ref.startswith("BK-"):
        return f"B-{ref[3:]}"
    return f"B-{ref}" if ref else ""


def booking_id_aliases(booking_id: str) -> list[str]:
    """All id forms that may appear in wallet QR, checkout sync, or office sync."""
    raw = (booking_id or "").strip()
    if not raw:
        return []
    upper = raw.upper().replace(" ", "")
    canon = local_id_from_reference(upper)
    pnr = normalize_reference(upper)
    # Bare hex core (Contabo sometimes stores reference_code without BK-/B-).
    core = pnr[3:] if pnr.startswith("BK-") else upper
    while core.startswith("B-") and not core.startswith("BK-"):
        core = core[2:]
    if core.startswith("BK-"):
        core = core[3:]
    candidates = [raw, upper, canon, pnr, core]
    if pnr.startswith("BK-"):
        candidates.append(f"B-{pnr}")  # legacy B-BK-HEX
    if core:
        candidates.append(f"B-{core}")
        candidates.append(f"BK-{core}")
    out: list[str] = []
    seen: set[str] = set()
    for c in candidates:
        if not c or c in seen:
            continue
        seen.add(c)
        out.append(c)
    return out


def build_fiscal_admin_fields(
    booking: Booking,
    invoices: list[FiscalInvoice] | None = None,
) -> dict[str, Any]:
    invs = list(invoices or [])
    issued = [i for i in invs if i.status == FiscalInvoiceStatus.ISSUED]
    failed = [i for i in invs if i.status == FiscalInvoiceStatus.FAILED]
    in_flight = [
        i
        for i in invs
        if i.status in (FiscalInvoiceStatus.PENDING, FiscalInvoiceStatus.QUEUED)
    ]

    marks = [i.aade_mark for i in issued if i.aade_mark]
    primary_mark = booking.fiscal_mark or (marks[-1] if marks else None)

    provider: str | None = None
    for inv in reversed(issued + failed):
        meta = inv.metadata_json or {}
        raw = meta.get("fiscal_provider")
        if raw:
            provider = str(raw)
            break

    if issued:
        fiscal_status = "issued"
    elif in_flight:
        fiscal_status = "pending"
    elif failed:
        fiscal_status = "failed"
    else:
        fiscal_status = None

    receipts = [
        {
            "id": str(inv.id),
            "kind": inv.invoice_kind.value,
            "amount": float(inv.amount),
            "mark": inv.aade_mark,
            "status": inv.status.value,
            "provider": (inv.metadata_json or {}).get("fiscal_provider"),
            "error_message": inv.error_message,
        }
        for inv in invs
    ]

    return {
        "fiscal_mark": primary_mark,
        "fiscal_marks": marks,
        "fiscal_provider": provider,
        "fiscal_status": fiscal_status,
        "fiscal_invoice_count": len(invs),
        "fiscal_receipts": receipts,
    }


def build_fiscal_customer_fields(
    booking: Booking,
    invoices: list[FiscalInvoice] | None = None,
    *,
    tenant: Tenant | None = None,
) -> dict[str, Any]:
    """Customer-safe fiscal snapshot (no internal invoice ids / error details)."""
    admin = build_fiscal_admin_fields(booking, invoices)
    receipts = [
        {
            "kind": r["kind"],
            "amount": r["amount"],
            "mark": r["mark"],
            "status": r["status"],
        }
        for r in admin.get("fiscal_receipts", [])
    ]
    mark = admin.get("fiscal_mark")
    provider = admin.get("fiscal_provider")
    status = admin.get("fiscal_status")
    marks = admin.get("fiscal_marks") or []
    meta = booking.metadata_json if isinstance(booking.metadata_json, dict) else {}
    trip_title = meta.get("trip_title")

    documents: list[dict[str, Any]] = []
    for inv in invoices or []:
        if inv.status != FiscalInvoiceStatus.ISSUED or not inv.aade_mark:
            continue
        inv_meta = inv.metadata_json if isinstance(inv.metadata_json, dict) else {}
        credited_mark = inv_meta.get("credited_mark") if inv.invoice_kind == FiscalInvoiceKind.CREDIT_NOTE else None
        issued_at = inv.updated_at.date().isoformat() if inv.updated_at else None
        documents.append(
            {
                "kind": inv.invoice_kind.value,
                "amount_eur": float(inv.amount),
                "mark": inv.aade_mark,
                "issued_at": issued_at,
                "description": build_line_description(
                    inv.invoice_kind,
                    trip_title,
                    booking.reference_code,
                    credited_mark=str(credited_mark) if credited_mark else None,
                ),
                "is_credit": inv.invoice_kind == FiscalInvoiceKind.CREDIT_NOTE,
            },
        )

    result: dict[str, Any] = {
        "fiscal_mark": mark,
        "fiscalMark": mark,
        "fiscal_marks": marks,
        "fiscalMarks": marks,
        "fiscal_provider": provider,
        "fiscalProvider": provider,
        "fiscal_status": status,
        "fiscalStatus": status,
        "fiscal_receipts": receipts,
        "fiscalReceipts": receipts,
        "fiscal_documents": documents,
        "fiscalDocuments": documents,
    }

    if tenant is not None:
        result.update(
            {
                "issuer_name": tenant.legal_name,
                "issuerName": tenant.legal_name,
                "issuer_vat": resolve_issuer_vat(tenant.settings_json),
                "issuerVat": resolve_issuer_vat(tenant.settings_json),
                "booking_reference": booking.reference_code,
                "bookingReference": booking.reference_code,
                "customer_name": booking.passenger_name,
                "customerName": booking.passenger_name,
                "trip_title": trip_title or "—",
                "tripTitle": trip_title or "—",
            },
        )
    return result


def booking_to_admin_dict(
    booking: Booking,
    *,
    fiscal_invoices: list[FiscalInvoice] | None = None,
) -> dict[str, Any]:
    meta: dict[str, Any] = dict(booking.metadata_json or {})
    created: datetime = booking.created_at
    seats = meta.get("seats") or []
    if not seats and booking.seat_label:
        seats = [s.strip() for s in booking.seat_label.split(",") if s.strip()]

    status = booking.status
    greek_status = GREEK_STATUS.get(status, status.value)
    paid = status in (BookingStatus.PAID, BookingStatus.CONFIRMED, BookingStatus.BOARDED)
    checked_in = bool(meta.get("checked_in")) or status == BookingStatus.BOARDED
    check_in_status = meta.get("check_in_status") or ("CHECKED_IN" if checked_in else "NONE")

    trip_id = (
        meta.get("external_trip_id")
        or meta.get("trip_id")
        or getattr(booking, "trip_id", None)
        or 0
    )
    try:
        if trip_id is not None and trip_id != "":
            trip_id = int(trip_id)
    except (TypeError, ValueError):
        trip_id = trip_id or 0
    total_eur = float(booking.total_price or meta.get("total_eur") or booking.amount_eur or 0)
    # Column wins for money. Never fall back to amount_eur (that invents "fully paid").
    if booking.amount_paid is not None:
        amount_paid = float(booking.amount_paid)
    elif meta.get("amount_paid") is not None:
        amount_paid = float(meta.get("amount_paid") or 0)
    else:
        amount_paid = 0.0
    amount_paid = max(0.0, round(amount_paid, 2))
    # Derive balance from price − paid so wallet and office never disagree on stale meta.
    computed_balance = max(0.0, round(total_eur - amount_paid, 2))
    if meta.get("balance_due") is not None:
        try:
            meta_balance = float(meta.get("balance_due") or 0)
        except (TypeError, ValueError):
            meta_balance = computed_balance
        # Stale metadata after cash/Stripe capture: trust the columns.
        balance_due = (
            computed_balance
            if abs(meta_balance - computed_balance) > 0.009
            else max(0.0, round(meta_balance, 2))
        )
    else:
        balance_due = computed_balance
    payment_plan = meta.get("payment_plan") or ("deposit" if balance_due > 0 else "full")
    deposit_percent = int(meta.get("deposit_percent") or (30 if balance_due > 0 else 0))

    meta_payment_status = str(meta.get("payment_status") or "").strip()
    meta_ps_upper = meta_payment_status.upper()
    # Ignore stale PENDING/UNPAID labels when columns already show a capture.
    meta_looks_unpaid = (not meta_payment_status) or any(
        token in meta_ps_upper for token in ("PENDING", "UNPAID", "ΕΚΚΡΕΜ")
    )
    if balance_due > 0 and amount_paid > 0:
        payment_status = (
            meta_payment_status
            if meta_payment_status and not meta_looks_unpaid
            else f"DEPOSIT {deposit_percent}% (Online)"
        )
    elif balance_due <= 0 and amount_paid > 0:
        payment_status = (
            meta_payment_status
            if meta_payment_status and not meta_looks_unpaid
            else "PAID (SaaS)"
        )
    elif paid and amount_paid <= 0:
        # Status says confirmed but no capture yet — keep pending money signal.
        payment_status = meta_payment_status or status.value.upper()
    elif paid:
        payment_status = meta_payment_status or "PAID (SaaS)"
    else:
        payment_status = meta_payment_status or status.value.upper()

    taxes = float(meta.get("taxes") if meta.get("taxes") is not None else round(total_eur * 0.24, 2))
    base_price = float(
        meta.get("base_price") if meta.get("base_price") is not None else round(total_eur - taxes, 2)
    )

    trip_date = created.strftime("%Y-%m-%d") if created else ""
    trip_time = created.strftime("%H:%M") if created else ""
    dep_raw = meta.get("departure_at")
    if dep_raw:
        try:
            dep = datetime.fromisoformat(str(dep_raw).replace("Z", "+00:00"))
            trip_date = dep.strftime("%Y-%m-%d")
            trip_time = dep.strftime("%H:%M")
        except ValueError:
            pass

    boarding = meta.get("boarding_pass_issued")
    if boarding is None:
        boarding = paid or status in (BookingStatus.CONFIRMED, BookingStatus.PAID, BookingStatus.BOARDED)

    wallet_cid = str(meta.get("wallet_customer_id") or "").strip() or None
    wallet_email = str(meta.get("wallet_customer_email") or "").strip().lower() or None
    account_linked = bool(meta.get("account_linked") or wallet_email)
    result = {
        "id": local_id_from_reference(booking.reference_code),
        "saasBookingId": str(booking.id),
        "syncedToSaas": True,
        "customerName": booking.passenger_name,
        # Prefer SaaS user UUID; fall back to My Wallet CUST-* so office CRM sees who booked.
        "customerId": (
            str(booking.customer_user_id)
            if booking.customer_user_id
            else wallet_cid
        ),
        "tripTitle": meta.get("trip_title") or "—",
        "tripId": trip_id,
        "date": trip_date,
        "time": trip_time,
        "seats": seats,
        "seat": booking.seat_label or ", ".join(seats),
        "price": total_eur,
        "amount": total_eur,
        "amountPaid": amount_paid,
        "balanceDue": balance_due,
        "paymentPlan": payment_plan,
        "depositPercent": deposit_percent if balance_due > 0 else None,
        "balanceDueMethod": meta.get("balance_due_method"),
        "basePrice": base_price,
        "taxes": taxes,
        "status": greek_status,
        "checkInStatus": check_in_status,
        "checkedIn": checked_in,
        "phone": meta.get("phone") or "",
        "email": booking.passenger_email or wallet_email or "",
        "paymentStatus": payment_status,
        "paymentMethod": meta.get("payment_method") or "Online",
        "paymentDate": meta.get("payment_date")
        or (created.strftime("%Y-%m-%d %H:%M:%S") if created and amount_paid > 0 else None),
        "transactionId": meta.get("transaction_id") or f"TXN-{booking.id}",
        "invoiceNumber": meta.get("invoice_number")
        or f"INV-{(booking.reference_code or '').replace('BK-', '')}",
        "pnr": booking.reference_code,
        "ticketRef": meta.get("ticket_ref") or booking.reference_code,
        "boardingPassIssued": bool(boarding),
        "bookingSource": meta.get("source") or "Postgres",
        "agentName": meta.get("agent_name") or "",
        "passenger_vat_id": booking.passenger_vat_id,
        "notes": booking.notes,
        "tenant_id": str(booking.tenant_id) if getattr(booking, "tenant_id", None) else None,
        "tenantId": str(booking.tenant_id) if getattr(booking, "tenant_id", None) else None,
        "accountLinked": account_linked,
        "walletCustomerId": wallet_cid,
        "walletCustomerEmail": wallet_email,
        # Per-seat party for My Wallet multi-QR (keep even if seats[] is incomplete).
        "passengers": meta.get("passengers") or [],
    }
    result.update(build_fiscal_admin_fields(booking, fiscal_invoices))
    return result



def parse_status(value: str | None) -> BookingStatus | None:
    if not value:
        return None
    key = value.strip().lower()
    return STATUS_FROM_GREEK.get(key)


def admin_patch_to_booking_fields(patch: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    meta_patch: dict[str, Any] = {}

    if "status" in patch and patch["status"] is not None:
        parsed = parse_status(str(patch["status"]))
        if parsed:
            out["status"] = parsed

    if patch.get("checkedIn") is not None:
        meta_patch["checked_in"] = bool(patch["checkedIn"])
        if patch["checkedIn"]:
            out["status"] = BookingStatus.BOARDED
            meta_patch["check_in_status"] = patch.get("checkInStatus") or "CHECKED_IN"
        else:
            meta_patch["check_in_status"] = "NONE"

    if patch.get("checkInStatus") is not None:
        meta_patch["check_in_status"] = patch["checkInStatus"]

    for key in ("trip_title", "external_trip_id", "phone", "payment_method", "seats", "payment_status", "bank_account_id"):
        if key in patch and patch[key] is not None:
            meta_patch[key] = patch[key]

    if patch.get("paymentMethod") is not None:
        meta_patch["payment_method"] = patch["paymentMethod"]
    if patch.get("paymentStatus") is not None:
        meta_patch["payment_status"] = patch["paymentStatus"]
    if patch.get("amountPaid") is not None:
        meta_patch["amount_paid"] = float(patch["amountPaid"])
    if patch.get("balanceDue") is not None:
        meta_patch["balance_due"] = float(patch["balanceDue"])
    if patch.get("boardingPassIssued") is not None:
        meta_patch["boarding_pass_issued"] = bool(patch["boardingPassIssued"])

    if patch.get("notes") is not None:
        out["notes"] = patch["notes"]

    if meta_patch:
        out["_metadata_patch"] = meta_patch

    return out


def apply_patch_to_booking(booking: Booking, patch: dict[str, Any]) -> None:
    fields = admin_patch_to_booking_fields(patch)
    meta_patch = fields.pop("_metadata_patch", None)
    for key, value in fields.items():
        setattr(booking, key, value)
    if meta_patch:
        current = dict(booking.metadata_json or {})
        current.update(meta_patch)
        booking.metadata_json = current
    if patch.get("amountPaid") is not None:
        paid = Decimal(str(patch["amountPaid"])).quantize(Decimal("0.01"))
        if paid < 0:
            paid = Decimal("0.00")
        booking.amount_paid = paid
        booking.sync_payment_status()
        current = dict(booking.metadata_json or {})
        current["amount_paid"] = float(paid)
        total = Decimal(str(booking.total_price or 0))
        current["balance_due"] = float(max(total - paid, Decimal("0.00")))
        booking.metadata_json = current


def seed_booking_kwargs(
    *,
    tenant_id: UUID,
    reference_code: str,
    passenger_name: str,
    passenger_email: str,
    amount_eur: float,
    status: BookingStatus,
    trip_title: str,
    external_trip_id: int,
    seat_label: str,
    seats: list[str],
    phone: str = "",
    payment_method: str = "Online",
    checked_in: bool = False,
) -> dict[str, Any]:
    meta = {
        "external_trip_id": external_trip_id,
        "trip_title": trip_title,
        "seats": seats,
        "phone": phone,
        "payment_method": payment_method,
        "source": "seed",
    }
    if checked_in:
        meta["checked_in"] = True
        meta["check_in_status"] = "CHECKED_IN"

    paid_amount = Decimal(str(amount_eur))
    if status in (BookingStatus.PAID, BookingStatus.BOARDED, BookingStatus.CONFIRMED):
        payment_status = PaymentStatus.PAID
        paid_amount = Decimal(str(amount_eur))
    elif status == BookingStatus.PENDING:
        payment_status = PaymentStatus.PENDING
        paid_amount = Decimal("0")
    else:
        payment_status = PaymentStatus.PAID
        paid_amount = Decimal(str(amount_eur))

    return {
        "tenant_id": tenant_id,
        "reference_code": normalize_reference(reference_code),
        "passenger_name": passenger_name,
        "passenger_email": passenger_email,
        "total_price": Decimal(str(amount_eur)),
        "amount_paid": paid_amount,
        "payment_status": payment_status,
        "amount_eur": Decimal(str(amount_eur)),
        "status": status,
        "seat_label": seat_label,
        "metadata_json": meta,
    }

def ensure_booking_from_admin_dict(tenant_id: UUID, data: dict[str, Any]) -> Booking:
    """Build a Postgres Booking row from BackOffice / local cache JSON.

    Used when cash/bank capture runs for an office booking that exists in the
    ticket cache but was never written to Postgres (walk-in / offline create).
    """
    ref_raw = (
        data.get("pnr")
        or data.get("reference_code")
        or data.get("referenceCode")
        or data.get("id")
        or ""
    )
    reference_code = normalize_reference(str(ref_raw))
    total = Decimal(
        str(
            data.get("price")
            if data.get("price") is not None
            else data.get("amount")
            if data.get("amount") is not None
            else data.get("total_eur")
            or 0
        )
    )
    paid = Decimal(
        str(
            data.get("amountPaid")
            if data.get("amountPaid") is not None
            else data.get("amount_paid")
            or 0
        )
    )
    seats = data.get("seats") or []
    if isinstance(seats, str):
        seats = [s.strip() for s in seats.split(",") if s.strip()]
    seat_label = data.get("seat") or data.get("seat_label") or ", ".join(seats) or None
    status_raw = str(data.get("status") or "").strip().lower()
    if status_raw in ("ακυρωμένη", "ακυρωμενη", "cancelled", "refunded"):
        status = BookingStatus.CANCELLED
    elif status_raw in ("ολοκληρώθηκε", "boarded", "checked_in"):
        status = BookingStatus.BOARDED
    elif paid > 0 and paid < total:
        status = BookingStatus.CONFIRMED
    elif paid >= total and total > 0:
        status = BookingStatus.PAID
    else:
        status = BookingStatus.CONFIRMED

    if paid <= 0:
        payment_status = PaymentStatus.PENDING
    elif paid >= total and total > 0:
        payment_status = PaymentStatus.PAID
    else:
        payment_status = PaymentStatus.PARTIAL

    meta = {
        "trip_title": data.get("tripTitle") or data.get("trip_title") or data.get("excursionName"),
        "seats": list(seats),
        "phone": data.get("phone") or "",
        "payment_method": data.get("paymentMethod") or data.get("payment_method"),
        "payment_status": data.get("paymentStatus") or data.get("payment_status"),
        "source": data.get("bookingSource") or data.get("source") or "office_cash_upsert",
        "agent_name": data.get("agentName") or data.get("agent_name"),
        "amount_paid": float(paid),
        "balance_due": float(
            data.get("balanceDue")
            if data.get("balanceDue") is not None
            else max(total - paid, Decimal("0"))
        ),
        "local_id": data.get("id"),
    }
    passengers = data.get("passengers")
    if passengers:
        meta["passengers"] = passengers

    trip_id = _coerce_office_trip_id(data, meta)

    return Booking(
        tenant_id=tenant_id,
        trip_id=trip_id,
        reference_code=reference_code,
        status=status,
        payment_status=payment_status,
        seat_label=seat_label,
        passenger_name=str(
            data.get("customerName")
            or data.get("passenger_name")
            or data.get("passengerName")
            or "Επιβάτης"
        ),
        passenger_email=data.get("email") or data.get("passenger_email") or data.get("passengerEmail"),
        total_price=total,
        amount_paid=paid,
        amount_eur=total,
        metadata_json=meta,
        notes=data.get("notes"),
    )


def _coerce_office_trip_id(data: dict[str, Any], meta: dict[str, Any]) -> int | None:
    """Office / cache trips are integer ids — never UUID."""
    for key in ("tripId", "trip_id", "external_trip_id", "externalTripId"):
        raw = data.get(key)
        if raw is None or raw == "":
            continue
        try:
            value = int(raw)
        except (TypeError, ValueError):
            continue
        if value > 0:
            meta.setdefault("external_trip_id", value)
            return value
    for key in ("external_trip_id", "trip_id"):
        raw = meta.get(key)
        if raw is None or raw == "":
            continue
        try:
            value = int(raw)
        except (TypeError, ValueError):
            continue
        if value > 0:
            meta.setdefault("external_trip_id", value)
            return value
    return None

