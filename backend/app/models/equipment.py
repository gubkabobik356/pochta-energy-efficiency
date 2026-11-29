"""SQLAlchemy 2.0 model for office engineering equipment."""

from __future__ import annotations

from datetime import date
from typing import TYPE_CHECKING, Any

from sqlalchemy import CheckConstraint, Date, ForeignKey, Integer, JSON, String
from sqlalchemy import Enum as SAEnum
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import EquipmentCategory

if TYPE_CHECKING:
    from app.models.maintenance_ticket import MaintenanceTicket
    from app.models.office import Office


class Equipment(Base):
    """Инженерное оборудование на балансе отделения."""

    __tablename__ = "equipment"
    __table_args__ = (
        CheckConstraint(
            "wear_percent >= 0 AND wear_percent <= 100",
            name="ck_equipment_wear_percent_range",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    office_id: Mapped[int] = mapped_column(
        ForeignKey("offices.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[EquipmentCategory] = mapped_column(
        SAEnum(
            EquipmentCategory,
            name="equipment_category_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        index=True,
        nullable=False,
    )
    install_date: Mapped[date] = mapped_column(Date, nullable=False)
    last_maintenance_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    next_maintenance_date: Mapped[date] = mapped_column(Date, nullable=False)
    wear_percent: Mapped[int] = mapped_column(Integer, nullable=False)
    custom_fields: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        default=dict,
        nullable=False,
    )

    office: Mapped[Office] = relationship(back_populates="equipment")
    maintenance_tickets: Mapped[list[MaintenanceTicket]] = relationship(
        back_populates="equipment",
    )
