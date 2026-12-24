"""Public ticket checkout — Stripe config + PaymentIntent creation."""

from __future__ import annotations

import logging
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select

from app.api.bookings import _normalize_reference, _resolve_guest_tenant
from app.core.auth_deps import apply_tenant_rls
from app.core.database import AsyncSessionLocal
from app.core.public_rate_limit import enforce_ticket_intent_rate_limit
from app.models.booking import Booking, BookingStatus, PaymentStatus
from app.services.ticket_stripe import create_ticket_payment_intent, ticket_checkout_config

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/payments", tags=["SaaS Ticket Payments"])

CARD_METHODS = frozenset({"card", "credit_card", "stripe", "πιστωτική κάρτα", "credit card"})


class TicketPaymentIntentCreate(BaseModel):
    tenant_id: UUID | None = None
    booking_id: UUID | None = None
    reference_code: str | None = Field(default=None, max_length=32)
    passenger_email: EmailStr


def _is_card_method(raw: str | None) -> bool:
    value = str(raw or "").strip().lower()
    if not value:
        return True
    if value in CARD_METHODS:
        return True
    return "card" in value or "κάρτ" in value or "καρτ" in value


@router.get("/ticket-config")
async def get_ticket_checkout_config():
    """Public — whether card checkout can run, plus the publishable key when ready."""
    return ticket_checkout_config()


@router.post("/ticket-intent")
async def create_ticket_intent(body: TicketPaymentIntentCreate, request: Request):
    """Create a Stripe PaymentIntent for an unpaid ticket booking.

    Amount comes from the booking row (server-quoted fare), never from the client.
    """
    enforce_ticket_intent_rate_limit(request)
    tenant_id = await _resolve_guest_tenant(request, body.tenant_id)
    email = str(body.passenger_email).strip().lower()
    if not body.booking_id and not (body.reference_code or "").strip():
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Απαιτείται booking_id ή reference_code.",
        )

    async with AsyncSessionLocal() as db:
        await apply_tenant_rls(db, tenant_id)
        stmt = select(Booking).where(Booking.tenant_id == tenant_id)
        if body.booking_id:
            stmt = stmt.where(Booking.id == body.booking_id)
        else:
            stmt = stmt.where(Booking.reference_code == _normalize_reference(body.reference_code or ""))
        booking = (await db.execute(stmt)).scalar_one_or_none()
        if not booking:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Η κράτηση δεν βρέθηκε.")
        booked_email = str(booking.passenger_email or "").strip().lower()
        if booked_email != email:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Η κράτηση δεν βρέθηκε.")
        if booking.status in (BookingStatus.CANCELLED, BookingStatus.REFUNDED):
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Η κράτηση έχει ακυρωθεί.")
        if booking.payment_status == PaymentStatus.PAID:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Η κράτηση είναι ήδη εξοφλημένη.")

        meta = dict(booking.metadata_json or {})
        if not _is_card_method(meta.get("payment_method")):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Η κράτηση δεν είναι για πληρωμή με κάρτα.",
            )

        total = Decimal(str(booking.total_price or 0))
        paid = Decimal(str(booking.amount_paid or 0))
        plan = str(meta.get("payment_plan") or "full")
        if plan == "deposit" and paid <= 0:
            due = Decimal(str(meta.get("checkout_amount_due") or 0))
            if due <= 0:
                pct = int(meta.get("deposit_percent") or 30)
                due = (total * Decimal(pct) / Decimal("100")).quantize(Decimal("0.01"))
        else:
            due = max(total - paid, Decimal("0.00"))
        if due <= 0:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Δεν υπάρχει υπόλοιπο προς πληρωμή.")

        intent = create_ticket_payment_intent(
            booking_id=str(booking.id),
            tenant_id=str(tenant_id),
            amount_eur=due,
            reference_code=str(booking.reference_code),
            payment_plan=plan,
        )
        meta["stripe_payment_intent_id"] = intent.get("payment_intent_id")
        meta["checkout_amount_due"] = float(due)
        booking.metadata_json = meta
        booking_id = str(booking.id)
        reference_code = str(booking.reference_code)
        await db.commit()

    return {
        "booking_id": booking_id,
        "reference_code": reference_code,
        "client_secret": intent["client_secret"],
        "payment_intent_id": intent["payment_intent_id"],
        "amount_eur": intent["amount_eur"],
        "amount_cents": intent["amount_cents"],
        "currency": intent["currency"],
        "publishable_key": intent["publishable_key"],
        "payment_status": "pending",
    }
