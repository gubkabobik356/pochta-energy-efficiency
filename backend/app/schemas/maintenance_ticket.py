"""Pydantic v2 schemas for maintenance tickets."""

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict

from app.models.enums import TicketPriority, TicketStatus, TicketType


class MaintenanceTicketRead(BaseModel):
    """Public representation of a maintenance ticket."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    office_id: int
    equipment_id: int | None = None
    title: str
    description: str
    ticket_type: TicketType
    priority: TicketPriority
    estimated_loss_per_day: float
    status: TicketStatus
    assignee: str | None = None
    created_at: datetime
    scheduled_date: date | None = None
