"""Self-service admin security: password change, MFA enroll/disable, overview."""

from __future__ import annotations

import hashlib
import hmac
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import create_access_token
from app.models.user import User, UserRole
from app.services.auth_service import hash_password, verify_password
from app.services.mfa_service import MfaService
from app.services.refresh_token_service import RefreshTokenService
from travel_platform.settings.admin_password_reset import validate_new_admin_password
from travel_platform.settings.admin_session_store import (
    backup_codes_remaining,
    clear_mfa_pending,
    consume_backup_code,
    get_mfa_pending,
    get_token_version,
    hash_backup_code,
    list_active_sessions,
    set_backup_code_hashes,
    set_mfa_pending,
)


def password_strength(password: str) -> dict[str, Any]:
    pwd = password or ""
    score = 0
    checks = {
        "length": len(pwd) >= 8,
        "letter": any(c.isalpha() for c in pwd),
        "digit": any(c.isdigit() for c in pwd),
        "mixed": any(c.islower() for c in pwd) and any(c.isupper() for c in pwd),
        "symbol": any(not c.isalnum() for c in pwd),
        "long": len(pwd) >= 12,
    }
    score = sum(1 for ok in checks.values() if ok)
    if score <= 2:
        label = "weak"
    elif score <= 4:
        label = "fair"
    else:
        label = "strong"
    return {"score": score, "label": label, "checks": checks}


async def load_user(db: AsyncSession, user_id: UUID) -> User | None:
    result = await db.execute(select(User).where(User.id == user_id))
    return result.scalar_one_or_none()


def _pepper() -> str:
    settings = get_settings()
    return settings.auth_jwt_secret or "dev-mfa-pepper"


def issue_backup_codes(user_id: str, *, count: int = 8) -> list[str]:
    codes = MfaService.generate_backup_codes(count)
    pepper = _pepper()
    set_backup_code_hashes(user_id, [hash_backup_code(c, pepper=pepper) for c in codes])
    return codes


def verify_user_mfa(user: User, code: str | None) -> bool:
    raw = str(code or "").strip()
    if not raw:
        return False
    pepper = _pepper()
    if user.mfa_secret_encrypted:
        try:
            secret = MfaService.decrypt_secret_from_storage(
                user.mfa_secret_encrypted,
                pepper=pepper,
            )
        except ValueError:
            secret = ""
        if secret and MfaService().verify(secret, raw):
            return True
    return consume_backup_code(str(user.id), raw, pepper=pepper)


def mfa_required_for_user(user: User) -> bool:
    return bool(user.mfa_enabled and user.mfa_secret_encrypted)


async def change_own_password(
    db: AsyncSession,
    *,
    user: User,
    current_password: str,
    new_password: str,
) -> None:
    if not verify_password(current_password or "", user.password_hash or ""):
        raise ValueError("Ο τρέχων κωδικός δεν είναι σωστός")
    nxt = validate_new_admin_password(new_password)
    if verify_password(nxt, user.password_hash or ""):
        raise ValueError("Ο νέος κωδικός πρέπει να διαφέρει από τον τρέχοντα")
    user.password_hash = hash_password(nxt)
    await db.flush()


def reissue_access_token(
    *,
    user: User,
    tenant_slug: str | None,
    session_id: str | None,
    mfa_verified: bool,
    extra: dict[str, Any] | None = None,
) -> str:
    roles = [UserRole(r) for r in (user.roles or []) if r in {e.value for e in UserRole}]
    claims: dict[str, Any] = {}
    if tenant_slug:
        claims["tenant_slug"] = tenant_slug
    if session_id:
        claims["sid"] = session_id
        claims["tv"] = get_token_version(str(user.id))
    if extra:
        claims.update(extra)
    return create_access_token(
        user_id=user.id,
        tenant_id=user.tenant_id,
        roles=roles or [UserRole.TENANT_ADMIN],
        mfa_verified=mfa_verified,
        extra=claims or None,
    )


async def revoke_refresh_tokens_best_effort(db: AsyncSession, user_id: UUID) -> None:
    try:
        await RefreshTokenService(db).revoke_for_user(user_id)
    except Exception:
        pass


def overview_payload(
    *,
    user: User | None,
    user_id: str,
    current_sid: str | None,
    email: str | None,
) -> dict[str, Any]:
    sessions = list_active_sessions(user_id=user_id, current_sid=current_sid)
    mfa_on = bool(user and mfa_required_for_user(user))
    return {
        "email": (user.email if user else None) or email,
        "name": (user.full_name if user else None) or None,
        "mfa_enabled": mfa_on,
        "mfa_pending": bool(get_mfa_pending(user_id)),
        "backup_codes_remaining": backup_codes_remaining(user_id) if mfa_on else 0,
        "session_count": len(sessions),
        "token_version": get_token_version(user_id),
        "current_session_id": current_sid,
        "sessions": sessions,
    }


def constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(
        hashlib.sha256(a.encode()).digest(),
        hashlib.sha256(b.encode()).digest(),
    )
