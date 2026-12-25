"""Tenant white-label branding — Postgres tenants.custom_domain + theme."""

from __future__ import annotations

import logging
import re
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.schemas import (
    TenantBrandingSettingsResponse,
    TenantBrandingSettingsUpdate,
    TenantDomainDnsCheckResponse,
    TenantSiteAppearanceResponse,
    TenantSiteAppearanceUpdate,
)
from app.core.auth_deps import get_current_tenant_id, get_platform_db, get_token_payload, require_roles
from app.core.config import get_settings
from app.models.user import UserRole
from app.services.tenant_branding_service import (
    TenantBrandingService,
    get_file_branding_settings,
    is_db_unavailable,
    update_file_branding_settings,
)
from app.services.tenant_office_asset_service import clear_office_asset, save_office_asset
from app.services.tenant_site_appearance_service import (
    DEFAULT_SITE_APPEARANCE,
    TenantSiteAppearanceService,
    coerce_appearance_for_response,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/branding", tags=["Tenant Branding"])

_ASSET_KINDS = frozenset({"logo", "hero", "rent_logo"})
_RENT_SVC_KIND_RE = re.compile(r"^rent_svc_[0-5]$")


def _asset_kind_allowed(kind: str) -> bool:
    k = str(kind or "").strip().lower()
    return k in _ASSET_KINDS or bool(_RENT_SVC_KIND_RE.match(k))


def _appearance_key_for_kind(kind: str) -> str | None:
    if kind == "logo":
        return "logo_url"
    if kind == "rent_logo":
        return "rent_logo_url"
    if kind == "hero":
        return "hero_image_url"
    # rent_svc_* mosaic photos are stored on disk; URL lives in cards JSON.
    return None


def _dev_fallback_enabled() -> bool:
    return get_settings().environment in ("development", "dev", "local")


def _tenant_slug(payload: dict, fallback: str = "achillio") -> str:
    raw = payload.get("tenant_slug")
    return str(raw).strip().lower() if raw else fallback


@router.get("/settings", response_model=TenantBrandingSettingsResponse)
async def get_branding_settings(
    db: Annotated[AsyncSession, Depends(get_platform_db)],
    tenant_id: Annotated[UUID, Depends(get_current_tenant_id)],
    payload: Annotated[dict, Depends(get_token_payload)],
    _: Annotated[None, Depends(require_roles(UserRole.TENANT_ADMIN, UserRole.SUPERADMIN))],
):
    slug = _tenant_slug(payload)
    try:
        data = await TenantBrandingService(db).get_settings(
            tenant_id,
            tenant_slug=slug,
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except Exception as exc:
        if _dev_fallback_enabled() and is_db_unavailable(exc):
            logger.warning("Branding GET: Postgres unavailable, using file store (%s)", exc)
            data = get_file_branding_settings(slug)
        else:
            logger.exception("Branding GET failed")
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="Database unavailable") from exc
    return TenantBrandingSettingsResponse(**data)


@router.get("/domain/dns-check", response_model=TenantDomainDnsCheckResponse)
async def check_custom_domain_dns_status(
    db: Annotated[AsyncSession, Depends(get_platform_db)],
    tenant_id: Annotated[UUID, Depends(get_current_tenant_id)],
    payload: Annotated[dict, Depends(get_token_payload)],
    _: Annotated[None, Depends(require_roles(UserRole.TENANT_ADMIN, UserRole.SUPERADMIN))],
    domain: str | None = None,
):
    """
    Live DNS check for THIS office's saved custom domain only.

    Verifies www CNAME → www.poreiago.com and optional apex A → VPS IP.
    """
    from travel_platform.growth.domain_dns import check_custom_domain_dns
    from travel_platform.growth.domain_security import (
        assert_domain_owned_by_tenant,
        enforce_rate_limit,
        load_tenant_custom_domain,
    )

    if not enforce_rate_limit(f"dns:{tenant_id}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many DNS checks")
    owned = await load_tenant_custom_domain(db, tenant_id)
    try:
        target = assert_domain_owned_by_tenant(domain, owned)
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    result = check_custom_domain_dns(target)
    return TenantDomainDnsCheckResponse(**result)


@router.post("/domain/provision-edge", response_model=TenantDomainDnsCheckResponse)
async def provision_custom_domain_edge(
    db: Annotated[AsyncSession, Depends(get_platform_db)],
    tenant_id: Annotated[UUID, Depends(get_current_tenant_id)],
    payload: Annotated[dict, Depends(get_token_payload)],
    _: Annotated[None, Depends(require_roles(UserRole.TENANT_ADMIN, UserRole.SUPERADMIN))],
    domain: str | None = None,
):
    """
    Edge sync for THIS office's saved custom domain only.

    Regenerates Traefik/nginx maps from DB, upserts NPM host for the owned domain,
    never accepts arbitrary third-party domains.
    """
    from travel_platform.growth.domain_dns import check_custom_domain_dns
    from travel_platform.growth.domain_security import (
        assert_domain_owned_by_tenant,
        enforce_rate_limit,
        load_tenant_custom_domain,
        sanitize_edge_status,
    )
    from travel_platform.growth.edge_domains import sync_edge_custom_domains_from_db
    from travel_platform.growth.npm_domains import upsert_npm_custom_domain

    if not enforce_rate_limit(f"prov:{tenant_id}", max_calls=6):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many edge sync requests")

    owned = await load_tenant_custom_domain(db, tenant_id)
    try:
        target = assert_domain_owned_by_tenant(domain, owned)
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

    try:
        # Full map rewrite is required so apex→www stays consistent for all offices,
        # but the HTTP response never lists other tenants' domains.
        await sync_edge_custom_domains_from_db(db, provision_npm=False)
    except Exception:
        logger.warning("Edge map sync failed for tenant %s", tenant_id, exc_info=True)

    npm_one: dict = {}
    try:
        npm_one = await upsert_npm_custom_domain(target)
    except Exception:
        logger.warning("NPM upsert failed for owned domain tenant=%s", tenant_id, exc_info=True)
        npm_one = {"ok": False, "error": "edge_provision_failed"}

    result = check_custom_domain_dns(target)
    result["edge"] = sanitize_edge_status(owned_domain=target, npm_result=npm_one)
    return TenantDomainDnsCheckResponse(**result)


@router.put("/settings", response_model=TenantBrandingSettingsResponse)
async def update_branding_settings(
    body: TenantBrandingSettingsUpdate,
    request: Request,
    db: Annotated[AsyncSession, Depends(get_platform_db)],
    tenant_id: Annotated[UUID, Depends(get_current_tenant_id)],
    payload: Annotated[dict, Depends(get_token_payload)],
    _: Annotated[None, Depends(require_roles(UserRole.TENANT_ADMIN, UserRole.SUPERADMIN))],
):
    actor_email = request.headers.get("X-Actor-Email")
    slug = _tenant_slug(payload)
    patch = body.model_dump(exclude_unset=True)
    try:
        data = await TenantBrandingService(db).update_settings(
            tenant_id,
            tenant_slug=slug,
            display_name=body.display_name,
            custom_domain=body.custom_domain,
            primary_color=body.primary_color,
            logo_url=body.logo_url,
            css_injection_url=body.css_injection_url,
            css_injection_inline=body.css_injection_inline,
            checkout_base_url=body.checkout_base_url,
            actor_email=actor_email,
        )
    except ValueError as exc:
        detail = str(exc)
        if _dev_fallback_enabled() and ("Tenant not found" in detail or "Postgres" in detail):
            data = update_file_branding_settings(slug, patch)
        else:
            code = status.HTTP_409_CONFLICT if "already registered" in detail.lower() else status.HTTP_400_BAD_REQUEST
            raise HTTPException(code, detail=detail) from exc
    except Exception as exc:
        if _dev_fallback_enabled() and is_db_unavailable(exc):
            logger.warning("Branding PUT: Postgres unavailable, using file store (%s)", exc)
            data = update_file_branding_settings(slug, patch)
        else:
            logger.exception("Branding PUT failed")
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="Database unavailable") from exc
    return TenantBrandingSettingsResponse(**data)


def _appearance_response_payload(data: dict) -> TenantSiteAppearanceResponse:
    """Build response model — ignore unknown/extra keys from Postgres bags."""
    coerced = coerce_appearance_for_response(data)
    fields = TenantSiteAppearanceResponse.model_fields
    clean = {k: coerced[k] for k in fields if k in coerced}
    return TenantSiteAppearanceResponse(**clean)


@router.get("/site-appearance", response_model=TenantSiteAppearanceResponse)
async def get_site_appearance(
    db: Annotated[AsyncSession, Depends(get_platform_db)],
    tenant_id: Annotated[UUID, Depends(get_current_tenant_id)],
    _: Annotated[None, Depends(require_roles(UserRole.TENANT_ADMIN, UserRole.SUPERADMIN))],
):
    try:
        data = await TenantSiteAppearanceService(db).get_appearance(tenant_id)
    except ValueError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Site appearance GET failed")
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to load appearance") from exc
    try:
        return _appearance_response_payload(data)
    except Exception as exc:
        logger.exception("Site appearance response validation failed")
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Invalid appearance data") from exc


@router.put("/site-appearance", response_model=TenantSiteAppearanceResponse)
async def update_site_appearance(
    body: TenantSiteAppearanceUpdate,
    request: Request,
    db: Annotated[AsyncSession, Depends(get_platform_db)],
    tenant_id: Annotated[UUID, Depends(get_current_tenant_id)],
    _: Annotated[None, Depends(require_roles(UserRole.TENANT_ADMIN, UserRole.SUPERADMIN))],
):
    actor_email = request.headers.get("X-Actor-Email")
    patch = body.model_dump(exclude_unset=True)
    # Never persist multi-hundred-KB data URLs in Postgres settings_json —
    # they blow up the row and cause 500s. Clients must use the upload endpoint.
    for key in ("logo_url", "hero_image_url"):
        val = patch.get(key)
        if isinstance(val, str) and val.startswith("data:") and len(val) > 8_000:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Χρησιμοποιήστε Ανέβασμα αρχείου για λογότυπο/hero (όχι data URL)",
            )
    svc = TenantSiteAppearanceService(db)
    try:
        data = await svc.update_appearance(
            tenant_id,
            patch,
            actor_email=actor_email,
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Site appearance PUT failed for tenant %s — retrying after rollback", tenant_id)
        try:
            await db.rollback()
        except Exception:
            pass
        try:
            data = await svc.update_appearance(
                tenant_id,
                patch,
                actor_email=actor_email,
            )
        except Exception as retry_exc:
            logger.exception("Site appearance PUT retry failed for tenant %s", tenant_id)
            raise HTTPException(
                status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Αποτυχία αποθήκευσης εμφάνισης",
            ) from retry_exc
    try:
        return _appearance_response_payload(data)
    except Exception as exc:
        logger.exception("Site appearance response validation failed after update")
        # Settings were written — return a permissive payload so the UI keeps the logo.
        try:
            return _appearance_response_payload({**DEFAULT_SITE_APPEARANCE, **(data or {}), **patch})
        except Exception:
            raise HTTPException(
                status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Invalid appearance data",
            ) from exc


@router.post("/site-appearance/upload/{kind}")
async def upload_site_appearance_asset(
    kind: str,
    db: Annotated[AsyncSession, Depends(get_platform_db)],
    tenant_id: Annotated[UUID, Depends(get_current_tenant_id)],
    _: Annotated[None, Depends(require_roles(UserRole.TENANT_ADMIN, UserRole.SUPERADMIN))],
    file: UploadFile = File(...),
):
    """Store logo/hero on disk and persist a short URL in tenant site_appearance."""
    from travel_platform.media.image_optimize import looks_like_image, sniff_image_ext

    kind_norm = str(kind or "").strip().lower()
    if not _asset_kind_allowed(kind_norm):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Invalid asset kind")
    content = await file.read()
    ctype = str(file.content_type or "").strip().lower()
    # Some browsers omit Content-Type on <input type=file> — sniff magic bytes.
    if not looks_like_image(content, content_type=ctype, filename=file.filename):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Επιτρέπονται μόνο εικόνες (JPG, PNG, WebP)",
        )
    if sniff_image_ext(content) == ".heic" or "heic" in ctype or "heif" in ctype:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Τα HEIC δεν υποστηρίζονται — αποθηκεύστε ως JPG ή PNG",
        )
    try:
        saved = save_office_asset(
            tenant_id,
            kind_norm,
            content=content,
            filename=file.filename,
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Office asset optimize/save failed")
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Αποτυχία επεξεργασίας εικόνας",
        ) from exc

    key = _appearance_key_for_kind(kind_norm)
    persist_warning = None
    appearance: dict = {}
    svc = TenantSiteAppearanceService(db)

    # Mosaic card photos: return URL only — appearance cards JSON is saved by the editor.
    if key is None:
        try:
            appearance = await svc.get_appearance(tenant_id)
        except Exception:
            appearance = {}
        return {
            "ok": True,
            "kind": kind_norm,
            "url": saved["url"],
            "bytes": saved["bytes"],
            "content_type": saved["content_type"],
            "appearance": appearance,
        }

    patch = {key: saved["url"]}

    async def _persist_url() -> dict:
        # Prefer minimal writer — full update_appearance can choke on legacy bags.
        if kind_norm == "logo":
            return await svc.force_set_media_url(tenant_id, logo_url=saved["url"])
        if kind_norm == "rent_logo":
            return await svc.force_set_media_url(tenant_id, rent_logo_url=saved["url"])
        return await svc.force_set_media_url(tenant_id, hero_image_url=saved["url"])

    try:
        appearance = await _persist_url()
    except Exception as exc:
        logger.exception(
            "Failed to persist office asset URL for tenant %s kind=%s url=%s",
            tenant_id,
            kind_norm,
            saved.get("url"),
        )
        # Critical: a failed flush leaves the AsyncSession unusable. Without
        # rollback, get_platform_db() commit → bare "Internal Server Error".
        try:
            await db.rollback()
        except Exception:
            logger.exception("Rollback after appearance persist failure")
        try:
            appearance = await svc.update_appearance(
                tenant_id,
                patch,
                actor_email=None,
            )
            persist_warning = f"retried_update_after_{type(exc).__name__}"
        except Exception as retry_exc:
            logger.exception(
                "Retry persist office asset URL failed for tenant %s kind=%s",
                tenant_id,
                kind_norm,
            )
            try:
                await db.rollback()
            except Exception:
                pass
            # File is already on disk — return URL so the UI can attach it.
            persist_warning = f"{type(retry_exc).__name__}: {retry_exc}"
            appearance = {key: saved["url"]}

    if isinstance(appearance, dict):
        for heavy in ("logo_url", "rent_logo_url", "hero_image_url"):
            val = str(appearance.get(heavy) or "")
            if val.startswith("data:") and len(val) > 8000:
                appearance[heavy] = saved["url"] if heavy == key else ""
        if key not in appearance or not appearance.get(key):
            appearance[key] = saved["url"]

    payload = {
        "ok": True,
        "kind": kind_norm,
        "url": saved["url"],
        "bytes": saved["bytes"],
        "content_type": saved["content_type"],
        "appearance": appearance,
    }
    if persist_warning:
        payload["persist_warning"] = persist_warning[:240]
    return payload


@router.delete("/site-appearance/upload/{kind}")
async def clear_site_appearance_asset(
    kind: str,
    db: Annotated[AsyncSession, Depends(get_platform_db)],
    tenant_id: Annotated[UUID, Depends(get_current_tenant_id)],
    _: Annotated[None, Depends(require_roles(UserRole.TENANT_ADMIN, UserRole.SUPERADMIN))],
):
    kind_norm = str(kind or "").strip().lower()
    if not _asset_kind_allowed(kind_norm):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Invalid asset kind")
    try:
        clear_office_asset(tenant_id, kind_norm)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    key = _appearance_key_for_kind(kind_norm)
    if key is None:
        return {"ok": True, "appearance": {}}
    value = (
        DEFAULT_SITE_APPEARANCE.get("hero_image_url", "")
        if kind_norm == "hero"
        else ""
    )
    patch = {key: value}
    if kind_norm == "rent_logo":
        patch["rent_logo_cleared"] = True
    appearance = await TenantSiteAppearanceService(db).update_appearance(
        tenant_id,
        patch,
    )
    return {"ok": True, "appearance": appearance}
