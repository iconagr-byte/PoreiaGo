"""Authoritative ticket fare quotes from trip catalog, seat pricing, and extras."""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from decimal import Decimal, ROUND_HALF_UP
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status

from travel_platform.operations.tenant_trip_catalog_store import list_tenant_trips
from travel_platform.settings.payment_settings_store import read_payment_settings
from travel_platform.settings.seat_pricing_store import get_layout_pricing

logger = logging.getLogger(__name__)

TWOPLACES = Decimal("0.01")

VEHICLE_LAYOUTS: dict[str, dict[str, Any]] = {
    "Luxury Coach": {"id": "luxury-coach", "vip_rows": {1, 2}},
    "Premium Express": {"id": "premium-express", "vip_rows": {1}},
    "VIP Minibus": {"id": "vip-minibus", "vip_rows": {1}},
}
DEFAULT_LAYOUT = VEHICLE_LAYOUTS["Luxury Coach"]

DEFAULT_TRIP_EXTRAS: list[dict[str, Any]] = [
    {
        "id": "travel_insurance",
        "formKey": "travel_insurance",
        "title": "Ασφάλεια ταξιδιού",
        "eur": 8,
        "priceMode": "per_person",
        "visible": True,
    },
    {
        "id": "meal_pack",
        "formKey": "meal_pack",
        "title": "Πακέτο γεύματος",
        "eur": 12,
        "priceMode": "per_person",
        "visible": True,
    },
    {
        "id": "extra_luggage",
        "formKey": "extra_luggage",
        "title": "Επιπλέον αποσκευή",
        "eur": 5,
        "priceMode": "per_booking",
        "visible": True,
    },
    {
        "id": "guided_tour",
        "formKey": "guided_tour",
        "title": "Ξενάγηση",
        "eur": 15,
        "priceMode": "per_person",
        "visible": True,
    },
]

_SEAT_ROW_RE = re.compile(r"^(\d+)")


def money(value: Any) -> Decimal:
    try:
        raw = Decimal(str(value if value is not None else 0))
    except Exception:
        raw = Decimal("0")
    return raw.quantize(TWOPLACES, rounding=ROUND_HALF_UP)


def normalize_deposit_percent(value: Any) -> int:
    try:
        pct = int(value)
    except (TypeError, ValueError):
        pct = 30
    return max(5, min(90, pct))


def layout_for_vehicle(vehicle_type: str | None) -> dict[str, Any]:
    return VEHICLE_LAYOUTS.get(str(vehicle_type or "").strip(), DEFAULT_LAYOUT)


def seat_row(seat_code: str) -> int | None:
    match = _SEAT_ROW_RE.match(str(seat_code or "").strip().upper())
    if not match:
        return None
    try:
        return int(match.group(1))
    except ValueError:
        return None


def _override_price(raw: Any) -> Decimal | None:
    if raw is None:
        return None
    if isinstance(raw, dict) and raw.get("price_eur") is not None:
        return money(raw.get("price_eur"))
    try:
        return money(raw)
    except Exception:
        return None


def resolve_seat_price(
    seat_code: str,
    *,
    layout_config: dict[str, Any],
    trip_base_price: Decimal,
    vip_rows: set[int],
) -> tuple[Decimal, str]:
    code = str(seat_code or "").strip().upper()
    row = seat_row(code)
    is_vip = row in vip_rows if row is not None else False
    overrides = layout_config.get("seat_overrides") or {}
    override = overrides.get(code) or overrides.get(seat_code)
    override_price = _override_price(override) if override is not None else None
    if override_price is not None:
        return override_price, "vip" if is_vip else "standard"
    if is_vip:
        mode = str(layout_config.get("vip_mode") or "markup")
        if mode == "fixed" and layout_config.get("vip_price_eur") is not None:
            return money(layout_config.get("vip_price_eur")), "vip"
        if mode == "markup":
            pct = Decimal(str(layout_config.get("vip_markup_pct") or 0))
            return money(trip_base_price * (Decimal("1") + pct / Decimal("100"))), "vip"
        return trip_base_price, "vip"
    if str(layout_config.get("standard_mode") or "") == "fixed" and layout_config.get("standard_price_eur") is not None:
        return money(layout_config.get("standard_price_eur")), "standard"
    return trip_base_price, "standard"


def _slug_form_key(raw: Any, fallback: str = "extra") -> str:
    base = re.sub(r"[^a-z0-9]+", "_", str(raw or "").strip().lower()).strip("_")[:40]
    return base or fallback


def normalize_trip_extra_options(raw: Any) -> list[dict[str, Any]]:
    source = raw if isinstance(raw, list) and raw else DEFAULT_TRIP_EXTRAS
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in source:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        if not title:
            continue
        extra_id = str(item.get("id") or "").strip() or _slug_form_key(title)
        form_key = _slug_form_key(item.get("formKey") or item.get("form_key") or extra_id)
        n = 2
        unique = form_key
        while unique in seen:
            unique = f"{form_key}_{n}"
            n += 1
        seen.add(unique)
        try:
            eur = float(item.get("eur", item.get("priceEur", item.get("price_eur", 0))) or 0)
        except (TypeError, ValueError):
            eur = 0.0
        mode = str(item.get("priceMode") or item.get("price_mode") or "per_person").lower()
        out.append(
            {
                "id": extra_id,
                "formKey": unique,
                "title": title,
                "eur": max(0.0, eur),
                "priceMode": "per_booking" if mode == "per_booking" else "per_person",
                "visible": item.get("visible") is not False,
            }
        )
        if len(out) >= 8:
            break
    return out or [dict(row) for row in DEFAULT_TRIP_EXTRAS]


def extra_line_total(option: dict[str, Any], seat_count: int) -> Decimal:
    unit = money(option.get("eur") or 0)
    if option.get("priceMode") == "per_booking":
        return unit
    qty = max(1, int(seat_count or 1))
    return money(unit * qty)


def find_catalog_trip(tenant_id: str, external_trip_id: int) -> dict[str, Any] | None:
    for published_only in (True, False):
        for trip in list_tenant_trips(str(tenant_id), published_only=published_only):
            try:
                if int(trip.get("id")) == int(external_trip_id):
                    return trip
            except (TypeError, ValueError):
                continue
    return None


async def find_trip_for_fare(tenant_id: str, external_trip_id: int) -> dict[str, Any] | None:
    catalog = find_catalog_trip(tenant_id, external_trip_id)
    if catalog:
        return catalog
    try:
        from sqlalchemy import text

        from app.core.database import AsyncSessionLocal

        async with AsyncSessionLocal() as db:
            row = (
                await db.execute(
                    text(
                        "SELECT id, title, base_price FROM trips "
                        "WHERE id = :trip_id LIMIT 1"
                    ),
                    {"trip_id": int(external_trip_id)},
                )
            ).mappings().first()
        if not row:
            return None
        return {
            "id": int(row["id"]),
            "title": row.get("title") or "",
            "price": float(row.get("base_price") or 0),
            "vehicleType": "Luxury Coach",
        }
    except Exception as exc:
        logger.info("Postgres trip fare fallback skipped trip=%s: %s", external_trip_id, exc)
        return None


async def load_trip_extras_catalog(tenant_id: UUID) -> list[dict[str, Any]]:
    try:
        from app.core.database import AsyncSessionLocal
        from app.services.tenant_site_appearance_service import TenantSiteAppearanceService

        async with AsyncSessionLocal() as db:
            appearance = await TenantSiteAppearanceService(db).get_appearance(tenant_id)
            raw = appearance.get("trip_extra_options") if isinstance(appearance, dict) else None
            return normalize_trip_extra_options(raw)
    except Exception as exc:
        logger.info("Trip extras catalog fallback tenant=%s: %s", tenant_id, exc)
        return normalize_trip_extra_options([])


@dataclass
class TicketFareQuote:
    total: Decimal
    seat_subtotal: Decimal
    extras_total: Decimal
    amount_due: Decimal
    balance_due: Decimal
    payment_plan: str
    deposit_percent: int
    deposit_enabled: bool
    trip_title: str
    seat_lines: list[dict[str, Any]] = field(default_factory=list)
    extra_lines: list[dict[str, Any]] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return {
            "total_eur": float(self.total),
            "seat_subtotal_eur": float(self.seat_subtotal),
            "extras_total_eur": float(self.extras_total),
            "amount_due_eur": float(self.amount_due),
            "balance_due_eur": float(self.balance_due),
            "payment_plan": self.payment_plan,
            "deposit_percent": self.deposit_percent,
            "deposit_enabled": self.deposit_enabled,
            "trip_title": self.trip_title,
            "seats": self.seat_lines,
            "extras": self.extra_lines,
        }


def _selected_extra_keys(extras: list[Any] | None) -> list[str]:
    keys: list[str] = []
    for item in extras or []:
        if isinstance(item, str) and item.strip():
            keys.append(item.strip())
            continue
        if not isinstance(item, dict):
            continue
        for field_name in ("formKey", "form_key", "id"):
            val = str(item.get(field_name) or "").strip()
            if val:
                keys.append(val)
                break
    return keys


async def quote_ticket_fare(
    *,
    tenant_id: UUID | str,
    external_trip_id: int | None,
    seats: list[str],
    extras: list[Any] | None = None,
    payment_plan: str | None = None,
    extras_catalog: list[dict[str, Any]] | None = None,
    trip: dict[str, Any] | None = None,
) -> TicketFareQuote:
    if external_trip_id is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Λείπει η εκδρομή για τον υπολογισμό ναύλου.",
        )
    requested = [str(s).strip().upper() for s in seats if str(s).strip()]
    if not requested:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Επιλέξτε τουλάχιστον μία θέση.",
        )

    catalog_trip = trip or await find_trip_for_fare(str(tenant_id), int(external_trip_id))
    if not catalog_trip:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Η εκδρομή δεν βρέθηκε στον κατάλογο του γραφείου.",
        )

    trip_price = money(catalog_trip.get("price") or catalog_trip.get("base_price") or 0)
    if trip_price <= 0:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Η εκδρομή δεν έχει έγκυρη τιμή εισιτηρίου.",
        )

    layout = layout_for_vehicle(catalog_trip.get("vehicleType") or catalog_trip.get("vehicle_type"))
    layout_config = get_layout_pricing(layout["id"], str(tenant_id))
    seat_lines: list[dict[str, Any]] = []
    seat_subtotal = Decimal("0.00")
    for code in requested:
        price, tier = resolve_seat_price(
            code,
            layout_config=layout_config,
            trip_base_price=trip_price,
            vip_rows=set(layout["vip_rows"]),
        )
        seat_lines.append({"number": code, "priceEur": float(price), "tier": tier})
        seat_subtotal += price
    seat_subtotal = money(seat_subtotal)

    catalog = extras_catalog if extras_catalog is not None else await load_trip_extras_catalog(UUID(str(tenant_id)))
    visible = [opt for opt in catalog if opt.get("visible") is not False]
    by_key: dict[str, dict[str, Any]] = {}
    for opt in visible:
        by_key[str(opt.get("formKey") or "")] = opt
        by_key[str(opt.get("id") or "")] = opt

    extra_lines: list[dict[str, Any]] = []
    extras_total = Decimal("0.00")
    seen_extras: set[str] = set()
    for key in _selected_extra_keys(extras):
        opt = by_key.get(key) or by_key.get(_slug_form_key(key))
        if not opt:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=f"Άγνωστη υπηρεσία εκδρομής: {key}",
            )
        canon = str(opt.get("formKey") or opt.get("id"))
        if canon in seen_extras:
            continue
        seen_extras.add(canon)
        line_total = extra_line_total(opt, len(requested))
        extra_lines.append(
            {
                "id": opt.get("id"),
                "formKey": opt.get("formKey"),
                "title": opt.get("title"),
                "qty": 1 if opt.get("priceMode") == "per_booking" else len(requested),
                "lineTotalEur": float(line_total),
            }
        )
        extras_total += line_total
    extras_total = money(extras_total)
    total = money(seat_subtotal + extras_total)
    if total <= 0:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Το σύνολο κράτησης πρέπει να είναι μεγαλύτερο από 0.",
        )

    settings = read_payment_settings(str(tenant_id))
    deposit = settings.get("deposit") or {}
    deposit_enabled = bool(deposit.get("enabled", True))
    deposit_percent = normalize_deposit_percent(deposit.get("percent") or 30)
    plan = "deposit" if str(payment_plan or "").strip().lower() == "deposit" and deposit_enabled else "full"
    if plan == "deposit":
        amount_due = money(total * Decimal(deposit_percent) / Decimal("100"))
        balance_due = money(total - amount_due)
    else:
        amount_due = total
        balance_due = Decimal("0.00")

    return TicketFareQuote(
        total=total,
        seat_subtotal=seat_subtotal,
        extras_total=extras_total,
        amount_due=amount_due,
        balance_due=balance_due,
        payment_plan=plan,
        deposit_percent=deposit_percent,
        deposit_enabled=deposit_enabled,
        trip_title=str(catalog_trip.get("title") or "").strip(),
        seat_lines=seat_lines,
        extra_lines=extra_lines,
    )
