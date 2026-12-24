"""Shared Greek ΑΦΜ (AFM) validation — 9 digits, not all zeros, mod-11 check digit."""

from __future__ import annotations


def normalize_greek_afm(value: str | None) -> str:
    raw = str(value or "").strip().upper().replace(" ", "")
    if raw.startswith("EL") or raw.startswith("GR"):
        raw = raw[2:]
    return raw


def is_valid_greek_afm(value: str | None) -> bool:
    """Greek ΑΦΜ: 9 digits, not all zeros, mod-11 check digit."""
    afm = normalize_greek_afm(value)
    if len(afm) != 9 or not afm.isdigit() or afm == "000000000":
        return False
    total = sum(int(d) * (2 ** (8 - i)) for i, d in enumerate(afm[:8]))
    return (total % 11) % 10 == int(afm[8])
