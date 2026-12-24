"""Public storefront settings must not require an admin bearer token."""

from __future__ import annotations

import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.site_appearance_router import router as site_appearance_router


class PublicPlatformSettingsTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(site_appearance_router)
        self.client = TestClient(app)

    def test_public_platform_settings_ok_without_auth(self):
        res = self.client.get("/api/site/platform-settings")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertIn("maintenance_mode", body)
        self.assertNotIn("smtp_from_email", body)
        self.assertNotIn("sms_sender_id", body)


if __name__ == "__main__":
    unittest.main()
