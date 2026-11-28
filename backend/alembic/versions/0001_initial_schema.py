"""Initial Stage 1 schema for ПочтаЭнерго.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-11-28 12:00:00
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    building_type_enum = postgresql.ENUM(
        "detached", "residential_ground", name="building_type_enum", create_type=False
    )
    heating_type_enum = postgresql.ENUM(
        "central", "electric", "gas", name="heating_type_enum", create_type=False
    )
    resource_type_enum = postgresql.ENUM(
        "electricity",
        "cold_water",
        "hot_water",
        "heating",
        "gas",
        name="resource_type_enum",
        create_type=False,
    )
    reading_source_enum = postgresql.ENUM(
        "manual",
        "ocr_photo",
        "excel_import",
        name="reading_source_enum",
        create_type=False,
    )
    equipment_category_enum = postgresql.ENUM(
        "heating",
        "hvac",
        "metering",
        "lighting",
        name="equipment_category_enum",
        create_type=False,
    )
    ticket_type_enum = postgresql.ENUM(
        "planned",
        "anomaly_auto",
        "emergency",
        name="ticket_type_enum",
        create_type=False,
    )
    ticket_priority_enum = postgresql.ENUM(
        "low", "medium", "high", name="ticket_priority_enum", create_type=False
    )
    ticket_status_enum = postgresql.ENUM(
        "new", "in_progress", "done", name="ticket_status_enum", create_type=False
    )

    for enum_type in (
        building_type_enum,
        heating_type_enum,
        resource_type_enum,
        reading_source_enum,
        equipment_category_enum,
        ticket_type_enum,
        ticket_priority_enum,
        ticket_status_enum,
    ):
        enum_type.create(bind, checkfirst=True)

    if "offices" not in existing_tables:
        op.create_table(
            "offices",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("postal_code", sa.String(length=10), nullable=False),
            sa.Column("name", sa.String(length=255), nullable=False),
            sa.Column("region", sa.String(length=120), nullable=False),
            sa.Column("city", sa.String(length=120), nullable=False),
            sa.Column("address", sa.String(length=255), nullable=False),
            sa.Column("area_sqm", sa.Float(), nullable=False),
            sa.Column("building_type", building_type_enum, nullable=False),
            sa.Column("heating_type", heating_type_enum, nullable=False),
            sa.Column("staff_count", sa.Integer(), nullable=False),
            sa.Column("daily_traffic", sa.Integer(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_offices_postal_code", "offices", ["postal_code"], unique=True)

    if "meters" not in existing_tables:
        op.create_table(
            "meters",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("office_id", sa.Integer(), nullable=False),
            sa.Column("resource_type", resource_type_enum, nullable=False),
            sa.Column("serial_number", sa.String(length=64), nullable=False),
            sa.Column("unit", sa.String(length=20), nullable=False),
            sa.Column("tariff_rub", sa.Float(), nullable=False),
            sa.ForeignKeyConstraint(["office_id"], ["offices.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("serial_number"),
        )
        op.create_index("ix_meters_office_id", "meters", ["office_id"], unique=False)
        op.create_index(
            "ix_meters_resource_type", "meters", ["resource_type"], unique=False
        )

    if "readings" not in existing_tables:
        op.create_table(
            "readings",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("meter_id", sa.Integer(), nullable=False),
            sa.Column("reading_date", sa.Date(), nullable=False),
            sa.Column("value", sa.Float(), nullable=False),
            sa.Column("consumption", sa.Float(), nullable=False),
            sa.Column("cost_rub", sa.Float(), nullable=False),
            sa.Column("outside_temp_c", sa.Float(), nullable=False),
            sa.Column(
                "source", reading_source_enum, server_default="manual", nullable=False
            ),
            sa.Column(
                "is_anomaly",
                sa.Boolean(),
                server_default=sa.text("false"),
                nullable=False,
            ),
            sa.Column("anomaly_reason", sa.Text(), nullable=True),
            sa.ForeignKeyConstraint(["meter_id"], ["meters.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(
                "meter_id", "reading_date", name="uq_readings_meter_date"
            ),
        )
        op.create_index("ix_readings_meter_id", "readings", ["meter_id"], unique=False)
        op.create_index(
            "ix_readings_reading_date", "readings", ["reading_date"], unique=False
        )
        op.create_index(
            "ix_readings_is_anomaly", "readings", ["is_anomaly"], unique=False
        )

    if "equipment" not in existing_tables:
        op.create_table(
            "equipment",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("office_id", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(length=255), nullable=False),
            sa.Column("category", equipment_category_enum, nullable=False),
            sa.Column("install_date", sa.Date(), nullable=False),
            sa.Column("last_maintenance_date", sa.Date(), nullable=True),
            sa.Column("next_maintenance_date", sa.Date(), nullable=False),
            sa.Column("wear_percent", sa.Integer(), nullable=False),
            sa.CheckConstraint(
                "wear_percent >= 0 AND wear_percent <= 100",
                name="ck_equipment_wear_percent_range",
            ),
            sa.ForeignKeyConstraint(["office_id"], ["offices.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_equipment_office_id", "equipment", ["office_id"], unique=False)
        op.create_index("ix_equipment_category", "equipment", ["category"], unique=False)

    if "maintenance_tickets" not in existing_tables:
        op.create_table(
            "maintenance_tickets",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("office_id", sa.Integer(), nullable=False),
            sa.Column("equipment_id", sa.Integer(), nullable=True),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("description", sa.Text(), nullable=False),
            sa.Column("ticket_type", ticket_type_enum, nullable=False),
            sa.Column("priority", ticket_priority_enum, nullable=False),
            sa.Column(
                "estimated_loss_per_day",
                sa.Float(),
                server_default=sa.text("0.0"),
                nullable=False,
            ),
            sa.Column(
                "status", ticket_status_enum, server_default="new", nullable=False
            ),
            sa.Column("assignee", sa.String(length=120), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column("scheduled_date", sa.Date(), nullable=True),
            sa.ForeignKeyConstraint(["office_id"], ["offices.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(
                ["equipment_id"], ["equipment.id"], ondelete="SET NULL"
            ),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index(
            "ix_maintenance_tickets_office_id",
            "maintenance_tickets",
            ["office_id"],
            unique=False,
        )
        op.create_index(
            "ix_maintenance_tickets_equipment_id",
            "maintenance_tickets",
            ["equipment_id"],
            unique=False,
        )
        op.create_index(
            "ix_maintenance_tickets_ticket_type",
            "maintenance_tickets",
            ["ticket_type"],
            unique=False,
        )
        op.create_index(
            "ix_maintenance_tickets_priority",
            "maintenance_tickets",
            ["priority"],
            unique=False,
        )
        op.create_index(
            "ix_maintenance_tickets_status",
            "maintenance_tickets",
            ["status"],
            unique=False,
        )


def downgrade() -> None:
    op.drop_table("maintenance_tickets")
    op.drop_table("equipment")
    op.drop_table("readings")
    op.drop_table("meters")
    op.drop_table("offices")
