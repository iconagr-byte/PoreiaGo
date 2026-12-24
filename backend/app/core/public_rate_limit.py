"""In-memory application rate limits for public ticket checkout endpoints."""

from __future__ import annotations

import time
from collections import defaultdict

from fastapi import HTTPException, Request, status

# Sliding window: guest booking / ticket PaymentIntent abuse protection.
_BUCKETS: dict[str, list[float]] = defaultdict(list)

GUEST_BOOKING_MAX_CALLS = 8
GUEST_BOOKING_WINDOW_SEC = 60.0
TICKET_INTENT_MAX_CALLS = 8
TICKET_INTENT_WINDOW_SEC = 60.0


def reset_public_rate_limits_for_tests() -> None:
    _BUCKETS.clear()


def _client_key(request: Request) -> str:
    forwarded = (request.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
    if forwarded:
        return forwarded
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def enforce_public_rate_limit(
    request: Request,
    *,
    scope: str,
    max_calls: int,
    window_sec: float,
) -> None:
    """Raise 429 when this client exceeds ``max_calls`` inside ``window_sec``."""
    now = time.monotonic()
    key = f"{scope}:{_client_key(request)}"
    bucket = [t for t in _BUCKETS[key] if now - t < window_sec]
    if len(bucket) >= max_calls:
        _BUCKETS[key] = bucket
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Πολλά αιτήματα κράτησης. Δοκιμάστε ξανά σε λίγο.",
            headers={"Retry-After": str(int(window_sec))},
        )
    bucket.append(now)
    _BUCKETS[key] = bucket


def enforce_guest_booking_rate_limit(request: Request) -> None:
    enforce_public_rate_limit(
        request,
        scope="guest-booking",
        max_calls=GUEST_BOOKING_MAX_CALLS,
        window_sec=GUEST_BOOKING_WINDOW_SEC,
    )


def enforce_ticket_intent_rate_limit(request: Request) -> None:
    enforce_public_rate_limit(
        request,
        scope="ticket-intent",
        max_calls=TICKET_INTENT_MAX_CALLS,
        window_sec=TICKET_INTENT_WINDOW_SEC,
    )
