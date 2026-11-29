"""Maintenance tickets and work log API router (thin controller)."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.enums import TicketStatus, WorkType
from app.schemas.maintenance_ticket import (
    MaintenanceTicketCreate,
    MaintenanceTicketRead,
    MaintenanceTicketUpdate,
)
from app.services.reference_service import NotFoundError
from app.services.ticket_service import create_ticket, list_tickets, update_ticket

router = APIRouter(prefix="/tickets", tags=["tickets"])


@router.get(
    "",
    response_model=list[MaintenanceTicketRead],
    summary="Журнал работ, ТО, уборок и поверок приборов учёта",
)
async def get_tickets(
    office_id: int | None = Query(default=None),
    work_type: WorkType | None = Query(default=None),
    ticket_status: TicketStatus | None = Query(default=None, alias="status"),
    exclude_pending_approval: bool = Query(
        default=False,
        description="Скрыть заявки, ещё не согласованные начальником ОПС",
    ),
    db: AsyncSession = Depends(get_db),
) -> list[MaintenanceTicketRead]:
    """List work log tickets filtered by office, work_type, or status."""
    return await list_tickets(
        db=db,
        office_id=office_id,
        work_type=work_type,
        status=ticket_status,
        exclude_pending_approval=exclude_pending_approval,
    )


@router.post(
    "",
    response_model=MaintenanceTicketRead,
    status_code=status.HTTP_201_CREATED,
    summary="Создать запись в журнале работ / заявку на ТО",
)
async def post_ticket(
    payload: MaintenanceTicketCreate,
    db: AsyncSession = Depends(get_db),
) -> MaintenanceTicketRead:
    """Create a maintenance, cleaning, meter verification, or repair ticket."""
    try:
        return await create_ticket(db=db, payload=payload)
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc


@router.patch(
    "/{ticket_id}",
    response_model=MaintenanceTicketRead,
    summary="Обновить статус, подрядчика или отметку выполнения работы",
)
async def patch_ticket(
    ticket_id: int,
    payload: MaintenanceTicketUpdate,
    db: AsyncSession = Depends(get_db),
) -> MaintenanceTicketRead:
    """Update a maintenance ticket by ID."""
    try:
        return await update_ticket(db=db, ticket_id=ticket_id, payload=payload)
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc
