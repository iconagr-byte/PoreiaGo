"""Stripe checkout webhooks — ticket partial payments and rental PaymentIntents."""

from __future__ import annotations

import logging

import stripe
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, status

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.services.booking_payment_service import BookingPaymentService
from app.services.payment_dispatch import dispatch_fiscal_receipt

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/payments", tags=["SaaS Payments"])

_RENTAL_PURPOSES = frozenset({"rental", "rental_payment", "damage_deposit"})
_HANDLED_PI_EVENTS = frozenset(
    {
        "payment_intent.succeeded",
        "payment_intent.amount_capturable_updated",
    }
)


def _verify_stripe_event(payload: bytes, signature: str) -> dict:
    settings = get_settings()
    secret = settings.stripe_checkout_webhook_secret or settings.stripe_webhook_secret
    if not secret:
        raise ValueError("STRIPE_CHECKOUT_WEBHOOK_SECRET is not configured")
    stripe.api_key = settings.stripe_secret_key
    return stripe.Webhook.construct_event(payload, signature, secret)


def _is_rental_payment_intent(meta: dict) -> bool:
    rental_booking_id = str(meta.get("rental_booking_id") or "").strip()
    purpose = str(meta.get("purpose") or "").strip().lower()
    return bool(rental_booking_id) or purpose in _RENTAL_PURPOSES


def _handle_rental_payment_intent(event_type: str, payment_intent: dict) -> dict:
    """Handle rental PIs exclusively. Never fall through to ticket capture."""
    from travel_platform.rental import rental_store as rental_store

    meta = payment_intent.get("metadata") or {}
    rental_booking_id = str(meta.get("rental_booking_id") or "").strip()
    purpose = str(meta.get("purpose") or "").strip().lower()
    pi_id = str(payment_intent.get("id") or "").strip()
    tid = str(meta.get("tenant_id") or "").strip() or None

    if not rental_booking_id:
        logger.error(
            "ALERT rental webhook missing rental_booking_id pi=%s purpose=%s",
            pi_id,
            purpose,
        )
        return {
            "received": True,
            "handled": False,
            "status": "rental_missing_metadata",
            "payment_intent_id": pi_id or None,
        }

    try:
        if purpose == "damage_deposit":
            if event_type not in (
                "payment_intent.succeeded",
                "payment_intent.amount_capturable_updated",
            ):
                return {
                    "received": True,
                    "handled": False,
                    "status": "rental_damage_deposit_ignored_event",
                    "rental_booking_id": rental_booking_id,
                }
            rental_store.hold_damage_deposit_from_intent(tid, rental_booking_id, pi_id)
            return {
                "received": True,
                "handled": True,
                "status": "rental_damage_deposit_held",
                "rental_booking_id": rental_booking_id,
                "payment_intent_id": pi_id,
            }

        if event_type != "payment_intent.succeeded":
            return {
                "received": True,
                "handled": False,
                "status": "rental_ignored_event",
                "type": event_type,
                "rental_booking_id": rental_booking_id,
            }

        rental_store.confirm_payment_from_intent(
            tid,
            rental_booking_id,
            payment_intent_id=pi_id,
        )
        return {
            "received": True,
            "handled": True,
            "status": "rental_payment_confirmed",
            "rental_booking_id": rental_booking_id,
            "payment_intent_id": pi_id,
        }
    except ValueError as exc:
        message = str(exc)
        logger.error(
            "ALERT rental webhook rejected pi=%s booking=%s: %s",
            pi_id,
            rental_booking_id,
            message,
        )
        if "δεν βρέθηκε" in message:
            raise HTTPException(
                status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Rental payment capture failed",
            ) from exc
        return {
            "received": True,
            "handled": False,
            "status": "rental_verification_failed",
            "rental_booking_id": rental_booking_id,
            "payment_intent_id": pi_id,
            "detail": message,
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception(
            "rental webhook processing failed pi=%s booking=%s",
            pi_id,
            rental_booking_id,
        )
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Rental payment capture failed",
        ) from exc


@router.post("/webhook")
async def stripe_checkout_webhook(request: Request, background_tasks: BackgroundTasks):
    """
    Stripe webhook for B2C ticket payments and rental PaymentIntents.

    payment_intent.succeeded:
      1. ACID capture on Booking (partial vs final settlement via amount_paid)
      2. Create FiscalInvoice for the charged amount
      3. Return 200 immediately; process_fiscal_receipt runs in BackgroundTasks/Celery
    """
    payload = await request.body()
    sig = request.headers.get("stripe-signature", "")
    if not sig:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Missing stripe-signature")

    try:
        event = _verify_stripe_event(payload, sig)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except stripe.error.SignatureVerificationError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Invalid signature") from exc

    event_type = str(event.get("type") or "")
    if event_type not in _HANDLED_PI_EVENTS:
        return {"received": True, "handled": False, "type": event_type}

    payment_intent = event["data"]["object"]
    fiscal_invoice_id: str | None = None
    meta = payment_intent.get("metadata") or {}

    if _is_rental_payment_intent(meta):
        return _handle_rental_payment_intent(event_type, payment_intent)

    if event_type != "payment_intent.succeeded":
        return {"received": True, "handled": False, "type": event_type}

    async with AsyncSessionLocal() as db:
        try:
            result = await BookingPaymentService(db).handle_payment_intent_succeeded(payment_intent)
            await db.commit()
            if result.fiscal_invoice_id and result.status != "duplicate":
                fiscal_invoice_id = str(result.fiscal_invoice_id)
        except Exception as exc:
            await db.rollback()
            logger.exception("payment_intent.succeeded processing failed pi=%s", payment_intent.get("id"))
            raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Payment capture failed") from exc

    if result.status == "ignored_missing_metadata":
        logger.error(
            "ALERT payment_intent.succeeded missing booking/tenant metadata pi=%s",
            payment_intent.get("id"),
        )
        return {
            "received": True,
            "handled": False,
            "status": "missing_metadata",
            "payment_intent_id": payment_intent.get("id"),
            "booking_id": None,
            "fiscal_invoice_id": None,
        }

    if result.status == "booking_not_found":
        logger.error(
            "ALERT payment_intent.succeeded booking not found pi=%s booking=%s",
            payment_intent.get("id"),
            result.booking_id,
        )
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Payment capture failed",
        )

    if fiscal_invoice_id and result.status != "duplicate":
        background_tasks.add_task(dispatch_fiscal_receipt, fiscal_invoice_id)

    return {
        "received": True,
        "handled": True,
        "status": result.status,
        "booking_id": str(result.booking_id) if result.booking_id else None,
        "fiscal_invoice_id": fiscal_invoice_id,
    }
