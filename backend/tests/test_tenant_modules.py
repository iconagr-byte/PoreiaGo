"""Unit tests for office trips/rent module derivation."""

from types import SimpleNamespace

from app.models.tenant import TenantPlan
from app.services.tenant_modules import (
    apply_known_office_rent_policy,
    disable_rent_addon_in_settings,
    enable_rent_addon_in_settings,
    initial_settings_for_plan,
    is_achillio_travel_office,
    is_poreiago_platform_office,
    modules_for_settings,
    modules_for_tenant,
    resolve_provision_plan_and_settings,
)


def test_rent_only_plan_hides_trips():
    mods = modules_for_settings(plan=TenantPlan.RENT)
    assert mods["trips_enabled"] is False
    assert mods["rent_enabled"] is True
    assert mods["mode"] == "rent_only"


def test_bus_plan_default_trips_only():
    mods = modules_for_settings(plan=TenantPlan.STARTER)
    assert mods["trips_enabled"] is True
    assert mods["rent_enabled"] is False
    assert mods["mode"] == "trips_only"


def test_bus_plan_with_rent_addon():
    mods = modules_for_settings(
        plan=TenantPlan.PROFESSIONAL,
        settings={"addons": {"rent": True}},
    )
    assert mods["trips_enabled"] is True
    assert mods["rent_enabled"] is True
    assert mods["mode"] == "both"


def test_initial_settings_for_bus_plan_with_rent_addon():
    seed = initial_settings_for_plan(
        TenantPlan.PROFESSIONAL,
        office_name="Achillio Travel",
        rent_addon=True,
    )
    assert seed["addons"]["rent"] is True
    assert seed["modules"]["rent_enabled"] is True
    assert seed["modules"]["trips_enabled"] is True


def test_explicit_modules_override():
    mods = modules_for_settings(
        plan=TenantPlan.STARTER,
        settings={"modules": {"trips_enabled": False, "rent_enabled": True}},
    )
    assert mods["mode"] == "rent_only"


def test_initial_settings_for_rent_plan():
    seed = initial_settings_for_plan(TenantPlan.RENT, office_name="Achillio Travel")
    assert seed["modules"]["rent_enabled"] is True
    assert seed["modules"]["trips_enabled"] is False
    assert seed["site_appearance"]["rent_office_name"] == "Achillio Travel"
    assert seed["site_appearance"]["footer_brand_name"] == "Achillio Travel"
    assert "Το όχημά σας" in seed["site_appearance"]["rent_hero_title"]
    assert seed["site_appearance"]["hero_image_url"] == "/images/rent-hero-coastal-v2.jpg"
    assert seed["site_appearance"]["rent_hero_image_url"] == "/images/rent-hero-coastal-v2.jpg"
    assert "hero-bus-achillio" not in seed["site_appearance"]["hero_image_url"]


def test_resolve_provision_service_modes():
    plan, settings = resolve_provision_plan_and_settings(
        plan=TenantPlan.STARTER, service_mode="buses"
    )
    assert plan is TenantPlan.STARTER
    assert settings["modules"]["trips_enabled"] is True
    assert settings["modules"]["rent_enabled"] is False

    plan, settings = resolve_provision_plan_and_settings(
        plan=TenantPlan.STARTER, service_mode="rent", office_name="Demo Rent"
    )
    assert plan is TenantPlan.RENT
    assert settings["modules"]["rent_enabled"] is True
    assert settings["modules"]["trips_enabled"] is False

    plan, settings = resolve_provision_plan_and_settings(
        plan=TenantPlan.PROFESSIONAL, service_mode="both"
    )
    assert plan is TenantPlan.PROFESSIONAL
    assert settings["modules"]["trips_enabled"] is True
    assert settings["modules"]["rent_enabled"] is True
    assert settings["addons"]["rent"] is True


def test_enable_rent_addon_merge():
    bag = enable_rent_addon_in_settings({"theme": {"primary": "#123"}})
    assert bag["addons"]["rent"] is True
    assert bag["modules"]["rent_enabled"] is True
    assert bag["modules"]["trips_enabled"] is True
    assert bag["theme"]["primary"] == "#123"


def test_enable_rent_addon_forces_trips_on():
    bag = enable_rent_addon_in_settings(
        {"modules": {"trips_enabled": False, "rent_enabled": False}},
    )
    assert bag["modules"]["trips_enabled"] is True
    assert bag["modules"]["rent_enabled"] is True


def test_rent_addon_eligibility_requires_bus_plan():
    from app.services.tenant_modules import rent_addon_eligibility

    bus = SimpleNamespace(
        plan=TenantPlan.PROFESSIONAL,
        is_active=True,
        settings_json="{}",
        slug="demo-office",
        custom_domain=None,
        subdomain="demo",
    )
    ok, err = rent_addon_eligibility(bus, subscription_status="active")
    assert ok is True
    assert err == ""

    achillio = SimpleNamespace(
        plan=TenantPlan.PROFESSIONAL,
        is_active=True,
        settings_json="{}",
        slug="admin-achillio-gr",
        custom_domain="achilliotravel.com",
        subdomain="admin-achillio-gr",
    )
    ok, err = rent_addon_eligibility(achillio, subscription_status="active")
    assert ok is True
    assert err == ""

    rent = SimpleNamespace(
        plan=TenantPlan.RENT,
        is_active=True,
        settings_json='{"modules":{"trips_enabled":false,"rent_enabled":true}}',
        slug="rent-office",
        custom_domain=None,
        subdomain="rentco",
    )
    ok, err = rent_addon_eligibility(rent, subscription_status="active")
    assert ok is False
    assert "αυτόνομο Rent" in err

    canceled = SimpleNamespace(
        plan=TenantPlan.STARTER,
        is_active=True,
        settings_json="{}",
        slug="bus-office",
        custom_domain=None,
        subdomain="busco",
    )
    ok, err = rent_addon_eligibility(canceled, subscription_status="canceled")
    assert ok is False
    assert "ενεργό συμβόλαιο" in err.lower() or "λεωφορείων" in err


def test_disable_rent_addon_keeps_trips():
    bag = disable_rent_addon_in_settings({"addons": {"rent": True}})
    assert bag["addons"]["rent"] is False
    assert bag["modules"]["rent_enabled"] is False
    assert bag["modules"]["trips_enabled"] is True


def test_modules_for_tenant_reads_settings_json():
    tenant = SimpleNamespace(
        plan=TenantPlan.RENT,
        settings_json='{"addons":{"rent":true}}',
    )
    mods = modules_for_tenant(tenant)
    assert mods["mode"] == "rent_only"


def test_achillio_travel_detected_by_domain():
    tenant = SimpleNamespace(
        slug="admin-achillio-gr",
        custom_domain="www.achilliotravel.com",
        legal_name="Achillio Travel",
        subdomain="admin-achillio-gr",
    )
    assert is_achillio_travel_office(tenant) is True
    assert is_poreiago_platform_office(tenant) is False


def test_poreiago_platform_seed_slug_keeps_rent():
    tenant = SimpleNamespace(
        slug="achillio",
        custom_domain=None,
        legal_name="PoreiaGo",
        subdomain="achillio",
        plan=TenantPlan.PROFESSIONAL,
        settings_json=None,
    )
    assert is_poreiago_platform_office(tenant) is True
    updated = apply_known_office_rent_policy(tenant)
    assert updated is not None
    assert updated["modules"]["rent_enabled"] is True
    assert updated["modules"]["trips_enabled"] is True


def test_poreiago_seed_slug_keeps_rent_even_if_legal_or_domain_drift():
    """Production seed slug=achillio must stay PoreiaGo platform (not bus-only)."""
    tenant = SimpleNamespace(
        slug="achillio",
        custom_domain="panel.example.com",
        legal_name="Office Main",
        subdomain="achillio",
        plan=TenantPlan.PROFESSIONAL,
        settings_json='{"modules":{"rent_enabled":false,"trips_enabled":true}}',
    )
    assert is_achillio_travel_office(tenant) is False
    assert is_poreiago_platform_office(tenant) is True
    updated = apply_known_office_rent_policy(tenant)
    assert updated is not None
    assert updated["modules"]["rent_enabled"] is True


def test_poreiago_seed_slug_not_confused_with_achillio_travel():
    seed = SimpleNamespace(
        slug="achillio",
        custom_domain=None,
        legal_name="Achillio Travel",
        subdomain="achillio",
    )
    assert is_achillio_travel_office(seed) is False
    assert is_poreiago_platform_office(seed) is True

    # Stolen domain on platform seed must still count as PoreiaGo (not Travel).
    poisoned = SimpleNamespace(
        slug="achillio",
        custom_domain="www.achilliotravel.com",
        legal_name="Achillio Travel",
        subdomain="achillio",
    )
    assert is_achillio_travel_office(poisoned) is False
    assert is_poreiago_platform_office(poisoned) is True

    travel = SimpleNamespace(
        slug="admin-achillio-gr",
        custom_domain="achilliotravel.com",
        legal_name="Achillio Travel",
        subdomain="admin-achillio-gr",
    )
    assert is_achillio_travel_office(travel) is True
    assert is_poreiago_platform_office(travel) is False


def test_poreiago_platform_detected_by_domain():
    tenant = SimpleNamespace(
        slug="office-main",
        custom_domain="www.poreiago.com",
        legal_name="PoreiaGo SaaS",
        subdomain="office-main",
    )
    assert is_poreiago_platform_office(tenant) is True
    assert is_achillio_travel_office(tenant) is False


def test_achillio_policy_does_not_force_disable_rent():
    tenant = SimpleNamespace(
        slug="admin-achillio-gr",
        custom_domain="achilliotravel.com",
        legal_name="Achillio Travel",
        subdomain="x",
        plan=TenantPlan.PROFESSIONAL,
        settings_json='{"addons":{"rent":true},"modules":{"rent_enabled":true,"trips_enabled":true}}',
    )
    updated = apply_known_office_rent_policy(tenant)
    assert updated is None


def test_unrelated_customer_office_untouched():
    tenant = SimpleNamespace(
        slug="sunny-rentals",
        custom_domain="sunny.example",
        legal_name="Sunny",
        subdomain="sunny",
        plan=TenantPlan.STARTER,
        settings_json=None,
    )
    assert apply_known_office_rent_policy(tenant) is None
