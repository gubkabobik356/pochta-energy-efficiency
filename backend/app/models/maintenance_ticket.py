"""SQLAlchemy 2.0 model for maintenance tickets and operational work log."""

from __future__ import annotations

from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import Date, DateTime, Float, ForeignKey, Integer, String, Text, func
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import TicketPriority, TicketStatus, TicketType, WorkType

if TYPE_CHECKING:
    from app.models.equipment import Equipment
    from app.models.office import Office


class MaintenanceTicket(Base):
    """Заявка и запись журнала работ: ТО, уборки, поверки приборов учёта и ремонты."""

    __tablename__ = "maintenance_tickets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    office_id: Mapped[int] = mapped_column(
        ForeignKey("offices.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    equipment_id: Mapped[int | None] = mapped_column(
        ForeignKey("equipment.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    ticket_type: Mapped[TicketType] = mapped_column(
        SAEnum(
            TicketType,
            name="ticket_type_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        index=True,
        nullable=False,
    )
    work_type: Mapped[WorkType] = mapped_column(
        SAEnum(
            WorkType,
            name="work_type_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        default=WorkType.MAINTENANCE,
        index=True,
        nullable=False,
    )
    priority: Mapped[TicketPriority] = mapped_column(
        SAEnum(
            TicketPriority,
            name="ticket_priority_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        index=True,
        nullable=False,
    )
    estimated_loss_per_day: Mapped[float] = mapped_column(
        Float, default=0.0, nullable=False
    )
    estimated_savings_rub: Mapped[float] = mapped_column(
        Float, default=0.0, nullable=False
    )
    recommendation_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[TicketStatus] = mapped_column(
        SAEnum(
            TicketStatus,
            name="ticket_status_enum",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        default=TicketStatus.NEW,
        index=True,
        nullable=False,
    )
    assignee: Mapped[str | None] = mapped_column(String(120), nullable=True)
    contractor_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    scheduled_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, index=True, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    completed_by_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    completed_by_role: Mapped[str | None] = mapped_column(String(120), nullable=True)
    approved_by_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    approved_by_role: Mapped[str | None] = mapped_column(String(120), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    office: Mapped[Office] = relationship(back_populates="maintenance_tickets")
    equipment: Mapped[Equipment | None] = relationship(
        back_populates="maintenance_tickets"
    )
