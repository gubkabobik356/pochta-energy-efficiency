"""Postal offices API router (thin controller delegating to services)."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.schemas import OfficeDetail, OfficeListResponse, OfficeUpdate
from app.services.office_service import (
    get_office_detail,
    list_offices_with_aggregates,
    update_office,
)
from app.services.reference_service import CustomFieldValidationError, NotFoundError

router = APIRouter(prefix="/offices", tags=["offices"])


@router.get(
    "",
    response_model=OfficeListResponse,
    summary="Список отделений ОПС с агрегированным потреблением и аномалиями",
)
async def get_offices(
    only_anomalies: bool = Query(
        default=False,
        description="Вернуть только отделения с обнаруженными аномалиями",
    ),
    db: AsyncSession = Depends(get_db),
) -> OfficeListResponse:
    """Return postal offices with aggregated utility metrics and anomaly flags."""
    return await list_offices_with_aggregates(db=db, only_anomalies=only_anomalies)


@router.get(
    "/{office_id}",
    response_model=OfficeDetail,
    summary="Полная карточка ОПС с приборами учёта, оборудованием и журналом работ",
)
async def get_office(
    office_id: int,
    db: AsyncSession = Depends(get_db),
) -> OfficeDetail:
    """Return detailed office passport by ID."""
    try:
        return await get_office_detail(db=db, office_id=office_id)
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc


@router.patch(
    "/{office_id}",
    response_model=OfficeDetail,
    summary="Обновить карточку ОПС с валидацией пользовательских полей",
)
async def patch_office(
    office_id: int,
    payload: OfficeUpdate,
    db: AsyncSession = Depends(get_db),
) -> OfficeDetail:
    """Update postal office attributes and validated custom_fields."""
    try:
        return await update_office(db=db, office_id=office_id, payload=payload)
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc
    except CustomFieldValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc
