"""Logo studio fields must round-trip through SaaS appearance schemas."""

from __future__ import annotations

import unittest

from app.api.schemas import TenantSiteAppearanceResponse, TenantSiteAppearanceUpdate
from app.services.tenant_site_appearance_service import (
    DEFAULT_SITE_APPEARANCE,
    _normalize_logo_studio_fields,
    coerce_appearance_for_response,
)


class LogoStudioSchemaTests(unittest.TestCase):
    def test_defaults_keep_legacy_tenants_unchanged(self):
        coerced = coerce_appearance_for_response({"logo_url": "/api/site/assets/logo"})
        self.assertEqual(coerced["logo_zoom_pct"], 100)
        self.assertEqual(coerced["logo_shape"], "wide")
        self.assertEqual(coerced["logo_fit"], "contain")
        self.assertEqual(coerced["logo_tagline"], "")
        self.assertEqual(DEFAULT_SITE_APPEARANCE["logo_bg_color"], "#ffffff")

    def test_update_accepts_studio_fields(self):
        body = TenantSiteAppearanceUpdate(
            logo_height_px=80,
            logo_zoom_pct=150,
            logo_shape="circle",
            logo_fit="cover",
            logo_bg_mode="custom",
            logo_bg_color="#112233",
            logo_show_name=False,
            logo_tagline="Ταξίδια",
            rent_logo_height_px=80,
            rent_logo_header_height_px=128,
            rent_logo_hero_height_px=200,
            rent_logo_header_max_width_px=360,
            rent_logo_hero_max_width_px=440,
            rent_logo_zoom_pct=240,
            rent_logo_shape="circle",
        )
        patch = body.model_dump(exclude_unset=True)
        self.assertEqual(patch["logo_zoom_pct"], 150)
        self.assertEqual(patch["logo_shape"], "circle")
        self.assertEqual(patch["rent_logo_shape"], "circle")
        self.assertEqual(patch["rent_logo_header_height_px"], 128)
        self.assertEqual(patch["rent_logo_hero_height_px"], 200)
        self.assertEqual(patch["rent_logo_zoom_pct"], 240)
        self.assertIn("logo_tagline", TenantSiteAppearanceResponse.model_fields)
        self.assertIn("rent_logo_url", TenantSiteAppearanceResponse.model_fields)
        self.assertIn("rent_logo_cleared", TenantSiteAppearanceResponse.model_fields)
        self.assertIn("rent_logo_show_in_header", TenantSiteAppearanceUpdate.model_fields)
        self.assertIn("rent_logo_show_in_hero", TenantSiteAppearanceUpdate.model_fields)

    def test_normalize_rejects_invalid_studio_values(self):
        updated = {
            "logo_zoom_pct": 999,
            "logo_shape": "hexagon",
            "logo_fit": "fill",
            "logo_bg_mode": "neon",
            "logo_bg_color": "red",
            "logo_tagline": "  Hello  ",
        }
        _normalize_logo_studio_fields(updated)
        self.assertEqual(updated["logo_zoom_pct"], 300)
        self.assertEqual(updated["logo_shape"], "wide")
        self.assertEqual(updated["logo_fit"], "contain")
        self.assertEqual(updated["logo_bg_mode"], "none")
        self.assertEqual(updated["logo_bg_color"], "#ffffff")
        self.assertEqual(updated["logo_tagline"], "Hello")


if __name__ == "__main__":
    unittest.main()
