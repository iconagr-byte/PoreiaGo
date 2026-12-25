"""Public + admin site appearance (homepage logo, hero, footer) — lightweight JSON store."""

from __future__ import annotations

import json
import logging
import mimetypes
import os
import re
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, Response
from pydantic import BaseModel, Field

from app.core.data_paths import migrate_file_once, poreiago_data_dir
from app.services.rent_theme import normalize_rent_theme_appearance

router = APIRouter(tags=["site-appearance"])
logger = logging.getLogger(__name__)

_LEGACY_DATA = Path(__file__).resolve().parents[1] / "data"
_ALLOWED_KINDS = frozenset({"logo", "hero", "rent_logo"})


def _url_key_for_kind(kind: str) -> str:
    if kind == "logo":
        return "logo_url"
    if kind == "rent_logo":
        return "rent_logo_url"
    return "hero_image_url"
_MAX_UPLOAD_BYTES = 4 * 1024 * 1024
# Only legacy PoreiaGo/AeroStride brand marks — not /api/site/assets/logo
# (that path is the real uploaded office logo from the upload API).
_PLATFORM_LOGO_RE = re.compile(r"poreiago|aerostride", re.I)
_PLATFORM_HOST_RE = re.compile(
    r"^(www\.)?(poreiago\.com|localhost|127\.0\.0\.1)$",
    re.I,
)


def _data_root() -> Path:
    return poreiago_data_dir()


def _appearance_file() -> Path:
    return migrate_file_once(
        _data_root() / "site_appearance.json",
        _LEGACY_DATA / "site_appearance.json",
    )


def _upload_dir() -> Path:
    d = _data_root() / "uploads" / "site"
    legacy = _LEGACY_DATA / "uploads" / "site"
    if not d.exists() and legacy.is_dir():
        try:
            d.mkdir(parents=True, exist_ok=True)
            for item in legacy.iterdir():
                dest = d / item.name
                if not dest.exists():
                    dest.write_bytes(item.read_bytes()) if item.is_file() else None
        except OSError:
            return legacy
    return d


def _platform_settings_file() -> Path:
    return migrate_file_once(
        _data_root() / "platform_settings.json",
        Path(__file__).resolve().parents[1] / "platform" / "settings" / "platform_settings.json",
    )


def _purge_achillion_marker() -> Path:
    return _data_root() / ".purged_achillion_platform_logo_v1"


def _is_platform_placeholder_logo(url: str | None) -> bool:
    value = str(url or "").strip()
    if not value:
        return True
    if value.startswith("data:image/") or value.startswith("/api/site/assets/"):
        return False
    return bool(_PLATFORM_LOGO_RE.search(value))

DEFAULT_SITE_APPEARANCE = {
    "logo_url": "",
    "logo_height_px": 40,
    "logo_max_width_px": 180,
    "logo_radius_px": 0,
    "logo_padding_px": 0,
    "logo_bg_mode": "none",
    "logo_bg_color": "#ffffff",
    "logo_shadow": False,
    "logo_show_name": True,
    "logo_zoom_pct": 100,
    "logo_shape": "wide",
    "logo_fit": "contain",
    "logo_tagline": "",
    "hero_image_url": "",
    "hero_image_focal": "center",
    "hero_overlay_opacity": 100,
    "hero_image_fit": "cover",
    "hero_height_vh": 88,
    "hero_badge": "Premium Ταξιδιωτική Εμπειρία",
    "hero_title": "Η Ελλάδα, όπως δεν την έχεις ξαναδεί:",
    "hero_title_accent": "Άνεση, ασφάλεια & θέση εξασφαλισμένη.",
    "hero_subtitle": (
        "Διάλεξτε από τις προγραμματισμένες εκδρομές μας — χωρίς αναζήτηση προορισμού, "
        "μόνο ταξίδια που οργανώνουμε εμείς."
    ),
    "hero_search_label": "Πρόγραμμα εκδρομών",
    "footer_brand_name": "",
    "footer_copyright": "",
    "footer_privacy_label": "Πολιτική Απορρήτου",
    "footer_cookies_label": "Πολιτική Cookies",
    "footer_cookies_url": "#",
    "footer_privacy_url": "#",
    "footer_terms_label": "Όροι Χρήσης",
    "footer_terms_url": "#",
    "footer_contact_email": "",
    "footer_contact_phone": "",
    "footer_address": "",
    "footer_hours": "",
    "footer_tagline": "",
    "footer_facebook_url": "",
    "footer_instagram_url": "",
    "rent_office_name": "",
    "rent_logo_url": "",
    "rent_logo_cleared": False,
    "rent_logo_show_name": True,
    "rent_logo_show_in_header": True,
    "rent_logo_show_in_hero": True,
    "rent_logo_height_px": 40,
    "rent_logo_header_height_px": 40,
    "rent_logo_hero_height_px": 64,
    "rent_logo_max_width_px": 160,
    "rent_logo_header_max_width_px": 240,
    "rent_logo_hero_max_width_px": 280,
    "rent_logo_radius_px": 0,
    "rent_logo_padding_px": 0,
    "rent_logo_bg_mode": "none",
    "rent_logo_bg_color": "#ffffff",
    "rent_logo_shadow": False,
    "rent_logo_zoom_pct": 100,
    "rent_logo_shape": "wide",
    "rent_logo_fit": "contain",
    "rent_logo_tagline": "",
    "rent_logo_hero_align": "left",
    "rent_header_compact": False,
    "rent_hero_title": "Το όχημά σας, σε λίγα βήματα",
    "rent_hero_copy": "Κράτηση, ημερολόγιο και χάρτης παραλαβής — όλα σε μία σελίδα.",
    "rent_guest_hero_title": "Ενοικίαση αυτοκινήτου",
    "rent_guest_hero_title_accent": "— αναζήτησε, σύγκρινε & κλείσε",
    "rent_guest_hero_copy": "",
    "rent_guest_hero_benefits": [
        "Δωρεάν ακύρωση στις περισσότερες κρατήσεις",
        "Πολλαπλά σημεία παραλαβής",
        "Υποστήριξη γραφείου & οδική βοήθεια",
    ],
    "rent_search_show_dropoff_toggle": True,
    "rent_search_show_promo": True,
    "rent_search_submit_label": "Αναζήτηση",
    "rent_cta_label": "Βρες όχημα",
    # Extra pickup/dropoff points for /rent search (office address is always included).
    "rent_pickup_locations": [],
    "rent_coverage_options": [],
    "rent_included_defaults": [],
    "rent_upsell_coverage_id": "",
    "rent_services_mosaic_enabled": True,
    "rent_services_mosaic_kicker": "Γραφείο",
    "rent_services_mosaic_title": "Υπηρεσίες του γραφείου μας",
    "rent_services_mosaic_lead": (
        "Ό,τι προσφέρει το γραφείο δίπλα στον στόλο — πριν την κράτηση."
    ),
    "rent_services_mosaic_cards": [],
    "rent_newsletter_enabled": True,
    "rent_newsletter_title": (
        "Θέλεις τα νέα και τις προσφορές του γραφείου στο email σου;"
    ),
    "rent_newsletter_image_url": "/images/rent-nl-coast.jpg",
    "rent_newsletter_panel_color": "#dff3ee",
    "rent_newsletter_button_label": "Γράφομαι στο newsletter",
    "rent_newsletter_email_placeholder": "Συμπλήρωσε το email σου",
    "rent_newsletter_interests": [],
    "trip_extra_options": [],
    "rent_notify_email_enabled": True,
    "rent_notify_sms_enabled": True,
    "rent_notify_email_label": "Θέλω προσφορές στο email",
    "rent_notify_sms_label": "Θέλω ενημερώσεις SMS για την κράτηση",
    "rent_notify_email_default": False,
    "rent_notify_sms_default": False,
    "rent_notify_sms_template_confirmed": (
        "Κράτηση {ref} επιβεβαιώθηκε. Παραλαβή: {pickup} · {start}. {office}"
    ),
    "rent_notify_sms_template_status": "Κράτηση {ref}: νέα κατάσταση {status}. {office}",
    "rent_notify_email_subject": "Κράτηση {ref} — επιβεβαίωση",
    "rent_notify_email_body": (
        "Γεια σου {name},<br/><br/>Η κράτησή σου <strong>{ref}</strong> επιβεβαιώθηκε."
        "<br/>Παραλαβή: {pickup}<br/>Έναρξη: {start}<br/><br/>Ευχαριστούμε,<br/>{office}"
    ),
    "home_slider_enabled": False,
    "home_slider_autoplay": True,
    "home_slider_interval_sec": 5,
    "home_slider_options": {},
    "home_slider_slides": [],
    "rent_slider_enabled": False,
    "rent_slider_autoplay": True,
    "rent_slider_interval_sec": 5,
    "rent_slider_options": {},
    "rent_slider_slides": [],
    "homepage_theme_id": "aegean_classic",
    "accent_color": "#0ea5e9",
    "secondary_color": "#1e3a5f",
    "surface_color": "#f8fafc",
    "rent_fleet_layout_template": "rent_grid_three",
    "rent_fleet_card_template": "rent_premium",
    "rent_theme_id": "light_studio",
    "rent_hero_style": "coastal",
    "rent_hero_layout": "strip",
    "rent_hero_image_url": "/images/rent-hero-coastal-v2.jpg",
    "rent_header_style": "glass",
    "rent_accent_color": "#111315",
    "rent_secondary_color": "#111315",
    "rent_surface_color": "#f4f4f4",
    "show_fleet_section": True,
    "show_why_us_section": True,
    "header_template": "glass_dark",
    "hero_template": "fullscreen_overlay",
    "trips_layout_template": "grid_three",
    "trip_card_template": "premium",
    "footer_template": "classic_columns",
    "intl_trips_layout_template": "editorial_stack",
    "intl_trip_card_template": "abroad_horizontal",
    "trips_section_eyebrow": "Ανακαλύψτε",
    "trips_section_title": "Εκδρομές στην Ελλάδα",
    "trips_section_subtitle": (
        "Ημερήσιες και πολυήμερες διαδρομές με premium στόλο — κράτηση θέσης online."
    ),
    "intl_section_eyebrow": "Διεθνή δρομολόγια",
    "intl_section_title": "Ταξίδια προς το Εξωτερικό",
    "intl_section_subtitle": (
        "Οριζόντια προβολή διεθνών εκδρομών με λεωφορείο — σύρετε για να δείτε όλες."
    ),
    "wallet_home_hook": "",
    "wallet_home_headline": "",
    "wallet_home_body": "",
    "wallet_home_image_url": "",
    "wallet_home_services": [
        {
            "icon": "confirmation_number",
            "title": "Online κράτηση",
            "body": "Κλείστε θέση σε λίγα βήματα από το κινητό.",
        },
        {
            "icon": "qr_code_2",
            "title": "Ψηφιακό εισιτήριο",
            "body": "Το εισιτήριό σας πάντα στο Wallet.",
        },
        {
            "icon": "support_agent",
            "title": "Υποστήριξη γραφείου",
            "body": "Είμαστε δίπλα σας πριν και κατά το ταξίδι.",
        },
    ],
    "wallet_home_news": [],
    "wallet_home_show_trips": True,
    "wallet_home_trips_title": "Επερχόμενες εκδρομές",
    "updated_at": None,
}


class SiteAppearanceResponse(BaseModel):
    logo_url: str = ""
    logo_height_px: int = 40
    logo_max_width_px: int = 180
    logo_radius_px: int = 0
    logo_padding_px: int = 0
    logo_bg_mode: str = "none"
    logo_bg_color: str = "#ffffff"
    logo_shadow: bool = False
    logo_show_name: bool = True
    logo_zoom_pct: int = 100
    logo_shape: str = "wide"
    logo_fit: str = "contain"
    logo_tagline: str = ""
    hero_image_url: str = ""
    hero_image_focal: str = "center"
    hero_overlay_opacity: int = 100
    hero_image_fit: str = "cover"
    hero_height_vh: int = 88
    hero_badge: str = "Premium Ταξιδιωτική Εμπειρία"
    hero_title: str = "Η Ελλάδα, όπως δεν την έχεις ξαναδεί:"
    hero_title_accent: str = "Άνεση, ασφάλεια & θέση εξασφαλισμένη."
    hero_subtitle: str = (
        "Διάλεξτε από τις προγραμματισμένες εκδρομές μας — χωρίς αναζήτηση προορισμού, "
        "μόνο ταξίδια που οργανώνουμε εμείς."
    )
    hero_search_label: str = "Πρόγραμμα εκδρομών"
    footer_brand_name: str = ""
    footer_copyright: str = ""
    footer_privacy_label: str = "Πολιτική Απορρήτου"
    footer_privacy_url: str = "#"
    footer_terms_label: str = "Όροι Χρήσης"
    footer_terms_url: str = "#"
    footer_cookies_label: str = "Πολιτική Cookies"
    footer_cookies_url: str = "#"
    footer_contact_email: str = ""
    footer_contact_phone: str = ""
    footer_address: str = ""
    footer_hours: str = ""
    footer_tagline: str = ""
    footer_facebook_url: str = ""
    footer_instagram_url: str = ""
    rent_office_name: str = ""
    rent_logo_url: str = ""
    rent_logo_cleared: bool = False
    rent_logo_show_name: bool = True
    rent_logo_show_in_header: bool = True
    rent_logo_show_in_hero: bool = True
    rent_logo_height_px: int = 40
    rent_logo_header_height_px: int = 40
    rent_logo_hero_height_px: int = 64
    rent_logo_max_width_px: int = 160
    rent_logo_header_max_width_px: int = 240
    rent_logo_hero_max_width_px: int = 280
    rent_logo_radius_px: int = 0
    rent_logo_padding_px: int = 0
    rent_logo_bg_mode: str = "none"
    rent_logo_bg_color: str = "#ffffff"
    rent_logo_shadow: bool = False
    rent_logo_zoom_pct: int = 100
    rent_logo_shape: str = "wide"
    rent_logo_fit: str = "contain"
    rent_logo_tagline: str = ""
    rent_logo_hero_align: str = "left"
    rent_header_compact: bool = False
    rent_hero_title: str = "Το όχημά σας, σε λίγα βήματα"
    rent_hero_copy: str = (
        "Κράτηση, ημερολόγιο και χάρτης παραλαβής — όλα σε μία σελίδα."
    )
    rent_guest_hero_title: str = "Ενοικίαση αυτοκινήτου"
    rent_guest_hero_title_accent: str = "— αναζήτησε, σύγκρινε & κλείσε"
    rent_guest_hero_copy: str = ""
    rent_guest_hero_benefits: list[str] = []
    rent_search_show_dropoff_toggle: bool = True
    rent_search_show_promo: bool = True
    rent_search_submit_label: str = "Αναζήτηση"
    rent_cta_label: str = "Βρες όχημα"
    rent_pickup_locations: list[str] = []
    rent_coverage_options: list[dict] = []
    rent_included_defaults: list[str] = []
    rent_upsell_coverage_id: str = ""
    rent_services_mosaic_enabled: bool = True
    rent_services_mosaic_kicker: str = "Γραφείο"
    rent_services_mosaic_title: str = "Υπηρεσίες του γραφείου μας"
    rent_services_mosaic_lead: str = (
        "Ό,τι προσφέρει το γραφείο δίπλα στον στόλο — πριν την κράτηση."
    )
    rent_services_mosaic_cards: list[dict] = []
    rent_newsletter_enabled: bool = True
    rent_newsletter_title: str = (
        "Θέλεις τα νέα και τις προσφορές του γραφείου στο email σου;"
    )
    rent_newsletter_image_url: str = "/images/rent-nl-coast.jpg"
    rent_newsletter_panel_color: str = "#dff3ee"
    rent_newsletter_button_label: str = "Γράφομαι στο newsletter"
    rent_newsletter_email_placeholder: str = "Συμπλήρωσε το email σου"
    rent_newsletter_interests: list[dict] = []
    trip_extra_options: list[dict] = []
    rent_notify_email_enabled: bool = True
    rent_notify_sms_enabled: bool = True
    rent_notify_email_label: str = "Θέλω προσφορές στο email"
    rent_notify_sms_label: str = "Θέλω ενημερώσεις SMS για την κράτηση"
    rent_notify_email_default: bool = False
    rent_notify_sms_default: bool = False
    rent_notify_sms_template_confirmed: str = ""
    rent_notify_sms_template_status: str = ""
    rent_notify_email_subject: str = ""
    rent_notify_email_body: str = ""
    home_slider_enabled: bool = False
    home_slider_autoplay: bool = True
    home_slider_interval_sec: int = 5
    home_slider_options: dict = {}
    home_slider_slides: list[dict] = []
    rent_slider_enabled: bool = False
    rent_slider_autoplay: bool = True
    rent_slider_interval_sec: int = 5
    rent_slider_options: dict = {}
    rent_slider_slides: list[dict] = []
    homepage_theme_id: str = "aegean_classic"
    accent_color: str = "#0ea5e9"
    secondary_color: str = "#1e3a5f"
    surface_color: str = "#f8fafc"
    rent_fleet_layout_template: str = "rent_grid_three"
    rent_fleet_card_template: str = "rent_premium"
    rent_theme_id: str = "light_studio"
    rent_hero_style: str = "coastal"
    rent_hero_layout: str = "strip"
    rent_hero_image_url: str = "/images/rent-hero-coastal-v2.jpg"
    rent_header_style: str = "glass"
    rent_accent_color: str = "#111315"
    rent_secondary_color: str = "#111315"
    rent_surface_color: str = "#f4f4f4"
    show_fleet_section: bool = True
    show_why_us_section: bool = True
    header_template: str = "glass_dark"
    hero_template: str = "fullscreen_overlay"
    trips_layout_template: str = "grid_three"
    trip_card_template: str = "premium"
    footer_template: str = "classic_columns"
    intl_trips_layout_template: str = "editorial_stack"
    intl_trip_card_template: str = "abroad_horizontal"
    trips_section_eyebrow: str = "Ανακαλύψτε"
    trips_section_title: str = "Εκδρομές στην Ελλάδα"
    trips_section_subtitle: str = (
        "Ημερήσιες και πολυήμερες διαδρομές με premium στόλο — κράτηση θέσης online."
    )
    intl_section_eyebrow: str = "Διεθνή δρομολόγια"
    intl_section_title: str = "Ταξίδια προς το Εξωτερικό"
    intl_section_subtitle: str = (
        "Οριζόντιες κάρτες διεθνών εκδρομών με λεωφορείο — Παρίσι, Ρώμη και Κεντρική Ευρώπη."
    )
    wallet_home_hook: str = ""
    wallet_home_headline: str = ""
    wallet_home_body: str = ""
    wallet_home_image_url: str = ""
    wallet_home_services: list[dict] = []
    wallet_home_news: list[dict] = []
    wallet_home_show_trips: bool = True
    wallet_home_trips_title: str = "Επερχόμενες εκδρομές"
    # Needed by native Wallet scrub guard — without slug, localhost treated Achillio
    # office branding as platform poison and cleared the logo.
    tenant_slug: str | None = None
    updated_at: str | None = None


class CheckoutSettingsResponse(BaseModel):
    checkout_deposit_enabled: bool = True
    checkout_deposit_percent: int = 30
    checkout_bank_transfer_enabled: bool = True
    checkout_bank_name: str = "Eurobank"
    checkout_bank_beneficiary: str = "AeroStride Travel AE"
    checkout_bank_iban: str = "GR1601101250000000012300695"
    checkout_bank_bic: str = "ERBKGRAA"
    checkout_bank_instructions: str = (
        "Μετά την κατάθεση, στείλτε την απόδειξη στο email υποστήριξης. "
        "Η κράτηση επιβεβαιώνεται εντός 24 ωρών."
    )
    checkout_bank_reference_template: str = "VOY-{pnr}"


class SiteAppearanceUpdate(BaseModel):
    logo_url: str | None = None
    logo_height_px: int | None = None
    logo_max_width_px: int | None = None
    logo_radius_px: int | None = None
    logo_padding_px: int | None = None
    logo_bg_mode: str | None = None
    logo_bg_color: str | None = None
    logo_shadow: bool | None = None
    logo_show_name: bool | None = None
    logo_zoom_pct: int | None = None
    logo_shape: str | None = None
    logo_fit: str | None = None
    logo_tagline: str | None = None
    hero_image_url: str | None = None
    hero_image_focal: str | None = None
    hero_overlay_opacity: int | None = None
    hero_image_fit: str | None = None
    hero_height_vh: int | None = None
    hero_badge: str | None = None
    hero_title: str | None = None
    hero_title_accent: str | None = None
    hero_subtitle: str | None = None
    hero_search_label: str | None = None
    footer_brand_name: str | None = None
    footer_copyright: str | None = None
    footer_privacy_label: str | None = None
    footer_privacy_url: str | None = None
    footer_terms_label: str | None = None
    footer_terms_url: str | None = None
    footer_cookies_label: str | None = None
    footer_cookies_url: str | None = None
    footer_contact_email: str | None = None
    footer_contact_phone: str | None = None
    footer_address: str | None = None
    footer_hours: str | None = None
    footer_tagline: str | None = None
    footer_facebook_url: str | None = None
    footer_instagram_url: str | None = None
    rent_office_name: str | None = None
    rent_logo_url: str | None = None
    rent_logo_cleared: bool | None = None
    rent_logo_show_name: bool | None = None
    rent_logo_show_in_header: bool | None = None
    rent_logo_show_in_hero: bool | None = None
    rent_logo_height_px: int | None = None
    rent_logo_header_height_px: int | None = None
    rent_logo_hero_height_px: int | None = None
    rent_logo_max_width_px: int | None = None
    rent_logo_header_max_width_px: int | None = None
    rent_logo_hero_max_width_px: int | None = None
    rent_logo_radius_px: int | None = None
    rent_logo_padding_px: int | None = None
    rent_logo_bg_mode: str | None = None
    rent_logo_bg_color: str | None = None
    rent_logo_shadow: bool | None = None
    rent_logo_zoom_pct: int | None = None
    rent_logo_shape: str | None = None
    rent_logo_fit: str | None = None
    rent_logo_tagline: str | None = None
    rent_logo_hero_align: str | None = None
    rent_header_compact: bool | None = None
    rent_hero_title: str | None = None
    rent_hero_copy: str | None = None
    rent_guest_hero_title: str | None = None
    rent_guest_hero_title_accent: str | None = None
    rent_guest_hero_copy: str | None = None
    rent_guest_hero_benefits: list[str] | None = None
    rent_search_show_dropoff_toggle: bool | None = None
    rent_search_show_promo: bool | None = None
    rent_search_submit_label: str | None = None
    rent_cta_label: str | None = None
    rent_pickup_locations: list[str] | None = None
    rent_coverage_options: list[dict] | None = None
    rent_included_defaults: list[str] | None = None
    rent_upsell_coverage_id: str | None = None
    rent_services_mosaic_enabled: bool | None = None
    rent_services_mosaic_kicker: str | None = None
    rent_services_mosaic_title: str | None = None
    rent_services_mosaic_lead: str | None = None
    rent_services_mosaic_cards: list[dict] | None = None
    rent_newsletter_enabled: bool | None = None
    rent_newsletter_title: str | None = None
    rent_newsletter_image_url: str | None = None
    rent_newsletter_panel_color: str | None = None
    rent_newsletter_button_label: str | None = None
    rent_newsletter_email_placeholder: str | None = None
    rent_newsletter_interests: list[dict] | None = None
    trip_extra_options: list[dict] | None = None
    rent_notify_email_enabled: bool | None = None
    rent_notify_sms_enabled: bool | None = None
    rent_notify_email_label: str | None = None
    rent_notify_sms_label: str | None = None
    rent_notify_email_default: bool | None = None
    rent_notify_sms_default: bool | None = None
    rent_notify_sms_template_confirmed: str | None = None
    rent_notify_sms_template_status: str | None = None
    rent_notify_email_subject: str | None = None
    rent_notify_email_body: str | None = None
    home_slider_enabled: bool | None = None
    home_slider_autoplay: bool | None = None
    home_slider_interval_sec: int | None = None
    home_slider_options: dict | None = None
    home_slider_slides: list[dict] | None = None
    rent_slider_enabled: bool | None = None
    rent_slider_autoplay: bool | None = None
    rent_slider_interval_sec: int | None = None
    rent_slider_options: dict | None = None
    rent_slider_slides: list[dict] | None = None
    homepage_theme_id: str | None = None
    accent_color: str | None = None
    secondary_color: str | None = None
    surface_color: str | None = None
    rent_fleet_layout_template: str | None = None
    rent_fleet_card_template: str | None = None
    rent_theme_id: str | None = None
    rent_hero_style: str | None = None
    rent_hero_layout: str | None = None
    rent_hero_image_url: str | None = None
    rent_header_style: str | None = None
    rent_accent_color: str | None = None
    rent_secondary_color: str | None = None
    rent_surface_color: str | None = None
    show_fleet_section: bool | None = None
    show_why_us_section: bool | None = None
    header_template: str | None = None
    hero_template: str | None = None
    trips_layout_template: str | None = None
    trip_card_template: str | None = None
    footer_template: str | None = None
    intl_trips_layout_template: str | None = None
    intl_trip_card_template: str | None = None
    trips_section_eyebrow: str | None = None
    trips_section_title: str | None = None
    trips_section_subtitle: str | None = None
    intl_section_eyebrow: str | None = None
    intl_section_title: str | None = None
    intl_section_subtitle: str | None = None
    wallet_home_hook: str | None = None
    wallet_home_headline: str | None = None
    wallet_home_body: str | None = None
    wallet_home_image_url: str | None = None
    wallet_home_services: list[dict] | None = None
    wallet_home_news: list[dict] | None = None
    wallet_home_show_trips: bool | None = None
    wallet_home_trips_title: str | None = None


def _clamp_logo_fields(data: dict) -> dict:
    out = {**data}
    if "logo_height_px" in out and out["logo_height_px"] is not None:
        try:
            out["logo_height_px"] = max(20, min(120, int(out["logo_height_px"])))
        except (TypeError, ValueError):
            out["logo_height_px"] = 40
    if "logo_max_width_px" in out and out["logo_max_width_px"] is not None:
        try:
            out["logo_max_width_px"] = max(60, min(440, int(out["logo_max_width_px"])))
        except (TypeError, ValueError):
            out["logo_max_width_px"] = 180
    if "logo_radius_px" in out and out["logo_radius_px"] is not None:
        try:
            out["logo_radius_px"] = max(0, min(48, int(out["logo_radius_px"])))
        except (TypeError, ValueError):
            out["logo_radius_px"] = 0
    if "logo_padding_px" in out and out["logo_padding_px"] is not None:
        try:
            out["logo_padding_px"] = max(0, min(24, int(out["logo_padding_px"])))
        except (TypeError, ValueError):
            out["logo_padding_px"] = 0
    if "logo_bg_mode" in out and out["logo_bg_mode"] is not None:
        mode = str(out.get("logo_bg_mode") or "none").strip().lower()
        out["logo_bg_mode"] = mode if mode in ("none", "white", "soft", "dark", "custom") else "none"
    if "logo_bg_color" in out and out["logo_bg_color"] is not None:
        color = str(out.get("logo_bg_color") or "#ffffff").strip()
        out["logo_bg_color"] = color if color.startswith("#") and len(color) in (4, 7) else "#ffffff"
    if "logo_zoom_pct" in out and out["logo_zoom_pct"] is not None:
        try:
            out["logo_zoom_pct"] = max(50, min(300, int(out["logo_zoom_pct"])))
        except (TypeError, ValueError):
            out["logo_zoom_pct"] = 100
    if "logo_shape" in out and out["logo_shape"] is not None:
        shape = str(out.get("logo_shape") or "wide").strip().lower()
        out["logo_shape"] = shape if shape in ("wide", "square", "circle", "frameless") else "wide"
    if "logo_fit" in out and out["logo_fit"] is not None:
        fit = str(out.get("logo_fit") or "contain").strip().lower()
        out["logo_fit"] = fit if fit in ("contain", "cover") else "contain"
    if "logo_tagline" in out and out["logo_tagline"] is not None:
        out["logo_tagline"] = str(out.get("logo_tagline") or "").strip()[:80]
    if "logo_shadow" in out and out["logo_shadow"] is not None:
        out["logo_shadow"] = bool(out["logo_shadow"])
    if "logo_show_name" in out and out["logo_show_name"] is not None:
        out["logo_show_name"] = bool(out["logo_show_name"])
    if "hero_overlay_opacity" in out and out["hero_overlay_opacity"] is not None:
        try:
            out["hero_overlay_opacity"] = max(0, min(100, int(out["hero_overlay_opacity"])))
        except (TypeError, ValueError):
            out["hero_overlay_opacity"] = 100
    if "hero_height_vh" in out and out["hero_height_vh"] is not None:
        try:
            out["hero_height_vh"] = max(50, min(100, int(out["hero_height_vh"])))
        except (TypeError, ValueError):
            out["hero_height_vh"] = 88
    if "hero_image_fit" in out and out["hero_image_fit"] is not None:
        fit = str(out.get("hero_image_fit") or "cover").strip().lower()
        out["hero_image_fit"] = "contain" if fit == "contain" else "cover"
    if "hero_image_focal" in out and out["hero_image_focal"] is not None:
        focal = str(out.get("hero_image_focal") or "center").strip().lower()
        allowed = {"center", "top", "bottom", "left", "right"}
        out["hero_image_focal"] = focal if focal in allowed else "center"
    if "rent_logo_height_px" in out and out["rent_logo_height_px"] is not None:
        try:
            out["rent_logo_height_px"] = max(20, min(220, int(out["rent_logo_height_px"])))
        except (TypeError, ValueError):
            out["rent_logo_height_px"] = 40
    if "rent_logo_max_width_px" in out and out["rent_logo_max_width_px"] is not None:
        try:
            out["rent_logo_max_width_px"] = max(60, min(440, int(out["rent_logo_max_width_px"])))
        except (TypeError, ValueError):
            out["rent_logo_max_width_px"] = 160
    if "rent_logo_radius_px" in out and out["rent_logo_radius_px"] is not None:
        try:
            out["rent_logo_radius_px"] = max(0, min(48, int(out["rent_logo_radius_px"])))
        except (TypeError, ValueError):
            out["rent_logo_radius_px"] = 0
    if "rent_logo_padding_px" in out and out["rent_logo_padding_px"] is not None:
        try:
            out["rent_logo_padding_px"] = max(0, min(24, int(out["rent_logo_padding_px"])))
        except (TypeError, ValueError):
            out["rent_logo_padding_px"] = 0
    if "rent_logo_bg_mode" in out and out["rent_logo_bg_mode"] is not None:
        mode = str(out.get("rent_logo_bg_mode") or "none").strip().lower()
        out["rent_logo_bg_mode"] = mode if mode in ("none", "white", "soft", "dark", "custom", "glass") else "none"
    if "rent_logo_bg_color" in out and out["rent_logo_bg_color"] is not None:
        color = str(out.get("rent_logo_bg_color") or "#ffffff").strip()
        out["rent_logo_bg_color"] = color if color.startswith("#") and len(color) in (4, 7) else "#ffffff"
    if "rent_logo_zoom_pct" in out and out["rent_logo_zoom_pct"] is not None:
        try:
            out["rent_logo_zoom_pct"] = max(50, min(300, int(out["rent_logo_zoom_pct"])))
        except (TypeError, ValueError):
            out["rent_logo_zoom_pct"] = 100
    if "rent_logo_shape" in out and out["rent_logo_shape"] is not None:
        shape = str(out.get("rent_logo_shape") or "wide").strip().lower()
        out["rent_logo_shape"] = (
            shape if shape in ("wide", "square", "circle", "frameless", "rounded", "pill") else "wide"
        )
    if "rent_logo_fit" in out and out["rent_logo_fit"] is not None:
        fit = str(out.get("rent_logo_fit") or "contain").strip().lower()
        out["rent_logo_fit"] = fit if fit in ("contain", "cover") else "contain"
    if "rent_logo_shadow" in out and out["rent_logo_shadow"] is not None:
        out["rent_logo_shadow"] = bool(out["rent_logo_shadow"])
    if "rent_logo_show_name" in out and out["rent_logo_show_name"] is not None:
        out["rent_logo_show_name"] = bool(out["rent_logo_show_name"])
    if "rent_logo_cleared" in out and out["rent_logo_cleared"] is not None:
        out["rent_logo_cleared"] = bool(out["rent_logo_cleared"])
        if out["rent_logo_cleared"]:
            out["rent_logo_url"] = ""
    if "rent_logo_url" in out and not str(out.get("rent_logo_url") or "").strip():
        if out.get("rent_logo_cleared") is True:
            out["rent_logo_url"] = ""
    if "rent_logo_show_in_header" in out and out["rent_logo_show_in_header"] is not None:
        out["rent_logo_show_in_header"] = bool(out["rent_logo_show_in_header"])
    if "rent_logo_show_in_hero" in out and out["rent_logo_show_in_hero"] is not None:
        out["rent_logo_show_in_hero"] = bool(out["rent_logo_show_in_hero"])
    if "rent_logo_header_height_px" in out and out["rent_logo_header_height_px"] is not None:
        try:
            out["rent_logo_header_height_px"] = max(24, min(140, int(out["rent_logo_header_height_px"])))
        except (TypeError, ValueError):
            out["rent_logo_header_height_px"] = 40
    if "rent_logo_hero_height_px" in out and out["rent_logo_hero_height_px"] is not None:
        try:
            out["rent_logo_hero_height_px"] = max(40, min(220, int(out["rent_logo_hero_height_px"])))
        except (TypeError, ValueError):
            out["rent_logo_hero_height_px"] = 64
    if "rent_logo_header_max_width_px" in out and out["rent_logo_header_max_width_px"] is not None:
        try:
            out["rent_logo_header_max_width_px"] = max(80, min(360, int(out["rent_logo_header_max_width_px"])))
        except (TypeError, ValueError):
            out["rent_logo_header_max_width_px"] = 240
    if "rent_logo_hero_max_width_px" in out and out["rent_logo_hero_max_width_px"] is not None:
        try:
            out["rent_logo_hero_max_width_px"] = max(80, min(440, int(out["rent_logo_hero_max_width_px"])))
        except (TypeError, ValueError):
            out["rent_logo_hero_max_width_px"] = 280
    if "rent_logo_tagline" in out and out["rent_logo_tagline"] is not None:
        out["rent_logo_tagline"] = str(out.get("rent_logo_tagline") or "").strip()[:80]
    if "rent_logo_hero_align" in out and out["rent_logo_hero_align"] is not None:
        align = str(out.get("rent_logo_hero_align") or "left").strip().lower()
        out["rent_logo_hero_align"] = "center" if align == "center" else "left"
    if "rent_header_compact" in out and out["rent_header_compact"] is not None:
        out["rent_header_compact"] = bool(out["rent_header_compact"])
    return out


def _read_appearance() -> dict:
    if not _appearance_file().exists():
        return normalize_rent_theme_appearance({**DEFAULT_SITE_APPEARANCE})
    try:
        raw = json.loads(_appearance_file().read_text(encoding="utf-8"))
    except (json.JSONDecodeError, TypeError):
        return normalize_rent_theme_appearance({**DEFAULT_SITE_APPEARANCE})
    merged = {**DEFAULT_SITE_APPEARANCE, **raw}
    brand = str(merged.get("footer_brand_name") or "").strip()
    if not brand or brand.lower() in {"aerostride", "poreiago"}:
        merged["footer_brand_name"] = ""
    copyright_text = str(merged.get("footer_copyright") or "")
    if not copyright_text or re.search(r"aerostride|poreiago", copyright_text, re.I):
        merged["footer_copyright"] = ""
    return normalize_rent_theme_appearance(merged)


def _write_appearance(data: dict) -> dict:
    _appearance_file().parent.mkdir(parents=True, exist_ok=True)
    merged = normalize_rent_theme_appearance({**DEFAULT_SITE_APPEARANCE, **data})
    merged["updated_at"] = datetime.now(timezone.utc).isoformat()
    _appearance_file().write_text(
        json.dumps(merged, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    return merged


def _asset_file(kind: str) -> Path | None:
    for ext in (".jpg", ".jpeg", ".png", ".webp", ".gif"):
        path = _upload_dir() / f"{kind}{ext}"
        if path.is_file():
            return path
    return None


def _asset_api_url(kind: str) -> str:
    path = _asset_file(kind)
    if not path:
        return ""
    version = int(path.stat().st_mtime)
    return f"/api/site/assets/{kind}?v={version}"


def _is_platform_host(host: str | None) -> bool:
    value = str(host or "").strip()
    if not value:
        return True
    return bool(_PLATFORM_HOST_RE.match(value))


def _scrub_achillio_from_platform_appearance(data: dict) -> dict:
    """Never serve Achillio Travel identity from the shared PoreiaGo file store."""
    out = dict(data or {})
    ach_re = re.compile(r"achillio|achillion", re.I)
    brand_poisoned = False
    for key in ("footer_brand_name", "rent_office_name", "display_name", "footer_copyright"):
        if ach_re.search(str(out.get(key) or "")):
            brand_poisoned = True
            out[key] = "PoreiaGo" if key != "footer_copyright" else ""
    logo = str(out.get("logo_url") or "")
    if ach_re.search(logo) or brand_poisoned:
        out["logo_url"] = ""
    if ach_re.search(str(out.get("hero_image_url") or "")):
        out["hero_image_url"] = ""
    return out


def purge_mistaken_platform_logo(*, force: bool = False) -> bool:
    """Remove Achillion Travel logo from the PoreiaGo platform appearance store.

    The shared uploads/site/logo.* file was used as the marketing-site logo on
    poreiago.com. Tenant offices keep their own branding in Postgres.
    """
    if not force and _purge_achillion_marker().exists():
        return False
    removed_files = 0
    try:
        _upload_dir().mkdir(parents=True, exist_ok=True)
        for path in list(_upload_dir().glob("logo.*")):
            path.unlink(missing_ok=True)
            removed_files += 1
        current = _read_appearance()
        logo = str(current.get("logo_url") or "").strip()
        if logo:
            current["logo_url"] = ""
            _write_appearance(current)
        _data_root().mkdir(parents=True, exist_ok=True)
        _purge_achillion_marker().write_text(
            "Cleared platform site logo — Achillion Travel mark was incorrectly "
            "used on PoreiaGo marketing hosts.\n",
            encoding="utf-8",
        )
        logger.info(
            "Purged mistaken platform logo (removed_files=%s, cleared_logo_url=%s)",
            removed_files,
            bool(logo),
        )
        return True
    except OSError as exc:
        logger.warning("Failed to purge mistaken platform logo: %s", exc)
        return False


def _read_checkout_settings(tenant_id: str | None = None) -> dict:
    try:
        from travel_platform.settings.payment_settings_store import get_public_payment_settings

        pub = get_public_payment_settings(tenant_id)
        default_account = next((a for a in pub["bank_accounts"] if a.get("is_default")), None)
        if not default_account and pub["bank_accounts"]:
            default_account = pub["bank_accounts"][0]
        default_account = default_account or {}
        return {
            "checkout_deposit_enabled": bool(pub["deposit"].get("enabled", True)),
            "checkout_deposit_percent": int(pub["deposit"].get("percent") or 30),
            "checkout_bank_transfer_enabled": bool(
                pub["methods"].get("bank_transfer", {}).get("enabled", True)
            ),
            "checkout_bank_name": default_account.get("bank_name") or "",
            "checkout_bank_beneficiary": default_account.get("beneficiary") or "",
            "checkout_bank_iban": default_account.get("iban") or "",
            "checkout_bank_bic": default_account.get("bic") or "",
            "checkout_bank_instructions": (
                default_account.get("instructions") or pub.get("global_bank_instructions") or ""
            ),
            "checkout_bank_reference_template": default_account.get("reference_template") or "VOY-{pnr}",
        }
    except Exception:
        pass
    defaults = {
        "checkout_deposit_enabled": True,
        "checkout_deposit_percent": 30,
        "checkout_bank_transfer_enabled": True,
        "checkout_bank_name": "Eurobank",
        "checkout_bank_beneficiary": "AeroStride Travel AE",
        "checkout_bank_iban": "GR1601101250000000012300695",
        "checkout_bank_bic": "ERBKGRAA",
        "checkout_bank_instructions": (
            "Μετά την κατάθεση, στείλτε την απόδειξη στο email υποστήριξης. "
            "Η κράτηση επιβεβαιώνεται εντός 24 ωρών."
        ),
        "checkout_bank_reference_template": "VOY-{pnr}",
    }
    if not _platform_settings_file().exists():
        return defaults
    try:
        raw = json.loads(_platform_settings_file().read_text(encoding="utf-8"))
    except (json.JSONDecodeError, TypeError, OSError):
        return defaults
    try:
        pct = int(raw.get("checkout_deposit_percent") or 30)
    except (TypeError, ValueError):
        pct = 30
    pct = max(5, min(90, pct))
    iban = str(raw.get("checkout_bank_iban") or defaults["checkout_bank_iban"]).replace(" ", "").strip()
    return {
        "checkout_deposit_enabled": bool(raw.get("checkout_deposit_enabled", True)),
        "checkout_deposit_percent": pct,
        "checkout_bank_transfer_enabled": bool(raw.get("checkout_bank_transfer_enabled", True)),
        "checkout_bank_name": str(raw.get("checkout_bank_name") or defaults["checkout_bank_name"]).strip(),
        "checkout_bank_beneficiary": str(
            raw.get("checkout_bank_beneficiary") or defaults["checkout_bank_beneficiary"]
        ).strip(),
        "checkout_bank_iban": iban,
        "checkout_bank_bic": str(raw.get("checkout_bank_bic") or defaults["checkout_bank_bic"]).strip(),
        "checkout_bank_instructions": str(
            raw.get("checkout_bank_instructions") or defaults["checkout_bank_instructions"]
        ).strip(),
        "checkout_bank_reference_template": str(
            raw.get("checkout_bank_reference_template") or defaults["checkout_bank_reference_template"]
        ).strip(),
    }


@router.get("/api/site/checkout-settings", response_model=CheckoutSettingsResponse)
async def get_public_checkout_settings(request: Request):
    from api.request_tenant import public_tenant_id

    tid = await public_tenant_id(request)
    return CheckoutSettingsResponse(**_read_checkout_settings(tid))


async def _appearance_for_tenant_id(tenant_id: str) -> SiteAppearanceResponse | None:
    """Load public office branding by sealed wallet / office UUID."""
    try:
        from uuid import UUID

        from app.core.database import AsyncSessionLocal
        from app.services.tenant_site_appearance_service import TenantSiteAppearanceService

        tid = UUID(str(tenant_id).strip())
    except Exception:
        return None
    try:
        async with AsyncSessionLocal() as session:
            data = await TenantSiteAppearanceService(session).get_appearance(tid)
            clean = {k: v for k, v in data.items() if k in SiteAppearanceResponse.model_fields}
            return SiteAppearanceResponse(**{**DEFAULT_SITE_APPEARANCE, **clean})
    except Exception:
        logger.debug("appearance by tenant_id failed", exc_info=True)
        return None


@router.get("/api/site/appearance", response_model=SiteAppearanceResponse)
async def get_public_site_appearance(
    request: Request,
    host: str | None = Query(default=None),
    tenant_id: str | None = Query(
        default=None,
        description="Sealed wallet office UUID (native Capacitor / localhost)",
    ),
):
    purge_mistaken_platform_logo()

    # Native My Wallet: Host is localhost — resolve branding from sealed tenant_id.
    explicit_tid = (tenant_id or "").strip()
    if explicit_tid:
        by_tid = await _appearance_for_tenant_id(explicit_tid)
        if by_tid is not None:
            return by_tid

    # Prefer explicit ?host=, else the browser Host (custom domains like achilliotravel.com).
    effective_host = (host or "").strip() or (
        request.headers.get("x-forwarded-host")
        or request.headers.get("host")
        or ""
    ).split(",")[0].strip()
    if effective_host:
        # Strip port if present.
        effective_host = effective_host.split(":")[0].strip().lower()

    # Prefer tenant homepage from Postgres when Host maps to an office.
    if effective_host:
        try:
            from app.core.database import AsyncSessionLocal
            from olympus.tenant.domain_resolver import DomainResolver
            from app.services.tenant_site_appearance_service import TenantSiteAppearanceService

            async with AsyncSessionLocal() as session:
                resolved = await DomainResolver(session).resolve(effective_host)
                if resolved:
                    data = await TenantSiteAppearanceService(session).get_appearance(resolved.tenant_id)
                    # Drop internal keys not in response model.
                    clean = {k: v for k, v in data.items() if k in SiteAppearanceResponse.model_fields}
                    return SiteAppearanceResponse(**{**DEFAULT_SITE_APPEARANCE, **clean})
        except Exception:
            pass

        # Custom / office host without DB row — never serve PoreiaGo platform logo.
        if not _is_platform_host(effective_host):
            data = {**DEFAULT_SITE_APPEARANCE, **_read_appearance()}
            logo = str(data.get("logo_url") or "")
            if _is_platform_placeholder_logo(logo):
                data["logo_url"] = ""
            return SiteAppearanceResponse(**data)

    data = _read_appearance()
    # Platform marketing hosts: never auto-fill logo from the shared uploads/site
    # file store. That path resurrected the Achillion Travel mark after logo_url
    # was cleared in JSON. Explicit admin uploads still set logo_url on write.
    if not _is_platform_host(effective_host) and not data.get("logo_url"):
        api_logo = _asset_api_url("logo")
        if api_logo:
            data["logo_url"] = api_logo
    if data.get("hero_image_url") in ("", "/api/site/assets/hero"):
        api_hero = _asset_api_url("hero")
        if api_hero:
            data["hero_image_url"] = api_hero
    if _is_platform_host(effective_host):
        data = _scrub_achillio_from_platform_appearance(data)
    return SiteAppearanceResponse(**data)


@router.get("/api/site/assets/{kind}")
async def get_site_asset(kind: str):
    if kind not in _ALLOWED_KINDS:
        raise HTTPException(status_code=404, detail="Asset not found")
    path = _asset_file(kind)
    if not path:
        raise HTTPException(status_code=404, detail="Asset not found")
    media_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return FileResponse(path, media_type=media_type)


@router.get("/api/site/driver-photos/{filename}")
async def get_driver_photo(filename: str):
    """Public driver headshot for admin + driver PWA headers."""
    import os
    import re

    if not re.fullmatch(r"[A-Za-z0-9._-]+", filename) or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    data_root = Path(os.getenv("POREIAGO_DATA_DIR") or Path(__file__).resolve().parents[1] / "data")
    path = (data_root / "uploads" / "driver_photos" / filename).resolve()
    allowed_root = (data_root / "uploads" / "driver_photos").resolve()
    if not str(path).startswith(str(allowed_root)) or not path.is_file():
        raise HTTPException(status_code=404, detail="Photo not found")
    media_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return FileResponse(
        path,
        media_type=media_type,
        headers={
            # Tiny map avatars are fetched often — let browsers keep them warm.
            "Cache-Control": "public, max-age=604800, immutable",
        },
    )


@router.get("/api/site/office-assets/{tenant_id}/{kind}/{filename}")
async def get_office_site_asset(tenant_id: str, kind: str, filename: str):
    """Public office logo/hero for storefront + admin preview."""
    from uuid import UUID

    from app.services.tenant_office_asset_service import resolve_office_asset_path

    try:
        tid = UUID(str(tenant_id))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid tenant") from exc
    path = resolve_office_asset_path(tid, kind, filename)
    if not path:
        raise HTTPException(status_code=404, detail="Asset not found")
    media_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return FileResponse(
        path,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=86400"},
    )


@router.get("/api/site/fleet-photos/{filename}")
async def get_fleet_vehicle_photo(filename: str):
    """Public fleet bus photo for admin list, detail, map, and website showcase."""
    import os
    import re

    if not re.fullmatch(r"[A-Za-z0-9._-]+", filename) or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    data_root = Path(os.getenv("POREIAGO_DATA_DIR") or Path(__file__).resolve().parents[1] / "data")
    path = (data_root / "uploads" / "fleet_photos" / filename).resolve()
    allowed_root = (data_root / "uploads" / "fleet_photos").resolve()
    if not str(path).startswith(str(allowed_root)) or not path.is_file():
        raise HTTPException(status_code=404, detail="Photo not found")
    media_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return FileResponse(
        path,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=604800, immutable"},
    )


@router.get("/api/site/rental-photos/{filename}")
async def get_rental_damage_photo(filename: str):
    """Public rental check-in/out damage selfie for admin desk."""
    import os
    import re

    if not re.fullmatch(r"[A-Za-z0-9._-]+", filename) or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    data_root = Path(os.getenv("POREIAGO_DATA_DIR") or Path(__file__).resolve().parents[1] / "data")
    path = (data_root / "uploads" / "rental_damage" / filename).resolve()
    allowed_root = (data_root / "uploads" / "rental_damage").resolve()
    if not str(path).startswith(str(allowed_root)) or not path.is_file():
        raise HTTPException(status_code=404, detail="Photo not found")
    media_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return FileResponse(
        path,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=604800, immutable"},
    )


async def _reject_non_platform_shared_appearance(request: Request) -> None:
    """
    Shared site_appearance.json is PoreiaGo marketing only.

    Achillio Travel / customer offices must use Postgres
    ``/api/v1/branding/site-appearance`` — never overwrite the shared file.
    """
    tid = getattr(request.state, "tenant_id", None)
    if not tid:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            try:
                import jwt
                from middleware.tenant import _jwt_settings

                secret, algorithm, _ = _jwt_settings()
                if secret:
                    payload = jwt.decode(auth[7:].strip(), secret, algorithms=[algorithm])
                    tid = payload.get("tenant_id")
            except Exception:
                tid = None
    if not tid:
        return
    try:
        from uuid import UUID

        from sqlalchemy import select

        from app.core.database import AsyncSessionLocal
        from app.models.tenant import Tenant
        from app.services.tenant_modules import (
            is_achillio_travel_office,
            is_poreiago_platform_office,
        )

        async with AsyncSessionLocal() as db:
            row = await db.execute(select(Tenant).where(Tenant.id == UUID(str(tid))).limit(1))
            tenant = row.scalar_one_or_none()
            if not tenant:
                return
            if is_achillio_travel_office(tenant) or not is_poreiago_platform_office(tenant):
                raise HTTPException(
                    status_code=403,
                    detail=(
                        "Η εμφάνιση αυτού του γραφείου αποθηκεύεται μόνο στο "
                        "γραφείο (Postgres) — όχι στο κοινό site_appearance του PoreiaGo"
                    ),
                )
    except HTTPException:
        raise
    except Exception:
        logger.debug("site appearance office seal skipped", exc_info=True)


@router.get("/api/admin/platform/site-appearance", response_model=SiteAppearanceResponse)
async def get_admin_site_appearance():
    return await get_public_site_appearance()


@router.patch("/api/admin/platform/site-appearance", response_model=SiteAppearanceResponse)
async def patch_site_appearance(request: Request, body: SiteAppearanceUpdate):
    await _reject_non_platform_shared_appearance(request)
    current = _read_appearance()
    patch = _clamp_logo_fields(body.model_dump(exclude_unset=True))
    for key, value in patch.items():
        if value is not None:
            current[key] = value
    saved = _write_appearance(current)
    return SiteAppearanceResponse(**saved)


@router.post("/api/admin/platform/site-appearance/upload/{kind}")
async def upload_site_asset(kind: str, request: Request, file: UploadFile = File(...)):
    await _reject_non_platform_shared_appearance(request)
    if kind not in _ALLOWED_KINDS:
        raise HTTPException(status_code=400, detail="Invalid asset kind")
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Only image files are allowed")
    content = await file.read()
    if len(content) > _MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="File too large (max 4 MB)")
    ext = Path(file.filename or "upload.jpg").suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg"):
        ext = ".jpg"
    _upload_dir().mkdir(parents=True, exist_ok=True)
    for old in _upload_dir().glob(f"{kind}.*"):
        old.unlink(missing_ok=True)
    out_path = _upload_dir() / f"{kind}{ext}"
    out_path.write_bytes(content)
    current = _read_appearance()
    url_key = _url_key_for_kind(kind)
    current[url_key] = _asset_api_url(kind)
    saved = _write_appearance(current)
    return {
        "ok": True,
        "kind": kind,
        "url": saved[url_key],
        "appearance": SiteAppearanceResponse(**saved),
    }


@router.delete("/api/admin/platform/site-appearance/upload/{kind}")
async def clear_site_asset(kind: str, request: Request):
    await _reject_non_platform_shared_appearance(request)
    if kind not in _ALLOWED_KINDS:
        raise HTTPException(status_code=400, detail="Invalid asset kind")
    for old in _upload_dir().glob(f"{kind}.*"):
        old.unlink(missing_ok=True)
    current = _read_appearance()
    url_key = _url_key_for_kind(kind)
    if kind == "hero":
        current[url_key] = DEFAULT_SITE_APPEARANCE["hero_image_url"]
    else:
        current[url_key] = ""
    saved = _write_appearance(current)
    return {"ok": True, "appearance": SiteAppearanceResponse(**saved)}


class PublicFleetVehicleResponse(BaseModel):
    id: str
    name: str
    make: str
    model: str
    category: str
    category_label: str = ""
    year: int
    seat_count: int
    amenities: list[str]
    summary: str
    image_url: str
    status_label: str


@router.get("/api/site/fleet", response_model=list[PublicFleetVehicleResponse])
async def get_public_fleet(host: str | None = Query(default=None)):
    from api.fleet_public_reader import read_public_fleet

    tenant_id: str | None = None
    if host:
        try:
            from app.core.database import AsyncSessionLocal
            from olympus.tenant.domain_resolver import DomainResolver

            async with AsyncSessionLocal() as session:
                resolved = await DomainResolver(session).resolve(host)
                if resolved:
                    tenant_id = str(resolved.tenant_id)
        except Exception:
            tenant_id = None

    return read_public_fleet(tenant_id=tenant_id)


class OfficeModulesResponse(BaseModel):
    trips_enabled: bool = True
    rent_enabled: bool = False
    plan: str = "starter"
    mode: str = "trips_only"
    tenant_slug: str | None = None
    office_kind: str = "customer"


_PUBLIC_PLATFORM_SETTING_KEYS = (
    "company_name",
    "support_email",
    "default_locale",
    "timezone",
    "pricing_high_occupancy_threshold",
    "pricing_high_occupancy_markup_pct",
    "pricing_low_occupancy_threshold",
    "pricing_low_occupancy_discount_pct",
    "maintenance_mode",
    "checkout_base_url",
    "checkout_deposit_enabled",
    "checkout_deposit_percent",
    "checkout_bank_transfer_enabled",
    "checkout_bank_name",
    "checkout_bank_beneficiary",
    "checkout_bank_iban",
    "checkout_bank_bic",
    "checkout_bank_instructions",
    "checkout_bank_reference_template",
)


def _public_platform_settings_payload() -> dict:
    """Unauthenticated storefront subset — never requires an admin bearer token."""
    data: dict = {}
    try:
        from api.wallet_compat_router import _settings_dict

        data = dict(_settings_dict() or {})
    except Exception:
        try:
            from travel_platform.settings.platform_store import get_platform_config

            from dataclasses import asdict, is_dataclass

            cfg = get_platform_config()
            if is_dataclass(cfg):
                data = asdict(cfg)
            elif hasattr(cfg, "model_dump"):
                data = cfg.model_dump()
            else:
                data = dict(cfg or {})
        except Exception:
            data = {}
    out = {key: data[key] for key in _PUBLIC_PLATFORM_SETTING_KEYS if key in data}
    out.setdefault("maintenance_mode", False)
    out.setdefault("timezone", "Europe/Athens")
    out.setdefault("default_locale", "el-GR")
    return out


@router.get("/api/site/platform-settings")
async def get_public_platform_settings():
    """Public platform flags for marketing + tenant storefronts (no admin JWT)."""
    return _public_platform_settings_payload()


@router.get("/api/site/modules", response_model=OfficeModulesResponse)
async def get_public_office_modules(
    request: Request,
    host: str | None = Query(default=None),
    tenant_id: str | None = Query(
        default=None,
        description="Sealed wallet office UUID (native Capacitor / localhost)",
    ),
):
    """
    Public storefront modules for an office host.
    Rent-only contracts hide trips; bus plans show trips; add-on enables Rent.
    """
    effective_host = host or request.headers.get("x-forwarded-host") or request.headers.get("host")
    if effective_host and "," in effective_host:
        effective_host = effective_host.split(",")[0].strip()

    explicit_tid = (tenant_id or "").strip()
    if explicit_tid:
        try:
            from uuid import UUID

            from app.core.database import AsyncSessionLocal
            from app.services.tenant_modules import (
                apply_known_office_rent_policy,
                is_achillio_travel_office,
                is_poreiago_platform_office,
                modules_for_tenant,
            )
            from sqlalchemy import select
            from app.models.tenant import Tenant

            tid = UUID(explicit_tid)
            async with AsyncSessionLocal() as session:
                row = await session.execute(select(Tenant).where(Tenant.id == tid))
                tenant = row.scalar_one_or_none()
                if tenant:
                    try:
                        updated = apply_known_office_rent_policy(tenant)
                        if updated is not None:
                            tenant.settings_json = json.dumps(updated, ensure_ascii=False)
                            await session.commit()
                            await session.refresh(tenant)
                    except Exception:
                        logger.debug(
                            "apply_known_office_rent_policy skipped on /site/modules?tenant_id",
                            exc_info=True,
                        )
                    mods = modules_for_tenant(tenant)
                    if is_achillio_travel_office(tenant):
                        kind = "achillio_travel"
                    elif is_poreiago_platform_office(tenant):
                        kind = "poreiago_platform"
                        mods = {
                            **mods,
                            "rent_enabled": True,
                            "trips_enabled": True,
                            "mode": "both",
                        }
                    else:
                        kind = "customer"
                    return OfficeModulesResponse(
                        **mods,
                        tenant_slug=tenant.slug,
                        office_kind=kind,
                    )
        except Exception:
            logger.debug("modules by tenant_id failed", exc_info=True)

    if effective_host:
        try:
            from app.core.database import AsyncSessionLocal
            from olympus.tenant.domain_resolver import DomainResolver
            from app.services.tenant_modules import (
                apply_known_office_rent_policy,
                is_achillio_travel_office,
                is_poreiago_platform_office,
                modules_for_tenant,
            )
            from sqlalchemy import select
            from app.models.tenant import Tenant

            async with AsyncSessionLocal() as session:
                resolved = await DomainResolver(session).resolve(effective_host)
                if resolved:
                    row = await session.execute(
                        select(Tenant).where(Tenant.id == resolved.tenant_id)
                    )
                    tenant = row.scalar_one_or_none()
                    if tenant:
                        try:
                            updated = apply_known_office_rent_policy(tenant)
                            if updated is not None:
                                tenant.settings_json = json.dumps(
                                    updated, ensure_ascii=False
                                )
                                await session.commit()
                                await session.refresh(tenant)
                        except Exception:
                            logger.debug(
                                "apply_known_office_rent_policy skipped on /site/modules",
                                exc_info=True,
                            )
                        mods = modules_for_tenant(tenant)
                        if is_achillio_travel_office(tenant):
                            kind = "achillio_travel"
                        elif is_poreiago_platform_office(tenant):
                            kind = "poreiago_platform"
                            mods = {
                                **mods,
                                "rent_enabled": True,
                                "trips_enabled": True,
                                "mode": "both",
                            }
                        else:
                            kind = "customer"
                        return OfficeModulesResponse(
                            **mods,
                            tenant_slug=tenant.slug,
                            office_kind=kind,
                        )
        except Exception:
            logger.exception("office modules resolve failed for host=%s", effective_host)

    host_l = str(effective_host or "").strip().lower().split(":")[0].removeprefix("www.")
    # PoreiaGo marketing apex — Rent + trips (platform product), not bus-only.
    if host_l in {"", "poreiago.com", "localhost", "127.0.0.1"}:
        return OfficeModulesResponse(
            trips_enabled=True,
            rent_enabled=True,
            plan="professional",
            mode="both",
        )

    # Unknown tenant host — default bus storefront shape.
    return OfficeModulesResponse(
        trips_enabled=True,
        rent_enabled=False,
        plan="starter",
        mode="trips_only",
    )


class OfficeSeoResponse(BaseModel):
    title: str
    site_name: str
    description: str
    canonical_url: str
    is_platform: bool = False
    office_kind: str = "customer"


async def _resolve_office_seo_for_host(request: Request, host: str | None) -> dict:
    from app.services.office_seo import resolve_seo_payload

    effective_host = (host or "").strip() or (
        request.headers.get("x-forwarded-host")
        or request.headers.get("host")
        or ""
    ).split(",")[0].strip()
    if effective_host:
        effective_host = effective_host.split(":")[0].strip().lower()

    scheme = (
        request.headers.get("x-forwarded-proto")
        or request.url.scheme
        or "https"
    ).split(",")[0].strip()
    if scheme not in {"http", "https"}:
        scheme = "https"
    # Public storefronts are always https in production SERP snippets.
    if effective_host and "localhost" not in effective_host and "127.0.0.1" not in effective_host:
        scheme = "https"

    display_name = ""
    footer_brand = ""
    hero_title = ""
    hero_subtitle = ""
    custom_domain = ""

    if effective_host:
        try:
            from app.core.database import AsyncSessionLocal
            from olympus.tenant.domain_resolver import DomainResolver
            from app.services.tenant_site_appearance_service import TenantSiteAppearanceService
            from app.services.tenant_modules import is_achillio_travel_office, modules_for_tenant
            from sqlalchemy import select
            from app.models.tenant import Tenant

            async with AsyncSessionLocal() as session:
                resolved = await DomainResolver(session).resolve(effective_host)
                if resolved:
                    row = await session.execute(
                        select(Tenant).where(Tenant.id == resolved.tenant_id)
                    )
                    tenant = row.scalar_one_or_none()
                    if tenant:
                        custom_domain = str(getattr(tenant, "custom_domain", None) or "")
                        legal = str(getattr(tenant, "legal_name", None) or "").strip()
                        display_name = legal
                        if is_achillio_travel_office(tenant):
                            display_name = display_name or "Achillio Travel"
                    appearance = await TenantSiteAppearanceService(session).get_appearance(
                        resolved.tenant_id
                    )
                    footer_brand = str(appearance.get("footer_brand_name") or "").strip()
                    hero_title = str(appearance.get("hero_title") or "").strip()
                    hero_subtitle = str(appearance.get("hero_subtitle") or "").strip()
                    # Rent-only: SEO must describe car rental, never bus «εκδρομές».
                    if tenant and modules_for_tenant(tenant).get("mode") == "rent_only":
                        rent_title = (
                            str(appearance.get("rent_guest_hero_title") or "").strip()
                            or str(appearance.get("rent_hero_title") or "").strip()
                        )
                        rent_sub = (
                            str(appearance.get("rent_guest_hero_copy") or "").strip()
                            or str(appearance.get("rent_hero_copy") or "").strip()
                        )
                        if rent_title:
                            hero_title = rent_title
                        if rent_sub:
                            hero_subtitle = rent_sub
                    if not display_name:
                        display_name = footer_brand
        except Exception:
            logger.debug(
                "office SEO tenant resolve failed for host=%s",
                effective_host,
                exc_info=True,
            )

        if not display_name:
            try:
                from api.wallet_compat_router import _branding_dict

                branding = _branding_dict(effective_host)
                display_name = str(branding.get("display_name") or "").strip()
                custom_domain = custom_domain or str(branding.get("custom_domain") or "")
            except Exception:
                pass

    return resolve_seo_payload(
        host=effective_host,
        display_name=display_name,
        footer_brand_name=footer_brand,
        hero_title=hero_title,
        hero_subtitle=hero_subtitle,
        custom_domain=custom_domain,
        scheme=scheme,
    )


@router.get("/api/site/seo", response_model=OfficeSeoResponse)
async def get_public_office_seo(
    request: Request,
    host: str | None = Query(default=None),
):
    """Public SEO fields for the current office host (title, description, canonical)."""
    return OfficeSeoResponse(**(await _resolve_office_seo_for_host(request, host)))


@router.get("/api/site/seo-shell", response_class=HTMLResponse)
async def get_public_office_seo_shell(
    request: Request,
    host: str | None = Query(default=None),
):
    """
    SPA index.html with host-aware <title>/meta/JSON-LD injected.

    Nginx proxies document fallbacks here so Googlebot never indexes PoreiaGo
    on a tenant custom domain (or vice versa).
    """
    import httpx
    from app.services.office_seo import inject_office_seo_into_html, spa_shell_internal_url

    seo = await _resolve_office_seo_for_host(request, host)
    shell_url = spa_shell_internal_url(is_platform=bool(seo.get("is_platform")))
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            upstream = await client.get(shell_url)
            upstream.raise_for_status()
            raw = upstream.text
    except Exception:
        logger.exception("seo-shell failed to fetch %s — using minimal document", shell_url)
        esc_title = seo["title"].replace("<", "")
        esc_desc = seo["description"].replace('"', "'")
        raw = (
            "<!doctype html><html lang=\"el\"><head>"
            f"<title>{esc_title}</title>"
            f'<meta name="description" content="{esc_desc}" />'
            "</head><body><div id=\"root\"></div>"
            '<script type="module" src="/assets/index.js"></script>'
            "</body></html>"
        )

    html_out = inject_office_seo_into_html(raw, seo)
    return HTMLResponse(
        content=html_out,
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "X-Office-SEO": str(seo.get("site_name") or "office")[:80],
        },
    )


@router.get("/robots.txt")
@router.get("/api/site/robots.txt")
async def get_public_robots(request: Request, host: str | None = Query(default=None)):
    seo = await _resolve_office_seo_for_host(request, host)
    origin = str(seo.get("canonical_url") or "https://www.poreiago.com/").rstrip("/")
    body = f"User-agent: *\nAllow: /\nSitemap: {origin}/sitemap.xml\n"
    return Response(content=body, media_type="text/plain; charset=utf-8")


@router.get("/sitemap.xml")
@router.get("/api/site/sitemap.xml")
async def get_public_sitemap(request: Request, host: str | None = Query(default=None)):
    seo = await _resolve_office_seo_for_host(request, host)
    origin = str(seo.get("canonical_url") or "https://www.poreiago.com/").rstrip("/")
    paths = ["/", "/my-booking", "/login"]
    parts = []
    for path in paths:
        loc = f"{origin}/" if path == "/" else f"{origin}{path}"
        parts.append(f"  <url><loc>{loc}</loc></url>")
    body = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(parts)
        + "\n</urlset>\n"
    )
    return Response(content=body, media_type="application/xml; charset=utf-8")


class PublicTripResponse(BaseModel):
    id: int
    title: str = ""
    destination: str = ""
    departureTime: str = ""
    arrivalTime: str = ""
    price: float = 0
    childPrice: float | None = None
    availableSeats: int = 0
    totalSeats: int = 0
    description: str = ""
    image: str = ""
    # Gallery for Wallet / storefront covers when primary image is empty.
    images: list[str] = Field(default_factory=list)
    hook: str = ""
    durationLabel: str = ""
    badge: str = ""
    featured: bool = False
    status: str = "published"
    meetingPoint: str = ""
    highlights: list = Field(default_factory=list)
    stops: list = Field(default_factory=list)
    market: str | None = None
    vehicleType: str = ""
    currency: str = "EUR"
    # Office starter catalog (Achillio seed) — Back Office must not strip these.
    officeSeed: bool = False
    catalogSource: str = ""


def _parse_trip_departure(raw: object):
    text = str(raw or "").strip()
    if not text:
        return None
    try:
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _trip_is_past(row: dict, now: datetime | None = None) -> bool:
    dep = _parse_trip_departure(row.get("departureTime") or row.get("departure_time"))
    if dep is None:
        return False
    current = now or datetime.now(timezone.utc)
    return dep < current


async def _public_upcoming_trips(tenant_id: str, rows: list[dict]) -> list[PublicTripResponse]:
    """Published upcoming trips with live available-seat counts."""
    now = datetime.now(timezone.utc)
    upcoming = [dict(row) for row in rows if not _trip_is_past(row, now)]
    occupied_by_trip: dict[int, int] = {}
    try:
        from uuid import UUID

        from app.core.database import AsyncSessionLocal
        from app.services.seat_occupancy import load_occupied_seats_for_trip

        tenant_uuid = UUID(str(tenant_id))
        async with AsyncSessionLocal() as db:
            for row in upcoming:
                try:
                    trip_id = int(row.get("id"))
                except (TypeError, ValueError):
                    continue
                taken = await load_occupied_seats_for_trip(
                    db,
                    tenant_id=tenant_uuid,
                    external_trip_id=trip_id,
                )
                occupied_by_trip[trip_id] = len(taken)
    except Exception:
        logger.debug("public trip occupancy lookup skipped for tenant=%s", tenant_id, exc_info=True)

    out: list[PublicTripResponse] = []
    for row in upcoming:
        cap = int(row.get("totalSeats") or 0)
        try:
            trip_id = int(row.get("id"))
        except (TypeError, ValueError):
            trip_id = None
        if cap > 0 and trip_id is not None and trip_id in occupied_by_trip:
            row["availableSeats"] = max(0, cap - occupied_by_trip[trip_id])
        elif cap > 0:
            stored = int(row.get("availableSeats") or 0)
            row["availableSeats"] = max(0, min(stored, cap))
        out.append(PublicTripResponse(**row))
    return out


@router.get("/api/site/trips", response_model=list[PublicTripResponse])
async def get_public_office_trips(
    request: Request,
    host: str | None = Query(default=None),
    tenant_id: str | None = Query(
        default=None,
        description="Sealed wallet office UUID (native Capacitor / desktop Wallet). "
        "Published catalog only — same trust model as /api/site/appearance?tenant_id=.",
    ),
):
    """
    Published trips for an office — strictly scoped by tenant_id.
    Never returns another office's catalog or shared demo trips.

    Resolution order (matches appearance / modules for sealed Wallet):
    1. Explicit ?tenant_id= (My Wallet seal — Host may be localhost or 127.0.0.1
       behind NPM, so Host alone is unreliable).
    2. Host / X-Forwarded-Host → DomainResolver.
    3. Office Bearer JWT tenant (Back Office hydrate on marketing host).
    """
    from travel_platform.operations.achillio_seed_trips import (
        refresh_achillio_seed_and_heal_bookings,
    )
    from travel_platform.operations.tenant_trip_catalog_store import list_tenant_trips

    # Sealed My Wallet (desktop + native): prefer explicit office UUID.
    # Published trips are public per office — same as appearance/modules.
    explicit_tid = (tenant_id or "").strip() or None
    if explicit_tid:
        try:
            await refresh_achillio_seed_and_heal_bookings(explicit_tid)
        except Exception:
            logger.debug("achillio seed refresh skipped", exc_info=True)
        rows = list_tenant_trips(explicit_tid, published_only=True)
        return await _public_upcoming_trips(explicit_tid, rows)

    effective_host = host or request.headers.get("x-forwarded-host") or request.headers.get("host")
    if effective_host and "," in effective_host:
        effective_host = effective_host.split(",")[0].strip()
    if effective_host and ":" in effective_host:
        effective_host = effective_host.split(":")[0].strip()

    resolved_tenant: str | None = None
    if effective_host:
        try:
            from app.core.database import AsyncSessionLocal
            from olympus.tenant.domain_resolver import DomainResolver

            async with AsyncSessionLocal() as session:
                resolved = await DomainResolver(session).resolve(effective_host)
                if resolved:
                    resolved_tenant = str(resolved.tenant_id)
        except Exception:
            logger.exception("public trips resolve failed for host=%s", effective_host)
            resolved_tenant = None

    tid = resolved_tenant
    if not tid:
        # Fallback: office JWT on marketing host (admin hydrate).
        jwt_tid: str | None = None
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            try:
                import jwt
                from middleware.tenant import _jwt_settings

                secret, algorithm, _ = _jwt_settings()
                if secret:
                    payload = jwt.decode(auth[7:].strip(), secret, algorithms=[algorithm])
                    raw = payload.get("tenant_id")
                    if raw:
                        jwt_tid = str(raw).strip()
            except Exception:
                jwt_tid = None
        if jwt_tid:
            tid = jwt_tid

    if not tid:
        return []

    try:
        await refresh_achillio_seed_and_heal_bookings(tid)
    except Exception:
        logger.debug("achillio seed refresh skipped", exc_info=True)
    rows = list_tenant_trips(tid, published_only=True)
    return await _public_upcoming_trips(tid, rows)