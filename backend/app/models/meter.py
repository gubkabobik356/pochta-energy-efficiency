"""SQLAlchemy 2.0 model for utility meters."""

from __future__ import annotations

from datetime import date
from typing import TYPE_CHECKING

from sqlalchemy import Date, Float, ForeignKey, Integer, String
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship, synonym

from app.core.database import Base
from app.models.enums import ResourceType

if TYPE_CHECKING:
    from app.models.office import Office
    from app.models.reading import Reading


class Meter(Base):
    """Прибор учёта энергоресурсов в отделении."""

    __tablename__ = "meters"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    office_id: Mapped[int] = mapped_column(
        ForeignKey("offices.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    resource_type: Mapped[ResourceType] = mapped_column(
        SAEnum(
            ResourceType,
            name="resource_type_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        index=True,
        nullable=False,
    )
    serial_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    tariff_rub: Mapped[float] = mapped_column(Float, nullable=False)
    tariff_rate: Mapped[float] = synonym("tariff_rub")
    next_verification_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    office: Mapped[Office] = relationship(back_populates="meters")
    readings: Mapped[list[Reading]] = relationship(
        back_populates="meter",
        cascade="all, delete-orphan",
    )
