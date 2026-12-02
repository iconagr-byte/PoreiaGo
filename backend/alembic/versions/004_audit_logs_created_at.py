"""Audit logs created_at for GDPR unified trail ordering.

Revision ID: 004_audit_logs_created_at
Revises: 003_subscriptions_billing
Create Date: 2026-06-09
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "004_audit_logs_created_at"
down_revision: Union[str, None] = "003_subscriptions_billing"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Prod may already have created_at from an earlier manual/bootstrap path —
    # making this idempotent unblocks alembic past 004 → 008 (trip_coordinates).
    conn = op.get_bind()
    exists = conn.execute(
        sa.text(
            """
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'audit_logs'
              AND column_name = 'created_at'
            """
        )
    ).scalar()
    if not exists:
        op.add_column(
            "audit_logs",
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
        )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_audit_logs_created_at ON audit_logs (created_at)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_audit_logs_created_at")
    conn = op.get_bind()
    exists = conn.execute(
        sa.text(
            """
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'audit_logs'
              AND column_name = 'created_at'
            """
        )
    ).scalar()
    if exists:
        op.drop_column("audit_logs", "created_at")
