"""Public payment-confirmation emails require a legitimate JWT."""

from __future__ import annotations

import os
import time
import unittest
from unittest.mock import AsyncMock, patch

import jwt
from fastapi import FastAPI
from fastapi.testclient import TestClient

JWT_SECRET = "test-payment-notify-jwt-secret-32chars"
TENANT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"

BOOKING = {
    "id": "B-TEST",
    "pnr": "VOY-TEST",
    "email": "rider@example.com",
    "customerName": "Test User",
    "price": 99.0,
    "paymentStatus": "PAID (Card)",
    "status": "Επιβεβαιωμένη",
}


def _admin_token() -> str:
    return jwt.encode(
        {
            "sub": "office-admin",
            "tenant_id": TENANT_ID,
            "roles": ["tenant_admin"],
            "exp": int(time.time()) + 3600,
        },
        JWT_SECRET,
        algorithm="HS256",
    )


def _customer_token(email: str = "rider@example.com") -> str:
    from ticketing.customer_jwt import create_customer_token

    return create_customer_token(email, extra={"tenant_id": TENANT_ID})


class PaymentConfirmationAuthTests(unittest.TestCase):
    def setUp(self):
        os.environ["AUTH_JWT_SECRET"] = JWT_SECRET
        os.environ["CUSTOMER_JWT_SECRET"] = JWT_SECRET
        try:
            from app.core.config import get_settings

            get_settings.cache_clear()
        except Exception:
            pass

        from api.payment_notifications_router import router

        app = FastAPI()
        app.include_router(router)
        self.client = TestClient(app)

    def _post(self, headers=None, booking=None):
        return self.client.post(
            "/api/notifications/payment-confirmation",
            json={"booking": booking or BOOKING, "event": "online_paid_full"},
            headers=headers or {},
        )

    def test_unauthenticated_request_rejected(self):
        response = self._post()
        self.assertIn(response.status_code, (401, 403))

    def test_invalid_token_rejected(self):
        response = self._post(headers={"Authorization": "Bearer not-a-jwt"})
        self.assertIn(response.status_code, (401, 403))

    def test_admin_token_allows_legitimate_flow(self):
        with patch(
            "api.payment_notifications_router.send_payment_confirmation_notifications",
            new=AsyncMock(return_value={"customer": {"ok": True}}),
        ):
            response = self._post(headers={"Authorization": f"Bearer {_admin_token()}"})
        self.assertEqual(response.status_code, 200)
        self.assertIn("customer", response.json())

    def test_customer_token_allows_own_email(self):
        with patch(
            "api.payment_notifications_router.send_payment_confirmation_notifications",
            new=AsyncMock(return_value={"customer": {"ok": True}}),
        ):
            response = self._post(
                headers={"Authorization": f"Bearer {_customer_token()}"}
            )
        self.assertEqual(response.status_code, 200)

    def test_customer_token_cannot_notify_another_email(self):
        other = dict(BOOKING)
        other["email"] = "victim@example.com"
        response = self._post(
            headers={"Authorization": f"Bearer {_customer_token()}"},
            booking=other,
        )
        self.assertEqual(response.status_code, 403)


if __name__ == "__main__":
    unittest.main()
