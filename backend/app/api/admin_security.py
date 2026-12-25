"""Self-service admin account security — sessions, password, MFA, activity."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from app.core.auth_deps import get_current_user_id, get_token_payload
from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.core.public_rate_limit import enforce_public_rate_limit
from app.services.admin_security_service import (
    change_own_password,
    issue_backup_codes,
    load_user,
    mfa_required_for_user,
    overview_payload,
    password_strength,
    reissue_access_token,
    revoke_refresh_tokens_best_effort,
    verify_user_mfa,
)
from app.services.mfa_service import MfaService
from travel_platform.settings.admin_session_store import (
    bump_token_version,
    clear_mfa_pending,
    get_mfa_pending,
    list_active_sessions,
    list_security_events,
    record_security_event_from_request,
    revoke_all_sessions,
    revoke_session,
)
from travel_platform.settings.login_audit_store import list_login_events

router = APIRouter(prefix="/auth", tags=["Admin Security"])


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=1, max_length=200)
    revoke_others: bool = True


class PasswordStrengthRequest(BaseModel):
    password: str = Field(default="", max_length=200)


class MfaConfirmRequest(BaseModel):
    code: str = Field(min_length=6, max_length=16)


class MfaDisableRequest(BaseModel):
    password: str = Field(min_length=1, max_length=200)
    code: str = Field(min_length=6, max_length=16)


class SessionRevokeRequest(BaseModel):
    keep_current: bool = True


def _sid(payload: dict) -> str | None:
    sid = str(payload.get("sid") or "").strip()
    return sid or None


@router.get("/security/overview")
async def security_overview(
    payload: Annotated[dict, Depends(get_token_payload)],
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    user = None
    try:
        async with AsyncSessionLocal() as db:
            user = await load_user(db, user_id)
    except Exception:
        user = None
    return overview_payload(
        user=user,
        user_id=str(user_id),
        current_sid=_sid(payload),
        email=None,
    )


@router.get("/security/sessions")
async def security_sessions(
    payload: Annotated[dict, Depends(get_token_payload)],
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    sessions = list_active_sessions(user_id=str(user_id), current_sid=_sid(payload))
    return {"sessions": sessions, "count": len(sessions)}


@router.delete("/security/sessions/{session_id}")
async def security_revoke_session(
    session_id: str,
    request: Request,
    payload: Annotated[dict, Depends(get_token_payload)],
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    current = _sid(payload)
    if current and session_id == current:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Για την τρέχουσα συσκευή χρησιμοποιήστε Αποσύνδεση",
        )
    ok = revoke_session(user_id=str(user_id), session_id=session_id)
    if not ok:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Η συνεδρία δεν βρέθηκε")
    record_security_event_from_request(
        request,
        user_id=str(user_id),
        tenant_id=str(payload.get("tenant_id") or "") or None,
        kind="session_revoked",
        detail=session_id,
        session_id=session_id,
    )
    return {"revoked": True, "session_id": session_id}


@router.post("/security/sessions/revoke-all")
async def security_revoke_all(
    body: SessionRevokeRequest,
    request: Request,
    payload: Annotated[dict, Depends(get_token_payload)],
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    current = _sid(payload)
    keep = current if body.keep_current else None
    revoked = revoke_all_sessions(user_id=str(user_id), except_session_id=keep)
    new_token = None
    if not body.keep_current:
        bump_token_version(str(user_id))
        try:
            async with AsyncSessionLocal() as db:
                await revoke_refresh_tokens_best_effort(db, user_id)
                await db.commit()
        except Exception:
            pass
    elif current:
        # Other devices die immediately via session revoke; current JWT stays valid.
        pass
    else:
        # Legacy token without sid: bump version so every old JWT is rejected,
        # then mint a replacement for this browser.
        tv = bump_token_version(str(user_id))
        try:
            async with AsyncSessionLocal() as db:
                user = await load_user(db, user_id)
                await revoke_refresh_tokens_best_effort(db, user_id)
                await db.commit()
            if user:
                from travel_platform.settings.admin_session_store import open_session_from_request

                session = open_session_from_request(
                    request,
                    user_id=str(user.id),
                    tenant_id=str(user.tenant_id),
                    email=user.email,
                    method="revoke-all",
                )
                new_token = reissue_access_token(
                    user=user,
                    tenant_slug=payload.get("tenant_slug"),
                    session_id=session["id"],
                    mfa_verified=bool(payload.get("mfa_verified")),
                )
                current = session["id"]
        except Exception:
            new_token = None
        _ = tv
    record_security_event_from_request(
        request,
        user_id=str(user_id),
        tenant_id=str(payload.get("tenant_id") or "") or None,
        kind="logout_all" if not body.keep_current else "revoke_other_sessions",
        detail=f"revoked={revoked}",
        session_id=current,
    )
    return {
        "revoked": revoked,
        "kept_current": bool(body.keep_current and current),
        "access_token": new_token,
        "signed_out": not body.keep_current,
    }


@router.get("/security/activity")
async def security_activity(
    payload: Annotated[dict, Depends(get_token_payload)],
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    events = list_security_events(user_id=str(user_id), limit=40)
    email = None
    try:
        async with AsyncSessionLocal() as db:
            user = await load_user(db, user_id)
            email = user.email if user else None
    except Exception:
        email = None
    logins = []
    if email:
        for row in list_login_events(limit=80, actor_type="admin"):
            ident = str(row.get("identity") or "").strip().lower()
            actor_id = str(row.get("actor_id") or "")
            if actor_id == str(user_id) or ident == str(email).lower():
                logins.append(
                    {
                        "id": row.get("id"),
                        "at": row.get("at"),
                        "kind": "login_success" if row.get("success") else "login_failed",
                        "success": bool(row.get("success")),
                        "ip": row.get("ip"),
                        "device": row.get("device"),
                        "detail": row.get("detail") or row.get("method"),
                    }
                )
            if len(logins) >= 30:
                break
    merged = []
    for row in events:
        merged.append(
            {
                "id": row.get("id"),
                "at": row.get("at"),
                "kind": row.get("kind"),
                "success": bool(row.get("success")),
                "ip": row.get("ip"),
                "device": row.get("device"),
                "detail": row.get("detail"),
            }
        )
    merged.extend(logins)
    merged.sort(key=lambda r: str(r.get("at") or ""), reverse=True)
    return {"events": merged[:40]}


@router.post("/security/password/strength")
async def security_password_strength(body: PasswordStrengthRequest):
    return password_strength(body.password)


@router.post("/security/password")
async def security_change_password(
    body: PasswordChangeRequest,
    request: Request,
    payload: Annotated[dict, Depends(get_token_payload)],
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    enforce_public_rate_limit(
        request,
        scope=f"admin-password:{user_id}",
        max_calls=8,
        window_sec=300,
    )
    async with AsyncSessionLocal() as db:
        user = await load_user(db, user_id)
        if not user:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
        try:
            await change_own_password(
                db,
                user=user,
                current_password=body.current_password,
                new_password=body.new_password,
            )
        except ValueError as exc:
            record_security_event_from_request(
                request,
                user_id=str(user_id),
                tenant_id=str(user.tenant_id),
                kind="password_change",
                success=False,
                detail=str(exc),
            )
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

        current = _sid(payload)
        new_token = None
        if body.revoke_others:
            bump_token_version(str(user_id))
            revoke_all_sessions(user_id=str(user_id), except_session_id=None)
            await revoke_refresh_tokens_best_effort(db, user_id)
            from travel_platform.settings.admin_session_store import open_session_from_request

            session = open_session_from_request(
                request,
                user_id=str(user.id),
                tenant_id=str(user.tenant_id),
                email=user.email,
                method="password-change",
            )
            current = session["id"]
            new_token = reissue_access_token(
                user=user,
                tenant_slug=payload.get("tenant_slug"),
                session_id=session["id"],
                mfa_verified=bool(payload.get("mfa_verified")),
            )
        await db.commit()

    record_security_event_from_request(
        request,
        user_id=str(user_id),
        tenant_id=str(payload.get("tenant_id") or "") or None,
        kind="password_change",
        success=True,
        detail="revoke_others" if body.revoke_others else "keep_sessions",
        session_id=current,
    )
    return {"ok": True, "access_token": new_token, "revoked_others": bool(body.revoke_others)}


@router.get("/mfa/status")
async def mfa_status(user_id: Annotated[UUID, Depends(get_current_user_id)]):
    enabled = False
    pending = bool(get_mfa_pending(str(user_id)))
    try:
        async with AsyncSessionLocal() as db:
            user = await load_user(db, user_id)
            enabled = bool(user and mfa_required_for_user(user))
    except Exception:
        enabled = False
    return {
        "enabled": enabled,
        "pending": pending,
        "backup_codes_remaining": backup_codes_remaining_safe(str(user_id), enabled),
    }


def backup_codes_remaining_safe(user_id: str, enabled: bool) -> int:
    if not enabled:
        return 0
    from travel_platform.settings.admin_session_store import backup_codes_remaining

    return backup_codes_remaining(user_id)


@router.post("/mfa/confirm")
async def mfa_confirm(
    body: MfaConfirmRequest,
    request: Request,
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    enforce_public_rate_limit(
        request,
        scope=f"admin-mfa:{user_id}",
        max_calls=10,
        window_sec=300,
    )
    pending = get_mfa_pending(str(user_id))
    if not pending:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Δεν υπάρχει εκκρεμής ενεργοποίηση 2FA")
    try:
        secret = MfaService.decrypt_secret_from_storage(
            pending,
            pepper=get_settings().auth_jwt_secret,
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="MFA secret integrity check failed") from exc
    if not MfaService().verify(secret, body.code):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Μη έγκυρος κωδικός επαλήθευσης")

    async with AsyncSessionLocal() as db:
        user = await load_user(db, user_id)
        if not user:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
        user.mfa_secret_encrypted = pending
        user.mfa_enabled = True
        await db.commit()

    clear_mfa_pending(str(user_id))
    codes = issue_backup_codes(str(user_id))
    record_security_event_from_request(
        request,
        user_id=str(user_id),
        tenant_id=str(payload_tenant(request)),
        kind="mfa_enabled",
    )
    return {"enabled": True, "backup_codes": codes}


def payload_tenant(request: Request) -> str | None:
    tid = getattr(request.state, "tenant_id", None)
    return str(tid) if tid else None


@router.post("/mfa/disable")
async def mfa_disable(
    body: MfaDisableRequest,
    request: Request,
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    enforce_public_rate_limit(
        request,
        scope=f"admin-mfa:{user_id}",
        max_calls=10,
        window_sec=300,
    )
    from app.services.auth_service import verify_password

    async with AsyncSessionLocal() as db:
        user = await load_user(db, user_id)
        if not user:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
        if not verify_password(body.password, user.password_hash or ""):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Ο τρέχων κωδικός δεν είναι σωστός")
        if not mfa_required_for_user(user) or not verify_user_mfa(user, body.code):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Μη έγκυρος κωδικός επαλήθευσης")
        user.mfa_enabled = False
        user.mfa_secret_encrypted = None
        await db.commit()
        tenant_id = str(user.tenant_id)

    clear_mfa_pending(str(user_id))
    from travel_platform.settings.admin_session_store import set_backup_code_hashes

    set_backup_code_hashes(str(user_id), [])
    record_security_event_from_request(
        request,
        user_id=str(user_id),
        tenant_id=tenant_id,
        kind="mfa_disabled",
    )
    return {"enabled": False}


@router.post("/mfa/backup-codes")
async def mfa_regenerate_backup_codes(
    body: MfaConfirmRequest,
    request: Request,
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    async with AsyncSessionLocal() as db:
        user = await load_user(db, user_id)
        if not user or not mfa_required_for_user(user):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Η επαλήθευση δύο βημάτων δεν είναι ενεργή")
        if not verify_user_mfa(user, body.code):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Μη έγκυρος κωδικός επαλήθευσης")
        tenant_id = str(user.tenant_id)
    codes = issue_backup_codes(str(user_id))
    record_security_event_from_request(
        request,
        user_id=str(user_id),
        tenant_id=tenant_id,
        kind="mfa_backup_regenerated",
    )
    return {"backup_codes": codes}


@router.post("/logout")
async def logout_current(
    request: Request,
    payload: Annotated[dict, Depends(get_token_payload)],
    user_id: Annotated[UUID, Depends(get_current_user_id)],
):
    sid = _sid(payload)
    if sid:
        revoke_session(user_id=str(user_id), session_id=sid)
    record_security_event_from_request(
        request,
        user_id=str(user_id),
        tenant_id=str(payload.get("tenant_id") or "") or None,
        kind="logout",
        session_id=sid,
    )
    return {"ok": True}
