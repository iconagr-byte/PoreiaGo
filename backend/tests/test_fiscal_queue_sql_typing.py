"""Fiscal queue SQL must compare UUID/TEXT ids as text for asyncpg."""

from __future__ import annotations

import unittest
from uuid import UUID

from sqlalchemy import String, cast, select
from sqlalchemy.dialects import postgresql

from app.models.booking import Booking
from app.models.fiscal_invoice import FiscalInvoice, FiscalInvoiceStatus
from app.services.fiscal_sql import (
    fiscal_invoice_booking_join,
    fiscal_not_abandoned,
    fiscal_tenant_match,
)


class FiscalQueueSqlTypingTests(unittest.TestCase):
    def test_join_casts_both_ids_to_text(self):
        sql = str(
            fiscal_invoice_booking_join().compile(
                dialect=postgresql.dialect(),
                compile_kwargs={"literal_binds": False},
            )
        ).lower()
        compact = sql.replace(" ", "")
        self.assertIn("cast(bookings.idasvarchar)", compact)
        self.assertIn("cast(fiscal_invoices.booking_idasvarchar)", compact)

    def test_queue_select_avoids_raw_uuid_join(self):
        tenant_id = UUID("00000000-0000-0000-0000-000000000001")
        stmt = (
            select(FiscalInvoice, Booking)
            .join(Booking, fiscal_invoice_booking_join())
            .where(
                fiscal_tenant_match(tenant_id),
                cast(FiscalInvoice.status, String).in_(
                    (
                        FiscalInvoiceStatus.PENDING.value,
                        FiscalInvoiceStatus.QUEUED.value,
                        FiscalInvoiceStatus.FAILED.value,
                    )
                ),
                fiscal_not_abandoned(),
            )
        )
        compiled = str(stmt.compile(dialect=postgresql.dialect())).lower()
        self.assertNotIn("bookings.id = fiscal_invoices.booking_id", compiled)
        self.assertIn("cast(", compiled)
        self.assertNotIn("@>", compiled)

    def test_not_abandoned_uses_text_flag(self):
        sql = str(
            fiscal_not_abandoned().compile(
                dialect=postgresql.dialect(),
                compile_kwargs={"literal_binds": False},
            )
        ).lower()
        self.assertIn("->>", sql)
        self.assertNotIn("@>", sql)


if __name__ == "__main__":
    unittest.main()
