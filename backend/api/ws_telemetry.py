"""
WebSocket endpoints — passenger ETA, admin alerts, driver GPS ingress, fleet egress.

Admin egress/alerts require a SaaS admin JWT. Prefer Authorization / cookie /
Sec-WebSocket-Protocol / first-message `{type:auth, token}` — query `?token=`
is accepted only for legacy clients. Tenant is taken from the JWT only.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
from uuid import UUID

import jwt
from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from travel_platform.operations.master_qr_local import _secret as local_secret
from travel_platform.telemetry.eta_resolve import DEMO_TENANT, resolve_eta_snapshot
from travel_platform.telemetry.eta_serializers import snapshot_to_payload
from travel_platform.telemetry.fleet_ingress import ingest_driver_location
from travel_platform.telemetry.fleet_ws_hub import ensure_redis_bridge, get_fleet_egress_hub
from travel_platform.telemetry.ws_hub import get_alerts_ws_hub, get_eta_ws_hub

logger = logging.getLogger(__name__)

router = APIRouter(tags=["telemetry-ws"])

JWT_ALGORITHM = "HS256"
_ADMIN_WS_ROLES = frozenset({"tenant_admin", "dispatcher", "superadmin", "auditor"})


def _jwt_secrets() -> list[str]:
    """Match driver_portal._jwt_secret() — env secrets first, then local fallback."""
    ordered = [
        os.getenv("MASTER_QR_SECRET"),
        os.getenv("TICKET_JWT_SECRET"),
        os.getenv("AUTH_JWT_SECRET"),
        local_secret(),
    ]
    seen: set[str] = set()
    out: list[str] = []
    for secret in ordered:
        if not secret or secret in seen:
            continue
        seen.add(secret)
        out.append(secret)
    return out


def _admin_jwt_secrets() -> list[str]:
    ordered = [
        os.getenv("AUTH_JWT_SECRET"),
        os.getenv("TICKET_JWT_SECRET"),
        local_secret(),
    ]
    try:
        from app.core.config import get_settings
        from app.core.security import get_jwt_verification_key

        settings = get_settings()
        key = get_jwt_verification_key(settings)
        if key:
            ordered.insert(0, key if isinstance(key, str) else key.decode("utf-8", errors="ignore"))
    except Exception:
        pass
    seen: set[str] = set()
    out: list[str] = []
    for secret in ordered:
        if not secret or secret in seen:
            continue
        seen.add(secret)
        out.append(str(secret))
    return out


def _decode_driver_token(token: str) -> dict:
    raw = token.strip()
    last_error: Exception | None = None
    for secret in _jwt_secrets():
        try:
            payload = jwt.decode(raw, secret, algorithms=[JWT_ALGORITHM])
            break
        except jwt.PyJWTError as exc:
            last_error = exc
            payload = None
    else:
        raise last_error or jwt.InvalidTokenError("Invalid driver token")
    if "driver" not in (payload.get("roles") or []):
        raise jwt.InvalidTokenError("Not a driver session")
    return payload


def _decode_admin_ws_token(token: str | None) -> dict:
    """Validate admin Bearer/query token for live-map / alerts WebSockets."""
    from middleware.tenant import _admin_auth_disabled_allowed

    if (
        _admin_auth_disabled_allowed()
        and os.getenv("ADMIN_AUTH_DISABLED", "").lower() in ("1", "true", "yes")
    ):
        return {
            "tenant_id": os.getenv("DEFAULT_TENANT_ID") or str(DEMO_TENANT),
            "roles": ["tenant_admin", "superadmin"],
            "sub": "dev-admin",
        }
    raw = (token or "").strip()
    if not raw:
        raise jwt.InvalidTokenError("Missing admin token")
    last_error: Exception | None = None
    payload = None
    algo = os.getenv("AUTH_JWT_ALGORITHM", "HS256")
    for secret in _admin_jwt_secrets():
        try:
            payload = jwt.decode(raw, secret, algorithms=[algo])
            break
        except jwt.PyJWTError as exc:
            last_error = exc
            payload = None
    else:
        raise last_error or jwt.InvalidTokenError("Invalid admin token")
    roles = set(payload.get("roles") or [])
    if not roles & _ADMIN_WS_ROLES:
        raise jwt.InvalidTokenError("Admin access required")
    if not payload.get("tenant_id"):
        raise jwt.InvalidTokenError("tenant_id required")
    return payload


async def _reject_ws(websocket: WebSocket, code: int, detail: str) -> None:
    await websocket.accept()
    await websocket.send_text(json.dumps({"type": "error", "detail": detail}))
    await websocket.close(code=code)


def _admin_auth_disabled() -> bool:
    from middleware.tenant import _admin_auth_disabled_allowed

    return _admin_auth_disabled_allowed() and os.getenv("ADMIN_AUTH_DISABLED", "").lower() in (
        "1",
        "true",
        "yes",
    )


def _token_from_ws_handshake(websocket: WebSocket, query_token: str | None) -> str | None:
    """Collect an admin JWT from header, cookie, subprotocol, or legacy query."""
    auth = (websocket.headers.get("authorization") or "").strip()
    if auth.lower().startswith("bearer "):
        raw = auth[7:].strip()
        if raw:
            return raw
    cookie_token = (
        websocket.cookies.get("saas_access_token")
        or websocket.cookies.get("access_token")
        or websocket.cookies.get("admin_token")
    )
    if cookie_token:
        return str(cookie_token).strip() or None
    proto = (websocket.headers.get("sec-websocket-protocol") or "").strip()
    if proto:
        parts = [p.strip() for p in proto.split(",") if p.strip()]
        for part in parts:
            if part.lower() in {"poreiago-admin", "bearer"}:
                continue
            if part.count(".") >= 2:
                return part
    raw_query = (query_token or "").strip()
    return raw_query or None


async def _authenticate_admin_ws(
    websocket: WebSocket,
    query_token: str | None,
) -> dict | None:
    """
    Accept the socket, then resolve the admin JWT without requiring ?token=.

    Order: handshake (header/cookie/subprotocol/legacy query) → first auth frame.
    Returns None after closing the socket on failure.
    """
    handshake = _token_from_ws_handshake(websocket, query_token)
    if handshake or _admin_auth_disabled():
        try:
            payload = _decode_admin_ws_token(handshake)
        except jwt.PyJWTError:
            await _reject_ws(websocket, 4401, "unauthorized")
            return None
        await websocket.accept()
        return payload

    await websocket.accept()
    try:
        raw = await asyncio.wait_for(websocket.receive_text(), timeout=8)
        body = json.loads(raw) if raw else {}
    except Exception:
        await websocket.send_text(json.dumps({"type": "error", "detail": "unauthorized"}))
        await websocket.close(code=4401)
        return None
    token = ""
    if isinstance(body, dict) and str(body.get("type") or "").lower() == "auth":
        token = str(body.get("token") or "").strip()
    try:
        payload = _decode_admin_ws_token(token or None)
    except jwt.PyJWTError:
        await websocket.send_text(json.dumps({"type": "error", "detail": "unauthorized"}))
        await websocket.close(code=4401)
        return None
    await websocket.send_text(json.dumps({"type": "authenticated"}))
    return payload


@router.websocket("/ws/passenger/eta/{trip_id}")
async def passenger_eta_ws(
    websocket: WebSocket,
    trip_id: int,
    tenant_id: UUID | None = Query(default=None),
    token: str | None = Query(default=None),
):
    """
    Passenger ETA feed. Prefer signed track token when provided.
    Client-supplied tenant_id alone is ignored in production unless
    PASSENGER_ETA_ALLOW_TENANT_QUERY=1 (dev only).
    """
    tid = DEMO_TENANT
    allow_query = os.getenv("PASSENGER_ETA_ALLOW_TENANT_QUERY", "").lower() in ("1", "true", "yes")
    env = os.getenv("ENVIRONMENT", "development").lower()
    if token:
        try:
            # Track tokens may embed tenant_id — reuse admin/driver secret decode loosely.
            payload = None
            for secret in _jwt_secrets():
                try:
                    payload = jwt.decode(token.strip(), secret, algorithms=[JWT_ALGORITHM])
                    break
                except jwt.PyJWTError:
                    continue
            if payload and payload.get("tenant_id"):
                tid = UUID(str(payload["tenant_id"]))
            elif tenant_id and (allow_query or env in ("development", "dev", "local")):
                tid = tenant_id
        except Exception:
            await _reject_ws(websocket, 4401, "invalid_token")
            return
    elif tenant_id and (allow_query or env in ("development", "dev", "local")):
        tid = tenant_id
    elif env not in ("development", "dev", "local"):
        await _reject_ws(websocket, 4401, "track_token_required")
        return

    hub = get_eta_ws_hub()
    await hub.connect(trip_id, websocket)

    snap = await resolve_eta_snapshot(trip_id, tid)
    if snap:
        await websocket.send_text(json.dumps(snapshot_to_payload(snap)))

    try:
        while True:
            msg = await websocket.receive_text()
            if msg.strip().lower() == "ping":
                await websocket.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        hub.disconnect(trip_id, websocket)


@router.websocket("/ws/admin/telemetry/alerts")
async def admin_telemetry_alerts_ws(
    websocket: WebSocket,
    token: str | None = Query(default=None),
    tenant_id: UUID | None = Query(default=None),
):
    payload = await _authenticate_admin_ws(websocket, token)
    if payload is None:
        return

    jwt_tid = str(payload["tenant_id"])
    # Ignore client-supplied tenant_id unless it matches the JWT (legacy query).
    if tenant_id is not None and str(tenant_id) != jwt_tid:
        await websocket.send_text(json.dumps({"type": "error", "detail": "tenant_mismatch"}))
        await websocket.close(code=4403)
        return

    tid = jwt_tid
    hub = get_alerts_ws_hub()
    await hub.connect(tid, websocket, already_accepted=True)

    from travel_platform.telemetry.alerts import TelemetryAlertBus

    recent = TelemetryAlertBus.list_recent(tid, limit=30)
    await websocket.send_text(json.dumps({"type": "alerts_snapshot", "alerts": recent}))

    try:
        while True:
            msg = await websocket.receive_text()
            if msg.strip().lower() == "ping":
                await websocket.send_text('{"type":"pong"}')
            # Ignore late auth frames after the handshake succeeded.
    except WebSocketDisconnect:
        hub.disconnect(tid, websocket)


@router.websocket("/ws/telemetry/ingress")
async def driver_telemetry_ingress_ws(
    websocket: WebSocket,
    token: str | None = Query(default=None),
):
    """
    Driver PWA — authenticated via Master QR JWT (?token=) or first JSON auth message.
    Payload: {lat, lng, speed, heading, driver_id, tenant_id, timestamp, bus_plate?, driver_name?}
    """
    from travel_platform.telemetry.driver_shift_notifications import notify_driver_shift
    from travel_platform.telemetry.driver_shift_tracker import on_driver_connected, on_driver_disconnected

    session: dict | None = None
    connection_id = id(websocket)
    online_notified = False

    async def _maybe_notify_online(sess: dict) -> None:
        nonlocal online_notified
        if online_notified or not sess:
            return
        if on_driver_connected(sess, connection_id):
            online_notified = True
            asyncio.create_task(notify_driver_shift("online", sess))

    # Accept first so proxies/browsers complete the Upgrade; then auth.
    await websocket.accept()

    if token:
        try:
            session = _decode_driver_token(token)
        except jwt.PyJWTError:
            await websocket.send_text(json.dumps({"type": "error", "detail": "invalid_token"}))
            await websocket.close(code=4401)
            return

    if session:
        await websocket.send_text(json.dumps({"type": "ready", "trip_id": session.get("trip_id")}))
        await _maybe_notify_online(session)

    try:
        while True:
            raw = await websocket.receive_text()
            if raw.strip().lower() == "ping":
                await websocket.send_text('{"type":"pong"}')
                continue
            try:
                body = json.loads(raw)
            except json.JSONDecodeError:
                await websocket.send_text(json.dumps({"type": "error", "detail": "invalid_json"}))
                continue

            if body.get("type") == "auth" and body.get("token"):
                try:
                    session = _decode_driver_token(str(body["token"]))
                    await websocket.send_text(json.dumps({"type": "authenticated"}))
                    await _maybe_notify_online(session)
                except jwt.PyJWTError:
                    await websocket.send_text(json.dumps({"type": "error", "detail": "invalid_token"}))
                continue

            if not session:
                await websocket.send_text(json.dumps({"type": "error", "detail": "auth_required"}))
                continue

            try:
                result = await ingest_driver_location(body, session=session)
                if result.get("rate_limited"):
                    await websocket.send_text(
                        json.dumps(
                            {
                                "type": "rate_limited",
                                "retry_after_sec": result.get("retry_after_sec"),
                                "tenant_id": result.get("tenant_id"),
                            },
                        ),
                    )
                else:
                    await websocket.send_text(json.dumps({"type": "ack", **result}))
            except Exception as exc:
                logger.warning("Driver telemetry ingest failed: %s", exc)
                await websocket.send_text(json.dumps({"type": "error", "detail": str(exc)[:200]}))
    except WebSocketDisconnect:
        if session:
            from travel_platform.telemetry.driver_gps_heartbeat import clear_driver_gps

            clear_driver_gps(session)
            if on_driver_disconnected(session, connection_id):
                asyncio.create_task(notify_driver_shift("offline", session))
        return


@router.websocket("/ws/telemetry/egress/{tenant_id}")
async def admin_fleet_egress_ws(
    websocket: WebSocket,
    tenant_id: UUID,
    token: str | None = Query(default=None),
):
    """Admin live map — streams fleet_location events. Tenant from JWT only."""
    payload = await _authenticate_admin_ws(websocket, token)
    if payload is None:
        return

    jwt_tid = str(payload["tenant_id"])
    roles = set(payload.get("roles") or [])
    # Office admins always bind to JWT tenant (path cannot spoof another office).
    # Superadmin may open any tenant's egress stream.
    if "superadmin" in roles:
        tid = str(tenant_id)
        tenant_uuid = tenant_id
    else:
        if str(tenant_id) != jwt_tid:
            await websocket.send_text(json.dumps({"type": "error", "detail": "tenant_mismatch"}))
            await websocket.close(code=4403)
            return
        tid = jwt_tid
        tenant_uuid = UUID(jwt_tid)

    hub = get_fleet_egress_hub()
    await ensure_redis_bridge(tid)
    await hub.connect(tid, websocket, already_accepted=True)

    from travel_platform.telemetry.processor import get_live_fleet

    try:
        from travel_platform.telemetry.teltonika.hydrate_live import (
            hydrate_tenant_live_from_devices,
        )

        await hydrate_tenant_live_from_devices(tid)
    except Exception:
        pass

    live = get_live_fleet()
    active_rows = await live.list_active_for_admin_async(tenant_uuid)
    try:
        from travel_platform.telemetry.teltonika.device_store import list_devices
        from travel_platform.telemetry.teltonika.hydrate_live import (
            clear_hydrate_throttle,
            ensure_teltonika_pins_on_live_map,
            hydrate_tenant_live_from_devices,
        )
        from travel_platform.telemetry.teltonika.shift_suppress import (
            clear_shift_suppress,
        )

        if not active_rows:
            for device in list_devices(tid):
                clear_shift_suppress(tid, device.get("vehicle_code") or device.get("imei"))
            clear_hydrate_throttle(tid)
            n = await hydrate_tenant_live_from_devices(tid, force=True)
        else:
            n = await ensure_teltonika_pins_on_live_map(
                tid,
                present_vehicle_codes=[
                    str(getattr(v, "vehicle_code", None) or "")
                    for v in active_rows
                    if getattr(v, "vehicle_code", None)
                ],
            )
        if n:
            active_rows = await live.list_active_for_admin_async(tenant_uuid)
    except Exception:
        pass
    snapshot = []
    from travel_platform.telemetry.trip_title_resolve import resolve_trip_title

    from travel_platform.telemetry.office_fleet_filter import office_allows_live_driver

    for vehicle in active_rows:
        meta = await live.vehicle_meta_async(tenant_uuid, vehicle.vehicle_id)
        if not meta:
            meta = live._vehicles.get(vehicle.vehicle_id, {})
        if not office_allows_live_driver(tid, meta.get("driver_id"), meta):
            continue
        from travel_platform.telemetry.active_excursion_resolve import (
            enrich_meta_with_active_excursion,
        )

        trip_id, trip_title_hint, meta = enrich_meta_with_active_excursion(
            tid,
            meta,
            vehicle_code=vehicle.vehicle_code,
            trip_id=vehicle.trip_id,
        )
        try:
            live._vehicles[str(vehicle.vehicle_id)] = {
                **live._vehicles.get(str(vehicle.vehicle_id), {}),
                **meta,
            }
        except Exception:
            pass
        trip_title = await resolve_trip_title(
            trip_id, preferred=trip_title_hint or meta.get("trip_title")
        )
        tracker_signal_at = meta.get("tracker_signal_at")
        hydrated_from_store = bool(meta.get("hydrated_from_store"))
        try:
            from travel_platform.telemetry.tracker_priority import (
                is_tracker_binding_alive,
                resolve_live_gps_sources,
                resolve_tracker_alive_seconds,
            )

            alive_sec = resolve_tracker_alive_seconds(tid)
            gps_sources = resolve_live_gps_sources(
                meta,
                max_age_sec=alive_sec,
                tenant_id=tid,
            )
            try:
                from travel_platform.telemetry.teltonika.device_store import (
                    get_enabled_device_by_vehicle_code,
                )

                device = get_enabled_device_by_vehicle_code(
                    tid,
                    meta.get("vehicle_code")
                    or meta.get("bus_plate")
                    or vehicle.vehicle_code,
                )
                if is_tracker_binding_alive(device, max_age_sec=alive_sec):
                    if "teltonika" not in (gps_sources or []):
                        gps_sources = ["teltonika", *(gps_sources or [])]
                    tracker_signal_at = device.get("last_seen_at") or tracker_signal_at
                    hydrated_from_store = False
                    if not meta.get("imei") and device.get("imei"):
                        meta["imei"] = device.get("imei")
                from travel_platform.telemetry.tracker_priority import age_seconds

                app_age = age_seconds(meta.get("app_seen_at"))
                if (
                    is_tracker_binding_alive(device, max_age_sec=alive_sec)
                    and app_age is not None
                    and app_age <= alive_sec
                ):
                    gps_sources = ["teltonika", "app"]
            except Exception:
                pass
        except Exception:
            gps_sources = []
        app_driver_id = str(meta.get("app_driver_id") or "").strip() or None
        chat_driver_id = str(meta.get("driver_id") or app_driver_id or "").strip() or None
        snapshot.append(
            {
                "type": "fleet_snapshot",
                "vehicle_id": vehicle.vehicle_id,
                "vehicle_code": vehicle.vehicle_code,
                "bus_plate": meta.get("bus_plate", vehicle.vehicle_code),
                "driver_name": meta.get("driver_name", "—"),
                "driver_id": chat_driver_id,
                "app_driver_id": app_driver_id,
                "trip_id": trip_id,
                "trip_title": trip_title or None,
                "tracking_started_at": meta.get("tracking_started_at"),
                "lat": vehicle.lat,
                "lng": vehicle.lng,
                "speed": vehicle.speed_kmh,
                "heading": meta.get("heading_deg"),
                "altitude_m": meta.get("altitude_m"),
                "satellites": meta.get("satellites"),
                "engine_on": bool(vehicle.engine_on),
                "idle_seconds_trip": int(vehicle.idle_seconds_trip or 0),
                "timestamp": vehicle.updated_at.isoformat(),
                "source": meta.get("source"),
                "imei": meta.get("imei"),
                "gps_sources": gps_sources,
                "app_seen_at": meta.get("app_seen_at"),
                "tracker_signal_at": tracker_signal_at,
                "hydrated_from_store": hydrated_from_store,
            },
        )
    await websocket.send_text(json.dumps({"type": "fleet_snapshot", "vehicles": snapshot}))

    try:
        while True:
            msg = await websocket.receive_text()
            if msg.strip().lower() == "ping":
                await websocket.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        hub.disconnect(tid, websocket)
