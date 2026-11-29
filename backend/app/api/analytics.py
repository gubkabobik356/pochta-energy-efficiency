"""Analytics and anomaly detection API router (thin controller)."""

from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.enums import ResourceType
from app.schemas.analytics import (
    AnomalyDetectionRequest,
    AnomalyDetectionResponse,
    DashboardSummaryResponse,
    OfficeCompareResponse,
    RegionsMapResponse,
)
from app.services.anomaly_detector import (
    compare_offices,
    detect_anomalies,
    get_dashboard_summary,
    get_regions_map_summary,
)

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.post(
    "/detect-anomalies",
    response_model=AnomalyDetectionResponse,
    summary="Пересчёт аномалий энергопотребления по сети или конкретному ОПС",
)
async def run_anomaly_detection(
    payload: AnomalyDetectionRequest | None = None,
    office_id: int | None = Query(
        default=None,
        description="ID отделения ОПС (если не указан — расчёт по всей сети)",
    ),
    period_date: date | None = Query(
        default=None,
        description="Дата расчётного периода (если не указана — последний период)",
    ),
    db: AsyncSession = Depends(get_db),
) -> AnomalyDetectionResponse:
    """Recalculate consumption anomalies and auto-generate critical tickets."""
    effective_office_id = office_id if office_id is not None else (
        payload.office_id if payload is not None else None
    )
    effective_period = period_date if period_date is not None else (
        payload.period_date if payload is not None else None
    )
    return await detect_anomalies(
        db=db,
        office_id=effective_office_id,
        period_date=effective_period,
    )


@router.get(
    "/dashboard-summary",
    response_model=DashboardSummaryResponse,
    summary="Сводные KPI дашборда: экономика, удельные показатели и графики ТО",
)
async def dashboard_summary(
    office_id: int | None = Query(
        default=None,
        description="ID отделения ОПС (если указан — KPI строго по этому отделению)",
    ),
    db: AsyncSession = Depends(get_db),
) -> DashboardSummaryResponse:
    """Return network-wide or single-office KPI summary for the dashboard."""
    return await get_dashboard_summary(db=db, office_id=office_id)


@router.get(
    "/compare",
    response_model=OfficeCompareResponse,
    summary="Сравнение выбранных ОПС между собой и с прошлым периодом",
)
async def compare_offices_endpoint(
    office_ids: list[int] | None = Query(
        default=None,
        description="Список ID ОПС для сравнения (если не указан — все ОПС)",
    ),
    resource_type: ResourceType | None = Query(
        default=None,
        description="Фильтр по ресурсу (electricity, heating, cold_water, gas)",
    ),
    months: int = Query(
        default=1,
        ge=1,
        le=6,
        description="Длина периода в месяцах для сравнения с предыдущим периодом",
    ),
    db: AsyncSession = Depends(get_db),
) -> OfficeCompareResponse:
    """Compare selected postal offices against peers and previous period."""
    return await compare_offices(
        db=db,
        office_ids=office_ids,
        resource_type=resource_type,
        months=months,
    )


@router.get(
    "/regions-map",
    response_model=RegionsMapResponse,
    summary="Карта регионов РФ: светофор энергоэффективности, ГСОП-индекс и топ-3 лучших/худших ОПС",
)
async def regions_map_summary(
    db: AsyncSession = Depends(get_db),
) -> RegionsMapResponse:
    """Return nationwide regional traffic-light map & Top-3 Best/Worst HDD offices."""
    return await get_regions_map_summary(db=db)
