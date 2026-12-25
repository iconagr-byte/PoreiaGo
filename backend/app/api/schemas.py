from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from travel_platform.compliance.epsilon_strategy import validate_smart_url
from travel_platform.compliance.greek_afm import is_valid_greek_afm, normalize_greek_afm
from travel_platform.compliance.softone_impact_strategy import validate_einvoicing_api_url


class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    tenant_id: UUID | None = None
    tenant_slug: str | None = Field(default=None, max_length=64, description="Optional agency code e.g. achillio")
    mfa_code: str | None = None


class GoogleAdminLoginRequest(BaseModel):
    id_token: str = Field(min_length=10)
    tenant_id: UUID | None = None
    tenant_slug: str | None = Field(default=None, max_length=64)
    mfa_code: str | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    refresh_token: str | None = None
    tenant_id: UUID | None = None
    tenant_slug: str | None = None
    roles: list[str] = Field(default_factory=list)


class RefreshTokenRequest(BaseModel):
    refresh_token: str = Field(min_length=16)


class MfaEnrollResponse(BaseModel):
    provisioning_uri: str
    secret: str


class MfaVerifyRequest(BaseModel):
    code: str = Field(min_length=6, max_length=16)


class BookingCreate(BaseModel):
    trip_id: int | None = None
    passenger_name: str
    passenger_email: EmailStr | None = None
    seat_label: str | None = None
    amount_eur: Decimal = Field(gt=0)
    reference_code: str | None = None
    metadata_json: dict | None = None


class GuestBookingLookup(BaseModel):
    """B2C — recover ticket; requires email + reference (no listing by email alone)."""

    # Optional when Host maps to a tenant (custom domain). Frontend may omit it.
    tenant_id: UUID | None = None
    passenger_email: EmailStr
    reference_code: str = Field(min_length=4, max_length=32)


class GuestBillingDetails(BaseModel):
    """Τιμολόγιο ή απόδειξη, chosen by the customer at checkout."""

    document_type: Literal["receipt", "invoice"] = "receipt"
    vat_id: str | None = Field(None, max_length=12)
    company_name: str | None = Field(None, max_length=200)
    profession: str | None = Field(None, max_length=200)
    tax_office: str | None = Field(None, max_length=100)
    address: str | None = Field(None, max_length=200)
    city: str | None = Field(None, max_length=100)
    zip: str | None = Field(None, max_length=10)

    @field_validator("vat_id", "company_name", "profession", "tax_office", "address", "city", "zip", mode="before")
    @classmethod
    def _strip(cls, value: object) -> object:
        if isinstance(value, str):
            value = " ".join(value.split())
            return value or None
        return value

    @model_validator(mode="after")
    def _invoice_needs_details(self):
        if self.document_type == "invoice":
            vat = (self.vat_id or "").upper().removeprefix("EL").removeprefix("GR")
            if not is_valid_greek_afm(vat):
                raise ValueError("Μη έγκυρο ΑΦΜ για τιμολόγιο.")
            self.vat_id = vat
            missing = [
                label
                for label, val in (
                    ("Επωνυμία", self.company_name),
                    ("ΔΟΥ", self.tax_office),
                    ("Διεύθυνση", self.address),
                    ("Πόλη", self.city),
                    ("ΤΚ", self.zip),
                )
                if not val
            ]
            if missing:
                raise ValueError("Για τιμολόγιο συμπληρώστε: " + ", ".join(missing))
        else:
            # A receipt carries no business details: drop anything sent by mistake.
            self.vat_id = self.company_name = self.profession = self.tax_office = None
            self.address = self.city = self.zip = None
        return self


class GuestBookingCreate(BaseModel):
    """B2C / office checkout — no JWT; tenant_id scopes the organization.

    ``tenant_id`` is optional when the request Host resolves to an office
    (Achillio custom domain / Capacitor → www.achilliotravel.com).
    """

    tenant_id: UUID | None = None
    passenger_name: str
    passenger_email: EmailStr | None = None
    seat_label: str | None = None
    # 0 allowed for pay-on-bus holds when total_eur > 0 (office walk-in).
    amount_eur: Decimal = Field(ge=0)
    external_trip_id: int | None = None
    trip_title: str | None = None
    payment_method: str | None = None
    phone: str | None = None
    seats: list[str] | None = None
    # Optional party members: [{seat, name, role}] — one entry per seat.
    passengers: list[dict] | None = None
    payment_plan: str | None = None
    total_eur: Decimal | None = None
    balance_due: Decimal | None = None
    deposit_percent: int | None = Field(None, ge=5, le=90)
    source: str | None = None
    agent_name: str | None = None
    departure_at: str | None = None
    billing: GuestBillingDetails | None = None
    # Selected extras by id/formKey only — prices are recomputed server-side.
    extras: list[dict] | None = None

    @model_validator(mode="after")
    def _validate_amounts(self):
        # Client amounts are ignored at settlement; keep a cheap shape check so
        # obviously empty payloads still 422 before fare lookup.
        total = self.total_eur if self.total_eur is not None else self.amount_eur
        if total is None or total <= 0:
            raise ValueError("Το σύνολο κράτησης πρέπει να είναι μεγαλύτερο από 0.")
        return self


class OccupiedSeatsResponse(BaseModel):
    """Public B2C — seat codes only (no passenger PII)."""

    external_trip_id: int
    seats: list[str] = Field(default_factory=list)
    count: int = 0


class BookingResponse(BaseModel):
    id: UUID
    tenant_id: UUID
    reference_code: str
    status: str
    payment_status: str
    total_price: Decimal
    amount_paid: Decimal
    amount_eur: Decimal
    passenger_name: str | None = None
    passenger_email: str | None = None
    seat_label: str | None = None
    metadata_json: dict | None = None

    model_config = {"from_attributes": True}


class GuestBookingResponse(BookingResponse):
    """Guest B2C create — optional one-shot token to open My Wallet without a password."""

    wallet_activate_token: str | None = None


class FiscalInvoiceResponse(BaseModel):
    id: UUID
    booking_id: UUID
    invoice_kind: str
    status: str
    amount: Decimal
    currency: str
    aade_mark: str | None = None
    stripe_payment_intent_id: str | None = None

    model_config = {"from_attributes": True}


class AadeEnqueueRequest(BaseModel):
    booking_id: UUID
    payload: dict = Field(default_factory=dict)
    idempotency_key: str | None = None


class AadeStatusResponse(BaseModel):
    submission_id: UUID
    status: str
    mark: str | None = None


class TelemetryUpdateRequest(BaseModel):
    vehicle_id: str | None = None
    lat: float
    lng: float
    trip_id: UUID | None = None
    speed: float | None = None
    heading: float | None = None
    ts: str | None = None


class TelemetryAcceptedResponse(BaseModel):
    accepted: bool = True
    geofence_events: list[dict] = Field(default_factory=list)


class BillingCheckoutRequest(BaseModel):
    plan: str | None = None
    billing_interval: str = Field(default="month", pattern="^(month|year)$")
    # Existing bus office: add Rent module without switching to plan=rent.
    rent_addon: bool = False


class BillingSignupCheckoutRequest(BaseModel):
    legal_name: str = Field(min_length=2, max_length=255)
    admin_email: EmailStr
    subdomain: str = Field(min_length=2, max_length=48, pattern=r"^[a-z0-9-]+$")
    password: str = Field(min_length=8, max_length=128)
    plan: str = Field(
        default="starter",
        pattern="^(starter|professional|enterprise|rent)$",
    )
    # Optional: for bus plans, enable the Rent module as an add-on without switching
    # the core plan type (TenantPlan).
    rent_addon: bool = False
    billing_interval: str = Field(default="month", pattern="^(month|year)$")


class BillingCheckoutResponse(BaseModel):
    checkout_url: str
    session_id: str
    demo: bool = False
    tenant_slug: str | None = None


class BillingPortalResponse(BaseModel):
    portal_url: str


class BillingSubscriptionResponse(BaseModel):
    tenant_id: UUID
    plan: str
    status: str
    is_active: bool
    stripe_customer_id: str | None = None
    stripe_subscription_id: str | None = None
    current_period_end: datetime | None = None
    trial_ends_at: datetime | None = None
    cancel_at_period_end: bool = False
    base_amount_cents: int = 0


class OfficeModulesResponse(BaseModel):
    trips_enabled: bool = True
    rent_enabled: bool = False
    plan: str = "starter"
    mode: str = "trips_only"
    tenant_slug: str | None = None
    office_kind: str = "customer"  # achillio_travel | poreiago_platform | customer


class BillingConfigResponse(BaseModel):
    checkout_ready: bool
    portal_ready: bool
    demo_mode: bool = False
    missing_env: list[str] = Field(default_factory=list)
    plans: list[str] = Field(default_factory=list)
    trial_days: int = 14


class BillingTrialRequest(BaseModel):
    plan: str = Field(default="professional", pattern="^(starter|professional|rent)$")
    billing_interval: str = Field(default="month", pattern="^(month|year)$")
    rent_addon: bool = False


class BillingEnableRentAddonResponse(BaseModel):
    trips_enabled: bool = True
    rent_enabled: bool = True
    plan: str = "starter"
    mode: str = "both"
    message: str = "Rent add-on ενεργοποιήθηκε"


class BillingUsageReportResponse(BaseModel):
    active_buses: int
    monthly_trips: int
    period_start: str
    reported_to_stripe: bool


class BillingAnalyticsResponse(BaseModel):
    mrr_cents: int
    mrr_eur: float
    total_tenants: int
    active_tenants: int
    trial_tenants: int
    past_due_tenants: int
    churn_rate_hint: float


class PlatformHealthCheck(BaseModel):
    status: str
    detail: str | None = None


class PlatformHealthResponse(BaseModel):
    status: str
    service: str
    environment: str
    checks: dict[str, PlatformHealthCheck]
    checked_at: str


class PlatformTenantSubscription(BaseModel):
    status: str
    plan: str
    stripe_subscription_id: str | None = None
    current_period_end: datetime | None = None
    trial_ends_at: datetime | None = None
    base_amount_cents: int = 0
    cancel_at_period_end: bool = False


class PlatformTenantSummary(BaseModel):
    id: UUID
    slug: str
    legal_name: str
    vat_number: str | None = None
    subdomain: str
    custom_domain: str | None = None
    plan: str
    is_active: bool
    stripe_customer_id: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    subscription: PlatformTenantSubscription | None = None
    user_count: int | None = None
    booking_count: int | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    admin_notes: str | None = None
    suspended_at: datetime | None = None
    suspended_reason: str | None = None
    domain_in_registry: bool = False


class PlatformTenantListResponse(BaseModel):
    items: list[PlatformTenantSummary]
    total: int
    offset: int
    limit: int


class PlatformTenantCreateRequest(BaseModel):
    slug: str = Field(min_length=2, max_length=64)
    legal_name: str = Field(min_length=2, max_length=255)
    subdomain: str = Field(min_length=2, max_length=64)
    plan: str = "starter"
    # buses = trips only · rent = rent-only plan · both = bus plan + rent add-on
    service_mode: str = "buses"
    vat_number: str | None = None
    admin_email: EmailStr
    admin_password: str = Field(min_length=8, max_length=128)
    admin_full_name: str = Field(min_length=2, max_length=255)


class PlatformTenantCreateResponse(BaseModel):
    tenant: PlatformTenantSummary
    admin_user_id: UUID


class PlatformTenantUpdateRequest(BaseModel):
    legal_name: str | None = None
    plan: str | None = None
    is_active: bool | None = None
    vat_number: str | None = None
    custom_domain: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    admin_notes: str | None = None
    # SuperAdmin: set / reset the office admin login password (min 8).
    admin_password: str | None = Field(default=None, min_length=8, max_length=128)
    admin_email: EmailStr | None = None


class PlatformOverviewResponse(BaseModel):
    health_status: str
    billing: BillingAnalyticsResponse
    total_users: int
    total_bookings: int
    recent_tenants: list[dict]


class UsageMeteringJobResponse(BaseModel):
    tenants_total: int
    reported: int
    snapshots_only: int
    errors: list[dict] = Field(default_factory=list)


class GdprSubjectRequest(BaseModel):
    subject_email: EmailStr


class GdprExportResponse(BaseModel):
    exported_at: str
    tenant_id: str
    subject_email: str
    user_account: dict | None = None
    bookings: list[dict] = Field(default_factory=list)
    audit_trail_as_actor: list[dict] = Field(default_factory=list)
    counts: dict = Field(default_factory=dict)


class GdprEraseResponse(BaseModel):
    erased_at: str
    subject_email: str
    bookings_anonymized: int
    user_anonymized: bool
    audit_rows_redacted: int
    notification_sent: bool = False


class AuditLogResponse(BaseModel):
    id: str
    tenant_id: str
    actor_id: str | None = None
    actor_email: str | None = None
    action: str
    resource_type: str
    resource_id: str
    ip_address: str | None = None
    user_agent: str | None = None
    before_state: dict | None = None
    after_state: dict | None = None
    detail: str | None = None
    created_at: str | None = None


class AuditLogListResponse(BaseModel):
    items: list[AuditLogResponse]
    total: int
    offset: int
    limit: int


class TenantDnsInstructionsResponse(BaseModel):
    cname_host: str
    cname_target: str
    alternate_www_host: str | None = None
    apex_host: str | None = None
    apex_a_record: str | None = None
    subdomain_cname_host: str | None = None
    subdomain_cname_target: str | None = None
    notes: list[str] = Field(default_factory=list)


class TenantDomainDnsCheckResponse(BaseModel):
    domain: str = ""
    www_ok: bool = False
    apex_ok: bool = False
    ready_for_tls: bool = False
    ingress_cname: str = "www.poreiago.com"
    ingress_ip: str = "169.58.199.186"
    message: str = ""
    www: dict[str, object] | None = None
    apex: dict[str, object] | None = None
    edge: dict[str, object] | None = None


class TenantBrandingSettingsResponse(BaseModel):
    display_name: str
    slug: str
    subdomain: str
    platform_domain: str
    subdomain_fqdn: str
    custom_domain: str = ""
    primary_color: str = "#0040df"
    logo_url: str = ""
    css_injection_url: str = ""
    css_injection_inline: str = ""
    checkout_base_url: str = ""
    dns_instructions: TenantDnsInstructionsResponse


class TenantBrandingSettingsUpdate(BaseModel):
    display_name: str | None = Field(default=None, min_length=2, max_length=255)
    custom_domain: str | None = Field(default=None, max_length=255)
    primary_color: str | None = Field(default=None, max_length=32)
    logo_url: str | None = Field(default=None, max_length=2048)
    css_injection_url: str | None = Field(default=None, max_length=2048)
    css_injection_inline: str | None = Field(default=None, max_length=50_000)
    checkout_base_url: str | None = Field(default=None, max_length=2048)


class TenantSiteAppearanceResponse(BaseModel):
    storage_source: str = "postgres"
    tenant_slug: str | None = None
    display_name: str = ""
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
    hero_badge: str = ""
    hero_title: str = ""
    hero_title_accent: str = ""
    hero_subtitle: str = ""
    hero_search_label: str = ""
    footer_brand_name: str = ""
    footer_copyright: str = ""
    footer_address: str = ""
    footer_contact_phone: str = ""
    footer_contact_email: str = ""
    footer_hours: str = ""
    footer_tagline: str = ""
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
    rent_hero_title: str = ""
    rent_hero_copy: str = ""
    rent_guest_hero_title: str = ""
    rent_guest_hero_title_accent: str = ""
    rent_guest_hero_copy: str = ""
    rent_guest_hero_benefits: list[str] = []
    rent_pickup_locations: list[str] = []
    rent_search_show_dropoff_toggle: bool = True
    rent_search_show_promo: bool = True
    rent_search_submit_label: str = "Αναζήτηση"
    rent_cta_label: str = ""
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
    rent_notify_email_enabled: bool = True
    rent_notify_sms_enabled: bool = True
    rent_notify_email_label: str = ""
    rent_notify_sms_label: str = ""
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
    show_fleet_section: bool = True
    show_why_us_section: bool = True
    header_template: str = "glass_dark"
    hero_template: str = "fullscreen_overlay"
    trips_layout_template: str = "grid_three"
    trip_card_template: str = "premium"
    footer_template: str = "classic_columns"
    rent_theme_id: str = "cupertino_soft"
    rent_fleet_layout_template: str = "rent_grid_three"
    rent_fleet_card_template: str = "rent_premium"
    rent_theme_id: str = "aegean_coast"
    rent_hero_style: str = "coastal"
    rent_hero_layout: str = "strip"
    rent_hero_image_url: str = "/images/rent-hero-coastal-v2.jpg"
    rent_header_style: str = "glass"
    rent_accent_color: str = "#0a7a6c"
    rent_secondary_color: str = "#0b3d4a"
    rent_surface_color: str = "#f0fdfa"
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


class TenantSiteAppearanceUpdate(BaseModel):
    logo_url: str | None = None
    logo_height_px: int | None = Field(default=None, ge=20, le=120)
    logo_max_width_px: int | None = Field(default=None, ge=60, le=440)
    logo_radius_px: int | None = Field(default=None, ge=0, le=48)
    logo_padding_px: int | None = Field(default=None, ge=0, le=24)
    logo_bg_mode: str | None = None
    logo_bg_color: str | None = None
    logo_shadow: bool | None = None
    logo_show_name: bool | None = None
    logo_zoom_pct: int | None = Field(default=None, ge=50, le=300)
    logo_shape: str | None = None
    logo_fit: str | None = None
    logo_tagline: str | None = Field(default=None, max_length=80)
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
    footer_address: str | None = None
    footer_contact_phone: str | None = None
    footer_contact_email: str | None = None
    footer_hours: str | None = None
    footer_tagline: str | None = None
    rent_office_name: str | None = None
    rent_logo_url: str | None = None
    rent_logo_cleared: bool | None = None
    rent_logo_show_name: bool | None = None
    rent_logo_show_in_header: bool | None = None
    rent_logo_show_in_hero: bool | None = None
    rent_logo_height_px: int | None = Field(default=None, ge=20, le=220)
    rent_logo_header_height_px: int | None = Field(default=None, ge=24, le=140)
    rent_logo_hero_height_px: int | None = Field(default=None, ge=40, le=220)
    rent_logo_max_width_px: int | None = Field(default=None, ge=60, le=440)
    rent_logo_header_max_width_px: int | None = Field(default=None, ge=80, le=360)
    rent_logo_hero_max_width_px: int | None = Field(default=None, ge=80, le=440)
    rent_logo_radius_px: int | None = Field(default=None, ge=0, le=48)
    rent_logo_padding_px: int | None = Field(default=None, ge=0, le=24)
    rent_logo_bg_mode: str | None = None
    rent_logo_bg_color: str | None = None
    rent_logo_shadow: bool | None = None
    rent_logo_zoom_pct: int | None = Field(default=None, ge=50, le=300)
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
    rent_pickup_locations: list[str] | None = None
    rent_search_show_dropoff_toggle: bool | None = None
    rent_search_show_promo: bool | None = None
    rent_search_submit_label: str | None = None
    rent_cta_label: str | None = None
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
    home_slider_interval_sec: int | None = Field(default=None, ge=3, le=20)
    home_slider_options: dict | None = None
    home_slider_slides: list[dict] | None = None
    rent_slider_enabled: bool | None = None
    rent_slider_autoplay: bool | None = None
    rent_slider_interval_sec: int | None = Field(default=None, ge=3, le=20)
    rent_slider_options: dict | None = None
    rent_slider_slides: list[dict] | None = None
    homepage_theme_id: str | None = None
    accent_color: str | None = None
    secondary_color: str | None = None
    surface_color: str | None = None
    show_fleet_section: bool | None = None
    show_why_us_section: bool | None = None
    header_template: str | None = None
    hero_template: str | None = None
    trips_layout_template: str | None = None
    trip_card_template: str | None = None
    footer_template: str | None = None
    rent_theme_id: str | None = None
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


class TenantPlatformSettingsResponse(BaseModel):
    storage_source: str = "postgres"
    tenant_slug: str | None = None
    company_name: str = "AeroStride Travel"
    support_email: str = "support@aerostride.app"
    default_locale: str = "el-GR"
    timezone: str = "Europe/Athens"
    abandoned_pending_minutes: int = 60
    abandoned_recovery_cooldown_hours: int = 24
    pricing_high_occupancy_threshold: float = 0.80
    pricing_high_occupancy_markup_pct: float = 10.0
    pricing_low_occupancy_threshold: float = 0.30
    pricing_low_occupancy_discount_pct: float = 5.0
    master_qr_ttl_hours: int = 24
    webhook_max_retries: int = 5
    smtp_from_email: str = "noreply@aerostride.app"
    sms_sender_id: str = "AEROSTRIDE"
    maintenance_mode: bool = False
    checkout_base_url: str = "https://www.poreiago.com"
    checkout_deposit_enabled: bool = True
    checkout_deposit_percent: int = 30
    checkout_bank_transfer_enabled: bool = True
    checkout_bank_name: str = "Eurobank"
    checkout_bank_beneficiary: str = "AeroStride Travel AE"
    checkout_bank_iban: str = "GR1601101250000000012300695"
    checkout_bank_bic: str = "ERBKGRAA"
    checkout_bank_instructions: str = ""
    checkout_bank_reference_template: str = "VOY-{pnr}"


class TenantPlatformSettingsUpdate(BaseModel):
    company_name: str | None = None
    support_email: str | None = None
    default_locale: str | None = None
    timezone: str | None = None
    abandoned_pending_minutes: int | None = None
    abandoned_recovery_cooldown_hours: int | None = None
    pricing_high_occupancy_threshold: float | None = None
    pricing_high_occupancy_markup_pct: float | None = None
    pricing_low_occupancy_threshold: float | None = None
    pricing_low_occupancy_discount_pct: float | None = None
    master_qr_ttl_hours: int | None = None
    webhook_max_retries: int | None = None
    smtp_from_email: str | None = None
    sms_sender_id: str | None = None
    maintenance_mode: bool | None = None
    checkout_base_url: str | None = None
    checkout_deposit_enabled: bool | None = None
    checkout_deposit_percent: int | None = None
    checkout_bank_transfer_enabled: bool | None = None
    checkout_bank_name: str | None = None
    checkout_bank_beneficiary: str | None = None
    checkout_bank_iban: str | None = None
    checkout_bank_bic: str | None = None
    checkout_bank_instructions: str | None = None
    checkout_bank_reference_template: str | None = None


class ProsvasisFiscalSettingsPublic(BaseModel):
    api_url: str = "https://go.s1cloud.net"
    app_id: str = ""
    series_retail: int = 7001
    series_invoice: int = 7021
    branch: int = 1000
    default_trdr: int = 1
    service_mtrl_code: str = ""
    payment_codes: dict[str, str] = Field(default_factory=dict)
    series_credit_retail: int | None = None
    series_credit_invoice: int | None = None
    s1code_configured: bool = False
    bearer_token_configured: bool = False


class EpsilonFiscalSettingsPublic(BaseModel):
    smart_url: str = "https://epsilonsmart.epsilonnet.gr/"
    retail_item_code: str = ""
    wholesale_item_code: str = ""
    jwt_configured: bool = False
    subscription_key_configured: bool = False


class EinvoicingFiscalSettingsPublic(BaseModel):
    api_url: str = ""
    issuer_name: str = ""
    branch_code: int = 0
    item_code: str = ""
    api_key_configured: bool = False


class TenantFiscalSettingsResponse(BaseModel):
    storage_source: str = "postgres"
    tenant_slug: str | None = None
    provider: str = "native_aade"
    issuer_vat: str = ""
    series_retail: str = "ΑΠΥ"
    series_invoice: str = "ΤΠΥ"
    series_credit_retail: str = "ΠΛΣ"
    series_credit_invoice: str = "ΠΛΤ"
    prosvasis: ProsvasisFiscalSettingsPublic = Field(default_factory=ProsvasisFiscalSettingsPublic)
    epsilon: EpsilonFiscalSettingsPublic = Field(default_factory=EpsilonFiscalSettingsPublic)
    softone: EinvoicingFiscalSettingsPublic = Field(
        default_factory=lambda: EinvoicingFiscalSettingsPublic(api_url="https://einvoice.s1ecos.gr")
    )
    impact: EinvoicingFiscalSettingsPublic = Field(
        default_factory=lambda: EinvoicingFiscalSettingsPublic(api_url="https://einvoiceapi.impact.gr")
    )


class ProsvasisFiscalSettingsUpdate(BaseModel):
    api_url: str | None = None
    app_id: str | None = None
    s1code: str | None = None
    bearer_token: str | None = None
    series_retail: int | None = None
    series_invoice: int | None = None
    branch: int | None = None
    default_trdr: int | None = None
    service_mtrl_code: str | None = None
    payment_codes: dict[str, str] | None = None
    series_credit_retail: int | None = None
    series_credit_invoice: int | None = None

    @field_validator("api_url")
    @classmethod
    def _prosvasis_host_only(cls, value: str | None) -> str | None:
        # Office credentials may only ever go to ENTERSOFTONE's own API hosts.
        if value is None or not value.strip():
            return None
        from urllib.parse import urlsplit

        parts = urlsplit(value.strip())
        host = (parts.hostname or "").lower()
        if (
            parts.scheme != "https"
            or parts.username
            or parts.password
            or parts.port not in (None, 443)
            or parts.path not in ("", "/")
            or not (host == "s1cloud.net" or host.endswith(".s1cloud.net"))
        ):
            raise ValueError("Το API URL του Prosvasis GO πρέπει να είναι https://go.s1cloud.net")
        return f"https://{host}"


class EpsilonFiscalSettingsUpdate(BaseModel):
    smart_url: str | None = None
    jwt: str | None = None
    subscription_key: str | None = None
    retail_item_code: str | None = None
    wholesale_item_code: str | None = None

    @field_validator("smart_url")
    @classmethod
    def _epsilon_host_only(cls, value: str | None) -> str | None:
        # Office JWT may only ever go to Epsilon Net's own Smart hosts.
        if value is None or not str(value).strip():
            return None
        try:
            return validate_smart_url(value)
        except Exception as exc:
            from core.exceptions import FiscalAPIError

            if isinstance(exc, FiscalAPIError):
                raise ValueError(
                    "Το Smart URL του Epsilon πρέπει να είναι https://<name>.epsilonnet.gr"
                ) from exc
            raise


class EinvoicingFiscalSettingsUpdate(BaseModel):
    api_url: str | None = None
    api_key: str | None = None
    issuer_name: str | None = None
    branch_code: int | None = None
    item_code: str | None = None


class TenantFiscalSettingsUpdate(BaseModel):
    provider: str | None = None
    issuer_vat: str | None = None
    series_retail: str | None = None
    series_invoice: str | None = None
    series_credit_retail: str | None = None
    series_credit_invoice: str | None = None
    prosvasis: ProsvasisFiscalSettingsUpdate | None = None
    epsilon: EpsilonFiscalSettingsUpdate | None = None
    softone: EinvoicingFiscalSettingsUpdate | None = None
    impact: EinvoicingFiscalSettingsUpdate | None = None

    @field_validator("issuer_vat")
    @classmethod
    def _issuer_vat_greek_afm(cls, value: str | None) -> str | None:
        if value is None:
            return None
        text = str(value).strip()
        if not text:
            return ""
        vat = normalize_greek_afm(text)
        if not is_valid_greek_afm(vat):
            raise ValueError("Μη έγκυρο ΑΦΜ εκδότη (απαιτούνται 9 ψηφία με σωστό ψηφίο ελέγχου)")
        return vat

    @model_validator(mode="after")
    def _einvoicing_api_urls(self):
        if self.softone and self.softone.api_url:
            self.softone.api_url = validate_einvoicing_api_url("softone", self.softone.api_url)
        if self.impact and self.impact.api_url:
            self.impact.api_url = validate_einvoicing_api_url("impact", self.impact.api_url)
        return self


class FiscalTestConnectionRequest(BaseModel):
    provider: str
    issuer_vat: str
    api_url: str | None = None
    api_key: str | None = None

    @field_validator("issuer_vat")
    @classmethod
    def _issuer_vat_greek_afm(cls, value: str) -> str:
        vat = normalize_greek_afm(value)
        if not is_valid_greek_afm(vat):
            raise ValueError("Μη έγκυρο ΑΦΜ εκδότη (απαιτούνται 9 ψηφία με σωστό ψηφίο ελέγχου)")
        return vat

    @model_validator(mode="after")
    def _einvoicing_api_url(self):
        if self.api_url:
            self.api_url = validate_einvoicing_api_url(self.provider, self.api_url)
        return self


class FiscalTestConnectionResponse(BaseModel):
    ok: bool
    provider: str
    api_url: str = ""
    token_received: bool = False
    message: str = ""
