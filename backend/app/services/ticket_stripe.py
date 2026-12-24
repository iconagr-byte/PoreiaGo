"""Stripe PaymentIntent helpers for B2C ticket checkout."""

from __future__ import annotations

import logging
import os
from decimal import Decimal
from typing import Any

from fastapi import HTTPException, status

logger = logging.getLogger(__name__)


def stripe_secret_key() -> str:
    return (os.getenv("STRIPE_SECRET_KEY") or "").strip()


def stripe_publishable_key() -> str:
    for name in (
        "STRIPE_PUBLISHABLE_KEY",
        "STRIPE_PUBLIC_KEY",
        "VITE_STRIPE_PUBLISHABLE_KEY",
        "VITE_STRIPE_PUBLISHABLE",
    ):
        value = (os.getenv(name) or "").strip()
        if value:
            return value
    return ""


def ticket_card_checkout_ready() -> bool:
    return bool(stripe_secret_key() and stripe_publishable_key())


def ticket_checkout_config() -> dict[str, Any]:
    ready = ticket_card_checkout_ready()
    return {
        "checkout_ready": ready,
        "publishable_key": stripe_publishable_key() if ready else "",
        "currency": "eur",
    }


def _amount_cents(amount_eur: Decimal | float | int) -> int:
    cents = int((Decimal(str(amount_eur)) * Decimal("100")).quantize(Decimal("1")))
    return max(0, cents)


def create_ticket_payment_intent(
    *,
    booking_id: str,
    tenant_id: str,
    amount_eur: Decimal | float,
    reference_code: str,
    payment_plan: str,
    idempotency_key: str | None = None,
) -> dict[str, Any]:
    """Create a live Stripe PaymentIntent. Never returns a demo/fake charge."""
    secret = stripe_secret_key()
    if not secret or not stripe_publishable_key():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Οι πληρωμές με κάρτα δεν είναι διαθέσιμες αυτή τη στιγμή. Επιλέξτε τραπεζική κατάθεση ή μετρητά.",
        )

    amount_cents = _amount_cents(amount_eur)
    if amount_cents <= 0:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Το ποσό πληρωμής πρέπει να είναι μεγαλύτερο από 0.",
        )

    import stripe

    stripe.api_key = secret
    metadata = {
        "booking_id": str(booking_id),
        "tenant_id": str(tenant_id),
        "reference_code": str(reference_code or ""),
        "purpose": "ticket",
        "payment_plan": str(payment_plan or "full"),
    }
    key = idempotency_key or f"ticket-pi:{booking_id}:{amount_cents}"
    try:
        intent = stripe.PaymentIntent.create(
            amount=amount_cents,
            currency="eur",
            metadata=metadata,
            automatic_payment_methods={"enabled": True},
            idempotency_key=key,
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("ticket PaymentIntent failed booking=%s: %s", booking_id, exc)
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            detail="Αποτυχία δημιουργίας πληρωμής κάρτας. Δοκιμάστε ξανά.",
        ) from exc

    pi_id = getattr(intent, "id", None) or (intent.get("id") if isinstance(intent, dict) else None)
    client_secret = getattr(intent, "client_secret", None) or (
        intent.get("client_secret") if isinstance(intent, dict) else None
    )
    return {
        "demo": False,
        "client_secret": client_secret,
        "payment_intent_id": pi_id,
        "amount_cents": amount_cents,
        "amount_eur": float(Decimal(amount_cents) / Decimal("100")),
        "currency": "eur",
        "publishable_key": stripe_publishable_key(),
    }
