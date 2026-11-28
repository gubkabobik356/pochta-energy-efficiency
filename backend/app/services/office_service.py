"""Business logic for postal offices overview, consumption, and anomaly aggregation."""

from collections import defaultdict
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import MaintenanceTicket, Meter, Office, ResourceType, TicketStatus
from app.schemas import OfficeListResponse, OfficeSummary


async def list_offices_with_aggregates(
    db: AsyncSession,
    only_anomalies: bool = False,
) -> OfficeListResponse:
    """Return all postal offices with aggregated consumption and anomaly status."""
    stmt = (
        select(Office)
        .options(
            selectinload(Office.meters).selectinload(Meter.readings),
            selectinload(Office.maintenance_tickets),
        )
        .order_by(Office.postal_code.asc())
    )
    result = await db.execute(stmt)
    offices = list(result.scalars().all())

    summaries: list[OfficeSummary] = []

    for office in offices:
        all_readings = [
            (meter, reading)
            for meter in office.meters
            for reading in meter.readings
        ]
        latest_date: date | None = (
            max((reading.reading_date for _, reading in all_readings), default=None)
        )

        total_12m_cost = 0.0
        latest_month_cost = 0.0
        latest_consumption_by_resource: dict[ResourceType, float] = defaultdict(float)
        anomaly_reasons: list[str] = []
        anomaly_count = 0

        for meter, reading in all_readings:
            total_12m_cost += reading.cost_rub
            if latest_date is not None and reading.reading_date == latest_date:
                latest_month_cost += reading.cost_rub
                latest_consumption_by_resource[meter.resource_type] += (
                    reading.consumption
                )
            if reading.is_anomaly:
                anomaly_count += 1
                if reading.anomaly_reason:
                    anomaly_reasons.append(reading.anomaly_reason)

        open_tickets: list[MaintenanceTicket] = [
            ticket
            for ticket in office.maintenance_tickets
            if ticket.status != TicketStatus.DONE
        ]
        estimated_daily_loss = sum(
            ticket.estimated_loss_per_day for ticket in open_tickets
        )

        has_anomaly = anomaly_count > 0
        if only_anomalies and not has_anomaly:
            continue

        cost_per_sqm = (
            round(latest_month_cost / office.area_sqm, 2)
            if office.area_sqm > 0
            else 0.0
        )

        summaries.append(
            OfficeSummary(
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
                meters_count=len(office.meters),
                latest_reading_date=latest_date,
                latest_month_cost_rub=round(latest_month_cost, 2),
                total_12m_cost_rub=round(total_12m_cost, 2),
                cost_per_sqm_rub=cost_per_sqm,
                latest_consumption_by_resource={
                    resource: round(amount, 2)
                    for resource, amount in latest_consumption_by_resource.items()
                },
                has_anomaly=has_anomaly,
                anomaly_count=anomaly_count,
                anomaly_reasons=anomaly_reasons,
                open_tickets_count=len(open_tickets),
                estimated_daily_loss_rub=round(estimated_daily_loss, 2),
            )
        )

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
