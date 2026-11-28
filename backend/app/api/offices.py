"""Postal offices API router (thin controller delegating to services)."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.schemas import OfficeListResponse
from app.services import list_offices_with_aggregates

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
