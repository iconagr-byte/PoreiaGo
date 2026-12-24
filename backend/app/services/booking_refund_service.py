"""Ticket booking refunds, Stripe charge.refunded / dispute reconciliation."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import String, cast, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth_deps import apply_tenant_rls
from app.models.booking import Booking, BookingStatus
from app.models.fiscal_invoice import FiscalInvoice, FiscalInvoiceKind
from app.services.ticket_stripe_refund import (
    collect_booking_stripe_payment_intent_ids,
    create_idempotent_refund,
    stripe_refunds_configured,
)

logger = logging.getLogger(__name__)


def _booking_id_eq(booking_id: UUID | str):
    return cast(Booking.id, String) == str(booking_id)


@dataclass
class BookingRefundOutcome:
    status: str
    refund_ids: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    amount_paid: Decimal | None = None
    booking_status: str | None = None


class BookingRefundService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def refund_cancelled_booking(self, booking: Booking) -> BookingRefundOutcome:
        """Refund captured Stripe ticket PaymentIntents for a cancelled booking."""
        invoices = await self._invoices_for_booking(booking)
        pi_ids = collect_booking_stripe_payment_intent_ids(booking, invoices)
        paid = Decimal(str(booking.amount_paid or 0)).quantize(Decimal("0.01"))
        meta = dict(booking.metadata_json or {})

        if paid <= 0 and not pi_ids:
            return BookingRefundOutcome(
                status="nothing_to_refund",
                amount_paid=paid,
                booking_status=booking.status.value,
            )

        if not pi_ids:
            meta["refund_pending"] = True
            meta["refund_note"] = "No Stripe PaymentIntent — desk refund required"
            booking.metadata_json = meta
            logger.error(
                "ALERT ticket cancel has captured funds but no Stripe PI booking=%s amount_paid=%s",
                booking.id,
                paid,
            )
            return BookingRefundOutcome(
                status="refund_pending",
                errors=["missing_payment_intent"],
                amount_paid=paid,
                booking_status=booking.status.value,
            )

        if not stripe_refunds_configured():
            meta["refund_pending"] = True
            meta["refund_note"] = "STRIPE_SECRET_KEY unset — desk refund required"
            booking.metadata_json = meta
            logger.error(
                "ALERT ticket cancel refund skipped — Stripe unset booking=%s pis=%s",
                booking.id,
                pi_ids,
            )
            return BookingRefundOutcome(
                status="stripe_unconfigured",
                errors=["stripe_unconfigured"],
                amount_paid=paid,
                booking_status=booking.status.value,
            )

        refund_ids: list[str] = []
        errors: list[str] = []
        for pi_id in pi_ids:
            result = create_idempotent_refund(
                payment_intent_id=pi_id,
                idempotency_key=f"ticket-cancel-refund:{booking.id}:{pi_id}",
                reason="booking_cancelled",
            )
            if result.ok:
                if result.refund_id:
                    refund_ids.append(result.refund_id)
            else:
                errors.append(f"{pi_id}: {result.error or result.skipped or 'refund_failed'}")

        meta["stripe_refund_ids"] = refund_ids
        if errors:
            meta["refund_pending"] = True
            meta["stripe_refund_error"] = "; ".join(errors)[:500]
            booking.metadata_json = meta
            logger.error(
                "ALERT ticket cancel Stripe refund incomplete booking=%s errors=%s",
                booking.id,
                errors,
            )
            return BookingRefundOutcome(
                status="refund_failed",
                refund_ids=refund_ids,
                errors=errors,
                amount_paid=paid,
                booking_status=booking.status.value,
            )

        booking.amount_paid = Decimal("0.00")
        booking.sync_payment_status()
        booking.status = BookingStatus.REFUNDED
        meta["amount_paid"] = 0.0
        meta["balance_due"] = float(booking.total_price or 0)
        meta["refund_pending"] = False
        meta["payment_status"] = "REFUNDED"
        meta.pop("stripe_refund_error", None)
        booking.metadata_json = meta
        await self._session.flush()
        logger.info(
            "Ticket booking refunded booking=%s refunds=%s",
            booking.id,
            refund_ids,
        )
        return BookingRefundOutcome(
            status="refunded",
            refund_ids=refund_ids,
            amount_paid=Decimal("0.00"),
            booking_status=BookingStatus.REFUNDED.value,
        )

    async def refund_late_capture(
        self,
        payment_intent: dict[str, Any],
        *,
        reason: str,
    ) -> BookingRefundOutcome:
        """Refund a PaymentIntent that succeeded after cancel or with nothing left to capture."""
        pi_id = str(payment_intent.get("id") or "").strip()
        amount_cents = int(payment_intent.get("amount_received") or payment_intent.get("amount") or 0)
        if not pi_id:
            logger.error("ALERT late ticket capture missing PaymentIntent id reason=%s", reason)
            return BookingRefundOutcome(status="missing_pi", errors=["missing_payment_intent"])

        result = create_idempotent_refund(
            payment_intent_id=pi_id,
            idempotency_key=f"ticket-late-refund:{pi_id}:{reason}",
            amount_cents=amount_cents if amount_cents > 0 else None,
            reason=reason,
        )
        if result.ok:
            await self._mark_booking_refunded_from_intent(payment_intent)
            return BookingRefundOutcome(
                status="refunded",
                refund_ids=[result.refund_id] if result.refund_id else [],
            )

        logger.error(
            "ALERT late ticket capture refund failed pi=%s reason=%s error=%s",
            pi_id,
            reason,
            result.error or result.skipped,
        )
        return BookingRefundOutcome(
            status="refund_failed",
            errors=[result.error or result.skipped or "refund_failed"],
        )

    async def refund_excess_capture(
        self,
        *,
        payment_intent_id: str,
        excess_cents: int,
        booking_id: UUID | str,
    ) -> BookingRefundOutcome:
        if excess_cents <= 0:
            return BookingRefundOutcome(status="no_excess")
        result = create_idempotent_refund(
            payment_intent_id=payment_intent_id,
            idempotency_key=f"ticket-excess-refund:{payment_intent_id}:{excess_cents}",
            amount_cents=excess_cents,
            reason="over_capture",
        )
        if result.ok:
            logger.warning(
                "Refunded ticket over-capture booking=%s pi=%s excess_cents=%s refund=%s",
                booking_id,
                payment_intent_id,
                excess_cents,
                result.refund_id,
            )
            return BookingRefundOutcome(
                status="excess_refunded",
                refund_ids=[result.refund_id] if result.refund_id else [],
            )
        logger.error(
            "ALERT ticket over-capture refund failed booking=%s pi=%s excess_cents=%s error=%s",
            booking_id,
            payment_intent_id,
            excess_cents,
            result.error or result.skipped,
        )
        return BookingRefundOutcome(
            status="excess_refund_failed",
            errors=[result.error or result.skipped or "refund_failed"],
        )

    async def handle_charge_refunded(self, charge: dict[str, Any]) -> dict[str, Any]:
        pi_id = _payment_intent_id_from_charge(charge)
        charge_id = str(charge.get("id") or "")
        amount_refunded_cents = int(charge.get("amount_refunded") or 0)
        logger.error(
            "ALERT Stripe charge.refunded charge=%s pi=%s amount_refunded_cents=%s",
            charge_id,
            pi_id,
            amount_refunded_cents,
        )
        invoice = await self._invoice_for_payment_intent(pi_id) if pi_id else None
        if not invoice:
            logger.error(
                "ALERT charge.refunded could not match ticket invoice charge=%s pi=%s",
                charge_id,
                pi_id,
            )
            return {"handled": False, "status": "invoice_not_found", "payment_intent_id": pi_id}

        await apply_tenant_rls(self._session, invoice.tenant_id)
        booking = await self._lock_booking(invoice.booking_id, invoice.tenant_id)
        if not booking:
            return {"handled": False, "status": "booking_not_found", "booking_id": str(invoice.booking_id)}

        meta = dict(booking.metadata_json or {})
        seen = list(meta.get("stripe_refunded_charge_ids") or [])
        already = charge_id and charge_id in seen
        refunded_eur = (Decimal(amount_refunded_cents) / Decimal(100)).quantize(Decimal("0.01"))
        previous_paid = Decimal(str(booking.amount_paid or 0)).quantize(Decimal("0.01"))
        invoice_amount = Decimal(str(invoice.amount or 0)).quantize(Decimal("0.01"))
        applied_refund = min(previous_paid, invoice_amount if invoice_amount > 0 else refunded_eur, refunded_eur)
        if not already:
            new_paid = max(previous_paid - applied_refund, Decimal("0.00")).quantize(Decimal("0.01"))
            booking.amount_paid = new_paid
            booking.sync_payment_status()
            if charge_id:
                seen.append(charge_id)
            meta["stripe_refunded_charge_ids"] = seen
            meta["amount_paid"] = float(booking.amount_paid)
            meta["balance_due"] = float(max(booking.total_price - booking.amount_paid, Decimal("0")))
            fully_refunded = bool(charge.get("refunded")) or booking.amount_paid <= 0
            if fully_refunded:
                booking.status = BookingStatus.REFUNDED
                meta["payment_status"] = "REFUNDED"
            booking.metadata_json = meta
            await self._session.flush()
        else:
            fully_refunded = booking.status == BookingStatus.REFUNDED or booking.amount_paid <= 0

        credit_ids: list[str] = []
        if fully_refunded or booking.status in (BookingStatus.CANCELLED, BookingStatus.REFUNDED):
            credit_ids = await self._issue_credit_notes(booking)

        return {
            "handled": True,
            "status": "duplicate" if already else "reconciled",
            "booking_id": str(booking.id),
            "amount_paid": float(booking.amount_paid),
            "booking_status": booking.status.value,
            "credit_invoice_ids": [str(i) for i in credit_ids],
        }

    async def handle_charge_dispute(self, event_type: str, dispute: dict[str, Any]) -> dict[str, Any]:
        dispute_id = str(dispute.get("id") or "")
        status = str(dispute.get("status") or "")
        pi_id = str(dispute.get("payment_intent") or "").strip()
        charge_id = str(dispute.get("charge") or "")
        logger.error(
            "ALERT Stripe %s dispute=%s status=%s pi=%s charge=%s amount=%s",
            event_type,
            dispute_id,
            status,
            pi_id,
            charge_id,
            dispute.get("amount"),
        )
        invoice = await self._invoice_for_payment_intent(pi_id) if pi_id else None
        if not invoice:
            logger.error(
                "ALERT %s could not match ticket invoice dispute=%s pi=%s",
                event_type,
                dispute_id,
                pi_id,
            )
            return {
                "handled": False,
                "status": "invoice_not_found",
                "dispute_id": dispute_id,
                "payment_intent_id": pi_id or None,
            }

        await apply_tenant_rls(self._session, invoice.tenant_id)
        booking = await self._lock_booking(invoice.booking_id, invoice.tenant_id)
        if not booking:
            return {"handled": False, "status": "booking_not_found"}

        meta = dict(booking.metadata_json or {})
        disputes = dict(meta.get("stripe_disputes") or {})
        disputes[dispute_id or charge_id or pi_id] = {
            "event": event_type,
            "status": status,
            "charge": charge_id,
            "payment_intent": pi_id,
            "amount": dispute.get("amount"),
            "reason": dispute.get("reason"),
        }
        meta["stripe_disputes"] = disputes
        meta["stripe_dispute_open"] = status not in ("won", "lost", "warning_closed", "charge_refunded")
        booking.metadata_json = meta

        credit_ids: list[str] = []
        lost = event_type == "charge.dispute.closed" and status in ("lost", "charge_refunded")
        if lost:
            invoice_amount = Decimal(str(invoice.amount or 0)).quantize(Decimal("0.01"))
            previous_paid = Decimal(str(booking.amount_paid or 0)).quantize(Decimal("0.01"))
            booking.amount_paid = max(previous_paid - invoice_amount, Decimal("0.00"))
            booking.sync_payment_status()
            if booking.amount_paid <= 0:
                booking.status = BookingStatus.REFUNDED
                meta["payment_status"] = "REFUNDED"
            meta["amount_paid"] = float(booking.amount_paid)
            booking.metadata_json = meta
            credit_ids = await self._issue_credit_notes(booking)

        await self._session.flush()
        return {
            "handled": True,
            "status": "dispute_lost" if lost else "dispute_recorded",
            "booking_id": str(booking.id),
            "dispute_id": dispute_id,
            "dispute_status": status,
            "credit_invoice_ids": [str(i) for i in credit_ids],
        }

    async def _issue_credit_notes(self, booking: Booking) -> list[UUID]:
        try:
            from app.services.fiscal_credit_note_service import FiscalCreditNoteService

            return await FiscalCreditNoteService(self._session).create_for_cancelled_booking(
                tenant_id=booking.tenant_id,
                booking_id=booking.id,
            )
        except Exception:
            logger.exception(
                "ALERT fiscal credit note issuance failed after refund/dispute booking=%s",
                booking.id,
            )
            meta = dict(booking.metadata_json or {})
            meta["fiscal_credit_note_error"] = "credit_note_failed_after_refund"
            booking.metadata_json = meta
            return []

    async def _mark_booking_refunded_from_intent(self, payment_intent: dict[str, Any]) -> None:
        meta = payment_intent.get("metadata") or {}
        booking_id_raw = meta.get("booking_id")
        tenant_id_raw = meta.get("tenant_id")
        if not booking_id_raw or not tenant_id_raw:
            return
        try:
            tenant_id = UUID(str(tenant_id_raw))
            booking_id = UUID(str(booking_id_raw))
        except ValueError:
            return
        await apply_tenant_rls(self._session, tenant_id)
        booking = await self._lock_booking(booking_id, tenant_id)
        if not booking:
            return
        if booking.status in (BookingStatus.CANCELLED, BookingStatus.REFUNDED):
            booking.amount_paid = Decimal("0.00")
            booking.sync_payment_status()
            booking.status = BookingStatus.REFUNDED
            bmeta = dict(booking.metadata_json or {})
            bmeta["amount_paid"] = 0.0
            bmeta["payment_status"] = "REFUNDED"
            bmeta["late_webhook_refunded"] = True
            booking.metadata_json = bmeta
            await self._session.flush()

    async def _invoice_for_payment_intent(self, payment_intent_id: str) -> FiscalInvoice | None:
        if not payment_intent_id:
            return None
        result = await self._session.execute(
            select(FiscalInvoice).where(FiscalInvoice.stripe_payment_intent_id == payment_intent_id),
        )
        return result.scalar_one_or_none()

    async def _invoices_for_booking(self, booking: Booking) -> list[FiscalInvoice]:
        result = await self._session.execute(
            select(FiscalInvoice)
            .where(
                FiscalInvoice.booking_id == booking.id,
                FiscalInvoice.tenant_id == booking.tenant_id,
                FiscalInvoice.invoice_kind != FiscalInvoiceKind.CREDIT_NOTE,
            )
            .order_by(FiscalInvoice.created_at),
        )
        return list(result.scalars().all())

    async def _lock_booking(self, booking_id: UUID, tenant_id: UUID) -> Booking | None:
        result = await self._session.execute(
            select(Booking)
            .where(_booking_id_eq(booking_id), Booking.tenant_id == tenant_id)
            .with_for_update(),
        )
        return result.scalar_one_or_none()


def _payment_intent_id_from_charge(charge: dict[str, Any]) -> str:
    raw = charge.get("payment_intent")
    if isinstance(raw, dict):
        return str(raw.get("id") or "").strip()
    return str(raw or "").strip()
