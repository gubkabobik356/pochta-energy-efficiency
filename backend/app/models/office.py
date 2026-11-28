"""SQLAlchemy 2.0 model for postal offices (ОПС)."""

from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import Enum as SAEnum
from sqlalchemy import Float, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import BuildingType, HeatingType

if TYPE_CHECKING:
    from app.models.equipment import Equipment
    from app.models.maintenance_ticket import MaintenanceTicket
    from app.models.meter import Meter


class Office(Base):
    """Отделение почтовой связи (ОПС)."""

    __tablename__ = "offices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    postal_code: Mapped[str] = mapped_column(
        String(10), unique=True, index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    region: Mapped[str] = mapped_column(String(120), nullable=False)
    city: Mapped[str] = mapped_column(String(120), nullable=False)
    address: Mapped[str] = mapped_column(String(255), nullable=False)
    area_sqm: Mapped[float] = mapped_column(Float, nullable=False)
    building_type: Mapped[BuildingType] = mapped_column(
        SAEnum(
            BuildingType,
            name="building_type_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    heating_type: Mapped[HeatingType] = mapped_column(
        SAEnum(
            HeatingType,
            name="heating_type_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=False,
    )
    staff_count: Mapped[int] = mapped_column(Integer, nullable=False)
    daily_traffic: Mapped[int] = mapped_column(Integer, nullable=False)

    meters: Mapped[list[Meter]] = relationship(
        back_populates="office",
        cascade="all, delete-orphan",
    )
    equipment: Mapped[list[Equipment]] = relationship(
        back_populates="office",
        cascade="all, delete-orphan",
    )
    maintenance_tickets: Mapped[list[MaintenanceTicket]] = relationship(
        back_populates="office",
        cascade="all, delete-orphan",
    )
