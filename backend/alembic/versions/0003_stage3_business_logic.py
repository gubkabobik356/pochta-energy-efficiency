"""Stage 3 business logic: office year_built, ticket approval/completion tracking, new TicketStatus values.

Revision ID: 0003_stage3_business_logic
Revises: 0002_stage2_extensions
Create Date: 2026-11-28 21:30:00
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0003_stage3_business_logic"
down_revision: Union[str, None] = "0002_stage2_extensions"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(inspector: sa.Inspector, table_name: str, column_name: str) -> bool:
    return any(col["name"] == column_name for col in inspector.get_columns(table_name))


def upgrade() -> None:
    # 1. Extend PostgreSQL ticket_status_enum safely outside transaction
    with op.get_context().autocommit_block():
        op.execute(
            "ALTER TYPE ticket_status_enum ADD VALUE IF NOT EXISTS 'pending_approval'"
        )
        op.execute("ALTER TYPE ticket_status_enum ADD VALUE IF NOT EXISTS 'open'")
        op.execute("ALTER TYPE ticket_status_enum ADD VALUE IF NOT EXISTS 'rejected'")

    bind = op.get_bind()
    inspector = sa.inspect(bind)

    # 2. Add static year_built column to offices
    if not _has_column(inspector, "offices", "year_built"):
        op.add_column("offices", sa.Column("year_built", sa.Integer(), nullable=True))

    # 3. Add completion confirmation & Human-in-the-Loop approval columns to maintenance_tickets
    if not _has_column(inspector, "maintenance_tickets", "completed_by_name"):
        op.add_column(
            "maintenance_tickets",
            sa.Column("completed_by_name", sa.String(length=160), nullable=True),
        )
    if not _has_column(inspector, "maintenance_tickets", "completed_by_role"):
        op.add_column(
            "maintenance_tickets",
            sa.Column("completed_by_role", sa.String(length=120), nullable=True),
        )
    if not _has_column(inspector, "maintenance_tickets", "approved_by_name"):
        op.add_column(
            "maintenance_tickets",
            sa.Column("approved_by_name", sa.String(length=160), nullable=True),
        )
    if not _has_column(inspector, "maintenance_tickets", "approved_by_role"):
        op.add_column(
            "maintenance_tickets",
            sa.Column("approved_by_role", sa.String(length=120), nullable=True),
        )
    if not _has_column(inspector, "maintenance_tickets", "approved_at"):
        op.add_column(
            "maintenance_tickets",
            sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        )
    if not _has_column(inspector, "maintenance_tickets", "rejection_reason"):
        op.add_column(
            "maintenance_tickets",
            sa.Column("rejection_reason", sa.Text(), nullable=True),
        )


def downgrade() -> None:
    op.drop_column("maintenance_tickets", "rejection_reason")
    op.drop_column("maintenance_tickets", "approved_at")
    op.drop_column("maintenance_tickets", "approved_by_role")
    op.drop_column("maintenance_tickets", "approved_by_name")
    op.drop_column("maintenance_tickets", "completed_by_role")
    op.drop_column("maintenance_tickets", "completed_by_name")
    op.drop_column("offices", "year_built")
