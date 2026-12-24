"""Admin telemetry WS accepts first-message auth and still allows legacy query tokens."""

from __future__ import annotations

import os
import time
import unittest
from unittest.mock import patch

import jwt
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

DEMO_TENANT = "00000000-0000-0000-0000-000000000001"
TEST_JWT_SECRET = "dev-jwt-secret-change-in-prod-32bytes!!"


def _admin_token(**overrides) -> str:
    payload = {
        "sub": "admin-1",
        "tenant_id": DEMO_TENANT,
        "roles": ["tenant_admin"],
        "exp": int(time.time()) + 3600,
    }
    payload.update(overrides)
    return jwt.encode(payload, TEST_JWT_SECRET, algorithm="HS256")


class AdminTelemetryWsAuthTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import api.ws_telemetry as ws_mod

        cls._env = patch.dict(
            os.environ,
            {
                "ENVIRONMENT": "test",
                "ADMIN_AUTH_DISABLED": "0",
                "AUTH_JWT_SECRET": TEST_JWT_SECRET,
            },
            clear=False,
        )
        cls._env.start()
        cls.ws_mod = ws_mod
        cls._orig_admin_secrets = ws_mod._admin_jwt_secrets
        ws_mod._admin_jwt_secrets = lambda: [TEST_JWT_SECRET]
        app = FastAPI()
        app.include_router(ws_mod.router)
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        cls.ws_mod._admin_jwt_secrets = cls._orig_admin_secrets
        cls._env.stop()

    def test_alerts_rejects_missing_auth(self):
        with self.client.websocket_connect("/ws/admin/telemetry/alerts") as ws:
            # First-message path accepts, then waits for auth. Empty/invalid closes.
            ws.send_text('{"type":"auth","token":"not-a-jwt"}')
            msg = ws.receive_json()
            self.assertEqual(msg.get("type"), "error")
            with self.assertRaises(WebSocketDisconnect):
                ws.receive_json()

    def test_alerts_first_message_auth(self):
        token = _admin_token()
        with self.client.websocket_connect(
            f"/ws/admin/telemetry/alerts?tenant_id={DEMO_TENANT}",
        ) as ws:
            ws.send_json({"type": "auth", "token": token})
            first = ws.receive_json()
            self.assertEqual(first.get("type"), "authenticated")
            snap = ws.receive_json()
            self.assertEqual(snap.get("type"), "alerts_snapshot")

    def test_alerts_legacy_query_token_still_works(self):
        token = _admin_token()
        with self.client.websocket_connect(
            f"/ws/admin/telemetry/alerts?tenant_id={DEMO_TENANT}&token={token}",
        ) as ws:
            snap = ws.receive_json()
            self.assertEqual(snap.get("type"), "alerts_snapshot")

    def test_egress_first_message_auth(self):
        token = _admin_token()
        with self.client.websocket_connect(f"/ws/telemetry/egress/{DEMO_TENANT}") as ws:
            ws.send_json({"type": "auth", "token": token})
            first = ws.receive_json()
            self.assertEqual(first.get("type"), "authenticated")
            snap = ws.receive_json()
            self.assertEqual(snap.get("type"), "fleet_snapshot")

    def test_handshake_reads_bearer_header(self):
        from api.ws_telemetry import _token_from_ws_handshake

        class _Fake:
            headers = {"authorization": "Bearer abc.def.ghi"}
            cookies = {}

        self.assertEqual(_token_from_ws_handshake(_Fake(), None), "abc.def.ghi")


if __name__ == "__main__":
    unittest.main()
