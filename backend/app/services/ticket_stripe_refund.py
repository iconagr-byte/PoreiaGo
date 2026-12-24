"""Idempotent Stripe refunds for B2C ticket PaymentIntents."""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Iterable

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class StripeRefundResult:
    ok: bool
    refund_id: str | None = None
    skipped: str | None = None
    error: str | None = None
    already_refunded: bool = False


def stripe_secret_key() -> str:
    return (os.getenv("STRIPE_SECRET_KEY") or "").strip()


def stripe_refunds_configured() -> bool:
    return bool(stripe_secret_key())


def amount_to_cents(amount: Decimal | float | int | str) -> int:
    cents = int((Decimal(str(amount)) * Decimal("100")).quantize(Decimal("1")))
    return max(0, cents)


def refund_already_done(exc: BaseException) -> bool:
    text = str(exc or "").lower()
    return (
        "already been refunded" in text
        or "already refunded" in text
        or "charge_already_refunded" in text
        or "has already been refunded" in text
    )


def collect_booking_stripe_payment_intent_ids(
    booking: Any,
    invoices: Iterable[Any] | None = None,
) -> list[str]:
    """Collect captured ticket PaymentIntent ids from invoices + booking metadata."""
    ids: list[str] = []

    def _add(raw: Any) -> None:
        pid = str(raw or "").strip()
        if pid and pid not in ids:
            ids.append(pid)

    for inv in invoices or []:
        _add(getattr(inv, "stripe_payment_intent_id", None))

    meta = getattr(booking, "metadata_json", None) or {}
    if isinstance(meta, dict):
        _add(meta.get("last_stripe_payment_intent"))
        _add(meta.get("stripe_payment_intent_id"))
        for row in meta.get("captured_stripe_payment_intents") or []:
            if isinstance(row, dict):
                _add(row.get("id"))
            else:
                _add(row)
        for row in meta.get("stripe_refund_ids") or []:
            # refund ids are not PIs — ignore
            _ = row
    return ids


def create_idempotent_refund(
    *,
    payment_intent_id: str,
    idempotency_key: str,
    amount_cents: int | None = None,
    reason: str | None = None,
) -> StripeRefundResult:
    """
    Create a Stripe refund. Safe to call twice with the same idempotency key.

    When Stripe is not configured, returns skipped='stripe_unconfigured' so
    callers can ALERT without crashing a live VPS that has Stripe unset.
    """
    pi_id = str(payment_intent_id or "").strip()
    if not pi_id:
        return StripeRefundResult(ok=False, error="missing_payment_intent_id")

    secret = stripe_secret_key()
    if not secret:
        logger.error(
            "ALERT Stripe refund skipped — STRIPE_SECRET_KEY unset pi=%s key=%s",
            pi_id,
            idempotency_key,
        )
        return StripeRefundResult(ok=False, skipped="stripe_unconfigured", error="stripe_unconfigured")

    import stripe

    stripe.api_key = secret
    kwargs: dict[str, Any] = {
        "payment_intent": pi_id,
        "idempotency_key": idempotency_key,
    }
    if amount_cents is not None:
        if amount_cents <= 0:
            return StripeRefundResult(ok=True, skipped="zero_amount")
        kwargs["amount"] = int(amount_cents)
    if reason:
        kwargs["reason"] = "requested_by_customer"
        kwargs["metadata"] = {"poreiago_reason": str(reason)[:200]}

    try:
        refund = stripe.Refund.create(**kwargs)
        refund_id = getattr(refund, "id", None) or (refund.get("id") if isinstance(refund, dict) else None)
        return StripeRefundResult(ok=True, refund_id=str(refund_id) if refund_id else None)
    except Exception as exc:
        if refund_already_done(exc):
            logger.info("Stripe refund already completed pi=%s key=%s", pi_id, idempotency_key)
            return StripeRefundResult(
                ok=True,
                refund_id=f"already-refunded:{pi_id}",
                already_refunded=True,
            )
        logger.error(
            "ALERT Stripe refund failed pi=%s key=%s amount_cents=%s: %s",
            pi_id,
            idempotency_key,
            amount_cents,
            exc,
        )
        return StripeRefundResult(ok=False, error=str(exc)[:500])
