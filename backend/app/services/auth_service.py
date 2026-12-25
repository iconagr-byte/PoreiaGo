"""Authentication — password verify, login, MFA step-up."""

from __future__ import annotations

import hashlib
import secrets
from uuid import UUID

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import noload

from app.core.config import get_settings
from app.core.tenant_rls import apply_tenant_rls
from app.core.security import create_access_token
from app.models.tenant import Tenant
from app.models.user import User, UserRole
from app.services.mfa_service import MfaService
from app.services.refresh_token_service import RefreshTokenService

# Contabo schema drift must not 500 login when Tenant rows are fetched.
_TENANT_NO_HEAVY = (
    noload(Tenant.users),
    noload(Tenant.bookings),
    noload(Tenant.subscription),
)


class MfaRequiredError(ValueError):
    """Password/Google identity is valid, but the account requires a TOTP/backup code."""


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 120_000)
    return f"pbkdf2_sha256${salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, salt, digest_hex = stored.split("$", 2)
        if algo != "pbkdf2_sha256":
            return False
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 120_000)
        return secrets.compare_digest(digest.hex(), digest_hex)
    except ValueError:
        return False


_ADMIN_ROLES = frozenset(
    {
        UserRole.SUPERADMIN.value,
        UserRole.TENANT_ADMIN.value,
        UserRole.DISPATCHER.value,
        UserRole.AUDITOR.value,
    }
)


def roles_safe_for_office(roles: list[str] | None, *, allow_superadmin: bool) -> list[str]:
    """
    Keep office-desk roles. Superadmin is platform-only (www.poreiago.com).

    Same email+password may exist on PoreiaGo platform and on IconaRent /
    Achillio — mirroring must not promote a tenant office to platform operator.
    """
    cleaned: list[str] = []
    for raw in roles or []:
        role = str(raw or "").strip().lower()
        if not role:
            continue
        if role == UserRole.SUPERADMIN.value and not allow_superadmin:
            continue
        if role not in cleaned:
            cleaned.append(role)
    if cleaned:
        return cleaned
    return [UserRole.TENANT_ADMIN.value]


class AuthService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._mfa = MfaService()
        self._settings = get_settings()

    def _tenant_allows_superadmin(self, tenant: Tenant | None) -> bool:
        if tenant is None:
            return False
        try:
            from app.services.tenant_modules import (
                is_achillio_travel_office,
                is_poreiago_platform_office,
            )

            # Achillio Travel custom domain is never the PoreiaGo platform desk.
            if is_achillio_travel_office(tenant):
                return False
            return bool(is_poreiago_platform_office(tenant))
        except Exception:
            return False

    async def _apply_office_safe_roles(self, user: User, tenant: Tenant | None) -> User:
        """Strip / heal superadmin on non-platform offices (e.g. iconarent)."""
        allow = self._tenant_allows_superadmin(tenant)
        before = [str(r).lower() for r in (user.roles or [])]
        after = roles_safe_for_office(before, allow_superadmin=allow)
        if before != after:
            user.roles = after
            await self._session.flush()
        return user

    async def authenticate(
        self,
        *,
        tenant_id: UUID,
        email: str,
        password: str,
        mfa_code: str | None = None,
    ) -> tuple[str, str, User]:
        # Contabo RLS can hide the office admin row even after set_config —
        # same SET LOCAL off pattern as email+password multi-tenant match.
        try:
            await self._session.execute(text("SET LOCAL row_security = off"))
        except Exception:
            pass

        tenant_result = await self._session.execute(
            select(Tenant).options(*_TENANT_NO_HEAVY).where(Tenant.id == tenant_id),
        )
        tenant = tenant_result.scalar_one_or_none()
        if not tenant:
            raise ValueError("Invalid credentials")

        result = await self._session.execute(
            select(User).where(
                User.tenant_id == tenant_id,
                func.lower(User.email) == email.strip().lower(),
            ),
        )
        user = result.scalar_one_or_none()
        if not user or not user.is_active:
            raise ValueError(
                "Δεν βρέθηκε λογαριασμός διαχείρισης με αυτό το email σε αυτό το γραφείο"
            )
        if not verify_password(password, user.password_hash or ""):
            raise ValueError("Λάθος email ή κωδικός")

        user = await self._ensure_dev_superadmin(user)
        user = await self._apply_office_safe_roles(user, tenant)

        roles = [UserRole(r) for r in (user.roles or []) if r in {e.value for e in UserRole}]
        mfa_verified = True

        # Opt-in 2FA: only accounts that completed TOTP setup are challenged.
        # Password-only users keep logging in exactly as before.
        if user.mfa_enabled and user.mfa_secret_encrypted:
            if not mfa_code:
                raise MfaRequiredError("MFA code required")
            from app.services.admin_security_service import verify_user_mfa

            if not verify_user_mfa(user, mfa_code):
                raise ValueError("Invalid MFA code")
            mfa_verified = True

        token = create_access_token(
            user_id=user.id,
            tenant_id=user.tenant_id,
            roles=roles or [UserRole.CUSTOMER],
            mfa_verified=mfa_verified,
            extra={"tenant_slug": tenant.slug},
        )
        refresh = await RefreshTokenService(self._session).issue(
            user_id=user.id,
            tenant_id=user.tenant_id,
        )
        return token, refresh, user

    async def login(
        self,
        *,
        email: str,
        password: str,
        tenant_id: UUID | None = None,
        tenant_slug: str | None = None,
        mfa_code: str | None = None,
        mirror_missing_user: bool = False,
    ) -> tuple[str, str, User, Tenant]:
        """Email + password login — tenant resolved automatically or via optional slug.

        ``mirror_missing_user``: when Host forces an office (e.g. poreiago.com →
        PoreiaGo platform), copy an existing email+password membership onto that
        office so the same operator can open Achillio Travel and PoreiaGo without
        a hard reject.
        """
        resolved_id = await self._resolve_tenant_id(
            email=email,
            password=password,
            tenant_id=tenant_id,
            tenant_slug=tenant_slug,
        )
        await apply_tenant_rls(self._session, resolved_id)
        try:
            token, refresh, user = await self.authenticate(
                tenant_id=resolved_id,
                email=email,
                password=password,
                mfa_code=mfa_code,
            )
        except ValueError:
            if not (mirror_missing_user and tenant_id is not None):
                raise
            mirrored = await self._mirror_user_onto_tenant(
                target_tenant_id=resolved_id,
                email=email,
                password=password,
            )
            if not mirrored:
                raise
            token, refresh, user = await self.authenticate(
                tenant_id=resolved_id,
                email=email,
                password=password,
                mfa_code=mfa_code,
            )
        tenant_result = await self._session.execute(
            select(Tenant).options(*_TENANT_NO_HEAVY).where(Tenant.id == resolved_id),
        )
        tenant = tenant_result.scalar_one()
        return token, refresh, user, tenant

    async def login_with_google(
        self,
        *,
        email: str,
        tenant_id: UUID | None = None,
        tenant_slug: str | None = None,
        google_name: str | None = None,
        mfa_code: str | None = None,
    ) -> tuple[str, str, User, Tenant]:
        """Admin login via verified Google email — user must already exist with admin roles."""
        resolved_id = await self._resolve_tenant_id_for_google(
            email=email,
            tenant_id=tenant_id,
            tenant_slug=tenant_slug,
        )
        await apply_tenant_rls(self._session, resolved_id)
        token, refresh, user = await self._authenticate_google_user(
            tenant_id=resolved_id,
            email=email,
            google_name=google_name,
            mfa_code=mfa_code,
        )
        tenant_result = await self._session.execute(
            select(Tenant).options(*_TENANT_NO_HEAVY).where(Tenant.id == resolved_id),
        )
        tenant = tenant_result.scalar_one()
        return token, refresh, user, tenant

    async def _authenticate_google_user(
        self,
        *,
        tenant_id: UUID,
        email: str,
        google_name: str | None = None,
        mfa_code: str | None = None,
    ) -> tuple[str, str, User]:
        tenant_result = await self._session.execute(
            select(Tenant).options(*_TENANT_NO_HEAVY).where(Tenant.id == tenant_id),
        )
        tenant = tenant_result.scalar_one_or_none()
        if not tenant:
            raise ValueError("Invalid credentials")

        result = await self._session.execute(
            select(User).where(User.tenant_id == tenant_id, User.email == email.lower()),
        )
        user = result.scalar_one_or_none()
        if not user or not user.is_active:
            raise ValueError("Δεν βρέθηκε λογαριασμός διαχείρισης με αυτό το Google email")

        roles = [r for r in (user.roles or []) if r in _ADMIN_ROLES]
        if not roles:
            raise ValueError("Ο λογαριασμός δεν έχει δικαιώματα διαχείρισης")

        if google_name and not str(user.full_name or "").strip():
            user.full_name = google_name.strip()
        user = await self._ensure_dev_superadmin(user)
        user = await self._apply_office_safe_roles(user, tenant)
        roles = [r for r in (user.roles or []) if r in _ADMIN_ROLES]

        mfa_verified = True
        if user.mfa_enabled and user.mfa_secret_encrypted:
            if not mfa_code:
                raise MfaRequiredError("MFA code required")
            from app.services.admin_security_service import verify_user_mfa

            if not verify_user_mfa(user, mfa_code):
                raise ValueError("Invalid MFA code")
            mfa_verified = True

        role_enums = [UserRole(r) for r in roles if r in {e.value for e in UserRole}]
        token = create_access_token(
            user_id=user.id,
            tenant_id=user.tenant_id,
            roles=role_enums or [UserRole.TENANT_ADMIN],
            mfa_verified=mfa_verified,
            extra={"tenant_slug": tenant.slug, "provider": "google"},
        )
        refresh = await RefreshTokenService(self._session).issue(
            user_id=user.id,
            tenant_id=user.tenant_id,
        )
        return token, refresh, user

    async def _resolve_tenant_id_for_google(
        self,
        *,
        email: str,
        tenant_id: UUID | None,
        tenant_slug: str | None,
    ) -> UUID:
        if tenant_id is not None:
            return tenant_id

        slug = (tenant_slug or "").strip().lower()
        if slug:
            result = await self._session.execute(
                select(Tenant).options(*_TENANT_NO_HEAVY).where(Tenant.slug == slug),
            )
            tenant = result.scalar_one_or_none()
            if not tenant:
                raise ValueError("Άγνωστος κωδικός εταιρείας")
            return tenant.id

        matches = await self._match_admin_users_by_email(email)
        if not matches:
            raise ValueError(
                "Δεν βρέθηκε λογαριασμός διαχείρισης — χρησιμοποιήστε email που έχει "
                "εγγραφεί στο γραφείο ή ζητήστε πρόσκληση από τον διαχειριστή.",
            )
        if len(matches) > 1:
            raise ValueError(
                "Το email ανήκει σε πολλές εταιρείες — συμπληρώστε τον κωδικό εταιρείας "
                "(π.χ. admin-achillio-gr για Achillio Travel, όχι achillio)",
            )
        return matches[0].tenant_id

    async def _match_admin_users_by_email(self, email: str) -> list[User]:
        normalized = email.strip().lower()
        try:
            await self._session.execute(text("SET LOCAL row_security = off"))
        except Exception:
            pass
        result = await self._session.execute(
            select(User).where(func.lower(User.email) == normalized),
        )
        return [
            user
            for user in result.scalars().all()
            if user.is_active and bool(set(user.roles or []) & _ADMIN_ROLES)
        ]

    async def _mirror_user_onto_tenant(
        self,
        *,
        target_tenant_id: UUID,
        email: str,
        password: str,
    ) -> User | None:
        """
        If email+password is valid on another office, ensure the same credentials
        exist on ``target_tenant_id`` (PoreiaGo platform login from Achillio admin).
        """
        matches = await self._match_users_by_email_password(email, password)
        if not matches:
            return None
        # Prefer a non-Achillio source if somehow multiple; else first match.
        source = matches[0]
        try:
            from app.services.tenant_modules import is_achillio_travel_office

            for candidate in matches:
                t_result = await self._session.execute(
                    select(Tenant)
                    .options(*_TENANT_NO_HEAVY)
                    .where(Tenant.id == candidate.tenant_id)
                    .limit(1),
                )
                t = t_result.scalar_one_or_none()
                if t and not is_achillio_travel_office(t):
                    source = candidate
                    break
        except Exception:
            pass

        try:
            await self._session.execute(text("SET LOCAL row_security = off"))
        except Exception:
            pass

        target = None
        try:
            t_result = await self._session.execute(
                select(Tenant)
                .options(*_TENANT_NO_HEAVY)
                .where(Tenant.id == target_tenant_id)
                .limit(1),
            )
            target = t_result.scalar_one_or_none()
        except Exception:
            target = None

        existing = await self._session.execute(
            select(User).where(
                User.tenant_id == target_tenant_id,
                func.lower(User.email) == email.strip().lower(),
            ),
        )
        user = existing.scalar_one_or_none()
        if user:
            if not user.is_active:
                return None
            # Same email already on PoreiaGo with a different password — do not overwrite.
            if not verify_password(password, user.password_hash):
                return None
            # Heal leftover platform superadmin on office desks (same email).
            return await self._apply_office_safe_roles(user, target)

        roles = list(source.roles or [])
        # Never copy bare customer-only onto platform admin desk.
        admin_roles = {
            UserRole.SUPERADMIN.value,
            UserRole.TENANT_ADMIN.value,
            UserRole.DISPATCHER.value,
            UserRole.AUDITOR.value,
        }
        if not (set(roles) & admin_roles):
            roles = [UserRole.TENANT_ADMIN.value]

        # Superadmin stays only on the PoreiaGo platform office. Tenant hosts
        # (iconarent / Achillio / any {slug}.poreiago.com) get office admin only —
        # same email must not open «όλα τα γραφεία» from an office subdomain.
        roles = roles_safe_for_office(
            roles,
            allow_superadmin=self._tenant_allows_superadmin(target),
        )

        user = User(
            tenant_id=target_tenant_id,
            email=email.strip().lower(),
            password_hash=source.password_hash,
            full_name=source.full_name or email.strip().lower(),
            roles=roles,
            is_active=True,
            mfa_enabled=False,
            mfa_secret_encrypted=None,
        )
        self._session.add(user)
        await self._session.flush()
        return user

    async def _resolve_tenant_id(
        self,
        *,
        email: str,
        password: str,
        tenant_id: UUID | None,
        tenant_slug: str | None,
    ) -> UUID:
        if tenant_id is not None:
            return tenant_id

        slug = (tenant_slug or "").strip().lower()
        if slug:
            result = await self._session.execute(
                select(Tenant).options(*_TENANT_NO_HEAVY).where(Tenant.slug == slug),
            )
            tenant = result.scalar_one_or_none()
            if not tenant:
                raise ValueError("Άγνωστος κωδικός εταιρείας")
            return tenant.id

        matches = await self._match_users_by_email_password(email, password)
        if not matches:
            raise ValueError("Λάθος email ή κωδικός")
        if len(matches) > 1:
            raise ValueError(
                "Το email ανήκει σε πολλές εταιρείες — συμπληρώστε τον κωδικό εταιρείας "
                "(π.χ. admin-achillio-gr για Achillio Travel, όχι achillio)",
            )
        return matches[0].tenant_id

    async def _match_users_by_email_password(self, email: str, password: str) -> list[User]:
        normalized = email.strip().lower()
        try:
            await self._session.execute(text("SET LOCAL row_security = off"))
        except Exception:
            pass
        result = await self._session.execute(
            select(User).where(func.lower(User.email) == normalized),
        )
        return [
            user
            for user in result.scalars().all()
            if user.is_active and verify_password(password, user.password_hash)
        ]

    async def _ensure_dev_superadmin(self, user: User) -> User:
        """Dev convenience — demo admin always gets superadmin without manual seed."""
        if self._settings.environment not in ("development", "dev", "local"):
            return user
        demo_emails = {"admin@achillio.gr", "admin@aerostride.com"}
        if user.email.lower() not in demo_emails:
            return user
        roles = list(user.roles or [])
        if UserRole.SUPERADMIN.value in roles:
            return user
        roles.append(UserRole.SUPERADMIN.value)
        user.roles = roles
        await self._session.flush()
        return user
