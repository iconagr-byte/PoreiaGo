"""Postgres-safe fiscal SQL fragments (asyncpg type matching)."""

from __future__ import annotations

from sqlalchemy import String, cast, or_
from sqlalchemy.sql.elements import ColumnElement

from app.models.booking import Booking
from app.models.fiscal_invoice import FiscalInvoice


def fiscal_invoice_booking_join() -> ColumnElement[bool]:
    """Join invoices to bookings even when one PK is TEXT and the other UUID.

    Contabo / drifted offices often store ``bookings.id`` as TEXT while
    ``fiscal_invoices.booking_id`` is UUID. asyncpg then raises
    ``UndefinedFunctionError: operator does not exist: text = uuid``.
    Comparing as text works for both UUID and TEXT columns.
    """
    return cast(Booking.id, String) == cast(FiscalInvoice.booking_id, String)


def fiscal_tenant_match(tenant_id) -> ColumnElement[bool]:
    """Match invoice tenant_id whether the column is UUID or TEXT."""
    return cast(FiscalInvoice.tenant_id, String) == str(tenant_id)


def fiscal_not_abandoned() -> ColumnElement[bool]:
    """Treat missing metadata as not abandoned; compare the flag as text.

    Avoids ``jsonb @> json`` bind typing issues with asyncpg.
    """
    abandoned = FiscalInvoice.metadata_json["abandoned"].astext
    return or_(
        FiscalInvoice.metadata_json.is_(None),
        abandoned.is_(None),
        abandoned.notin_(("true", "t", "1", "True")),
    )
