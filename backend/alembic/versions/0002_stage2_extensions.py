"""Stage 2 extensions: office passport, work log, references, custom fields, RBAC users.

Revision ID: 0002_stage2_extensions
Revises: 0001_initial_schema
Create Date: 2026-11-28 12:30:00
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002_stage2_extensions"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(inspector: sa.Inspector, table_name: str, column_name: str) -> bool:
    return any(col["name"] == column_name for col in inspector.get_columns(table_name))


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    anomaly_severity_enum = postgresql.ENUM(
        "normal", "warning", "critical", name="anomaly_severity_enum", create_type=False
    )
    work_type_enum = postgresql.ENUM(
        "cleaning",
        "maintenance",
        "meter_verification",
        "repair",
        name="work_type_enum",
        create_type=False,
    )
    reference_category_enum = postgresql.ENUM(
        "office_type",
        "equipment_type",
        "resource_type",
        "work_type",
        name="reference_category_enum",
        create_type=False,
    )
    custom_field_entity_type_enum = postgresql.ENUM(
        "office",
        "equipment",
        name="custom_field_entity_type_enum",
        create_type=False,
    )
    custom_field_type_enum = postgresql.ENUM(
        "text",
        "number",
        "date",
        "boolean",
        name="custom_field_type_enum",
        create_type=False,
    )
    user_role_enum = postgresql.ENUM(
        "office_staff",
        "office_head",
        "maintenance_service",
        "regional_manager",
        "admin",
        name="user_role_enum",
        create_type=False,
    )

    for enum_type in (
        anomaly_severity_enum,
        work_type_enum,
        reference_category_enum,
        custom_field_entity_type_enum,
        custom_field_type_enum,
        user_role_enum,
    ):
        enum_type.create(bind, checkfirst=True)

    # 1. Extend offices
    if not _has_column(inspector, "offices", "floors"):
        op.add_column(
            "offices",
            sa.Column("floors", sa.Integer(), server_default="1", nullable=False),
        )
    if not _has_column(inspector, "offices", "working_hours"):
        op.add_column(
            "offices",
            sa.Column(
                "working_hours",
                sa.String(length=120),
                server_default="Пн-Пт 08:00-20:00, Сб 09:00-18:00",
                nullable=False,
            ),
        )
    if not _has_column(inspector, "offices", "responsible_person"):
        op.add_column(
            "offices",
            sa.Column(
                "responsible_person",
                sa.String(length=160),
                server_default="Начальник ОПС",
                nullable=False,
            ),
        )
    if not _has_column(inspector, "offices", "photo_url"):
        op.add_column(
            "offices",
            sa.Column("photo_url", sa.String(length=500), nullable=True),
        )
    if not _has_column(inspector, "offices", "custom_fields"):
        op.add_column(
            "offices",
            sa.Column(
                "custom_fields",
                postgresql.JSONB(astext_type=sa.Text()),
                server_default=sa.text("'{}'::jsonb"),
                nullable=False,
            ),
        )

    # 2. Extend meters
    if not _has_column(inspector, "meters", "next_verification_date"):
        op.add_column(
            "meters",
            sa.Column("next_verification_date", sa.Date(), nullable=True),
        )

    # 3. Extend readings
    if not _has_column(inspector, "readings", "anomaly_severity"):
        op.add_column(
            "readings",
            sa.Column(
                "anomaly_severity",
                anomaly_severity_enum,
                server_default="normal",
                nullable=False,
            ),
        )
        op.create_index(
            "ix_readings_anomaly_severity",
            "readings",
            ["anomaly_severity"],
            unique=False,
        )
    if not _has_column(inspector, "readings", "deviation_pct"):
        op.add_column(
            "readings",
            sa.Column("deviation_pct", sa.Float(), nullable=True),
        )

    # 4. Extend equipment
    if not _has_column(inspector, "equipment", "custom_fields"):
        op.add_column(
            "equipment",
            sa.Column(
                "custom_fields",
                postgresql.JSONB(astext_type=sa.Text()),
                server_default=sa.text("'{}'::jsonb"),
                nullable=False,
            ),
        )

    # 5. Extend maintenance_tickets
    if not _has_column(inspector, "maintenance_tickets", "work_type"):
        op.add_column(
            "maintenance_tickets",
            sa.Column(
                "work_type",
                work_type_enum,
                server_default="maintenance",
                nullable=False,
            ),
        )
        op.create_index(
            "ix_maintenance_tickets_work_type",
            "maintenance_tickets",
            ["work_type"],
            unique=False,
        )
    if not _has_column(inspector, "maintenance_tickets", "contractor_name"):
        op.add_column(
            "maintenance_tickets",
            sa.Column("contractor_name", sa.String(length=200), nullable=True),
        )
    if not _has_column(inspector, "maintenance_tickets", "due_date"):
        op.add_column(
            "maintenance_tickets",
            sa.Column("due_date", sa.Date(), nullable=True),
        )
        op.create_index(
            "ix_maintenance_tickets_due_date",
            "maintenance_tickets",
            ["due_date"],
            unique=False,
        )
    if not _has_column(inspector, "maintenance_tickets", "completed_at"):
        op.add_column(
            "maintenance_tickets",
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        )
    if not _has_column(inspector, "maintenance_tickets", "recommendation_text"):
        op.add_column(
            "maintenance_tickets",
            sa.Column("recommendation_text", sa.Text(), nullable=True),
        )
    if not _has_column(inspector, "maintenance_tickets", "estimated_savings_rub"):
        op.add_column(
            "maintenance_tickets",
            sa.Column(
                "estimated_savings_rub",
                sa.Float(),
                server_default=sa.text("0.0"),
                nullable=False,
            ),
        )

    # 6. Create reference_items
    if "reference_items" not in existing_tables:
        op.create_table(
            "reference_items",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("category", reference_category_enum, nullable=False),
            sa.Column("code", sa.String(length=64), nullable=False),
            sa.Column("name", sa.String(length=200), nullable=False),
            sa.Column(
                "meta_json",
                postgresql.JSONB(astext_type=sa.Text()),
                server_default=sa.text("'{}'::jsonb"),
                nullable=False,
            ),
            sa.Column(
                "is_active",
                sa.Boolean(),
                server_default=sa.text("true"),
                nullable=False,
            ),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(
                "category", "code", name="uq_reference_items_category_code"
            ),
        )
        op.create_index(
            "ix_reference_items_category",
            "reference_items",
            ["category"],
            unique=False,
        )

    # 7. Create custom_field_definitions
    if "custom_field_definitions" not in existing_tables:
        op.create_table(
            "custom_field_definitions",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("entity_type", custom_field_entity_type_enum, nullable=False),
            sa.Column("field_key", sa.String(length=64), nullable=False),
            sa.Column("label", sa.String(length=160), nullable=False),
            sa.Column("field_type", custom_field_type_enum, nullable=False),
            sa.Column(
                "is_required",
                sa.Boolean(),
                server_default=sa.text("false"),
                nullable=False,
            ),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(
                "entity_type", "field_key", name="uq_custom_field_entity_key"
            ),
        )
        op.create_index(
            "ix_custom_field_definitions_entity_type",
            "custom_field_definitions",
            ["entity_type"],
            unique=False,
        )

    # 8. Create users
    if "users" not in existing_tables:
        op.create_table(
            "users",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("username", sa.String(length=64), nullable=False),
            sa.Column("full_name", sa.String(length=160), nullable=False),
            sa.Column("email", sa.String(length=160), nullable=False),
            sa.Column("role", user_role_enum, nullable=False),
            sa.Column("position", sa.String(length=160), nullable=False),
            sa.Column("office_id", sa.Integer(), nullable=True),
            sa.Column(
                "is_active",
                sa.Boolean(),
                server_default=sa.text("true"),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(["office_id"], ["offices.id"], ondelete="SET NULL"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("email"),
        )
        op.create_index("ix_users_username", "users", ["username"], unique=True)
        op.create_index("ix_users_role", "users", ["role"], unique=False)
        op.create_index("ix_users_office_id", "users", ["office_id"], unique=False)


def downgrade() -> None:
    op.drop_table("users")
    op.drop_table("custom_field_definitions")
    op.drop_table("reference_items")

    op.drop_column("maintenance_tickets", "estimated_savings_rub")
    op.drop_column("maintenance_tickets", "recommendation_text")
    op.drop_column("maintenance_tickets", "completed_at")
    op.drop_index("ix_maintenance_tickets_due_date", table_name="maintenance_tickets")
    op.drop_column("maintenance_tickets", "due_date")
    op.drop_column("maintenance_tickets", "contractor_name")
    op.drop_index("ix_maintenance_tickets_work_type", table_name="maintenance_tickets")
    op.drop_column("maintenance_tickets", "work_type")

    op.drop_column("equipment", "custom_fields")

    op.drop_column("readings", "deviation_pct")
    op.drop_index("ix_readings_anomaly_severity", table_name="readings")
    op.drop_column("readings", "anomaly_severity")

    op.drop_column("meters", "next_verification_date")

    op.drop_column("offices", "custom_fields")
    op.drop_column("offices", "photo_url")
    op.drop_column("offices", "responsible_person")
    op.drop_column("offices", "working_hours")
    op.drop_column("offices", "floors")
