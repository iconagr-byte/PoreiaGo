"""Dedicated database DSN for Enterprise tenants.

Revision ID: 007_tenant_database_dsn
Revises: 006_refresh_tokens
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "007_tenant_database_dsn"
down_revision: Union[str, None] = "006_refresh_tokens"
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


def upgrade() -> None:
    if not _column_exists("tenants", "database_dsn"):
        op.add_column(
            "tenants",
            sa.Column("database_dsn", sa.Text(), nullable=True),
        )


def downgrade() -> None:
    if _column_exists("tenants", "database_dsn"):
        op.drop_column("tenants", "database_dsn")
