"""Stripe PaymentIntent helpers for rental bookings."""

from __future__ import annotations

import logging
import os
from typing import Any

from fastapi import HTTPException, status

logger = logging.getLogger(__name__)

CARD_UNAVAILABLE = (
    "Οι πληρωμές με κάρτα δεν είναι διαθέσιμες αυτή τη στιγμή. "
    "Επιλέξτε τραπεζική κατάθεση ή μετρητά στο γραφείο."
)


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


def rental_card_checkout_ready() -> bool:
    return bool(stripe_secret_key() and stripe_publishable_key())


def rental_checkout_config() -> dict[str, Any]:
    ready = rental_card_checkout_ready()
    return {
        "checkout_ready": ready,
        "publishable_key": stripe_publishable_key() if ready else "",
        "currency": "eur",
    }


def rental_amount_due_now(booking: dict[str, Any]) -> float:
    """Server-side amount to charge now: deposit, full, or remaining balance."""
    total = round(float(booking.get("total_cost") or 0), 2)
    paid = round(float(booking.get("amount_paid") or 0), 2)
    remaining = round(max(0.0, total - paid), 2)
    if remaining <= 0:
        return 0.0
    if paid > 0:
        return remaining

    plan = str(booking.get("payment_plan") or "full").strip().lower() or "full"
    stored = booking.get("amount_due_now")
    stored_due = None
    try:
        if stored not in (None, ""):
            stored_due = round(float(stored), 2)
    except (TypeError, ValueError):
        stored_due = None

    if plan == "deposit":
        try:
            pct = int(booking.get("deposit_percent") or 30)
        except (TypeError, ValueError):
            pct = 30
        pct = max(1, min(pct, 99))
        due = round(total * (pct / 100.0), 2)
        if stored_due is not None and 0 < stored_due <= total:
            due = stored_due
        return min(due, remaining)

    if stored_due is not None and 0 < stored_due <= remaining:
        return stored_due
    return remaining


def _intent_field(intent: Any, name: str, default: Any = None) -> Any:
    if intent is None:
        return default
    if isinstance(intent, dict):
        return intent.get(name, default)
    return getattr(intent, name, default)


def create_rental_payment_intent(
    booking: dict[str, Any],
    tenant_id: str | None = None,
) -> dict[str, Any]:
    """Create a live Stripe PaymentIntent for the amount due now. Never returns a demo charge."""
    from travel_platform.rental import rental_store as store

    if not rental_card_checkout_ready():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=CARD_UNAVAILABLE)

    tid = str(tenant_id or booking.get("tenant_id") or "")
    bid = str(booking.get("id") or "")
    due = rental_amount_due_now(booking)
    amount_cents = max(0, int(round(due * 100)))
    if amount_cents <= 0:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Δεν υπάρχει υπόλοιπο προς πληρωμή.",
        )

    import stripe

    stripe.api_key = stripe_secret_key()
    plan = str(booking.get("payment_plan") or "full")
    metadata = {
        "rental_booking_id": bid,
        "tenant_id": tid,
        "purpose": "rental",
        "payment_plan": plan,
    }
    paid_cents = int(round(float(booking.get("amount_paid") or 0) * 100))
    idempotency_key = f"rental-pi:{bid}:{amount_cents}:{paid_cents}"
    try:
        intent = stripe.PaymentIntent.create(
            amount=amount_cents,
            currency="eur",
            metadata=metadata,
            automatic_payment_methods={"enabled": True},
            idempotency_key=idempotency_key,
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("stripe PaymentIntent failed booking=%s: %s", bid, exc)
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            detail="Αποτυχία δημιουργίας πληρωμής κάρτας. Δοκιμάστε ξανά.",
        ) from exc

    pi_id = _intent_field(intent, "id")
    client_secret = _intent_field(intent, "client_secret")
    if pi_id and bid:
        try:
            store.record_rental_payment_intent(tid, bid, str(pi_id))
        except Exception:
            logger.debug("failed to store payment_intent_id", exc_info=True)
    return {
        "demo": False,
        "client_secret": client_secret,
        "payment_intent_id": pi_id,
        "amount_cents": amount_cents,
        "amount_eur": round(amount_cents / 100.0, 2),
        "currency": "eur",
        "publishable_key": stripe_publishable_key(),
    }


def create_damage_deposit_hold(
    booking: dict[str, Any],
    tenant_id: str | None = None,
) -> dict[str, Any]:
    """Optional separate PaymentIntent for damage deposit (manual capture / hold).

    When Stripe is unavailable, stores pending_hold amount on the booking JSON only.
    """
    from travel_platform.rental import rental_store as store

    secret = stripe_secret_key()
    tid = str(tenant_id or booking.get("tenant_id") or "")
    bid = str(booking.get("id") or "")
    amount = float(booking.get("damage_deposit_eur") or store.DEFAULT_DAMAGE_DEPOSIT_EUR)
    amount_cents = max(0, int(round(amount * 100)))
    if amount_cents <= 0:
        return {"demo": True, "held": False, "amount_cents": 0}

    if not secret:
        try:
            store.patch_booking_fields(
                tid,
                bid,
                {"damage_deposit_status": "pending_hold", "damage_deposit_eur": amount},
            )
        except Exception:
            pass
        return {"demo": True, "held": False, "amount_cents": amount_cents, "pending_hold": True}

    try:
        import stripe

        stripe.api_key = secret
        intent = stripe.PaymentIntent.create(
            amount=amount_cents,
            currency="eur",
            capture_method="manual",
            metadata={
                "rental_booking_id": bid,
                "tenant_id": tid,
                "purpose": "damage_deposit",
            },
            automatic_payment_methods={"enabled": True},
        )
        pi_id = _intent_field(intent, "id")
        client_secret = _intent_field(intent, "client_secret")
        if pi_id:
            store.patch_booking_fields(
                tid,
                bid,
                {
                    "damage_deposit_intent_id": pi_id,
                    "damage_deposit_status": "pending_hold",
                    "damage_deposit_eur": amount,
                },
            )
        return {
            "demo": False,
            "client_secret": client_secret,
            "payment_intent_id": pi_id,
            "amount_cents": amount_cents,
            "currency": "eur",
        }
    except Exception as exc:
        logger.warning("damage deposit PI failed booking=%s: %s", bid, exc)
        store.patch_booking_fields(
            tid,
            bid,
            {"damage_deposit_status": "pending_hold", "damage_deposit_eur": amount},
        )
        return {"demo": True, "held": False, "amount_cents": amount_cents, "error": str(exc)}
