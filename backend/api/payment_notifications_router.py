"""Payment confirmation email notifications."""

from __future__ import annotations

import os
from typing import Any

import jwt
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from ticketing.email_spam_filter import check_email_spam_filter
from ticketing.payment_confirmation_email import (
    EVENT_BANK_CONFIRMED,
    EVENT_BANK_PENDING,
    EVENT_CASH_PAYMENT,
    EVENT_FISCAL_RECEIPT,
    EVENT_ONLINE_DEPOSIT,
    EVENT_ONLINE_FULL,
    is_paid_success_booking,
    send_payment_confirmation_notifications,
)

router = APIRouter(tags=["payment-notifications"])

ALLOWED_EVENTS = {
    EVENT_ONLINE_FULL,
    EVENT_ONLINE_DEPOSIT,
    EVENT_BANK_PENDING,
    EVENT_BANK_CONFIRMED,
    EVENT_CASH_PAYMENT,
    EVENT_FISCAL_RECEIPT,
}

ADMIN_NOTIFY_ROLES = frozenset({
    "superadmin",
    "tenant_admin",
    "dispatcher",
    "auditor",
})


class PaymentNotificationRequest(BaseModel):
    booking: dict[str, Any]
    event: str | None = Field(
        default=None,
        description="online_paid_full | online_paid_deposit | bank_pending | bank_confirmed | cash_payment | fiscal_receipt_issued",
    )


class EmailSpamCheckResponse(BaseModel):
    allowed: bool
    reason: str = ""


SPAM_REASON_LABELS = {
    "invalid_email_format": "Μη έγκυρη μορφή email",
    "missing_domain": "Λείπει domain email",
    "suspicious_local_part": "Ύποπτο email address",
    "domain_not_in_allowlist": "Το domain δεν επιτρέπεται",
    "domain_blocklisted": "Το domain είναι αποκλεισμένο",
    "disposable_email_domain": "Προσωρινά / disposable email δεν επιτρέπονται",
}


def _bearer_token(request: Request) -> str:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer token")
    token = auth[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Missing bearer token")
    return token


def _admin_jwt_settings() -> tuple[str, str]:
    secret = os.getenv("AUTH_JWT_SECRET", "") or os.getenv("TICKET_JWT_SECRET", "")
    algorithm = os.getenv("AUTH_JWT_ALGORITHM", "HS256")
    try:
        from app.core.security import get_jwt_algorithm, get_jwt_verification_key

        secret = get_jwt_verification_key()
        algorithm = get_jwt_algorithm()
    except Exception:
        pass
    return secret, algorithm


def authorize_payment_notification(request: Request, booking: dict[str, Any]) -> None:
    """Reject unauthenticated callers; customers may only notify their own email."""
    token = _bearer_token(request)
    secret, algorithm = _admin_jwt_settings()
    if secret:
        try:
            payload = jwt.decode(
                token,
                secret,
                algorithms=[algorithm],
                options={"require": ["exp", "sub"]},
                leeway=60,
            )
            roles = set(payload.get("roles") or [])
            if roles & ADMIN_NOTIFY_ROLES:
                return
        except jwt.PyJWTError:
            pass

    try:
        from ticketing.customer_jwt import decode_customer_token

        payload = decode_customer_token(token)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Invalid bearer token") from exc

    customer_email = str(payload.get("sub") or "").strip().lower()
    booking_email = str(booking.get("email") or "").strip().lower()
    if not customer_email or customer_email != booking_email:
        raise HTTPException(
            status_code=403,
            detail="Cannot send payment confirmation for another customer",
        )


@router.get("/api/site/email-spam-check", response_model=EmailSpamCheckResponse)
async def check_email_spam(email: str = Query(..., min_length=3)):
    allowed, reason = check_email_spam_filter(email)
    return EmailSpamCheckResponse(allowed=allowed, reason=reason)


@router.post("/api/notifications/payment-confirmation")
async def notify_payment_confirmation(request: Request, body: PaymentNotificationRequest):
    if body.event and body.event not in ALLOWED_EVENTS:
        raise HTTPException(status_code=400, detail="Invalid event type")
    if not body.booking.get("email"):
        raise HTTPException(status_code=400, detail="Booking email required")
    authorize_payment_notification(request, body.booking)
    try:
        return await send_payment_confirmation_notifications(
            body.booking,
            event=body.event,
            require_office=is_paid_success_booking(body.booking)
            or body.event
            in {
                EVENT_ONLINE_FULL,
                EVENT_ONLINE_DEPOSIT,
                EVENT_BANK_CONFIRMED,
                EVENT_CASH_PAYMENT,
            },
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Notification failed: {exc}") from exc
