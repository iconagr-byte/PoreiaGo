"""Admin bookings API — Postgres source of truth for BackOffice."""

from __future__ import annotations

import os
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from core.dependencies import get_tenant_id
from pydantic import BaseModel
from sqlalchemy import String, cast, delete, or_, select, text

router = APIRouter(tags=["admin-bookings"])

DEFAULT_TENANT_SLUG = os.getenv("DEFAULT_TENANT_SLUG", "achillio")


class AdminBookingPatch(BaseModel):
    status: str | None = None
    checkedIn: bool | None = None
    checkInStatus: str | None = None
    notes: str | None = None
    trip_title: str | None = None
    external_trip_id: int | None = None
    phone: str | None = None
    paymentStatus: str | None = None
    paymentMethod: str | None = None
    amountPaid: float | None = None
    balanceDue: float | None = None
    boardingPassIssued: bool | None = None


async def _resolve_tenant_id(tenant_id: UUID | None) -> UUID:
    if tenant_id:
        return tenant_id
    env_tid = os.getenv("DEFAULT_TENANT_ID", "").strip()
    if env_tid:
        return UUID(env_tid)
    from app.core.database import AsyncSessionLocal
    from app.models.tenant import Tenant

    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(Tenant).where(Tenant.slug == DEFAULT_TENANT_SLUG).limit(1),
        )
        tenant = result.scalar_one_or_none()
        if tenant:
            return tenant.id
    raise HTTPException(
        status_code=503,
        detail="Postgres tenant not configured. Run: python -m scripts.seed_saas_dev",
    )


async def _find_booking(session, tenant_id: UUID, booking_key: str):
    from sqlalchemy import String, cast

    from app.models.booking import Booking
    from api.admin_booking_mapper import booking_id_aliases, normalize_reference
    from app.services.ensure_bookings_schema import (
        ensure_bookings_schema,
        is_bookings_schema_drift_error,
    )

    key = booking_key.strip()
    filters = []
    # Contabo often stores bookings.id as TEXT while the ORM maps UUID.
    # Always compare via text cast so both UUID and TEXT PKs work.
    try:
        as_uuid = str(UUID(key))
        filters.append(cast(Booking.id, String) == as_uuid)
        filters.append(cast(Booking.id, String) == as_uuid.upper())
        filters.append(cast(Booking.id, String) == as_uuid.lower())
        filters.append(cast(Booking.id, String) == key)
    except ValueError:
        filters.append(cast(Booking.id, String) == key)
    ref = normalize_reference(key)
    filters.append(Booking.reference_code == ref)
    filters.append(Booking.reference_code == key.upper())
    # Local wallet ids look like B-HYDK37BA / B-BKHYDK37BA — also try peeled forms.
    for alias in booking_id_aliases(key):
        filters.append(Booking.reference_code == normalize_reference(alias))
        filters.append(Booking.reference_code == alias.upper())
        filters.append(Booking.reference_code == alias)
        filters.append(cast(Booking.id, String) == alias)
    # De-dupe while preserving order
    seen: set[str] = set()
    unique_filters = []
    for f in filters:
        sig = str(f)
        if sig in seen:
            continue
        seen.add(sig)
        unique_filters.append(f)
    if not unique_filters:
        return None
    stmt = select(Booking).where(Booking.tenant_id == tenant_id, or_(*unique_filters)).limit(1)
    try:
        result = await session.execute(stmt)
        return result.scalar_one_or_none()
    except Exception as exc:
        if not is_bookings_schema_drift_error(exc) and not _is_booking_id_type_mismatch(exc):
            raise
        await session.rollback()
        healed = await ensure_bookings_schema(session, force=True)
        if not healed and not _is_booking_id_type_mismatch(exc):
            raise
        # DDL commit drops session GUCs (tenant RLS) — re-apply before retry.
        try:
            from app.core.auth_deps import apply_tenant_rls

            await apply_tenant_rls(session, tenant_id)
        except Exception:
            pass
        # Retry with text-only id match (no UUID bind) if type mismatch persists.
        if _is_booking_id_type_mismatch(exc):
            stmt = select(Booking).where(
                Booking.tenant_id == tenant_id,
                or_(
                    cast(Booking.id, String) == key,
                    Booking.reference_code == normalize_reference(key),
                    Booking.reference_code == key.upper(),
                ),
            ).limit(1)
        result = await session.execute(stmt)
        return result.scalar_one_or_none()


def _is_booking_id_type_mismatch(exc: BaseException) -> bool:
    """Contabo: bookings.id is TEXT but query binds UUID (text = uuid)."""
    msg = f"{exc.__class__.__name__}: {exc}".lower()
    return "text = uuid" in msg or (
        "operator does not exist" in msg and "uuid" in msg and "text" in msg
    )


async def _hard_delete_booking(session, booking, tenant_id: UUID) -> None:
    """
    Permanently delete a booking row.

    Contabo stores bookings.id as TEXT while the ORM maps UUID. Session
    ``delete(booking)`` emits ``WHERE id = $1::UUID`` → text = uuid.
    Always delete via text cast (FK CASCADE cleans fiscal_invoices).
    """
    from app.models.booking import Booking

    booking_id = str(booking.id)
    # Detach so commit cannot fall back to ORM UUID-bound DELETE.
    try:
        session.expunge(booking)
    except Exception:
        pass

    result = await session.execute(
        delete(Booking).where(
            cast(Booking.id, String) == booking_id,
            Booking.tenant_id == tenant_id,
        )
    )
    if result.rowcount and result.rowcount > 0:
        return

    # Fallback: cast both sides in SQL (TEXT PK + possible TEXT tenant_id).
    await session.execute(
        text(
            "DELETE FROM bookings "
            "WHERE id::text = :bid AND tenant_id::text = :tid"
        ),
        {"bid": booking_id, "tid": str(tenant_id)},
    )


async def _sync_sqlite_cache(admin_dict: dict[str, Any]) -> None:
    """Immediate desktop → My Wallet mirror (seats / status / passengers)."""
    try:
        from ticketing.wallet_booking_reconcile import mirror_admin_booking_to_wallet

        await mirror_admin_booking_to_wallet(admin_dict)
    except Exception:
        pass


@router.get("/api/admin/platform/bookings")
async def list_admin_bookings(
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
    limit: int = Query(default=500, ge=1, le=1000),
):
    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from app.models.booking import Booking
    from api.admin_booking_mapper import booking_to_admin_dict

    try:
        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            result = await db.execute(
                select(Booking)
                .where(Booking.tenant_id == tenant_id)
                .order_by(Booking.created_at.desc())
                .limit(limit),
            )
            rows = list(result.scalars().all())
            booking_ids = [b.id for b in rows]
            fiscal_by_booking: dict[UUID, list] = {}
            if booking_ids:
                from app.models.fiscal_invoice import FiscalInvoice

                inv_result = await db.execute(
                    select(FiscalInvoice)
                    .where(FiscalInvoice.booking_id.in_(booking_ids))
                    .order_by(FiscalInvoice.created_at),
                )
                for inv in inv_result.scalars().all():
                    fiscal_by_booking.setdefault(inv.booking_id, []).append(inv)

            items = [
                booking_to_admin_dict(b, fiscal_invoices=fiscal_by_booking.get(b.id, []))
                for b in rows
            ]
            from ticketing.demo_catalog import is_demo_booking_ref

            items = [
                item
                for item in items
                if not is_demo_booking_ref(item.get("pnr") or item.get("id"))
            ]
            for item in items:
                await _sync_sqlite_cache(item)
            return items
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Postgres unavailable: {exc}",
        ) from exc


@router.get("/api/admin/platform/bookings/{booking_key}")
async def get_admin_booking(
    booking_key: str,
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
):
    from api.admin_booking_mapper import booking_to_admin_dict

    try:
        from app.core.auth_deps import apply_tenant_rls
        from app.core.database import AsyncSessionLocal

        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            booking = await _find_booking(db, tenant_id, booking_key)
            if not booking:
                raise HTTPException(status_code=404, detail="Booking not found")
            from app.models.fiscal_invoice import FiscalInvoice

            inv_result = await db.execute(
                select(FiscalInvoice)
                .where(FiscalInvoice.booking_id == booking.id)
                .order_by(FiscalInvoice.created_at),
            )
            fiscal_invoices = list(inv_result.scalars().all())
            data = booking_to_admin_dict(booking, fiscal_invoices=fiscal_invoices)
        await _sync_sqlite_cache(data)
        return data
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.patch("/api/admin/platform/bookings/{booking_key}")
async def patch_admin_booking(
    booking_key: str,
    body: AdminBookingPatch,
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
):
    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from app.models.booking import Booking
    from api.admin_booking_mapper import apply_patch_to_booking, booking_to_admin_dict

    patch = body.model_dump(exclude_unset=True)
    if not patch:
        raise HTTPException(status_code=400, detail="Empty patch")

    try:
        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            booking = await _find_booking(db, tenant_id, booking_key)
            if not booking:
                raise HTTPException(status_code=404, detail="Booking not found")
            apply_patch_to_booking(booking, patch)
            await db.commit()
            await db.refresh(booking)
            data = booking_to_admin_dict(booking)
            await _sync_sqlite_cache(data)
            return data
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/api/admin/platform/bookings/{booking_key}/cancel")
async def cancel_admin_booking(
    booking_key: str,
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
):
    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from app.models.booking import Booking, BookingStatus
    from api.admin_booking_mapper import booking_to_admin_dict

    try:
        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            booking = await _find_booking(db, tenant_id, booking_key)
            if not booking:
                raise HTTPException(status_code=404, detail="Booking not found")
            booking.status = BookingStatus.CANCELLED
            meta = dict(booking.metadata_json or {})
            meta["check_in_status"] = "CANCELLED"
            meta["checked_in"] = False
            booking.metadata_json = meta

            import logging

            log = logging.getLogger(__name__)
            refund_outcome = None
            try:
                from app.services.booking_refund_service import BookingRefundService

                refund_outcome = await BookingRefundService(db).refund_cancelled_booking(booking)
            except Exception:
                log.exception(
                    "ALERT ticket cancel Stripe refund failed booking=%s",
                    booking.id,
                )
                meta = dict(booking.metadata_json or {})
                meta["stripe_refund_error"] = "refund_exception"
                meta["refund_pending"] = True
                booking.metadata_json = meta

            credit_invoice_ids: list = []
            credit_note_error: str | None = None
            try:
                from app.services.fiscal_credit_note_service import FiscalCreditNoteService

                credit_invoice_ids = await FiscalCreditNoteService(db).create_for_cancelled_booking(
                    tenant_id=tenant_id,
                    booking_id=booking.id,
                )
            except Exception as exc:
                credit_note_error = str(exc)[:500]
                log.exception(
                    "ALERT fiscal credit note creation failed booking=%s",
                    booking.id,
                )
                meta = dict(booking.metadata_json or {})
                meta["fiscal_credit_note_error"] = credit_note_error
                booking.metadata_json = meta

            await db.commit()
            await db.refresh(booking)
            data = booking_to_admin_dict(booking)
            if refund_outcome is not None:
                data["refundStatus"] = refund_outcome.status
                data["refundIds"] = refund_outcome.refund_ids
                if refund_outcome.errors:
                    data["refundErrors"] = refund_outcome.errors
            if credit_note_error:
                data["fiscalCreditNoteError"] = credit_note_error
            elif (booking.metadata_json or {}).get("fiscal_credit_note_error"):
                data["fiscalCreditNoteError"] = booking.metadata_json.get("fiscal_credit_note_error")

            if credit_invoice_ids:
                try:
                    from app.services.payment_dispatch import dispatch_fiscal_receipt

                    for invoice_id in credit_invoice_ids:
                        dispatch_fiscal_receipt(str(invoice_id))
                except Exception:
                    log.exception(
                        "ALERT credit note dispatch failed booking=%s invoices=%s",
                        booking.id,
                        credit_invoice_ids,
                    )

            try:
                from ticketing.cancel_service import cancel_ticket_booking

                local_id = booking_to_admin_dict(booking)["id"]
                await cancel_ticket_booking(local_id)
                await cancel_ticket_booking(str(booking.id))
            except Exception:
                pass

            await _sync_sqlite_cache(data)
            return data
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.delete("/api/admin/platform/bookings/{booking_key}")
async def delete_admin_booking(
    booking_key: str,
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
):
    """Permanently remove a booking (test rows / mistakes). Frees seats; fiscal rows cascade."""
    import logging

    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from api.admin_booking_mapper import local_id_from_reference

    log = logging.getLogger(__name__)
    try:
        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            booking = await _find_booking(db, tenant_id, booking_key)
            if not booking:
                raise HTTPException(status_code=404, detail="Booking not found")

            booking_id = str(booking.id)
            reference_code = str(booking.reference_code or "")
            local_id = local_id_from_reference(reference_code) if reference_code else booking_id
            meta = dict(booking.metadata_json or {})
            seats = list(meta.get("seats") or [])
            trip_id = meta.get("external_trip_id") or getattr(booking, "trip_id", None)

            try:
                await _hard_delete_booking(db, booking, tenant_id)
                await db.commit()
            except Exception as exc:
                if not _is_booking_id_type_mismatch(exc):
                    raise
                await db.rollback()
                await apply_tenant_rls(db, tenant_id)
                # Raw text delete only (no ORM UUID bind at all).
                await db.execute(
                    text(
                        "DELETE FROM bookings "
                        "WHERE id::text = :bid AND tenant_id::text = :tid"
                    ),
                    {"bid": booking_id, "tid": str(tenant_id)},
                )
                await db.commit()

        try:
            from ticketing.cancel_service import cancel_ticket_booking

            await cancel_ticket_booking(local_id)
            await cancel_ticket_booking(booking_id)
            if reference_code:
                await cancel_ticket_booking(reference_code)
        except Exception:
            log.debug("SQLite ticket cleanup after delete skipped", exc_info=True)

        # Drop My Wallet cache so desktop delete vanishes from customer tickets immediately.
        try:
            from ticketing.wallet_booking_reconcile import purge_wallet_booking_aliases

            await purge_wallet_booking_aliases(
                aliases=[local_id, booking_id, reference_code],
                tenant_id=str(tenant_id),
            )
        except Exception:
            log.debug("Wallet cache purge after delete skipped", exc_info=True)

        return {
            "ok": True,
            "deleted": True,
            "id": local_id,
            "saasBookingId": booking_id,
            "pnr": reference_code,
            "tripId": trip_id,
            "seats": seats,
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/api/admin/platform/fiscal-invoices/{invoice_id}/retry")
async def retry_fiscal_invoice(
    invoice_id: str,
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
):
    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from app.services.fiscal_retry_service import FiscalRetryService

    try:
        inv_uuid = UUID(invoice_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid invoice id") from exc

    try:
        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            data = await FiscalRetryService(db).booking_view_after_retry(
                tenant_id=tenant_id,
                invoice_id=inv_uuid,
            )
            await db.commit()
        await _sync_sqlite_cache(data)
        return data
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/api/admin/platform/fiscal-invoices/{invoice_id}/abandon")
async def abandon_fiscal_invoice(
    invoice_id: str,
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
    reason: str = Query(default="Abandoned by admin — seed/cancelled/stuck"),
):
    """Close a non-issued fiscal invoice so stuck seed rows stop degrading /health."""
    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from app.services.fiscal_retry_service import FiscalRetryService

    try:
        inv_uuid = UUID(invoice_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid invoice id") from exc

    try:
        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            invoice = await FiscalRetryService(db).abandon_invoice(
                tenant_id=tenant_id,
                invoice_id=inv_uuid,
                reason=reason,
            )
            await db.commit()
            return {
                "ok": True,
                "invoice_id": str(invoice.id),
                "status": invoice.status.value,
                "error_message": invoice.error_message,
            }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/api/admin/platform/fiscal-queue")
async def list_fiscal_queue(
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
    limit: int = Query(default=100, ge=1, le=200),
):
    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from app.services.fiscal_queue_service import FiscalQueueService

    try:
        async with AsyncSessionLocal() as db:
            from app.services.ensure_bookings_schema import ensure_bookings_schema

            await ensure_bookings_schema(db)
            await apply_tenant_rls(db, tenant_id)
            return await FiscalQueueService(db).list_open_items(tenant_id, limit=limit)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/api/admin/platform/fiscal-stats")
async def get_fiscal_stats(
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
    days: int = Query(default=30, ge=1, le=365),
):
    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from app.services.fiscal_stats_service import FiscalStatsService

    try:
        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            return await FiscalStatsService(db).get_summary(tenant_id, days=days)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/api/admin/platform/fiscal-invoices/export")
async def export_fiscal_invoices_csv(
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
    days: int = Query(default=90, ge=1, le=365),
    status: str | None = Query(default=None),
    limit: int = Query(default=2000, ge=1, le=5000),
):
    from fastapi.responses import Response

    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from app.services.fiscal_export_service import FiscalExportService, serialize_fiscal_invoices_csv

    try:
        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            rows = await FiscalExportService(db).list_rows(
                tenant_id,
                days=days,
                status=status,
                limit=limit,
            )
        suffix = status or "all"
        content = serialize_fiscal_invoices_csv(rows)
        return Response(
            content=content,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="fiscal-invoices-{suffix}.csv"'},
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/api/admin/platform/fiscal-reconciliation")
async def get_fiscal_reconciliation(
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
    days: int = Query(default=90, ge=1, le=365),
    only_gaps: bool = Query(default=True),
    limit: int = Query(default=200, ge=1, le=2000),
):
    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from app.services.fiscal_reconciliation_service import FiscalReconciliationService

    try:
        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            return await FiscalReconciliationService(db).run(
                tenant_id,
                days=days,
                only_gaps=only_gaps,
                limit=limit,
            )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/api/admin/platform/fiscal-reconciliation/export")
async def export_fiscal_reconciliation_csv(
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
    days: int = Query(default=90, ge=1, le=365),
    only_gaps: bool = Query(default=False),
    limit: int = Query(default=2000, ge=1, le=5000),
):
    from fastapi.responses import Response

    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from app.services.fiscal_reconciliation_service import (
        FiscalReconciliationService,
        serialize_reconciliation_csv,
    )

    try:
        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            data = await FiscalReconciliationService(db).run(
                tenant_id,
                days=days,
                only_gaps=only_gaps,
                limit=limit,
            )
        content = serialize_reconciliation_csv(data.get("items") or [])
        suffix = "gaps" if only_gaps else "all"
        return Response(
            content=content,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="fiscal-reconciliation-{suffix}.csv"'},
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/api/admin/platform/bookings/{booking_key}/issue-fiscal")
async def issue_fiscal_for_booking(
    booking_key: str,
    request: Request,
    tenant_id: Annotated[UUID, Depends(get_tenant_id)],
):
    from app.core.auth_deps import apply_tenant_rls
    from app.core.database import AsyncSessionLocal
    from app.services.fiscal_manual_issue_service import FiscalManualIssueService

    actor_id = getattr(request.state, "user_id", None)

    try:
        async with AsyncSessionLocal() as db:
            await apply_tenant_rls(db, tenant_id)
            booking = await _find_booking(db, tenant_id, booking_key)
            if not booking:
                raise HTTPException(status_code=404, detail="Booking not found")
            data = await FiscalManualIssueService(db).issue_missing_receipt(
                tenant_id=tenant_id,
                booking_id=booking.id,
                actor_id=str(actor_id) if actor_id else None,
            )
            await db.commit()
        await _sync_sqlite_cache(data)
        return data
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
