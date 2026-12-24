"""AADE webhook HMAC must fail closed when the secret is missing or invalid."""

from __future__ import annotations

import json
import os
import unittest
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.webhook import compute_webhook_signature, verify_webhook_signature


class VerifyWebhookSignatureTests(unittest.TestCase):
    def test_empty_secret_fails_closed(self):
        body = b'{"status":"accepted"}'
        self.assertFalse(verify_webhook_signature("", body, "abc"))
        self.assertFalse(verify_webhook_signature("   ", body, "abc"))
        self.assertFalse(verify_webhook_signature("", body, None))

    def test_invalid_signature_rejected(self):
        body = b'{"status":"accepted"}'
        self.assertFalse(verify_webhook_signature("webhook-secret", body, "deadbeef"))
        self.assertFalse(verify_webhook_signature("webhook-secret", body, None))

    def test_valid_signature_accepted(self):
        secret = "webhook-secret"
        body = b'{"status":"accepted"}'
        sig = compute_webhook_signature(secret, body)
        self.assertTrue(verify_webhook_signature(secret, body, sig))
        self.assertTrue(verify_webhook_signature(secret, body, f"sha256={sig}"))


class AadeWebhookEndpointTests(unittest.TestCase):
    def setUp(self):
        from app.api.aade import router
        from app.core.config import get_settings

        get_settings.cache_clear()
        app = FastAPI()
        app.include_router(router, prefix="/api/v1")
        self.client = TestClient(app)
        self.payload = {
            "tenant_id": str(uuid4()),
            "submission_id": str(uuid4()),
            "status": "accepted",
            "mark": "MARK-FORGED",
        }
        self.body = json.dumps(self.payload).encode()

    def tearDown(self):
        from app.core.config import get_settings

        get_settings.cache_clear()

    def _post(self, *, secret: str, signature: str | None):
        headers = {"Content-Type": "application/json"}
        if signature is not None:
            headers["X-Webhook-Signature"] = signature
        with patch.dict(os.environ, {"AADE_WEBHOOK_SECRET": secret}, clear=False):
            from app.core.config import get_settings

            get_settings.cache_clear()
            return self.client.post("/api/v1/aade/webhook", content=self.body, headers=headers)

    def test_missing_secret_rejected(self):
        response = self._post(secret="", signature="anything")
        self.assertEqual(response.status_code, 401)

    def test_invalid_signature_rejected(self):
        response = self._post(secret="live-aade-webhook-secret", signature="not-valid")
        self.assertEqual(response.status_code, 401)

    def test_valid_signature_accepted(self):
        secret = "live-aade-webhook-secret"
        signature = compute_webhook_signature(secret, self.body)

        session = AsyncMock()
        session.__aenter__.return_value = session
        session.__aexit__.return_value = False
        session.commit = AsyncMock()

        with patch("app.core.database.AsyncSessionLocal", return_value=session), patch(
            "app.core.auth_deps.apply_tenant_rls", new=AsyncMock()
        ), patch(
            "app.services.aade_queue_service.AadeQueueService.handle_webhook",
            new=AsyncMock(),
        ) as handle:
            response = self._post(secret=secret, signature=signature)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"ok": True})
        handle.assert_awaited()


if __name__ == "__main__":
    unittest.main()
