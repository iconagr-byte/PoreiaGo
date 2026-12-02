"""Project OLYMPUS enterprise extensions — tenant isolation, audit hardening, provisioning jobs.

Revision ID: 005_olympus_enterprise
Revises: 004_audit_logs_created_at
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "005_olympus_enterprise"
down_revision: Union[str, None] = "004_audit_logs_created_at"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _column_exists(table_name: str, column_name: str) -> bool:
    conn = op.get_bind()
    return bool(
        conn.execute(
            sa.text(
                """
                SELECT 1
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND table_name = :table_name
                  AND column_name = :column_name
                """
            ),
            {"table_name": table_name, "column_name": column_name},
        ).scalar()
    )


def _table_exists(table_name: str) -> bool:
    conn = op.get_bind()
    return bool(
        conn.execute(
            sa.text(
                """
                SELECT 1
                FROM information_schema.tables
                WHERE table_schema = 'public'
                  AND table_name = :table_name
                """
            ),
            {"table_name": table_name},
        ).scalar()
    )


def upgrade() -> None:
    conn = op.get_bind()
    has_pg_enum = conn.execute(
        sa.text("SELECT 1 FROM pg_type WHERE typname = 'audit_action'"),
    ).scalar()
    if has_pg_enum:
        op.execute("ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'impersonation_start'")
    # native_enum=False in 001 uses VARCHAR — impersonation_start needs no ALTER TYPE

    if not _column_exists("tenants", "isolation_strategy"):
        op.add_column(
            "tenants",
            sa.Column(
                "isolation_strategy",
                sa.String(32),
                nullable=False,
                server_default="shared_rls",
            ),
        )
    if not _column_exists("tenants", "theme_config"):
        op.add_column(
            "tenants",
            sa.Column("theme_config", postgresql.JSONB, nullable=True),
        )
    if not _column_exists("tenants", "admin_ip_whitelist"):
        op.add_column(
            "tenants",
            sa.Column("admin_ip_whitelist", postgresql.JSONB, nullable=True),
        )
    if not _column_exists("tenants", "suspended_at"):
        op.add_column(
            "tenants",
            sa.Column("suspended_at", sa.DateTime(timezone=True), nullable=True),
        )
    if not _column_exists("tenants", "suspended_reason"):
        op.add_column(
            "tenants",
            sa.Column("suspended_reason", sa.Text, nullable=True),
        )

    if not _table_exists("tenant_provisioning_jobs"):
        op.create_table(
            "tenant_provisioning_jobs",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "tenant_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("tenants.id", ondelete="CASCADE"),
                nullable=True,
            ),
            sa.Column("stripe_checkout_session_id", sa.String(128), nullable=True, index=True),
            sa.Column("status", sa.String(32), nullable=False, server_default="pending"),
            sa.Column("isolation_strategy", sa.String(32), nullable=False),
            sa.Column("error_message", sa.Text, nullable=True),
            sa.Column("payload", postgresql.JSONB, nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        )

    op.execute("""
        CREATE OR REPLACE FUNCTION audit_logs_deny_mutation()
        RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'audit_logs is append-only';
        END;
        $$ LANGUAGE plpgsql;
    """)
    op.execute("DROP TRIGGER IF EXISTS audit_logs_no_update ON audit_logs")
    op.execute("""
        CREATE TRIGGER audit_logs_no_update
        BEFORE UPDATE OR DELETE ON audit_logs
        FOR EACH ROW EXECUTE FUNCTION audit_logs_deny_mutation();
    """)


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS audit_logs_no_update ON audit_logs")
    op.execute("DROP FUNCTION IF EXISTS audit_logs_deny_mutation()")
    if _table_exists("tenant_provisioning_jobs"):
        op.drop_table("tenant_provisioning_jobs")
    for col in (
        "suspended_reason",
        "suspended_at",
        "admin_ip_whitelist",
        "theme_config",
        "isolation_strategy",
    ):
        if _column_exists("tenants", col):
            op.drop_column("tenants", col)
