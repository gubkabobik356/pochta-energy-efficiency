"""Business logic for operational work log and maintenance tickets."""

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import MaintenanceTicket, Office, TicketStatus, WorkType
from app.schemas.maintenance_ticket import (
    MaintenanceTicketCreate,
    MaintenanceTicketRead,
    MaintenanceTicketUpdate,
)
from app.services.reference_service import NotFoundError


async def list_tickets(
    db: AsyncSession,
    office_id: int | None = None,
    work_type: WorkType | None = None,
    status: TicketStatus | None = None,
    exclude_pending_approval: bool = False,
) -> list[MaintenanceTicketRead]:
    """List maintenance / cleaning / verification tickets with optional filters."""
    stmt = select(MaintenanceTicket).order_by(
        MaintenanceTicket.due_date.asc().nullslast(),
        MaintenanceTicket.created_at.desc(),
    )
    if office_id is not None:
        stmt = stmt.where(MaintenanceTicket.office_id == office_id)
    if work_type is not None:
        stmt = stmt.where(MaintenanceTicket.work_type == work_type)
    if status is not None:
        stmt = stmt.where(MaintenanceTicket.status == status)
    elif exclude_pending_approval:
        stmt = stmt.where(MaintenanceTicket.status != TicketStatus.PENDING_APPROVAL)

    tickets = list((await db.scalars(stmt)).all())
    return [MaintenanceTicketRead.model_validate(t) for t in tickets]


async def create_ticket(
    db: AsyncSession, payload: MaintenanceTicketCreate
) -> MaintenanceTicketRead:
    """Create a new work log / maintenance ticket."""
    office = await db.get(Office, payload.office_id)
    if office is None:
        raise NotFoundError(f"Отделение ОПС id={payload.office_id} не найдено")

    ticket = MaintenanceTicket(
        office_id=payload.office_id,
        equipment_id=payload.equipment_id,
        title=payload.title,
        description=payload.description,
        ticket_type=payload.ticket_type,
        work_type=payload.work_type,
        priority=payload.priority,
        estimated_loss_per_day=payload.estimated_loss_per_day,
        estimated_savings_rub=payload.estimated_savings_rub,
        recommendation_text=payload.recommendation_text,
        status=TicketStatus.NEW,
        assignee=payload.assignee,
        contractor_name=payload.contractor_name,
        scheduled_date=payload.scheduled_date or payload.due_date,
        due_date=payload.due_date or payload.scheduled_date,
    )
    db.add(ticket)
    await db.commit()
    await db.refresh(ticket)
    return MaintenanceTicketRead.model_validate(ticket)


async def update_ticket(
    db: AsyncSession, ticket_id: int, payload: MaintenanceTicketUpdate
) -> MaintenanceTicketRead:
    """Update ticket fields; records completion/approval timestamps and actors."""
    ticket = await db.get(MaintenanceTicket, ticket_id)
    if ticket is None:
        raise NotFoundError(f"Заявка id={ticket_id} не найдена")

    previous_status = ticket.status
    update_data = payload.model_dump(exclude_unset=True)
    for field_name, value in update_data.items():
        setattr(ticket, field_name, value)

    now_utc = datetime.now(timezone.utc)
    if payload.status == TicketStatus.DONE and ticket.completed_at is None:
        ticket.completed_at = now_utc

    if payload.status in (TicketStatus.OPEN, TicketStatus.REJECTED):
        if ticket.approved_at is None:
            ticket.approved_at = now_utc
        if (
            previous_status == TicketStatus.PENDING_APPROVAL
            and payload.status == TicketStatus.OPEN
            and (
                not ticket.assignee
                or "согласован" in ticket.assignee.lower()
            )
        ):
            ticket.assignee = "Дежурный инженер службы ОЭЗ"

    await db.commit()
    await db.refresh(ticket)
    return MaintenanceTicketRead.model_validate(ticket)
