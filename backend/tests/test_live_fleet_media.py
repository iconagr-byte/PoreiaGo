"""Live fleet media enrichment — rental photos + bus model/category."""

from __future__ import annotations

from travel_platform.telemetry.live_fleet_media import (
    DEFAULT_BUS_IMAGE,
    enrich_live_vehicle_media,
    first_vehicle_photo,
)


def test_first_vehicle_photo_prefers_gallery():
    assert (
        first_vehicle_photo(
            {
                "photo_url": "/old.jpg",
                "photo_urls": ["/api/site/rental-photos/cover.jpg", "/api/site/rental-photos/b.jpg"],
            }
        )
        == "/api/site/rental-photos/cover.jpg"
    )


def test_enrich_defaults_without_match():
    media = enrich_live_vehicle_media(driver_id=None, bus_plate=None, vehicle_code=None)
    assert media["vehicle_image_url"] == DEFAULT_BUS_IMAGE
    assert media["photo_url"] is None
    assert media.get("vehicle_model") is None


def test_enrich_rental_vehicle_photo_and_model(monkeypatch):
    rental = {
        "id": "rv-208",
        "plate_number": "ΝΚΒ-4821",
        "model": "Peugeot 208",
        "category": "COMPACT",
        "photo_url": "/api/site/rental-photos/peugeot.jpg",
        "photo_urls": ["/api/site/rental-photos/peugeot.jpg"],
        "gps_device_id": "IMEI-208",
    }

    monkeypatch.setattr(
        "travel_platform.rental.rental_store.list_vehicles",
        lambda tenant_id, category=None: [rental],
    )
    media = enrich_live_vehicle_media(
        driver_id=None,
        bus_plate="ΝΚΒ-4821",
        vehicle_code="ΝΚΒ-4821",
        tenant_id="tenant-rent",
    )
    assert media["vehicle_image_url"] == "/api/site/rental-photos/peugeot.jpg"
    assert media["vehicle_model"] == "Peugeot 208"
    assert media["vehicle_category"] == "COMPACT"
    assert media["bus_plate"] == "ΝΚΒ-4821"


def test_enrich_rental_without_photo_returns_empty_image(monkeypatch):
    rental = {
        "id": "rv-bare",
        "plate_number": "AAA-1111",
        "model": "Toyota Aygo X",
        "category": "MINI",
        "photo_url": None,
        "photo_urls": [],
    }
    monkeypatch.setattr(
        "travel_platform.rental.rental_store.list_vehicles",
        lambda tenant_id, category=None: [rental],
    )
    media = enrich_live_vehicle_media(
        driver_id=None,
        bus_plate="AAA-1111",
        vehicle_code="AAA-1111",
        tenant_id="tenant-rent",
    )
    assert media["vehicle_image_url"] in (None, "")
    assert media["vehicle_model"] == "Toyota Aygo X"
    assert media["vehicle_category"] == "MINI"


def test_enrich_bus_model_and_image(monkeypatch):
    bus = {
        "plate_number": "XAH-4021",
        "make": "Mercedes",
        "model": "Tourismo",
        "category": "Luxury Coach",
        "public_image_url": "/images/fleet-bus-white-tourismo.png",
        "gallery_urls": [],
    }

    class _Svc:
        def list_vehicles(self, tenant_id=None):
            return [bus]

    monkeypatch.setattr(
        "travel_platform.fleet.service_service.service_service",
        _Svc(),
    )
    monkeypatch.setattr(
        "travel_platform.rental.rental_store.list_vehicles",
        lambda tenant_id, category=None: [],
    )
    media = enrich_live_vehicle_media(
        driver_id=None,
        bus_plate="XAH-4021",
        vehicle_code="XAH-4021",
        tenant_id="tenant-bus",
    )
    assert media["vehicle_image_url"] == "/images/fleet-bus-white-tourismo.png"
    assert media["vehicle_model"] == "Mercedes Tourismo"
    assert media["vehicle_category"] == "Luxury Coach"
