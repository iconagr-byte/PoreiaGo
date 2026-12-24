"""Fiscal settings schema validation and SoftOne/Impact test-connection endpoint."""

from __future__ import annotations

import unittest
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

import core.exceptions  # noqa: F401 — bootstrap import order for travel_platform.compliance

from app.api.fiscal_settings import router
from app.api.schemas import FiscalTestConnectionRequest, TenantFiscalSettingsUpdate
from app.core.auth_deps import get_current_roles, get_current_tenant_id, get_platform_db


VALID_AFM = "094259216"


class FiscalSettingsSchemaTests(unittest.TestCase):
    def test_patch_rejects_invalid_issuer_afm(self):
        with self.assertRaises(ValidationError):
            TenantFiscalSettingsUpdate(issuer_vat="123456789")
        with self.assertRaises(ValidationError):
            TenantFiscalSettingsUpdate(issuer_vat="094259216999")
        parsed = TenantFiscalSettingsUpdate(issuer_vat=VALID_AFM)
        self.assertEqual(parsed.issuer_vat, VALID_AFM)

    def test_patch_rejects_non_allowlisted_softone_and_impact_urls(self):
        with self.assertRaises(ValidationError):
            TenantFiscalSettingsUpdate(softone={"api_url": "https://evil.example.com"})
        with self.assertRaises(ValidationError):
            TenantFiscalSettingsUpdate(impact={"api_url": "https://einvoice.s1ecos.gr"})
        parsed = TenantFiscalSettingsUpdate(
            softone={"api_url": "https://einvoice-demo.s1ecos.gr"},
            impact={"api_url": "https://einvoiceapiuat.impact.gr"},
        )
        self.assertEqual(parsed.softone.api_url, "https://einvoice-demo.s1ecos.gr")
        self.assertEqual(parsed.impact.api_url, "https://einvoiceapiuat.impact.gr")

    def test_patch_rejects_non_allowlisted_epsilon_smart_url(self):
        with self.assertRaises(ValidationError):
            TenantFiscalSettingsUpdate(epsilon={"smart_url": "https://evil.example.com"})
        with self.assertRaises(ValidationError):
            TenantFiscalSettingsUpdate(epsilon={"smart_url": "http://epsilonsmart.epsilonnet.gr"})
        parsed = TenantFiscalSettingsUpdate(
            epsilon={"smart_url": "https://epsilonsmart.epsilonnet.gr/"},
        )
        self.assertEqual(parsed.epsilon.smart_url, "https://epsilonsmart.epsilonnet.gr")

    def test_connection_request_requires_valid_afm_and_allowlisted_url(self):
        with self.assertRaises(ValidationError):
            FiscalTestConnectionRequest(provider="softone", issuer_vat="123456789")
        with self.assertRaises(ValidationError):
            FiscalTestConnectionRequest(
                provider="impact",
                issuer_vat=VALID_AFM,
                api_url="https://169.254.169.254",
            )
        parsed = FiscalTestConnectionRequest(
            provider="softone",
            issuer_vat=f"EL{VALID_AFM}",
            api_url="https://einvoice.s1ecos.gr/",
        )
        self.assertEqual(parsed.issuer_vat, VALID_AFM)
        self.assertEqual(parsed.api_url, "https://einvoice.s1ecos.gr")


class FiscalTestConnectionEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tenant_id = uuid4()
        app = FastAPI()
        app.include_router(router, prefix="/api/v1")

        async def _tenant():
            return self.tenant_id

        async def _db():
            yield AsyncMock()

        async def _roles():
            return ["tenant_admin"]

        app.dependency_overrides[get_current_tenant_id] = _tenant
        app.dependency_overrides[get_platform_db] = _db
        app.dependency_overrides[get_current_roles] = _roles
        self.app = app
        self.client = TestClient(app)

    def test_rejects_invalid_afm_before_login(self):
        response = self.client.post(
            "/api/v1/settings/fiscal/test-connection",
            json={"provider": "softone", "issuer_vat": "123456789", "api_key": "k"},
        )
        self.assertEqual(response.status_code, 422)

    def test_rejects_ssrf_api_url_before_login(self):
        response = self.client.post(
            "/api/v1/settings/fiscal/test-connection",
            json={
                "provider": "softone",
                "issuer_vat": VALID_AFM,
                "api_url": "https://evil.example.com",
                "api_key": "k",
            },
        )
        self.assertEqual(response.status_code, 422)

    def test_successful_login_uses_allowlisted_url(self):
        tenant = MagicMock()
        tenant.settings_json = None
        login_result = {
            "ok": True,
            "provider": "softone",
            "api_url": "https://einvoice.s1ecos.gr",
            "token_received": True,
            "message": "Επιτυχής σύνδεση στον πάροχο",
        }

        with (
            patch(
                "app.api.fiscal_settings.TenantFiscalSettingsService._get_tenant",
                new_callable=AsyncMock,
                return_value=tenant,
            ),
            patch(
                "app.api.fiscal_settings.SoftOneImpactStrategy.test_login",
                new_callable=AsyncMock,
                return_value=login_result,
            ) as login,
        ):
            response = self.client.post(
                "/api/v1/settings/fiscal/test-connection",
                json={
                    "provider": "softone",
                    "issuer_vat": VALID_AFM,
                    "api_url": "https://einvoice.s1ecos.gr",
                    "api_key": "secret-key",
                },
            )

        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["provider"], "softone")
        login.assert_awaited_once()
        config, vat = login.await_args.args
        self.assertEqual(config.api_url, "https://einvoice.s1ecos.gr")
        self.assertEqual(vat, VALID_AFM)


if __name__ == "__main__":
    unittest.main()
