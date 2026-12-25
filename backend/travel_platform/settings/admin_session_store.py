"""Server-side admin sessions, token versions, and security activity.

JSON store under POREIAGO_DATA_DIR so revocation works even when Postgres
schema lags. Access JWTs carry ``sid`` + ``tv``; middleware rejects revoked
sessions and stale token versions. Legacy tokens without those claims stay
valid until the user bumps ``token_version`` (logout-all / password change).
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import secrets
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from travel_platform.settings.login_audit_store import (
    extract_client_ip,
    extract_user_agent,
    summarize_device,
)

logger = logging.getLogger(__name__)

_DATA_DIR = Path(os.getenv("POREIAGO_DATA_DIR") or Path(__file__).resolve().parents[2] / "data")
STORE_PATH = Path(os.getenv("ADMIN_SESSION_STORE") or (_DATA_DIR / "admin_sessions.json"))
_MAX_SESSIONS = 4_000
_MAX_EVENTS = 4_000
_TOUCH_MIN_SECONDS = 60
_lock = threading.Lock()


class SessionRevoked(Exception):
    """Access token is no longer valid (revoked session or stale token version)."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _now_iso() -> str:
    return _now().isoformat()


def _empty() -> dict[str, Any]:
    return {"users": {}, "sessions": [], "events": [], "mfa_pending": {}}


def reset_admin_session_store_for_tests(path: Path | None = None) -> None:
    global STORE_PATH
    if path is not None:
        STORE_PATH = Path(path)
    STORE_PATH.parent.mkdir(parents=True, exist_ok=True)
    with _lock:
        _save(_empty())


def _load() -> dict[str, Any]:
    if not STORE_PATH.exists():
        return _empty()
    try:
        data = json.loads(STORE_PATH.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return _empty()
        data.setdefault("users", {})
        data.setdefault("sessions", [])
        data.setdefault("events", [])
        data.setdefault("mfa_pending", {})
        if not isinstance(data["users"], dict):
            data["users"] = {}
        if not isinstance(data["sessions"], list):
            data["sessions"] = []
        if not isinstance(data["events"], list):
            data["events"] = []
        if not isinstance(data["mfa_pending"], dict):
            data["mfa_pending"] = {}
        return data
    except (json.JSONDecodeError, OSError, TypeError) as exc:
        logger.warning("admin session store load failed: %s", exc)
        return _empty()


def _save(data: dict[str, Any]) -> None:
    STORE_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = STORE_PATH.with_suffix(".tmp")
    payload = {
        "users": dict(data.get("users") or {}),
        "sessions": list(data.get("sessions") or [])[:_MAX_SESSIONS],
        "events": list(data.get("events") or [])[:_MAX_EVENTS],
        "mfa_pending": dict(data.get("mfa_pending") or {}),
    }
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(STORE_PATH)


def _user_bucket(data: dict[str, Any], user_id: str) -> dict[str, Any]:
    users = data.setdefault("users", {})
    bucket = users.get(user_id)
    if not isinstance(bucket, dict):
        bucket = {"token_version": 0, "backup_code_hashes": []}
        users[user_id] = bucket
    bucket.setdefault("token_version", 0)
    bucket.setdefault("backup_code_hashes", [])
    return bucket


def get_token_version(user_id: str) -> int:
    uid = str(user_id or "").strip()
    if not uid:
        return 0
    with _lock:
        bucket = (_load().get("users") or {}).get(uid) or {}
    try:
        return max(0, int(bucket.get("token_version") or 0))
    except (TypeError, ValueError):
        return 0


def bump_token_version(user_id: str) -> int:
    uid = str(user_id or "").strip()
    if not uid:
        return 0
    with _lock:
        data = _load()
        bucket = _user_bucket(data, uid)
        bucket["token_version"] = int(bucket.get("token_version") or 0) + 1
        version = int(bucket["token_version"])
        _save(data)
    return version


def hash_backup_code(code: str, *, pepper: str) -> str:
    normalized = "".join(str(code or "").split()).upper()
    return hashlib.sha256(f"{pepper}:{normalized}".encode()).hexdigest()


def set_backup_code_hashes(user_id: str, hashes: list[str]) -> None:
    uid = str(user_id or "").strip()
    if not uid:
        return
    with _lock:
        data = _load()
        bucket = _user_bucket(data, uid)
        bucket["backup_code_hashes"] = [str(h) for h in hashes if h]
        _save(data)


def consume_backup_code(user_id: str, code: str, *, pepper: str) -> bool:
    uid = str(user_id or "").strip()
    digest = hash_backup_code(code, pepper=pepper)
    if not uid or not digest:
        return False
    with _lock:
        data = _load()
        bucket = _user_bucket(data, uid)
        hashes = list(bucket.get("backup_code_hashes") or [])
        if digest not in hashes:
            return False
        bucket["backup_code_hashes"] = [h for h in hashes if h != digest]
        _save(data)
    return True


def backup_codes_remaining(user_id: str) -> int:
    uid = str(user_id or "").strip()
    if not uid:
        return 0
    with _lock:
        bucket = (_load().get("users") or {}).get(uid) or {}
    hashes = bucket.get("backup_code_hashes") or []
    return len(hashes) if isinstance(hashes, list) else 0


def set_mfa_pending(user_id: str, secret_encrypted: str) -> None:
    uid = str(user_id or "").strip()
    if not uid:
        return
    with _lock:
        data = _load()
        data.setdefault("mfa_pending", {})[uid] = {
            "secret_encrypted": secret_encrypted,
            "created_at": _now_iso(),
        }
        _save(data)


def get_mfa_pending(user_id: str) -> str | None:
    uid = str(user_id or "").strip()
    if not uid:
        return None
    with _lock:
        row = (_load().get("mfa_pending") or {}).get(uid) or {}
    secret = row.get("secret_encrypted") if isinstance(row, dict) else None
    return str(secret) if secret else None


def clear_mfa_pending(user_id: str) -> None:
    uid = str(user_id or "").strip()
    if not uid:
        return
    with _lock:
        data = _load()
        pending = data.setdefault("mfa_pending", {})
        if uid in pending:
            pending.pop(uid, None)
            _save(data)


def append_security_event(
    *,
    user_id: str,
    tenant_id: str | None = None,
    kind: str,
    success: bool = True,
    ip: str | None = None,
    user_agent: str | None = None,
    detail: str | None = None,
    session_id: str | None = None,
) -> dict[str, Any]:
    entry = {
        "id": uuid.uuid4().hex[:16],
        "at": _now_iso(),
        "user_id": str(user_id or "").strip(),
        "tenant_id": (str(tenant_id).strip() if tenant_id else None) or None,
        "kind": str(kind or "event")[:64],
        "success": bool(success),
        "ip": (str(ip).strip() if ip else None) or None,
        "user_agent": (str(user_agent)[:500] if user_agent else None),
        "device": summarize_device(user_agent),
        "detail": (str(detail).strip() if detail else None) or None,
        "session_id": (str(session_id).strip() if session_id else None) or None,
    }
    with _lock:
        data = _load()
        data["events"].insert(0, entry)
        data["events"] = data["events"][:_MAX_EVENTS]
        _save(data)
    return entry


def record_security_event_from_request(
    request: Any,
    *,
    user_id: str,
    tenant_id: str | None = None,
    kind: str,
    success: bool = True,
    detail: str | None = None,
    session_id: str | None = None,
) -> dict[str, Any] | None:
    try:
        return append_security_event(
            user_id=user_id,
            tenant_id=tenant_id,
            kind=kind,
            success=success,
            ip=extract_client_ip(request),
            user_agent=extract_user_agent(request),
            detail=detail,
            session_id=session_id,
        )
    except Exception as exc:
        logger.warning("security event record failed: %s", exc)
        return None


def list_security_events(*, user_id: str, limit: int = 40) -> list[dict[str, Any]]:
    uid = str(user_id or "").strip()
    cap = max(1, min(int(limit), 100))
    with _lock:
        rows = list(_load().get("events") or [])
    out: list[dict[str, Any]] = []
    for row in rows:
        if str(row.get("user_id") or "") != uid:
            continue
        out.append(dict(row))
        if len(out) >= cap:
            break
    return out


def open_session(
    *,
    user_id: str,
    tenant_id: str,
    email: str | None = None,
    ip: str | None = None,
    user_agent: str | None = None,
    method: str | None = None,
) -> dict[str, Any]:
    uid = str(user_id or "").strip()
    now = _now_iso()
    session = {
        "id": secrets.token_hex(16),
        "user_id": uid,
        "tenant_id": str(tenant_id or "").strip(),
        "email": (str(email).strip().lower() if email else None) or None,
        "created_at": now,
        "last_seen_at": now,
        "ip": (str(ip).strip() if ip else None) or None,
        "user_agent": (str(user_agent)[:500] if user_agent else None),
        "device": summarize_device(user_agent),
        "method": (str(method).strip() if method else None) or "password",
        "revoked_at": None,
    }
    with _lock:
        data = _load()
        _user_bucket(data, uid)
        data["sessions"].insert(0, session)
        data["sessions"] = data["sessions"][:_MAX_SESSIONS]
        tv = int((_user_bucket(data, uid).get("token_version") or 0))
        _save(data)
    session = dict(session)
    session["token_version"] = tv
    return session


def open_session_from_request(
    request: Any,
    *,
    user_id: str,
    tenant_id: str,
    email: str | None = None,
    method: str | None = None,
) -> dict[str, Any]:
    return open_session(
        user_id=user_id,
        tenant_id=tenant_id,
        email=email,
        ip=extract_client_ip(request),
        user_agent=extract_user_agent(request),
        method=method,
    )


def _session_public(row: dict[str, Any], *, current_sid: str | None = None) -> dict[str, Any]:
    sid = str(row.get("id") or "")
    return {
        "id": sid,
        "device": row.get("device") or "Άγνωστη συσκευή",
        "ip": row.get("ip"),
        "method": row.get("method") or "password",
        "created_at": row.get("created_at"),
        "last_seen_at": row.get("last_seen_at"),
        "current": bool(current_sid and sid == current_sid),
        "user_agent": row.get("user_agent"),
    }


def list_active_sessions(*, user_id: str, current_sid: str | None = None) -> list[dict[str, Any]]:
    uid = str(user_id or "").strip()
    with _lock:
        rows = list(_load().get("sessions") or [])
    out: list[dict[str, Any]] = []
    for row in rows:
        if str(row.get("user_id") or "") != uid:
            continue
        if row.get("revoked_at"):
            continue
        out.append(_session_public(row, current_sid=current_sid))
    out.sort(key=lambda r: str(r.get("last_seen_at") or ""), reverse=True)
    return out


def active_session_count(user_id: str) -> int:
    return len(list_active_sessions(user_id=user_id))


def get_session(session_id: str) -> dict[str, Any] | None:
    sid = str(session_id or "").strip()
    if not sid:
        return None
    with _lock:
        for row in _load().get("sessions") or []:
            if str(row.get("id") or "") == sid:
                return dict(row)
    return None


def revoke_session(*, user_id: str, session_id: str) -> bool:
    uid = str(user_id or "").strip()
    sid = str(session_id or "").strip()
    if not uid or not sid:
        return False
    now = _now_iso()
    changed = False
    with _lock:
        data = _load()
        for row in data.get("sessions") or []:
            if str(row.get("id") or "") == sid and str(row.get("user_id") or "") == uid:
                if not row.get("revoked_at"):
                    row["revoked_at"] = now
                    changed = True
                break
        if changed:
            _save(data)
    return changed


def revoke_all_sessions(*, user_id: str, except_session_id: str | None = None) -> int:
    uid = str(user_id or "").strip()
    keep = str(except_session_id or "").strip() or None
    if not uid:
        return 0
    now = _now_iso()
    count = 0
    with _lock:
        data = _load()
        for row in data.get("sessions") or []:
            if str(row.get("user_id") or "") != uid:
                continue
            if keep and str(row.get("id") or "") == keep:
                continue
            if not row.get("revoked_at"):
                row["revoked_at"] = now
                count += 1
        if count:
            _save(data)
    return count


def touch_session(session_id: str) -> None:
    sid = str(session_id or "").strip()
    if not sid:
        return
    now = _now()
    with _lock:
        data = _load()
        changed = False
        for row in data.get("sessions") or []:
            if str(row.get("id") or "") != sid:
                continue
            if row.get("revoked_at"):
                return
            last = str(row.get("last_seen_at") or "")
            try:
                prev = datetime.fromisoformat(last.replace("Z", "+00:00"))
                if prev.tzinfo is None:
                    prev = prev.replace(tzinfo=timezone.utc)
                if (now - prev).total_seconds() < _TOUCH_MIN_SECONDS:
                    return
            except (TypeError, ValueError):
                pass
            row["last_seen_at"] = now.isoformat()
            changed = True
            break
        if changed:
            _save(data)


def assert_access_token_active(payload: dict[str, Any] | None) -> None:
    """Reject revoked sessions and stale token versions. Legacy tokens stay valid."""
    if not payload:
        raise SessionRevoked("Η σύνδεση δεν είναι έγκυρη — συνδεθείτε ξανά στο γραφείο")
    user_id = str(payload.get("sub") or "").strip()
    if not user_id:
        raise SessionRevoked("Η σύνδεση δεν είναι έγκυρη — συνδεθείτε ξανά στο γραφείο")

    current_tv = get_token_version(user_id)
    raw_tv = payload.get("tv")
    sid = str(payload.get("sid") or "").strip() or None

    if raw_tv is None and not sid:
        # Pre-upgrade JWTs: valid until logout-all / password revoke bumps version.
        if current_tv > 0:
            raise SessionRevoked("Η σύνδεση ανακλήθηκε — συνδεθείτε ξανά στο γραφείο")
        return

    try:
        token_tv = int(raw_tv) if raw_tv is not None else 0
    except (TypeError, ValueError):
        token_tv = 0
    if token_tv != current_tv:
        raise SessionRevoked("Η σύνδεση ανακλήθηκε — συνδεθείτε ξανά στο γραφείο")

    if not sid:
        return

    session = get_session(sid)
    if not session or str(session.get("user_id") or "") != user_id or session.get("revoked_at"):
        raise SessionRevoked("Η σύνδεση ανακλήθηκε — συνδεθείτε ξανά στο γραφείο")
    touch_session(sid)


def session_claims_for_user(user_id: str, session_id: str) -> dict[str, Any]:
    return {"sid": session_id, "tv": get_token_version(user_id)}
