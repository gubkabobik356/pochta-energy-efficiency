"""SQLAlchemy 2.0 model for postal offices (ОПС)."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from sqlalchemy import Enum as SAEnum
from sqlalchemy import Float, Integer, JSON, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import BuildingType, HeatingType

if TYPE_CHECKING:
    from app.models.equipment import Equipment
    from app.models.maintenance_ticket import MaintenanceTicket
    from app.models.meter import Meter
    from app.models.user import User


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
    floors: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    year_built: Mapped[int | None] = mapped_column(Integer, nullable=True)
    working_hours: Mapped[str] = mapped_column(
        String(120),
        default="Пн-Пт 08:00-20:00, Сб 09:00-18:00",
        nullable=False,
    )
    responsible_person: Mapped[str] = mapped_column(
        String(160),
        default="Начальник ОПС",
        nullable=False,
    )
    photo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    custom_fields: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        default=dict,
        nullable=False,
    )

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
    users: Mapped[list[User]] = relationship(back_populates="office")
