"""Light Studio is the default /rent theme; Graphite Drive is selectable; legacy ids stay valid."""

from __future__ import annotations

import unittest

from app.api.schemas import TenantSiteAppearanceResponse, TenantSiteAppearanceUpdate
from app.services.rent_theme import (
    DEFAULT_RENT_THEME_ID,
    LEGACY_RENT_THEME_IDS,
    normalize_rent_theme_appearance,
    normalize_rent_theme_id,
)
from app.services.tenant_site_appearance_service import (
    DEFAULT_SITE_APPEARANCE,
    coerce_appearance_for_response,
)


class RentThemeNormalizeTests(unittest.TestCase):
    def test_defaults_use_light_studio(self):
        self.assertEqual(DEFAULT_SITE_APPEARANCE["rent_theme_id"], "light_studio")
        self.assertEqual(DEFAULT_SITE_APPEARANCE["rent_accent_color"], "#111315")
        self.assertEqual(DEFAULT_SITE_APPEARANCE["rent_secondary_color"], "#111315")
        self.assertEqual(DEFAULT_SITE_APPEARANCE["rent_surface_color"], "#f4f4f4")
        self.assertEqual(DEFAULT_RENT_THEME_ID, "light_studio")

    def test_legacy_and_unknown_ids_fall_back(self):
        for theme_id in [*LEGACY_RENT_THEME_IDS, "turo_peer", "", None]:
            self.assertEqual(normalize_rent_theme_id(theme_id), "light_studio")

    def test_graphite_drive_is_an_active_theme(self):
        self.assertEqual(normalize_rent_theme_id("graphite_drive"), "graphite_drive")
        self.assertEqual(normalize_rent_theme_id("yellow_drive"), "graphite_drive")
        normalized = normalize_rent_theme_appearance(
            {
                "rent_theme_id": "graphite_drive",
                "rent_accent_color": "#2b303b",
                "rent_hero_image_url": "/uploads/office-rent-hero.jpg",
            }
        )
        self.assertEqual(normalized["rent_theme_id"], "graphite_drive")
        self.assertEqual(normalized["rent_accent_color"], "#2b303b")
        self.assertEqual(normalized["rent_hero_image_url"], "/uploads/office-rent-hero.jpg")

    def test_legacy_appearance_normalizes_without_dropping_hero_photo(self):
        coerced = coerce_appearance_for_response(
            {
                "rent_theme_id": "sixt_cinematic",
                "rent_hero_style": "cinematic",
                "rent_hero_layout": "cinematic",
                "rent_header_style": "dark",
                "rent_fleet_layout_template": "rent_list",
                "rent_fleet_card_template": "rent_spec",
                "rent_accent_color": "#f97316",
                "rent_secondary_color": "#7c2d12",
                "rent_surface_color": "#fff7ed",
                "rent_hero_image_url": "/uploads/office-rent-hero.jpg",
                "rent_logo_height_px": 80,
                "rent_logo_tagline": "Studio Rent",
            }
        )
        self.assertEqual(coerced["rent_theme_id"], "light_studio")
        self.assertEqual(coerced["rent_hero_style"], "coastal")
        self.assertEqual(coerced["rent_hero_layout"], "strip")
        self.assertEqual(coerced["rent_header_style"], "glass")
        self.assertEqual(coerced["rent_fleet_layout_template"], "rent_grid_three")
        self.assertEqual(coerced["rent_fleet_card_template"], "rent_premium")
        self.assertEqual(coerced["rent_accent_color"], "#111315")
        self.assertEqual(coerced["rent_hero_image_url"], "/uploads/office-rent-hero.jpg")
        self.assertEqual(coerced["rent_logo_height_px"], 80)
        self.assertEqual(coerced["rent_logo_tagline"], "Studio Rent")

    def test_custom_office_accent_is_kept(self):
        normalized = normalize_rent_theme_appearance(
            {"rent_theme_id": "light_studio", "rent_accent_color": "#9a3412"}
        )
        self.assertEqual(normalized["rent_accent_color"], "#9a3412")

    def test_light_studio_keeps_saved_card_style(self):
        normalized = normalize_rent_theme_appearance(
            {
                "rent_theme_id": "light_studio",
                "rent_fleet_card_template": "rent_overlay",
                "rent_fleet_layout_template": "rent_list",
            }
        )
        self.assertEqual(normalized["rent_fleet_card_template"], "rent_overlay")
        self.assertEqual(normalized["rent_fleet_layout_template"], "rent_grid_three")

    def test_graphite_drive_keeps_saved_card_style(self):
        normalized = normalize_rent_theme_appearance(
            {
                "rent_theme_id": "graphite_drive",
                "rent_fleet_card_template": "rent_compact",
            }
        )
        self.assertEqual(normalized["rent_theme_id"], "graphite_drive")
        self.assertEqual(normalized["rent_fleet_card_template"], "rent_compact")

    def test_update_schema_still_accepts_legacy_theme_ids(self):
        body = TenantSiteAppearanceUpdate(rent_theme_id="aegean_coast")
        patch = body.model_dump(exclude_unset=True)
        self.assertEqual(patch["rent_theme_id"], "aegean_coast")
        response = TenantSiteAppearanceResponse(
            **{
                **DEFAULT_SITE_APPEARANCE,
                **normalize_rent_theme_appearance({"rent_theme_id": "aegean_coast"}),
            }
        )
        self.assertEqual(response.rent_theme_id, "light_studio")
