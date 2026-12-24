"""Step 6a — HTTPS redirect/security headers + platform payment-settings tenant."""

from __future__ import annotations

import asyncio
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

ROOT = Path(__file__).resolve().parents[2]


class NginxHttpsHardeningTests(unittest.TestCase):
    def test_frontend_redirects_edge_http_and_keeps_acme_and_health(self):
        conf = (ROOT / "deploy" / "nginx" / "frontend.conf").read_text(encoding="utf-8")
        headers = (ROOT / "deploy" / "nginx" / "security-headers.inc").read_text(encoding="utf-8")
        shared = (ROOT / "deploy" / "nginx" / "frontend-shared.inc").read_text(encoding="utf-8")

        self.assertIn("map $http_x_forwarded_proto $edge_forwarded_http", conf)
        self.assertIn('map "$edge_forwarded_http:$https_redirect_exempt" $do_https_redirect', conf)
        self.assertIn("if ($do_https_redirect = 1)", conf)
        self.assertIn("return 301 https://$https_redirect_host$request_uri;", conf)
        self.assertIn("location ^~ /.well-known/acme-challenge/", conf)
        self.assertIn("/health 1;", conf)
        self.assertIn("~*^/\\.well-known/acme-challenge/ 1;", conf)
        self.assertIn("security-headers.inc", conf)
        self.assertIn("security-headers.inc", shared)
        self.assertIn('add_header Strict-Transport-Security $hsts_header_value always;', headers)
        self.assertIn('https "max-age=31536000";', conf)
        self.assertNotIn("includeSubDomains", headers.split("add_header Strict-Transport-Security", 1)[-1])
        self.assertIn('https "max-age=31536000";', conf)
        self.assertNotIn("max-age=31536000; includeSubDomains", conf)
        self.assertIn('X-Content-Type-Options "nosniff"', headers)
        self.assertIn('Referrer-Policy "strict-origin-when-cross-origin"', headers)
        header_directives = "\n".join(
            line for line in headers.splitlines() if line.startswith("add_header ")
        )
        self.assertNotIn("X-Frame-Options", header_directives)
        self.assertNotIn("Content-Security-Policy", header_directives)

    def test_compose_and_deploy_copy_security_headers(self):
        compose = (ROOT / "deploy" / "docker-compose.prod.yml").read_text(encoding="utf-8")
        deploy = (ROOT / "deploy" / "scripts" / "vm-deploy-all.sh").read_text(encoding="utf-8")
        repair = (ROOT / "deploy" / "scripts" / "repair-achillio-office.sh").read_text(encoding="utf-8")
        self.assertIn("security-headers.inc", compose)
        self.assertIn("security-headers.inc", deploy)
        self.assertIn("security-headers.inc", repair)


class PlatformPaymentSettingsTenantTests(unittest.TestCase):
    def test_www_poreiago_resolves_platform_office(self):
        from api import request_tenant as rt

        req = SimpleNamespace(
            state=SimpleNamespace(tenant_id=None),
            headers={"host": "www.poreiago.com"},
        )
        with patch.object(
            rt,
            "public_tenant_id",
            new=AsyncMock(return_value=None),
        ), patch(
            "middleware.domain_tenant._is_platform_host",
            return_value=True,
        ), patch(
            "travel_platform.settings.office_host_guard.resolve_poreiago_platform_tenant_id",
            new=AsyncMock(return_value="11111111-1111-1111-1111-111111111111"),
        ):
            out = asyncio.run(rt.public_storefront_tenant_id(req, allow_demo_fallback=False))
        self.assertEqual(out, "11111111-1111-1111-1111-111111111111")
        self.assertEqual(req.state.tenant_id, "11111111-1111-1111-1111-111111111111")

    def test_api_host_does_not_bind_platform_office(self):
        from api import request_tenant as rt

        req = SimpleNamespace(
            state=SimpleNamespace(tenant_id=None),
            headers={"host": "api.poreiago.com"},
        )
        with patch.object(
            rt,
            "public_tenant_id",
            new=AsyncMock(return_value=None),
        ), patch(
            "middleware.domain_tenant._is_platform_host",
            return_value=True,
        ), patch(
            "travel_platform.settings.office_host_guard.resolve_poreiago_platform_tenant_id",
            new=AsyncMock(return_value="11111111-1111-1111-1111-111111111111"),
        ) as resolve_platform:
            out = asyncio.run(rt.public_storefront_tenant_id(req, allow_demo_fallback=False))
        self.assertIsNone(out)
        resolve_platform.assert_not_called()

    def test_custom_domain_keeps_host_tenant(self):
        from api import request_tenant as rt

        req = SimpleNamespace(
            state=SimpleNamespace(tenant_id=None),
            headers={"host": "www.achilliotravel.com"},
        )
        with patch.object(
            rt,
            "public_tenant_id",
            new=AsyncMock(return_value="97798681-2f60-4398-b1f6-9eb38dc341b0"),
        ), patch(
            "travel_platform.settings.office_host_guard.resolve_poreiago_platform_tenant_id",
            new=AsyncMock(return_value="11111111-1111-1111-1111-111111111111"),
        ) as resolve_platform:
            out = asyncio.run(rt.public_storefront_tenant_id(req, allow_demo_fallback=False))
        self.assertEqual(out, "97798681-2f60-4398-b1f6-9eb38dc341b0")
        resolve_platform.assert_not_called()

    def test_payment_settings_route_uses_storefront_tenant(self):
        src = (ROOT / "backend" / "api" / "payment_settings_router.py").read_text(encoding="utf-8")
        self.assertIn("public_storefront_tenant_id", src)
        self.assertIn("/api/site/payment-settings", src)


if __name__ == "__main__":
    unittest.main()
