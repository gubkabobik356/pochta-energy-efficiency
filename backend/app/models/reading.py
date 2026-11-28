"""SQLAlchemy 2.0 model for meter readings and consumption history."""

from __future__ import annotations

from datetime import date
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    Date,
    Float,
    ForeignKey,
    Integer,
    Text,
    UniqueConstraint,
)
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import AnomalySeverity, ReadingSource

if TYPE_CHECKING:
    from app.models.meter import Meter


class Reading(Base):
    """Ежемесячные показания и расход по прибору учёта."""

    __tablename__ = "readings"
    __table_args__ = (
        UniqueConstraint("meter_id", "reading_date", name="uq_readings_meter_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    meter_id: Mapped[int] = mapped_column(
        ForeignKey("meters.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    reading_date: Mapped[date] = mapped_column(Date, index=True, nullable=False)
    value: Mapped[float] = mapped_column(Float, nullable=False)
    consumption: Mapped[float] = mapped_column(Float, nullable=False)
    cost_rub: Mapped[float] = mapped_column(Float, nullable=False)
    outside_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    source: Mapped[ReadingSource] = mapped_column(
        SAEnum(
            ReadingSource,
            name="reading_source_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        default=ReadingSource.MANUAL,
        nullable=False,
    )
    is_anomaly: Mapped[bool] = mapped_column(
        Boolean, default=False, index=True, nullable=False
    )
    anomaly_severity: Mapped[AnomalySeverity] = mapped_column(
        SAEnum(
            AnomalySeverity,
            name="anomaly_severity_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        default=AnomalySeverity.NORMAL,
        index=True,
        nullable=False,
    )
    deviation_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    anomaly_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    meter: Mapped[Meter] = relationship(back_populates="readings")
