"""Guest ticket card checkout must pass tenant JWT middleware."""

from __future__ import annotations

import os
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

os.environ["ENVIRONMENT"] = "test"
os.environ["ADMIN_AUTH_DISABLED"] = "0"
os.environ.setdefault("AUTH_JWT_SECRET", "test-ticket-guest-jwt-secret-32chars")

try:
    from app.core.config import get_settings

    get_settings.cache_clear()
except Exception:
    pass


def _build_app() -> FastAPI:
    from app.api.ticket_payments import router as ticket_payments_router
    from middleware.domain_tenant import DomainTenantMiddleware
    from middleware.tenant import TenantContextMiddleware

    app = FastAPI()

    @app.post("/api/v1/payments/payment-confirmation")
    async def payment_confirmation():
        return {"ok": True}

    @app.get("/api/v1/payments/admin-ledger")
    async def admin_ledger():
        return {"ok": True}

    app.include_router(ticket_payments_router, prefix="/api/v1")
    # Same order as main.py: tenant JWT inner, domain tenant outer.
    app.add_middleware(TenantContextMiddleware)
    app.add_middleware(DomainTenantMiddleware)
    return app


class TicketGuestPaymentAuthTests(unittest.TestCase):
    def setUp(self) -> None:
        os.environ["ENVIRONMENT"] = "test"
        os.environ["ADMIN_AUTH_DISABLED"] = "0"
        try:
            from app.core.config import get_settings

            get_settings.cache_clear()
        except Exception:
            pass
        self.client = TestClient(_build_app())

    def test_unauthenticated_ticket_config_is_public(self):
        with patch.dict(
            os.environ,
            {"STRIPE_SECRET_KEY": "", "STRIPE_PUBLISHABLE_KEY": "", "VITE_STRIPE_PUBLISHABLE_KEY": ""},
            clear=False,
        ):
            for host in ("www.poreiago.com", "www.achilliotravel.com"):
                res = self.client.get(
                    "/api/v1/payments/ticket-config",
                    headers={"Host": host},
                )
                self.assertEqual(res.status_code, 200, host)
                body = res.json()
                self.assertIs(body.get("checkout_ready"), False)
                self.assertNotEqual(body.get("detail"), "Missing bearer token")

    def test_unauthenticated_ticket_intent_reaches_handler(self):
        res = self.client.post(
            "/api/v1/payments/ticket-intent",
            json={"passenger_email": "guest@example.com"},
            headers={"Host": "www.achilliotravel.com"},
        )
        self.assertNotEqual(res.status_code, 401)
        self.assertNotEqual(res.json().get("detail"), "Missing bearer token")
        # Handler validation — booking_id / reference_code required.
        self.assertEqual(res.status_code, 400)

    def test_other_payments_paths_still_require_bearer(self):
        for path, method in (
            ("/api/v1/payments/payment-confirmation", "post"),
            ("/api/v1/payments/admin-ledger", "get"),
        ):
            caller = getattr(self.client, method)
            res = caller(path, headers={"Host": "www.poreiago.com"})
            self.assertEqual(res.status_code, 401, path)
            self.assertEqual(res.json().get("detail"), "Missing bearer token")

    def test_public_paths_are_exact_not_prefix(self):
        from middleware.tenant import PUBLIC_PATHS

        self.assertIn("/api/v1/payments/ticket-config", PUBLIC_PATHS)
        self.assertIn("/api/v1/payments/ticket-intent", PUBLIC_PATHS)
        self.assertNotIn("/api/v1/payments/", PUBLIC_PATHS)
        self.assertNotIn("/api/v1/payments/payment-confirmation", PUBLIC_PATHS)


if __name__ == "__main__":
    unittest.main()
