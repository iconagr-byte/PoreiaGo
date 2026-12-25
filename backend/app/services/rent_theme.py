"""Canonical /rent theme ids — Light Studio is the default primary theme."""

from __future__ import annotations

from typing import Any

DEFAULT_RENT_THEME_ID = "light_studio"
ACTIVE_RENT_THEME_IDS = frozenset({"light_studio", "graphite_drive"})
THEME_ID_ALIASES = {"yellow_drive": "graphite_drive"}
LEGACY_RENT_THEME_IDS = frozenset(
    {
        "aegean_coast",
        "discover_compare",
        "enterprise_trust",
        "quiet_luxe",
        "sixt_cinematic",
        "cupertino_soft",
    }
)

LIGHT_STUDIO_ACCENT = "#111315"
LIGHT_STUDIO_SECONDARY = "#111315"
LIGHT_STUDIO_SURFACE = "#f4f4f4"

_LEGACY_RENT_ACCENTS = frozenset(
    {"#0a7a6c", "#2563eb", "#15803d", "#a8a29e", "#f97316", "#0071e3"}
)
_LEGACY_RENT_SECONDARIES = frozenset(
    {"#0b3d4a", "#1e3a8a", "#14532d", "#44403c", "#7c2d12", "#1d1d1f"}
)
_LEGACY_RENT_SURFACES = frozenset(
    {"#f0fdfa", "#eff6ff", "#f0fdf4", "#fafaf9", "#fff7ed", "#f5f5f7"}
)


def normalize_rent_theme_id(value: Any) -> str:
    """Accept legacy / unknown ids and fall back to Light Studio."""
    raw = str(value or "").strip()
    raw = THEME_ID_ALIASES.get(raw, raw)
    if raw in ACTIVE_RENT_THEME_IDS:
        return raw
    return DEFAULT_RENT_THEME_ID


def _normalize_hex(value: Any) -> str:
    raw = str(value or "").strip().lower()
    if raw.startswith("#") and len(raw) == 7:
        return raw
    if len(raw) == 6 and all(ch in "0123456789abcdef" for ch in raw):
        return f"#{raw}"
    return ""


def _locked_color(stored: Any, fallback: str, legacy: frozenset[str]) -> str:
    hex_color = _normalize_hex(stored)
    if not hex_color or hex_color in legacy:
        return fallback
    return hex_color


def normalize_rent_theme_appearance(data: dict[str, Any] | None) -> dict[str, Any]:
    """
    Keep existing office rows valid for /rent themes.

    Legacy theme ids and unknown ids resolve to Light Studio. Graphite Drive
    keeps its own appearance fields. Light Studio composition stays locked
    so leftover layout fields cannot change the default theme. Custom hero
    photos and logo-studio fields are left intact.
    """
    out = dict(data or {})
    theme_id = normalize_rent_theme_id(out.get("rent_theme_id"))
    out["rent_theme_id"] = theme_id
    if theme_id != DEFAULT_RENT_THEME_ID:
        return out
    out["rent_hero_style"] = "coastal"
    out["rent_hero_layout"] = "strip"
    out["rent_header_style"] = "glass"
    out["rent_fleet_layout_template"] = "rent_grid_three"
    out["rent_fleet_card_template"] = "rent_premium"
    out["rent_accent_color"] = _locked_color(
        out.get("rent_accent_color"), LIGHT_STUDIO_ACCENT, _LEGACY_RENT_ACCENTS
    )
    out["rent_secondary_color"] = _locked_color(
        out.get("rent_secondary_color"), LIGHT_STUDIO_SECONDARY, _LEGACY_RENT_SECONDARIES
    )
    out["rent_surface_color"] = _locked_color(
        out.get("rent_surface_color"), LIGHT_STUDIO_SURFACE, _LEGACY_RENT_SURFACES
    )
    return out
