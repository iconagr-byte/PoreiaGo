from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.schemas import (
    GoogleAdminLoginRequest,
    LoginRequest,
    MfaEnrollResponse,
    MfaVerifyRequest,
    RefreshTokenRequest,
    TokenResponse,
)
from app.core.auth_deps import get_current_user_id, get_tenant_db
from app.core.database import AsyncSessionLocal
from app.core.config import get_settings
from app.core.security import create_access_token
from app.models.tenant import Tenant
from app.models.user import User, UserRole
from app.services.auth_service import AuthService, MfaRequiredError
from app.services.mfa_service import MfaService
from app.services.refresh_token_service import RefreshTokenService
from sqlalchemy import select
from travel_platform.settings.admin_session_store import (
    get_token_version,
    open_session_from_request,
    record_security_event_from_request,
    set_mfa_pending,
)

router = APIRouter(prefix="/auth", tags=["SaaS Auth"])

DEV_ADMIN_EMAILS = frozenset({"admin@achillio.gr", "admin@aerostride.com"})
DEV_ADMIN_PASSWORD = "Admin123!"
DEV_USER_ID = UUID("00000000-0000-0000-0000-000000000001")
DEV_TENANT_ID = UUID("00000000-0000-0000-0000-000000000002")


def _dev_login_allowed() -> bool:
    settings = get_settings()
    return settings.environment in ("development", "dev", "local")


def _token_response(
    *,
    access_token: str,
    refresh_token: str | None,
    tenant_id: UUID,
    tenant_slug: str,
    roles: list[str],
) -> TokenResponse:
    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        tenant_id=tenant_id,
        tenant_slug=tenant_slug,
        roles=roles,
    )


def _mfa_required_http() -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        detail={
            "code": "mfa_required",
            "message": "Απαιτείται κωδικός από την εφαρμογή επαλήθευσης",
        },
    )


def _bind_admin_session(
    request: Request,
    *,
    user_id: UUID,
    tenant_id: UUID,
    tenant_slug: str,
    roles: list,
    email: str | None,
    method: str,
    mfa_verified: bool,
    extra: dict | None = None,
) -> str:
    """Create a server-side session and mint an access JWT bound to it."""
    session = open_session_from_request(
        request,
        user_id=str(user_id),
        tenant_id=str(tenant_id),
        email=email,
        method=method,
    )
    claims = {
        "tenant_slug": tenant_slug,
        "sid": session["id"],
        "tv": get_token_version(str(user_id)),
    }
    if extra:
        claims.update(extra)
    token = create_access_token(
        user_id=user_id,
        tenant_id=tenant_id,
        roles=roles,
        mfa_verified=mfa_verified,
        extra=claims,
    )
    record_security_event_from_request(
        request,
        user_id=str(user_id),
        tenant_id=str(tenant_id),
        kind="login",
        detail=method,
        session_id=session["id"],
    )
    return token


@router.post("/dev-login", response_model=TokenResponse)
async def dev_login(request: Request, body: LoginRequest):
    """Local dev only — JWT with superadmin when Postgres/seed is unavailable."""
    if not _dev_login_allowed():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Not found")
    email = body.email.strip().lower()
    if email not in DEV_ADMIN_EMAILS or body.password != DEV_ADMIN_PASSWORD:
        from travel_platform.settings.login_audit_store import record_login_from_request

        record_login_from_request(
            request,
            actor_type="admin",
            identity=email,
            success=False,
            method="dev-login",
            detail="Λάθος email ή κωδικός",
        )
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Λάθος email ή κωδικός")
    settings = get_settings()
    if not settings.auth_jwt_secret and not settings.auth_jwt_private_key:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="JWT signing key not configured")

    tenant_slug = (body.tenant_slug or "achillio").strip().lower()
    tenant_id = DEV_TENANT_ID
    user_id = DEV_USER_ID
    refresh_token: str | None = None
    try:
        async with AsyncSessionLocal() as db:
            tenant_result = await db.execute(
                select(Tenant).where(Tenant.slug == tenant_slug).limit(1),
            )
            tenant = tenant_result.scalar_one_or_none()
            if tenant:
                tenant_id = tenant.id
                tenant_slug = tenant.slug
            user_result = await db.execute(
                select(User).where(User.email == email, User.tenant_id == tenant_id).limit(1),
            )
            user = user_result.scalar_one_or_none()
            if user:
                user_id = user.id
            refresh_token = await RefreshTokenService(db).issue(user_id=user_id, tenant_id=tenant_id)
            await db.commit()
    except Exception:
        refresh_token = None

    roles = [UserRole.SUPERADMIN.value, UserRole.TENANT_ADMIN.value, UserRole.DISPATCHER.value]
    token = _bind_admin_session(
        request,
        user_id=user_id,
        tenant_id=tenant_id,
        tenant_slug=tenant_slug,
        roles=[UserRole.SUPERADMIN, UserRole.TENANT_ADMIN, UserRole.DISPATCHER],
        email=email,
        method="dev-login",
        mfa_verified=True,
    )
    from travel_platform.settings.login_audit_store import record_login_from_request

    record_login_from_request(
        request,
        actor_type="admin",
        identity=email,
        success=True,
        actor_id=str(user_id),
        method="dev-login",
        tenant_id=str(tenant_id),
        detail=f"dev · {tenant_slug}",
    )
    return _token_response(
        access_token=token,
        refresh_token=refresh_token,
        tenant_id=tenant_id,
        tenant_slug=tenant_slug,
        roles=roles,
    )


def _browser_office_host(request: Request) -> str:
    """
    When the SPA calls the shared API (api.poreiago.com), Host is the API — not the
    office page. Prefer X-Office-Host / Origin / Referer so office subdomain login
    (e.g. acme.poreiago.com) and Achillio Travel still force the correct JWT.
    """
    from middleware.domain_tenant import _request_host
    from travel_platform.settings.office_host_guard import host_is_shared_api

    explicit = (request.headers.get("x-office-host") or "").strip().lower().split(":")[0]
    if explicit and "." in explicit and not host_is_shared_api(explicit):
        return explicit

    host = _request_host(request)
    if not host_is_shared_api(host):
        return host
    for header in ("origin", "referer"):
        raw = (request.headers.get(header) or "").strip()
        if not raw:
            continue
        try:
            from urllib.parse import urlparse

            parsed = urlparse(raw if "://" in raw else f"https://{raw}")
            cand = (parsed.hostname or "").strip().lower()
        except Exception:
            cand = ""
        if cand:
            return cand
    return host


@router.post("/login", response_model=TokenResponse)
async def login(request: Request, body: LoginRequest):
    """Login with email + password. Tenant is resolved automatically (optional tenant_slug)."""
    from travel_platform.settings.login_audit_store import record_login_from_request

    email = (body.email or "").strip().lower()
    # Host affinity:
    # - Achillio Travel URL → Achillio office JWT only
    # - poreiago.com → PoreiaGo platform JWT (never Achillio Travel session)
    # Same email/password can open both desks; tenant_id always follows Host.
    # Shared API host (api.*) uses Origin/Referer so Contabo builds with
    # VITE_API_BASE=https://api.poreiago.com still open the correct office.
    forced_tenant_id = body.tenant_id
    mirror_missing_user = False
    try:
        from uuid import UUID as _UUID

        from middleware.domain_tenant import _is_platform_host
        from travel_platform.settings.office_host_guard import (
            host_looks_like_achillio_travel,
            login_host_forced_tenant_id,
            resolve_poreiago_platform_tenant_id,
        )

        host = _browser_office_host(request)
        platform = _is_platform_host(host)
        # On achilliotravel.com never honour company code ``achillio`` (PoreiaGo
        # platform seed / superadmin) — always force the Achillio Travel office.
        slug_in = (body.tenant_slug or "").strip().lower()
        if host_looks_like_achillio_travel(host) and forced_tenant_id is None:
            forced = await login_host_forced_tenant_id(host, is_platform_host=False)
            if forced is not None:
                forced_tenant_id = forced
                mirror_missing_user = True
        elif forced_tenant_id is None and not slug_in:
            forced = await login_host_forced_tenant_id(host, is_platform_host=platform)
            if forced is not None:
                forced_tenant_id = forced
                # Same operator may only have a PoreiaGo membership — copy onto Achillio.
                mirror_missing_user = True
            elif platform:
                platform_tid = await resolve_poreiago_platform_tenant_id()
                if platform_tid:
                    forced_tenant_id = _UUID(str(platform_tid))
                    mirror_missing_user = True
    except Exception:
        mirror_missing_user = False

    async with AsyncSessionLocal() as db:
        try:
            token, refresh, user, tenant = await AuthService(db).login(
                email=body.email,
                password=body.password,
                tenant_id=forced_tenant_id,
                tenant_slug=body.tenant_slug,
                mfa_code=body.mfa_code,
                mirror_missing_user=mirror_missing_user,
            )
            # Host affinity already forces PoreiaGo / Achillio tenants by Host.
            # A leftover undefined reject flag here caused NameError → 500 after
            # a valid password (wrong password still 401'd earlier).
            await db.commit()
        except MfaRequiredError as exc:
            await db.rollback()
            record_login_from_request(
                request,
                actor_type="admin",
                identity=email,
                success=False,
                method="password",
                detail="mfa_required",
            )
            raise _mfa_required_http() from exc
        except ValueError as exc:
            await db.rollback()
            raw = str(exc).strip() or "Λάθος email ή κωδικός"
            # Keep Greek UX for generic auth failures from AuthService.
            if raw.lower() in {"invalid credentials", "unauthorized"}:
                raw = "Λάθος email ή κωδικός"
            if raw.lower() in {"invalid mfa code"}:
                raw = "Μη έγκυρος κωδικός επαλήθευσης"
            record_login_from_request(
                request,
                actor_type="admin",
                identity=email,
                success=False,
                method="password",
                detail=raw,
            )
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail=raw) from exc
        role_values = [r for r in (user.roles or []) if r in {e.value for e in UserRole}]
        role_enums = [UserRole(r) for r in role_values] or [UserRole.TENANT_ADMIN]
        try:
            token = _bind_admin_session(
                request,
                user_id=user.id,
                tenant_id=tenant.id,
                tenant_slug=tenant.slug,
                roles=role_enums,
                email=getattr(user, "email", None) or email,
                method="password",
                mfa_verified=True,
            )
        except Exception:
            pass
        record_login_from_request(
            request,
            actor_type="admin",
            identity=getattr(user, "email", None) or email,
            success=True,
            actor_id=str(user.id),
            actor_name=getattr(user, "full_name", None) or getattr(user, "name", None),
            method="password",
            tenant_id=str(tenant.id),
            detail=tenant.slug,
        )
        return _token_response(
            access_token=token,
            refresh_token=refresh,
            tenant_id=tenant.id,
            tenant_slug=tenant.slug,
            roles=role_values,
        )


@router.post("/google", response_model=TokenResponse)
async def google_login(request: Request, body: GoogleAdminLoginRequest):
    """Admin Back Office — Google Sign-In for existing office users."""
    from app.services.google_oauth import verify_google_id_token
    from travel_platform.settings.login_audit_store import record_login_from_request

    try:
        claims = await verify_google_id_token(body.id_token)
    except HTTPException as exc:
        record_login_from_request(
            request,
            actor_type="admin",
            identity="google",
            success=False,
            method="google",
            detail=str(exc.detail),
        )
        raise

    email = str(claims.get("email", "")).strip().lower()
    forced_tenant_id = body.tenant_id
    try:
        from uuid import UUID as _UUID

        from middleware.domain_tenant import _is_platform_host
        from travel_platform.settings.office_host_guard import (
            host_looks_like_achillio_travel,
            login_host_forced_tenant_id,
            resolve_poreiago_platform_tenant_id,
        )

        host = _browser_office_host(request)
        platform = _is_platform_host(host)
        slug_in = (body.tenant_slug or "").strip().lower()
        if host_looks_like_achillio_travel(host) and forced_tenant_id is None:
            forced = await login_host_forced_tenant_id(host, is_platform_host=False)
            if forced is not None:
                forced_tenant_id = forced
        elif forced_tenant_id is None and not slug_in:
            forced = await login_host_forced_tenant_id(host, is_platform_host=platform)
            if forced is not None:
                forced_tenant_id = forced
            elif platform:
                platform_tid = await resolve_poreiago_platform_tenant_id()
                if platform_tid:
                    forced_tenant_id = _UUID(str(platform_tid))
    except Exception:
        pass

    async with AsyncSessionLocal() as db:
        try:
            token, refresh, user, tenant = await AuthService(db).login_with_google(
                email=email,
                tenant_id=forced_tenant_id,
                tenant_slug=body.tenant_slug,
                google_name=claims.get("name"),
                mfa_code=body.mfa_code,
            )
            await db.commit()
        except MfaRequiredError as exc:
            await db.rollback()
            record_login_from_request(
                request,
                actor_type="admin",
                identity=email,
                success=False,
                method="google",
                detail="mfa_required",
            )
            raise _mfa_required_http() from exc
        except ValueError as exc:
            await db.rollback()
            record_login_from_request(
                request,
                actor_type="admin",
                identity=email,
                success=False,
                method="google",
                detail=str(exc),
            )
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

        role_values = [r for r in (user.roles or []) if r in {e.value for e in UserRole}]
        role_enums = [UserRole(r) for r in role_values] or [UserRole.TENANT_ADMIN]
        try:
            token = _bind_admin_session(
                request,
                user_id=user.id,
                tenant_id=tenant.id,
                tenant_slug=tenant.slug,
                roles=role_enums,
                email=getattr(user, "email", None) or email,
                method="google",
                mfa_verified=True,
                extra={"provider": "google"},
            )
        except Exception:
            pass
        record_login_from_request(
            request,
            actor_type="admin",
            identity=getattr(user, "email", None) or email,
            success=True,
            actor_id=str(user.id),
            actor_name=getattr(user, "full_name", None) or claims.get("name"),
            method="google",
            tenant_id=str(tenant.id),
            detail=f"{tenant.slug} · google",
        )
        return _token_response(
            access_token=token,
            refresh_token=refresh,
            tenant_id=tenant.id,
            tenant_slug=tenant.slug,
            roles=role_values,
        )


@router.post("/refresh", response_model=TokenResponse)
async def refresh_tokens(request: Request, body: RefreshTokenRequest):
    """Rotate refresh token and issue a new access token."""
    async with AsyncSessionLocal() as db:
        try:
            new_refresh, user, tenant = await RefreshTokenService(db).rotate(body.refresh_token)
            roles = RefreshTokenService.user_roles(user)
            from travel_platform.settings.admin_session_store import (
                SessionRevoked,
                assert_access_token_active,
            )

            try:
                assert_access_token_active(
                    {"sub": str(user.id), "tv": get_token_version(str(user.id))}
                )
            except SessionRevoked as exc:
                raise ValueError(str(exc)) from exc
            session = open_session_from_request(
                request,
                user_id=str(user.id),
                tenant_id=str(tenant.id),
                email=user.email,
                method="refresh",
            )
            access = create_access_token(
                user_id=user.id,
                tenant_id=tenant.id,
                roles=roles or [UserRole.CUSTOMER],
                mfa_verified=True,
                extra={
                    "tenant_slug": tenant.slug,
                    "sid": session["id"],
                    "tv": get_token_version(str(user.id)),
                },
            )
            await db.commit()
        except ValueError as exc:
            await db.rollback()
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

        role_values = [r.value for r in roles] if roles else list(user.roles or [])
        return _token_response(
            access_token=access,
            refresh_token=new_refresh,
            tenant_id=tenant.id,
            tenant_slug=tenant.slug,
            roles=role_values,
        )


@router.post("/mfa/enroll", response_model=MfaEnrollResponse)
async def mfa_enroll(
    db: Annotated[AsyncSession, Depends(get_tenant_db)],
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    if user.mfa_enabled and user.mfa_secret_encrypted:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Η επαλήθευση δύο βημάτων είναι ήδη ενεργή")
    enrollment = MfaService().enroll(user_email=user.email)
    settings = get_settings()
    # Keep MFA off until /auth/mfa/confirm — never lock the account on enroll alone.
    set_mfa_pending(
        str(user.id),
        MfaService.encrypt_secret_for_storage(
            enrollment.secret,
            pepper=settings.auth_jwt_secret,
        ),
    )
    return MfaEnrollResponse(
        provisioning_uri=enrollment.provisioning_uri,
        secret=enrollment.secret,
    )


@router.post("/mfa/verify")
async def mfa_verify(
    body: MfaVerifyRequest,
    db: Annotated[AsyncSession, Depends(get_tenant_db)],
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user or not user.mfa_secret_encrypted:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="MFA not configured")
    secret = MfaService.decrypt_secret_from_storage(
        user.mfa_secret_encrypted,
        pepper=get_settings().auth_jwt_secret,
    )
    if not MfaService().verify(secret, body.code):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Invalid MFA code")
    return {"verified": True}
