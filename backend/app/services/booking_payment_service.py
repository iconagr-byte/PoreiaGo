"""
Booking payment capture — Stripe, cash (office/driver), with ACID + fiscal invoicing.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import String, cast, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth_deps import apply_tenant_rls
from app.models.booking import Booking, BookingStatus, PaymentStatus
from app.models.fiscal_invoice import FiscalInvoice, FiscalInvoiceStatus
from app.services.fiscal_invoice_service import FiscalInvoiceService, resolve_invoice_kind
from travel_platform.payments.cash_payment_confirm import CHANNEL_LABELS, CashPaymentChannel

logger = logging.getLogger(__name__)


def _booking_id_eq(booking_id: UUID | str):
    """Match bookings.id whether Contabo stores TEXT or UUID."""
    return cast(Booking.id, String) == str(booking_id)


@dataclass(frozen=True)
class PaymentCaptureResult:
    status: str
    booking_id: UUID | None = None
    fiscal_invoice_id: UUID | None = None
    amount_captured: Decimal | None = None
    payment_status: str | None = None
    stripe_payment_intent_id: str | None = None
    excess_amount: Decimal | None = None
    excess_refund_status: str | None = None


class BookingPaymentService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def handle_payment_intent_succeeded(self, payment_intent: dict) -> PaymentCaptureResult:
        """
        Stripe payment_intent.succeeded handler.

        Partial payment classification (on amount_paid *before* this charge):
        - previous_paid == 0 and balance remains → DOWN_PAYMENT receipt
        - previous_paid == 0 and fully paid in one shot → FULL_PAYMENT receipt
        - previous_paid > 0 and this charge clears total_price → FINAL_SETTLEMENT
        """
        metadata = payment_intent.get("metadata") or {}
        booking_id_raw = metadata.get("booking_id")
        tenant_id_raw = metadata.get("tenant_id")
        if not booking_id_raw or not tenant_id_raw:
            logger.warning(
                "payment_intent.succeeded missing booking/tenant metadata pi=%s",
                payment_intent.get("id"),
            )
            return PaymentCaptureResult(status="ignored_missing_metadata")

        pi_id = str(payment_intent["id"])
        amount_cents = payment_intent.get("amount_received") or payment_intent.get("amount") or 0
        captured = (Decimal(amount_cents) / Decimal(100)).quantize(Decimal("0.01"))

        return await self._capture_payment(
            tenant_id=UUID(str(tenant_id_raw)),
            booking_id=UUID(str(booking_id_raw)),
            amount=captured,
            idempotency_key=f"stripe-pi:{pi_id}",
            stripe_payment_intent_id=pi_id,
            channel="stripe",
            actor_id=None,
            note=None,
        )

    async def record_cash_payment(
        self,
        *,
        tenant_id: UUID,
        booking_id: UUID,
        amount: Decimal,
        channel: CashPaymentChannel,
        idempotency_key: str | None = None,
        actor_id: str | None = None,
        note: str | None = None,
        receipt_number: str | None = None,
    ) -> PaymentCaptureResult:
        key = idempotency_key or f"cash:{channel.value}:{booking_id}:{uuid4().hex[:10]}"
        return await self._capture_payment(
            tenant_id=tenant_id,
            booking_id=booking_id,
            amount=amount.quantize(Decimal("0.01")),
            idempotency_key=key,
            stripe_payment_intent_id=None,
            channel=channel.value,
            actor_id=actor_id,
            note=note,
            receipt_number=receipt_number,
        )

    async def record_bank_deposit(
        self,
        *,
        tenant_id: UUID,
        booking_id: UUID,
        amount: Decimal,
        reference_code: str,
        idempotency_key: str | None = None,
        actor_id: str | None = None,
        note: str | None = None,
    ) -> PaymentCaptureResult:
        ref = reference_code.strip().upper()
        key = idempotency_key or f"bank-deposit:{ref}:{booking_id}"
        return await self._capture_payment(
            tenant_id=tenant_id,
            booking_id=booking_id,
            amount=amount.quantize(Decimal("0.01")),
            idempotency_key=key,
            stripe_payment_intent_id=None,
            channel="bank_transfer",
            actor_id=actor_id,
            note=note or ref,
            receipt_number=None,
        )

    async def _lookup_duplicate(
        self,
        *,
        stripe_payment_intent_id: str | None,
        idempotency_key: str,
    ) -> PaymentCaptureResult | None:
        if stripe_payment_intent_id:
            dup_pi = await self._session.execute(
                select(FiscalInvoice).where(FiscalInvoice.stripe_payment_intent_id == stripe_payment_intent_id),
            )
            duplicate = dup_pi.scalar_one_or_none()
            if duplicate:
                return PaymentCaptureResult(
                    status="duplicate",
                    booking_id=duplicate.booking_id,
                    fiscal_invoice_id=duplicate.id,
                    amount_captured=duplicate.amount,
                    stripe_payment_intent_id=stripe_payment_intent_id,
                )

        dup_key = await self._session.execute(
            select(FiscalInvoice).where(FiscalInvoice.idempotency_key == idempotency_key),
        )
        duplicate_key = dup_key.scalar_one_or_none()
        if duplicate_key:
            return PaymentCaptureResult(
                status="duplicate",
                booking_id=duplicate_key.booking_id,
                fiscal_invoice_id=duplicate_key.id,
                amount_captured=duplicate_key.amount,
                stripe_payment_intent_id=stripe_payment_intent_id,
            )
        return None

    async def _capture_payment(
        self,
        *,
        tenant_id: UUID,
        booking_id: UUID,
        amount: Decimal,
        idempotency_key: str,
        stripe_payment_intent_id: str | None,
        channel: str,
        actor_id: str | None,
        note: str | None,
        receipt_number: str | None = None,
    ) -> PaymentCaptureResult:
        await apply_tenant_rls(self._session, tenant_id)

        booking_result = await self._session.execute(
            select(Booking)
            .where(_booking_id_eq(booking_id), Booking.tenant_id == tenant_id)
            .with_for_update(),
        )
        booking = booking_result.scalar_one_or_none()
        if not booking:
            logger.error("Booking not found booking=%s tenant=%s", booking_id, tenant_id)
            return PaymentCaptureResult(status="booking_not_found")

        duplicate = await self._lookup_duplicate(
            stripe_payment_intent_id=stripe_payment_intent_id,
            idempotency_key=idempotency_key,
        )
        if duplicate:
            return duplicate

        if booking.status in (BookingStatus.CANCELLED, BookingStatus.REFUNDED):
            return PaymentCaptureResult(
                status="booking_cancelled",
                booking_id=booking.id,
                stripe_payment_intent_id=stripe_payment_intent_id,
                amount_captured=amount,
            )

        previous_paid = booking.amount_paid
        stripe_captured = amount
        remaining = max(booking.total_price - previous_paid, Decimal("0")).quantize(Decimal("0.01"))
        captured = stripe_captured
        excess = Decimal("0.00")
        if captured > remaining:
            logger.warning(
                "Overpayment detected booking=%s remaining=%s attempted=%s",
                booking.id,
                remaining,
                captured,
            )
            excess = (captured - remaining).quantize(Decimal("0.01"))
            captured = remaining

        new_paid = (previous_paid + captured).quantize(Decimal("0.01"))

        if captured <= 0:
            excess_status = None
            if stripe_payment_intent_id and stripe_captured > 0:
                excess_status = await self._refund_stripe_excess(
                    booking=booking,
                    payment_intent_id=stripe_payment_intent_id,
                    excess=stripe_captured,
                )
            return PaymentCaptureResult(
                status="nothing_to_capture",
                booking_id=booking.id,
                stripe_payment_intent_id=stripe_payment_intent_id,
                amount_captured=Decimal("0.00"),
                excess_amount=stripe_captured if stripe_payment_intent_id else None,
                excess_refund_status=excess_status,
            )

        invoice_kind = resolve_invoice_kind(
            previous_paid=previous_paid,
            new_paid=new_paid,
            total_price=booking.total_price,
        )

        booking.amount_paid = new_paid
        booking.sync_payment_status()
        if booking.payment_status == PaymentStatus.PAID:
            booking.status = BookingStatus.PAID
        elif booking.payment_status == PaymentStatus.PARTIAL and booking.status == BookingStatus.PENDING:
            booking.status = BookingStatus.CONFIRMED

        meta = dict(booking.metadata_json or {})
        meta["amount_paid"] = float(booking.amount_paid)
        meta["balance_due"] = float(max(booking.total_price - booking.amount_paid, Decimal("0")))
        if stripe_payment_intent_id:
            meta["last_stripe_payment_intent"] = stripe_payment_intent_id
            captured_ids = list(meta.get("captured_stripe_payment_intents") or [])
            if stripe_payment_intent_id not in [
                (row.get("id") if isinstance(row, dict) else row) for row in captured_ids
            ]:
                captured_ids.append(
                    {
                        "id": stripe_payment_intent_id,
                        "amount": float(captured),
                        "stripe_amount": float(stripe_captured),
                    }
                )
            meta["captured_stripe_payment_intents"] = captured_ids
        if channel in (CashPaymentChannel.OFFICE_COUNTER.value, CashPaymentChannel.DRIVER_ON_BUS.value):
            cash_channel = CashPaymentChannel(channel)
            meta["payment_method"] = CHANNEL_LABELS[cash_channel]
            meta["cash_channel"] = channel
            meta["last_cash_collection_at"] = __import__("datetime").datetime.now(
                __import__("datetime").timezone.utc
            ).isoformat()
            if actor_id:
                meta["last_cash_collected_by"] = actor_id
            if receipt_number:
                meta["last_cash_receipt"] = receipt_number
            if note:
                meta["last_cash_note"] = note
        elif channel == "bank_transfer":
            meta["payment_method"] = "Τραπεζική μεταφορά"
            meta["bank_reference"] = note
            meta["bank_deposit_confirmed_at"] = __import__("datetime").datetime.now(
                __import__("datetime").timezone.utc
            ).isoformat()
            if actor_id:
                meta["bank_confirmed_by"] = actor_id
            if note:
                meta["bank_confirm_note"] = note
        booking.metadata_json = meta

        # Never touch booking.fiscal_invoices here — async SQLAlchemy would
        # raise MissingGreenlet / lazy-load IO and surface as HTTP 500.
        count_result = await self._session.execute(
            select(func.count())
            .select_from(FiscalInvoice)
            .where(FiscalInvoice.booking_id == booking.id),
        )
        capture_sequence = int(count_result.scalar_one() or 0) + 1

        fiscal_invoice = FiscalInvoice(
            tenant_id=tenant_id,
            booking_id=booking.id,
            invoice_kind=invoice_kind,
            status=FiscalInvoiceStatus.PENDING,
            amount=captured,
            currency=booking.currency,
            stripe_payment_intent_id=stripe_payment_intent_id,
            idempotency_key=idempotency_key,
            metadata_json={
                "channel": channel,
                "capture_sequence": capture_sequence,
                "actor_id": actor_id,
                "note": note,
                "receipt_number": receipt_number,
                "stripe_captured_amount": float(stripe_captured) if stripe_payment_intent_id else None,
                "excess_amount": float(excess) if excess > 0 else None,
            },
        )
        self._session.add(fiscal_invoice)
        try:
            await self._session.flush()
        except IntegrityError:
            logger.warning(
                "Capture unique constraint race booking=%s pi=%s key=%s — treating as duplicate",
                booking.id,
                stripe_payment_intent_id,
                idempotency_key,
            )
            await self._session.rollback()
            await apply_tenant_rls(self._session, tenant_id)
            duplicate = await self._lookup_duplicate(
                stripe_payment_intent_id=stripe_payment_intent_id,
                idempotency_key=idempotency_key,
            )
            if duplicate:
                return duplicate
            raise

        excess_status = None
        if stripe_payment_intent_id and excess > 0:
            excess_status = await self._refund_stripe_excess(
                booking=booking,
                payment_intent_id=stripe_payment_intent_id,
                excess=excess,
            )

        return PaymentCaptureResult(
            status="captured",
            booking_id=booking.id,
            fiscal_invoice_id=fiscal_invoice.id,
            amount_captured=captured,
            payment_status=booking.payment_status.value,
            stripe_payment_intent_id=stripe_payment_intent_id,
            excess_amount=excess if excess > 0 else None,
            excess_refund_status=excess_status,
        )

    async def _refund_stripe_excess(
        self,
        *,
        booking: Booking,
        payment_intent_id: str,
        excess: Decimal,
    ) -> str:
        from app.services.booking_refund_service import BookingRefundService
        from app.services.ticket_stripe_refund import amount_to_cents

        outcome = await BookingRefundService(self._session).refund_excess_capture(
            payment_intent_id=payment_intent_id,
            excess_cents=amount_to_cents(excess),
            booking_id=booking.id,
        )
        meta = dict(booking.metadata_json or {})
        meta["stripe_excess_refund_status"] = outcome.status
        if outcome.refund_ids:
            existing = list(meta.get("stripe_excess_refund_ids") or [])
            for rid in outcome.refund_ids:
                if rid not in existing:
                    existing.append(rid)
            meta["stripe_excess_refund_ids"] = existing
        if outcome.errors:
            meta["stripe_excess_refund_error"] = "; ".join(outcome.errors)[:500]
            logger.error(
                "ALERT ticket over-capture not refunded booking=%s pi=%s excess=%s errors=%s",
                booking.id,
                payment_intent_id,
                excess,
                outcome.errors,
            )
        booking.metadata_json = meta
        return outcome.status

    async def issue_fiscal_invoice_after_commit(self, fiscal_invoice_id: UUID) -> None:
        svc = FiscalInvoiceService(self._session)
        await svc.issue_to_aade(fiscal_invoice_id)
