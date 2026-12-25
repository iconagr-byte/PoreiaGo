"""Enrich live fleet rows with driver photo + vehicle image for the admin map."""

from __future__ import annotations

from typing import Any


DEFAULT_BUS_IMAGE = "/images/fleet-bus-neutral.png"

_PLACEHOLDER_IMAGES = frozenset(
    {
        "",
        DEFAULT_BUS_IMAGE,
        "/images/fleet-bus-thumb.jpg",
        "/images/hero-bus-achillio.png",
    }
)


def _normalize_plate(value: str | None) -> str:
    return (value or "").strip().upper().replace(" ", "").replace("-", "")


def _clean_url(value: Any) -> str | None:
    raw = str(value or "").strip()
    return raw or None


def _is_placeholder_image(url: str | None) -> bool:
    raw = str(url or "").strip()
    if raw in _PLACEHOLDER_IMAGES:
        return True
    return "hero-bus-achillio" in raw or "fleet-bus-neutral" in raw


def first_vehicle_photo(row: dict[str, Any] | None) -> str | None:
    """Cover photo: photo_urls[0] / gallery_urls[0], then photo_url / public_image_url."""
    if not row:
        return None
    for key in ("photo_urls", "gallery_urls"):
        urls = row.get(key) or []
        if isinstance(urls, list):
            for item in urls:
                url = _clean_url(item)
                if url and not _is_placeholder_image(url):
                    return url
    for key in ("photo_url", "public_image_url", "vehicle_image_url", "image_url"):
        url = _clean_url(row.get(key))
        if url and not _is_placeholder_image(url):
            return url
    return None


def _match_rental_vehicle(
    tenant_id: str | None,
    *,
    plate: str,
    vehicle_code: str,
    vehicle_id: str | None,
    gps_device_id: str | None,
) -> dict[str, Any] | None:
    try:
        from travel_platform.rental.rental_store import list_vehicles
    except Exception:
        return None
    try:
        rows = list_vehicles(tenant_id)
    except Exception:
        return None
    needles = {_normalize_plate(plate), _normalize_plate(vehicle_code)}
    needles.discard("")
    vid = str(vehicle_id or "").strip()
    gps = str(gps_device_id or "").strip().upper()
    for row in rows:
        row_plate = _normalize_plate(row.get("plate_number"))
        row_id = str(row.get("id") or "").strip()
        row_gps = str(row.get("gps_device_id") or "").strip().upper()
        if vid and row_id == vid:
            return row
        if gps and row_gps and row_gps == gps:
            return row
        if row_plate and row_plate in needles:
            return row
    return None


def _match_bus_vehicle(tenant_id: str | None, *, plate: str, vehicle_code: str) -> dict[str, Any] | None:
    try:
        from travel_platform.fleet.service_service import service_service
    except Exception:
        return None
    needle = _normalize_plate(plate) or _normalize_plate(vehicle_code)
    if not needle:
        return None
    try:
        rows = service_service.list_vehicles(tenant_id)
    except Exception:
        try:
            rows = service_service.list_vehicles()
        except Exception:
            return None
    for row in rows:
        row_plate = _normalize_plate(row.get("plate_number") or row.get("code"))
        if row_plate == needle:
            return row
    return None


def enrich_live_vehicle_media(
    *,
    driver_id: str | None,
    bus_plate: str | None = None,
    vehicle_code: str | None = None,
    tenant_id: str | None = None,
    vehicle_id: str | None = None,
    gps_device_id: str | None = None,
) -> dict[str, Any]:
    """Return photo_url + vehicle_image_url (+ optional model/category) for a live vehicle row."""
    photo_url: str | None = None
    vehicle_image_url = DEFAULT_BUS_IMAGE
    resolved_plate = bus_plate or vehicle_code
    vehicle_model: str | None = None
    vehicle_category: str | None = None

    try:
        from travel_platform.settings.drivers_store import get_driver

        driver = get_driver(driver_id) if driver_id else None
        if driver:
            photo_url = getattr(driver, "photo_url", None) or None
            resolved_plate = (
                getattr(driver, "license_plate", None)
                or getattr(driver, "vehicle_code", None)
                or resolved_plate
            )
    except Exception:
        driver = None

    rental = _match_rental_vehicle(
        tenant_id,
        plate=str(resolved_plate or ""),
        vehicle_code=str(vehicle_code or ""),
        vehicle_id=vehicle_id,
        gps_device_id=gps_device_id,
    )
    if rental:
        rental_photo = first_vehicle_photo(rental)
        if rental_photo:
            vehicle_image_url = rental_photo
        else:
            vehicle_image_url = ""
        vehicle_model = _clean_url(rental.get("model"))
        vehicle_category = _clean_url(rental.get("category"))
        resolved_plate = rental.get("plate_number") or resolved_plate
    else:
        bus = _match_bus_vehicle(
            tenant_id,
            plate=str(resolved_plate or ""),
            vehicle_code=str(vehicle_code or ""),
        )
        if bus:
            bus_photo = first_vehicle_photo(bus)
            if bus_photo:
                vehicle_image_url = bus_photo
            make = _clean_url(bus.get("make"))
            model = _clean_url(bus.get("model"))
            vehicle_model = " ".join(part for part in (make, model) if part) or model
            vehicle_category = _clean_url(bus.get("category")) or "BUS"
            resolved_plate = bus.get("plate_number") or resolved_plate

    if vehicle_image_url is None:
        vehicle_image_url = DEFAULT_BUS_IMAGE

    return {
        "photo_url": photo_url,
        "vehicle_image_url": vehicle_image_url or None,
        "bus_plate": resolved_plate or bus_plate or vehicle_code,
        "vehicle_model": vehicle_model,
        "vehicle_category": vehicle_category,
    }
