"""Business logic for postal offices overview, detail card, updates, and aggregation."""

from collections import defaultdict
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    AnomalySeverity,
    CustomFieldEntityType,
    MaintenanceTicket,
    Meter,
    Office,
    ResourceType,
    TicketStatus,
)
from app.schemas import (
    EquipmentRead,
    MaintenanceTicketRead,
    MeterRead,
    OfficeDetail,
    OfficeListResponse,
    OfficeSummary,
    OfficeUpdate,
    ReadingRead,
)
from app.services.anomaly_detector import DAYS_PER_MONTH
from app.services.reference_service import NotFoundError, validate_custom_fields


def compute_office_completeness(office: Office) -> tuple[int, list[str]]:
    """Evaluate 7 passport completeness criteria and return (pct, missing_criteria)."""
    cf = office.custom_fields or {}
    missing: list[str] = []

    # 1. Base passport details + year built
    if not (
        office.address
        and office.area_sqm > 0
        and office.year_built is not None
        and office.working_hours
    ):
        missing.append("Базовые реквизиты и год постройки здания")

    # 2. Wall material
    wall_mat = cf.get("wall_material")
    if not wall_mat or not str(wall_mat).strip():
        missing.append("Не указан материал стен здания")

    # 3. Video surveillance cameras
    if cf.get("has_cameras") is None:
        missing.append("Не указано наличие камер видеонаблюдения")

    # 4. Energy audit (261-FZ)
    if cf.get("energy_audit_passed") is not True:
        missing.append("Не пройден энергоаудит (261-ФЗ)")

    # 5. Utility meters & verification dates
    if len(office.meters) < 3 or any(
        m.next_verification_date is None for m in office.meters
    ):
        missing.append("Не заполнены приборы учёта или даты поверки")

    # 6. Engineering equipment inventory
    if len(office.equipment) == 0:
        missing.append("Нет инженерного оборудования на балансе")

    # 7. 12-month reading history completeness (at least 11 months per meter)
    if not office.meters or any(len(m.readings) < 11 for m in office.meters):
        missing.append("Неполная история показаний (менее 11 мес.)")

    total_criteria = 7
    passed = total_criteria - len(missing)
    pct = round((passed / total_criteria) * 100)
    return pct, missing


def compute_office_hdd_index(office: Office) -> float | None:
    """Compute climate-normalized heating intensity for centrally heated offices: mGcal / (m² · monthly HDD)."""
    if office.area_sqm <= 0 or office.heating_type.value != "central":
        return None
    total_gcal = 0.0
    total_hdd = 0.0
    for meter in office.meters:
        if meter.resource_type != ResourceType.HEATING:
            continue
        for r in meter.readings:
            if r.consumption > 0:
                total_gcal += r.consumption
                total_hdd += max(2.0, 18.0 - r.outside_temp_c)
    if total_gcal <= 0 or total_hdd <= 0:
        return None
    return round((total_gcal / (office.area_sqm * total_hdd)) * 1000.0, 2)


def _build_office_summary(office: Office) -> OfficeSummary:
    """Compute aggregated consumption, unit economics, and anomaly flags for an office."""
    all_readings = [
        (meter, reading)
        for meter in office.meters
        for reading in meter.readings
    ]
    latest_date: date | None = (
        max((reading.reading_date for _, reading in all_readings), default=None)
    )
    latest_month_key: tuple[int, int] | None = (
        (latest_date.year, latest_date.month) if latest_date is not None else None
    )

    total_12m_cost = 0.0
    latest_month_cost = 0.0
    latest_consumption_by_resource: dict[ResourceType, float] = defaultdict(float)
    anomaly_reasons: list[str] = []
    anomaly_count = 0
    max_severity = AnomalySeverity.NORMAL

    for meter, reading in all_readings:
        total_12m_cost += reading.cost_rub
        if (
            latest_month_key is not None
            and (reading.reading_date.year, reading.reading_date.month)
            == latest_month_key
        ):
            latest_month_cost += reading.cost_rub
            latest_consumption_by_resource[meter.resource_type] += reading.consumption
        if reading.is_anomaly:
            anomaly_count += 1
            if reading.anomaly_reason:
                anomaly_reasons.append(reading.anomaly_reason)
            sev = (
                reading.anomaly_severity
                if reading.anomaly_severity != AnomalySeverity.NORMAL
                else AnomalySeverity.CRITICAL
            )
            if sev == AnomalySeverity.CRITICAL:
                max_severity = AnomalySeverity.CRITICAL
            elif (
                sev == AnomalySeverity.WARNING
                and max_severity == AnomalySeverity.NORMAL
            ):
                max_severity = AnomalySeverity.WARNING

    open_tickets: list[MaintenanceTicket] = [
        ticket
        for ticket in office.maintenance_tickets
        if ticket.status not in (TicketStatus.DONE, TicketStatus.REJECTED)
    ]
    estimated_daily_loss = sum(
        ticket.estimated_loss_per_day for ticket in open_tickets
    )
    estimated_annual_savings = sum(
        ticket.estimated_savings_rub for ticket in open_tickets
    )

    cost_per_sqm = (
        round(latest_month_cost / office.area_sqm, 2)
        if office.area_sqm > 0
        else 0.0
    )
    monthly_visitors = max(1, office.daily_traffic * DAYS_PER_MONTH)
    cost_per_visitor = round(latest_month_cost / monthly_visitors, 4)
    completeness_pct, missing_criteria = compute_office_completeness(office)
    hdd_index = compute_office_hdd_index(office)

    return OfficeSummary(
        id=office.id,
        postal_code=office.postal_code,
        name=office.name,
        region=office.region,
        city=office.city,
        address=office.address,
        area_sqm=office.area_sqm,
        building_type=office.building_type,
        heating_type=office.heating_type,
        staff_count=office.staff_count,
        daily_traffic=office.daily_traffic,
        floors=office.floors,
        year_built=office.year_built,
        working_hours=office.working_hours,
        responsible_person=office.responsible_person,
        photo_url=office.photo_url,
        custom_fields=dict(office.custom_fields or {}),
        meters_count=len(office.meters),
        latest_reading_date=latest_date,
        latest_month_cost_rub=round(latest_month_cost, 2),
        total_12m_cost_rub=round(total_12m_cost, 2),
        cost_per_sqm_rub=cost_per_sqm,
        cost_per_visitor_rub=cost_per_visitor,
        latest_consumption_by_resource={
            resource: round(amount, 2)
            for resource, amount in latest_consumption_by_resource.items()
        },
        has_anomaly=anomaly_count > 0,
        max_anomaly_severity=max_severity,
        anomaly_count=anomaly_count,
        anomaly_reasons=anomaly_reasons,
        open_tickets_count=len(open_tickets),
        estimated_daily_loss_rub=round(estimated_daily_loss, 2),
        estimated_annual_savings_rub=round(estimated_annual_savings, 2),
        completeness_pct=completeness_pct,
        missing_criteria=missing_criteria,
        hdd_index=hdd_index,
    )


async def list_offices_with_aggregates(
    db: AsyncSession,
    only_anomalies: bool = False,
) -> OfficeListResponse:
    """Return all postal offices with aggregated consumption and anomaly status."""
    stmt = (
        select(Office)
        .options(
            selectinload(Office.meters).selectinload(Meter.readings),
            selectinload(Office.equipment),
            selectinload(Office.maintenance_tickets),
        )
        .order_by(Office.postal_code.asc())
    )
    result = await db.execute(stmt)
    offices = list(result.scalars().all())

    summaries: list[OfficeSummary] = []
    for office in offices:
        summary = _build_office_summary(office)
        if only_anomalies and not summary.has_anomaly:
            continue
        summaries.append(summary)

    anomalous_offices_count = sum(1 for item in summaries if item.has_anomaly)
    total_latest_month_cost = round(
        sum(item.latest_month_cost_rub for item in summaries), 2
    )
    total_estimated_daily_loss = round(
        sum(item.estimated_daily_loss_rub for item in summaries), 2
    )

    return OfficeListResponse(
        total=len(summaries),
        anomalous_offices_count=anomalous_offices_count,
        total_latest_month_cost_rub=total_latest_month_cost,
        total_estimated_daily_loss_rub=total_estimated_daily_loss,
        items=summaries,
    )


async def get_office_detail(db: AsyncSession, office_id: int) -> OfficeDetail:
    """Return full office passport including meters, equipment, and tickets."""
    stmt = (
        select(Office)
        .where(Office.id == office_id)
        .options(
            selectinload(Office.meters).selectinload(Meter.readings),
            selectinload(Office.equipment),
            selectinload(Office.maintenance_tickets),
        )
    )
    office = (await db.execute(stmt)).scalar_one_or_none()
    if office is None:
        raise NotFoundError(f"Отделение ОПС id={office_id} не найдено")

    summary = _build_office_summary(office)
    all_readings = sorted(
        (r for m in office.meters for r in m.readings),
        key=lambda r: (r.reading_date, r.id),
        reverse=True,
    )
    return OfficeDetail(
        **summary.model_dump(),
        meters=[MeterRead.model_validate(m) for m in office.meters],
        equipment=[EquipmentRead.model_validate(eq) for eq in office.equipment],
        readings=[ReadingRead.model_validate(r) for r in all_readings],
        maintenance_tickets=[
            MaintenanceTicketRead.model_validate(t)
            for t in sorted(
                office.maintenance_tickets,
                key=lambda x: x.created_at,
                reverse=True,
            )
        ],
    )


async def update_office(
    db: AsyncSession,
    office_id: int,
    payload: OfficeUpdate,
) -> OfficeDetail:
    """Update office fields with strict validation of dynamic custom_fields."""
    stmt = (
        select(Office)
        .where(Office.id == office_id)
        .options(
            selectinload(Office.meters).selectinload(Meter.readings),
            selectinload(Office.equipment),
            selectinload(Office.maintenance_tickets),
        )
    )
    office = (await db.execute(stmt)).scalar_one_or_none()
    if office is None:
        raise NotFoundError(f"Отделение ОПС id={office_id} не найдено")

    update_data = payload.model_dump(exclude_unset=True)
    if "custom_fields" in update_data and update_data["custom_fields"] is not None:
        merged_fields = {
            **dict(office.custom_fields or {}),
            **update_data["custom_fields"],
        }
        validated_fields = await validate_custom_fields(
            db=db,
            entity_type=CustomFieldEntityType.OFFICE,
            custom_fields=merged_fields,
        )
        office.custom_fields = validated_fields
        update_data.pop("custom_fields")

    for field_name, value in update_data.items():
        setattr(office, field_name, value)

    await db.commit()
    return await get_office_detail(db=db, office_id=office_id)
