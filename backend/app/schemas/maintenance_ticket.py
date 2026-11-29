"""Pydantic v2 schemas for maintenance tickets and operational work log."""

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import TicketPriority, TicketStatus, TicketType, WorkType


class MaintenanceTicketRead(BaseModel):
    """Public representation of a maintenance ticket / work log item."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    office_id: int
    equipment_id: int | None = None
    title: str
    description: str
    ticket_type: TicketType
    work_type: WorkType = WorkType.MAINTENANCE
    priority: TicketPriority
    estimated_loss_per_day: float = 0.0
    estimated_savings_rub: float = 0.0
    recommendation_text: str | None = None
    status: TicketStatus
    assignee: str | None = None
    contractor_name: str | None = None
    created_at: datetime
    scheduled_date: date | None = None
    due_date: date | None = None
    completed_at: datetime | None = None
    completed_by_name: str | None = None
    completed_by_role: str | None = None
    approved_by_name: str | None = None
    approved_by_role: str | None = None
    approved_at: datetime | None = None
    rejection_reason: str | None = None


class MaintenanceTicketCreate(BaseModel):
    """Payload to create a new work log / maintenance ticket."""

    office_id: int
    equipment_id: int | None = None
    title: str = Field(min_length=3, max_length=255)
    description: str = Field(min_length=3)
    ticket_type: TicketType = TicketType.PLANNED
    work_type: WorkType = WorkType.MAINTENANCE
    priority: TicketPriority = TicketPriority.MEDIUM
    estimated_loss_per_day: float = Field(default=0.0, ge=0.0)
    estimated_savings_rub: float = Field(default=0.0, ge=0.0)
    recommendation_text: str | None = None
    assignee: str | None = None
    contractor_name: str | None = None
    scheduled_date: date | None = None
    due_date: date | None = None


class MaintenanceTicketUpdate(BaseModel):
    """Partial update for a maintenance ticket / work log entry."""

    title: str | None = Field(default=None, min_length=3, max_length=255)
    description: str | None = None
    work_type: WorkType | None = None
    priority: TicketPriority | None = None
    status: TicketStatus | None = None
    assignee: str | None = None
    contractor_name: str | None = None
    scheduled_date: date | None = None
    due_date: date | None = None
    completed_at: datetime | None = None
    completed_by_name: str | None = None
    completed_by_role: str | None = None
    approved_by_name: str | None = None
    approved_by_role: str | None = None
    approved_at: datetime | None = None
    rejection_reason: str | None = None
    recommendation_text: str | None = None
    estimated_savings_rub: float | None = Field(default=None, ge=0.0)
