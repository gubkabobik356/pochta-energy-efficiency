"""Core analytics, anomaly detection, recommendations, and comparison service.

Implements 261-FZ and ISO 50001 energy performance indicators:
- Consumption in physical units and rubles (based on per-meter tariff)
- Specific metrics per 1 m² (area_sqm) and per 1 visitor (daily_traffic)
- Dual-baseline anomaly detection:
  1) Office's own historical baseline adjusted for seasonality / outside temperature
  2) Median of a peer cluster with matching building_type and similar area
- Thresholds: +15%..+30% => warning; > +30% => critical + auto MaintenanceTicket
  with human-readable recommendation and annualized ruble savings estimate.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from statistics import median

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    AnomalySeverity,
    EquipmentCategory,
    MaintenanceTicket,
    Meter,
    Office,
    Reading,
    ResourceType,
    TicketPriority,
    TicketStatus,
    TicketType,
    WorkType,
)
from app.schemas.analytics import (
    AnomaliesSummary,
    AnomalyDetectionItem,
    AnomalyDetectionResponse,
    DashboardSummaryResponse,
    MaintenanceSummary,
    OfficeCompareMetric,
    OfficeCompareResponse,
    ResourceConsumptionSummary,
)

DAYS_PER_MONTH = 30
WARNING_THRESHOLD_PCT = 15.0
CRITICAL_THRESHOLD_PCT = 30.0

RESOURCE_LABELS_RU: dict[ResourceType, str] = {
    ResourceType.ELECTRICITY: "электроэнергии",
    ResourceType.HEATING: "тепловой энергии",
    ResourceType.COLD_WATER: "холодной воды (ХВС)",
    ResourceType.HOT_WATER: "горячей воды (ГВС)",
    ResourceType.GAS: "природного газа",
}

RECOMMENDATIONS_BY_RESOURCE: dict[ResourceType, tuple[str, EquipmentCategory, str]] = {
    ResourceType.ELECTRICITY: (
        "Проверить режимы работы электрообогревателей, сплит-систем и щита освещения; "
        "внедрить автоматическое отключение нагрузок в нерабочие часы и LED-светильники с датчиками присутствия.",
        EquipmentCategory.HVAC,
        "ООО «ЮгЭлектроМонтаж»",
    ),
    ResourceType.HEATING: (
        "Проверить автоматику индивидуального теплового пункта (ИТП), привод трёхходового клапана "
        "и герметичность входной группы (тепловые завесы, уплотнители дверей и окон).",
        EquipmentCategory.HEATING,
        "АО «РостовТеплоНаладка»",
    ),
    ResourceType.COLD_WATER: (
        "Провести ревизию вводного узла ХВС, запорной арматуры и сантехники на скрытые утечки; "
        "при подтверждении установить датчики протечки и аэраторы.",
        EquipmentCategory.METERING,
        "ООО «ДонВодоСервис»",
    ),
    ResourceType.HOT_WATER: (
        "Проверить изоляцию трубопроводов ГВС, герметичность смесителей и корректность работы "
        "датчика температуры горячей воды.",
        EquipmentCategory.METERING,
        "ООО «ДонВодоСервис»",
    ),
    ResourceType.GAS: (
        "Выполнить диагностику и настройку горелки газового котла, проверить погодозависимый "
        "контроллер и тягу дымохода для восстановления паспортного КПД.",
        EquipmentCategory.HEATING,
        "ПАО «Газпром газораспределение Ростов-на-Дону»",
    ),
}


def _season_bucket(month_num: int) -> str:
    """Group calendar months into winter/heating, summer, or transition seasons."""
    if month_num in (11, 12, 1, 2, 3):
        return "winter"
    if month_num in (6, 7, 8):
        return "summer"
    return "transition"


def _hdd(outside_temp_c: float) -> float:
    """Compute Heating Degree Days proxy (base 18 °C, floor 2.0)."""
    return max(2.0, 18.0 - outside_temp_c)


def _compute_history_baseline_per_sqm(
    target: Reading,
    meter: Meter,
    area_sqm: float,
) -> float | None:
    """Compute seasonal historical baseline per 1 m² for the same meter."""
    if area_sqm <= 0:
        return None

    prior_readings = [
        r
        for r in meter.readings
        if r.reading_date < target.reading_date
        and r.consumption > 0
        and r.anomaly_severity != AnomalySeverity.CRITICAL
    ]
    if not prior_readings:
        return None

    target_season = _season_bucket(target.reading_date.month)

    # Temperature-normalized HDD baseline for heating/gas in heating season
    if meter.resource_type in (ResourceType.HEATING, ResourceType.GAS) and target.reading_date.month in (
        10,
        11,
        12,
        1,
        2,
        3,
        4,
    ):
        heating_prior = [
            r for r in prior_readings if r.reading_date.month in (10, 11, 12, 1, 2, 3, 4)
        ]
        if heating_prior:
            per_sqm_per_hdd = [
                (r.consumption / area_sqm) / _hdd(r.outside_temp_c)
                for r in heating_prior
            ]
            return median(per_sqm_per_hdd) * _hdd(target.outside_temp_c)

    # Same seasonal bucket preference
    same_season = [
        r for r in prior_readings if _season_bucket(r.reading_date.month) == target_season
    ]
    if len(same_season) >= 2:
        return median([r.consumption / area_sqm for r in same_season])

    # Temperature proximity fallback (±10 °C)
    near_temp = [
        r for r in prior_readings if abs(r.outside_temp_c - target.outside_temp_c) <= 10.0
    ]
    if near_temp:
        return median([r.consumption / area_sqm for r in near_temp])

    return median([r.consumption / area_sqm for r in prior_readings])


def _compute_cluster_median_per_sqm(
    target: Reading,
    resource_type: ResourceType,
    office: Office,
    all_offices: list[Office],
) -> float | None:
    """Compute median specific consumption (per 1 m²) across similar peer offices."""
    area_min = office.area_sqm * 0.6
    area_max = office.area_sqm * 1.4

    # Strict peer cluster: same building_type & area within ±40%
    strict_peers = [
        o
        for o in all_offices
        if o.id != office.id
        and o.building_type == office.building_type
        and area_min <= o.area_sqm <= area_max
    ]

    # For electricity and heating, refine by heating_type when enough peers exist
    if resource_type in (ResourceType.ELECTRICITY, ResourceType.HEATING):
        same_heating_strict = [
            o for o in strict_peers if o.heating_type == office.heating_type
        ]
        if len(same_heating_strict) >= 2:
            peers = same_heating_strict
        else:
            same_heating_broad = [
                o
                for o in all_offices
                if o.id != office.id
                and o.building_type == office.building_type
                and o.heating_type == office.heating_type
            ]
            peers = (
                same_heating_broad
                if len(same_heating_broad) >= 2
                else strict_peers
                or [
                    o
                    for o in all_offices
                    if o.id != office.id and o.building_type == office.building_type
                ]
            )
    else:
        peers = (
            strict_peers
            if len(strict_peers) >= 2
            else [
                o
                for o in all_offices
                if o.id != office.id and o.building_type == office.building_type
            ]
        )

    if not peers:
        return None

    target_season = _season_bucket(target.reading_date.month)
    exact_date_values: list[float] = []
    same_season_values: list[float] = []

    for peer in peers:
        if peer.area_sqm <= 0:
            continue
        for peer_meter in peer.meters:
            if peer_meter.resource_type != resource_type:
                continue
            for r in peer_meter.readings:
                if r.consumption <= 0 or r.anomaly_severity == AnomalySeverity.CRITICAL:
                    continue
                if r.reading_date == target.reading_date:
                    exact_date_values.append(r.consumption / peer.area_sqm)
                elif _season_bucket(r.reading_date.month) == target_season:
                    same_season_values.append(r.consumption / peer.area_sqm)

    if exact_date_values:
        return median(exact_date_values)
    if same_season_values:
        return median(same_season_values)
    return None


async def evaluate_reading_anomaly(
    db: AsyncSession,
    reading: Reading,
    meter: Meter,
    office: Office,
    all_offices: list[Office],
    create_tickets: bool = True,
) -> tuple[AnomalyDetectionItem, MaintenanceTicket | None]:
    """Evaluate a single reading against history + peer cluster and auto-create ticket if critical."""
    area_sqm = office.area_sqm if office.area_sqm > 0 else 1.0
    monthly_visitors = max(1, office.daily_traffic * DAYS_PER_MONTH)

    consumption_per_sqm = round(reading.consumption / area_sqm, 4)
    consumption_per_visitor = round(reading.consumption / monthly_visitors, 5)
    cost_rub = round(reading.consumption * meter.tariff_rub, 2)
    reading.cost_rub = cost_rub

    # Zero consumption (e.g., heating off in summer) is normal
    if reading.consumption <= 0:
        reading.is_anomaly = False
        reading.anomaly_severity = AnomalySeverity.NORMAL
        reading.deviation_pct = 0.0
        reading.anomaly_reason = None
        return (
            AnomalyDetectionItem(
                office_id=office.id,
                postal_code=office.postal_code,
                office_name=office.name,
                meter_id=meter.id,
                reading_id=reading.id,
                reading_date=reading.reading_date,
                resource_type=meter.resource_type,
                unit=meter.unit,
                consumption=reading.consumption,
                cost_rub=cost_rub,
                consumption_per_sqm=consumption_per_sqm,
                consumption_per_visitor=consumption_per_visitor,
                deviation_pct=0.0,
                severity=AnomalySeverity.NORMAL,
            ),
            None,
        )

    history_base = _compute_history_baseline_per_sqm(reading, meter, area_sqm)
    cluster_base = _compute_cluster_median_per_sqm(
        reading, meter.resource_type, office, all_offices
    )

    history_dev: float | None = (
        round(((consumption_per_sqm - history_base) / history_base) * 100.0, 1)
        if history_base and history_base > 0
        else None
    )
    cluster_dev: float | None = (
        round(((consumption_per_sqm - cluster_base) / cluster_base) * 100.0, 1)
        if cluster_base and cluster_base > 0
        else None
    )

    if history_dev is not None and cluster_dev is not None:
        weighted_dev = 0.65 * history_dev + 0.35 * cluster_dev
        deviation_pct = round(
            max(history_dev, weighted_dev)
            if history_dev >= WARNING_THRESHOLD_PCT
            else weighted_dev,
            1,
        )
    elif history_dev is not None:
        deviation_pct = history_dev
    elif cluster_dev is not None:
        deviation_pct = cluster_dev
    else:
        deviation_pct = 0.0

    if deviation_pct > CRITICAL_THRESHOLD_PCT:
        severity = AnomalySeverity.CRITICAL
    elif deviation_pct >= WARNING_THRESHOLD_PCT:
        severity = AnomalySeverity.WARNING
    else:
        severity = AnomalySeverity.NORMAL

    # Reference baseline for savings calculation
    effective_base_per_sqm = (
        history_base
        if history_base and history_base > 0
        else (cluster_base if cluster_base and cluster_base > 0 else consumption_per_sqm)
    )
    expected_consumption = effective_base_per_sqm * area_sqm
    excess_consumption = max(0.0, reading.consumption - expected_consumption)
    excess_cost_month = excess_consumption * meter.tariff_rub
    annual_months = (
        6
        if meter.resource_type in (ResourceType.HEATING, ResourceType.GAS)
        else 12
    )
    estimated_annual_savings = round(excess_cost_month * annual_months, 2)
    estimated_loss_per_day = round(excess_cost_month / DAYS_PER_MONTH, 2)

    resource_label = RESOURCE_LABELS_RU[meter.resource_type]
    rec_text, eq_category, default_contractor = RECOMMENDATIONS_BY_RESOURCE[
        meter.resource_type
    ]

    reason: str | None = None
    recommendation_text: str | None = None
    created_ticket: MaintenanceTicket | None = None

    if severity in (AnomalySeverity.WARNING, AnomalySeverity.CRITICAL):
        parts: list[str] = []
        if history_dev is not None:
            parts.append(f"{history_dev:+.1f}% к сезонной истории ОПС")
        if cluster_dev is not None:
            parts.append(f"{cluster_dev:+.1f}% к медиане кластера")
        comparison_note = ", ".join(parts) if parts else f"{deviation_pct:+.1f}%"
        level_ru = "Критический перерасход" if severity == AnomalySeverity.CRITICAL else "Повышенный расход"
        reason = (
            f"{level_ru} {resource_label} ({deviation_pct:+.1f}%: {comparison_note}). "
            f"Удельный расход: {consumption_per_sqm:.2f} {meter.unit}/м²."
        )
        recommendation_text = (
            f"{rec_text} Расчётный потенциал экономии: {estimated_annual_savings:,.0f} ₽/год."
            .replace(",", " ")
        )

    reading.is_anomaly = severity != AnomalySeverity.NORMAL
    reading.anomaly_severity = severity
    reading.deviation_pct = deviation_pct
    reading.anomaly_reason = reason

    if severity == AnomalySeverity.CRITICAL and create_tickets:
        # Check if an open auto-anomaly ticket already exists for this office & resource
        resource_marker = f"[{meter.resource_type.value}]"
        existing_open = [
            t
            for t in office.maintenance_tickets
            if t.ticket_type == TicketType.ANOMALY_AUTO
            and t.status != TicketStatus.DONE
            and (
                resource_marker in t.description
                or resource_label.split()[0] in t.title.lower()
                or (
                    meter.resource_type == ResourceType.COLD_WATER
                    and "хвс" in t.title.lower()
                )
                or (
                    meter.resource_type == ResourceType.HEATING
                    and ("итп" in t.title.lower() or "тепл" in t.title.lower())
                )
                or (
                    meter.resource_type == ResourceType.ELECTRICITY
                    and ("электр" in t.title.lower() or "hvac" in t.title.lower())
                )
            )
        ]

        if not existing_open:
            linked_eq = next(
                (eq for eq in office.equipment if eq.category == eq_category),
                office.equipment[0] if office.equipment else None,
            )
            today = date.today()
            ticket = MaintenanceTicket(
                office_id=office.id,
                equipment_id=linked_eq.id if linked_eq else None,
                title=(
                    f"Критический перерасход {resource_label} в {office.name} "
                    f"({deviation_pct:+.0f}%)"
                ),
                description=(
                    f"{resource_marker} {reason} Фактический расход за {reading.reading_date.isoformat()}: "
                    f"{reading.consumption:.2f} {meter.unit} ({cost_rub:.2f} ₽)."
                ),
                ticket_type=TicketType.ANOMALY_AUTO,
                work_type=WorkType.REPAIR,
                priority=TicketPriority.HIGH,
                estimated_loss_per_day=estimated_loss_per_day,
                estimated_savings_rub=estimated_annual_savings,
                recommendation_text=recommendation_text,
                status=TicketStatus.NEW,
                assignee="Дежурный инженер службы ОЭЗ",
                contractor_name=default_contractor,
                scheduled_date=today + timedelta(days=2),
                due_date=today + timedelta(days=3),
            )
            db.add(ticket)
            await db.flush()
            office.maintenance_tickets.append(ticket)
            created_ticket = ticket

    item = AnomalyDetectionItem(
        office_id=office.id,
        postal_code=office.postal_code,
        office_name=office.name,
        meter_id=meter.id,
        reading_id=reading.id,
        reading_date=reading.reading_date,
        resource_type=meter.resource_type,
        unit=meter.unit,
        consumption=round(reading.consumption, 2),
        cost_rub=cost_rub,
        consumption_per_sqm=consumption_per_sqm,
        consumption_per_visitor=consumption_per_visitor,
        history_baseline_per_sqm=(
            round(history_base, 4) if history_base is not None else None
        ),
        cluster_median_per_sqm=(
            round(cluster_base, 4) if cluster_base is not None else None
        ),
        history_deviation_pct=history_dev,
        cluster_deviation_pct=cluster_dev,
        deviation_pct=deviation_pct,
        severity=severity,
        reason=reason,
        recommendation_text=recommendation_text,
        estimated_annual_savings_rub=estimated_annual_savings
        if severity != AnomalySeverity.NORMAL
        else 0.0,
        ticket_created=created_ticket is not None,
        ticket_id=created_ticket.id if created_ticket is not None else None,
    )
    return item, created_ticket


async def load_all_offices_graph(db: AsyncSession) -> list[Office]:
    """Load all offices with meters, readings, equipment, and tickets in batch queries."""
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
    return list(result.scalars().all())


async def detect_anomalies(
    db: AsyncSession,
    office_id: int | None = None,
    period_date: date | None = None,
) -> AnomalyDetectionResponse:
    """Recalculate anomalies across the entire network or for a single office."""
    all_offices = await load_all_offices_graph(db)
    target_offices = (
        [o for o in all_offices if o.id == office_id]
        if office_id is not None
        else all_offices
    )

    items: list[AnomalyDetectionItem] = []
    warnings_count = 0
    critical_count = 0
    normal_count = 0
    tickets_created = 0

    for office in target_offices:
        for meter in office.meters:
            if not meter.readings:
                continue
            if period_date is not None:
                target_reading = next(
                    (r for r in meter.readings if r.reading_date == period_date),
                    None,
                )
            else:
                target_reading = max(meter.readings, key=lambda r: r.reading_date)

            if target_reading is None:
                continue

            item, created_ticket = await evaluate_reading_anomaly(
                db=db,
                reading=target_reading,
                meter=meter,
                office=office,
                all_offices=all_offices,
                create_tickets=True,
            )
            items.append(item)
            if item.severity == AnomalySeverity.CRITICAL:
                critical_count += 1
            elif item.severity == AnomalySeverity.WARNING:
                warnings_count += 1
            else:
                normal_count += 1
            if created_ticket is not None:
                tickets_created += 1

    await db.commit()

    # Sort anomalous items first by descending deviation
    items.sort(key=lambda x: (-x.deviation_pct, x.postal_code))
    total_savings = round(
        sum(item.estimated_annual_savings_rub for item in items), 2
    )

    return AnomalyDetectionResponse(
        checked_readings=len(items),
        normal_count=normal_count,
        warnings_count=warnings_count,
        critical_count=critical_count,
        tickets_created=tickets_created,
        total_potential_annual_savings_rub=total_savings,
        items=items,
    )


async def get_dashboard_summary(db: AsyncSession) -> DashboardSummaryResponse:
    """Build executive dashboard summary with KPIs, economics, and work log schedule."""
    offices = await load_all_offices_graph(db)
    today = date.today()
    upcoming_horizon = today + timedelta(days=14)

    all_reading_dates = [
        r.reading_date
        for o in offices
        for m in o.meters
        for r in m.readings
    ]
    latest_date = max(all_reading_dates) if all_reading_dates else None

    total_area = sum(o.area_sqm for o in offices)
    total_daily_traffic = sum(o.daily_traffic for o in offices)

    latest_month_cost = 0.0
    total_12m_cost = 0.0
    latest_month_elec = 0.0
    total_12m_elec = 0.0

    resource_consumption: dict[ResourceType, float] = defaultdict(float)
    resource_cost: dict[ResourceType, float] = defaultdict(float)
    resource_units: dict[ResourceType, str] = {}
    resource_tariffs: dict[ResourceType, list[float]] = defaultdict(list)

    normal_offices = 0
    warning_offices = 0
    critical_offices = 0
    total_anomaly_readings = 0

    all_tickets: list[MaintenanceTicket] = []

    for office in offices:
        office_max_severity = AnomalySeverity.NORMAL
        all_tickets.extend(office.maintenance_tickets)

        for meter in office.meters:
            resource_units[meter.resource_type] = meter.unit
            resource_tariffs[meter.resource_type].append(meter.tariff_rub)

            for r in meter.readings:
                total_12m_cost += r.cost_rub
                if meter.resource_type == ResourceType.ELECTRICITY:
                    total_12m_elec += r.consumption

                if latest_date is not None and r.reading_date == latest_date:
                    latest_month_cost += r.cost_rub
                    resource_consumption[meter.resource_type] += r.consumption
                    resource_cost[meter.resource_type] += r.cost_rub
                    if meter.resource_type == ResourceType.ELECTRICITY:
                        latest_month_elec += r.consumption

                    if r.is_anomaly:
                        total_anomaly_readings += 1
                        sev = (
                            r.anomaly_severity
                            if r.anomaly_severity != AnomalySeverity.NORMAL
                            else AnomalySeverity.CRITICAL
                        )
                        if sev == AnomalySeverity.CRITICAL:
                            office_max_severity = AnomalySeverity.CRITICAL
                        elif (
                            sev == AnomalySeverity.WARNING
                            and office_max_severity == AnomalySeverity.NORMAL
                        ):
                            office_max_severity = AnomalySeverity.WARNING

        if office_max_severity == AnomalySeverity.CRITICAL:
            critical_offices += 1
        elif office_max_severity == AnomalySeverity.WARNING:
            warning_offices += 1
        else:
            normal_offices += 1

    monthly_visitors = max(1, total_daily_traffic * DAYS_PER_MONTH)
    avg_cost_per_sqm = round(latest_month_cost / total_area, 2) if total_area > 0 else 0.0
    avg_elec_per_sqm = round(latest_month_elec / total_area, 2) if total_area > 0 else 0.0
    avg_cost_per_visitor = round(latest_month_cost / monthly_visitors, 4)
    avg_elec_per_visitor = round(latest_month_elec / monthly_visitors, 4)

    potential_annual_savings = round(
        sum(
            t.estimated_savings_rub
            for t in all_tickets
            if t.status != TicketStatus.DONE
        ),
        2,
    )

    by_work_type: dict[WorkType, int] = {wt: 0 for wt in WorkType}
    open_count = 0
    in_progress_count = 0
    done_count = 0
    overdue_count = 0
    upcoming_14d_count = 0

    for t in all_tickets:
        by_work_type[t.work_type] = by_work_type.get(t.work_type, 0) + 1
        if t.status == TicketStatus.DONE:
            done_count += 1
        else:
            if t.status == TicketStatus.IN_PROGRESS:
                in_progress_count += 1
            else:
                open_count += 1
            effective_due = t.due_date or t.scheduled_date
            if effective_due is not None:
                if effective_due < today:
                    overdue_count += 1
                elif effective_due <= upcoming_horizon:
                    upcoming_14d_count += 1

    consumption_by_resource = [
        ResourceConsumptionSummary(
            resource_type=res_type,
            unit=resource_units[res_type],
            total_consumption=round(resource_consumption[res_type], 2),
            total_cost_rub=round(resource_cost[res_type], 2),
            avg_tariff_rub=round(
                sum(resource_tariffs[res_type]) / len(resource_tariffs[res_type]), 2
            ),
        )
        for res_type in sorted(resource_units.keys(), key=lambda x: x.value)
    ]

    return DashboardSummaryResponse(
        latest_period_date=latest_date,
        offices_count=len(offices),
        total_area_sqm=round(total_area, 2),
        total_daily_traffic=total_daily_traffic,
        latest_month_cost_rub=round(latest_month_cost, 2),
        total_12m_cost_rub=round(total_12m_cost, 2),
        latest_month_electricity_kwh=round(latest_month_elec, 2),
        total_12m_electricity_kwh=round(total_12m_elec, 2),
        avg_cost_per_sqm_rub=avg_cost_per_sqm,
        avg_electricity_per_sqm_kwh=avg_elec_per_sqm,
        avg_cost_per_visitor_rub=avg_cost_per_visitor,
        avg_electricity_per_visitor_kwh=avg_elec_per_visitor,
        potential_annual_savings_rub=potential_annual_savings,
        consumption_by_resource=consumption_by_resource,
        anomalies_summary=AnomaliesSummary(
            normal_offices=normal_offices,
            warning_offices=warning_offices,
            critical_offices=critical_offices,
            total_anomaly_readings=total_anomaly_readings,
        ),
        maintenance_summary=MaintenanceSummary(
            total_tickets=len(all_tickets),
            by_work_type=by_work_type,
            open_count=open_count,
            in_progress_count=in_progress_count,
            done_count=done_count,
            overdue_count=overdue_count,
            upcoming_14d_count=upcoming_14d_count,
        ),
    )


async def compare_offices(
    db: AsyncSession,
    office_ids: list[int] | None = None,
    resource_type: ResourceType | None = None,
    months: int = 1,
) -> OfficeCompareResponse:
    """Compare selected offices against each other and against their own previous period."""
    stmt = (
        select(Office)
        .options(selectinload(Office.meters).selectinload(Meter.readings))
        .order_by(Office.postal_code.asc())
    )
    if office_ids:
        stmt = stmt.where(Office.id.in_(office_ids))
    offices = list((await db.execute(stmt)).scalars().all())

    all_dates = sorted(
        {
            r.reading_date
            for o in offices
            for m in o.meters
            if resource_type is None or m.resource_type == resource_type
            for r in m.readings
        }
    )

    current_dates = set(all_dates[-months:]) if all_dates else set()
    previous_dates = (
        set(all_dates[-(2 * months) : -months])
        if len(all_dates) > months
        else set()
    )

    metrics: list[OfficeCompareMetric] = []
    for office in offices:
        cur_cost = 0.0
        prev_cost = 0.0
        cur_cons = 0.0
        prev_cons = 0.0
        cons_by_res: dict[ResourceType, float] = defaultdict(float)
        cost_by_res: dict[ResourceType, float] = defaultdict(float)

        for meter in office.meters:
            if resource_type is not None and meter.resource_type != resource_type:
                continue
            for r in meter.readings:
                if r.reading_date in current_dates:
                    cur_cost += r.cost_rub
                    cur_cons += r.consumption
                    cons_by_res[meter.resource_type] += r.consumption
                    cost_by_res[meter.resource_type] += r.cost_rub
                elif r.reading_date in previous_dates:
                    prev_cost += r.cost_rub
                    prev_cons += r.consumption

        cost_change_pct = (
            round(((cur_cost - prev_cost) / prev_cost) * 100.0, 1)
            if prev_cost > 0
            else None
        )
        cons_change_pct = (
            round(((cur_cons - prev_cons) / prev_cons) * 100.0, 1)
            if prev_cons > 0
            else None
        )
        period_visitors = max(1, office.daily_traffic * DAYS_PER_MONTH * max(1, len(current_dates)))
        area = office.area_sqm if office.area_sqm > 0 else 1.0

        metrics.append(
            OfficeCompareMetric(
                office_id=office.id,
                postal_code=office.postal_code,
                name=office.name,
                building_type=office.building_type,
                area_sqm=office.area_sqm,
                daily_traffic=office.daily_traffic,
                current_period_cost_rub=round(cur_cost, 2),
                previous_period_cost_rub=round(prev_cost, 2),
                cost_change_pct=cost_change_pct,
                current_period_consumption=round(cur_cons, 2),
                previous_period_consumption=round(prev_cons, 2),
                consumption_change_pct=cons_change_pct,
                cost_per_sqm_rub=round(cur_cost / area, 2),
                cost_per_visitor_rub=round(cur_cost / period_visitors, 4),
                consumption_per_sqm=round(cur_cons / area, 4),
                consumption_per_visitor=round(cur_cons / period_visitors, 5),
                consumption_by_resource={
                    k: round(v, 2) for k, v in cons_by_res.items()
                },
                cost_by_resource={k: round(v, 2) for k, v in cost_by_res.items()},
                efficiency_rank=0,
            )
        )

    # Rank by lowest cost per m² (1 = most efficient)
    metrics.sort(key=lambda m: (m.cost_per_sqm_rub, m.postal_code))
    for rank, item in enumerate(metrics, start=1):
        item.efficiency_rank = rank

    sorted_cur = sorted(current_dates)
    sorted_prev = sorted(previous_dates)

    return OfficeCompareResponse(
        months=months,
        resource_type=resource_type,
        current_period_start=sorted_cur[0] if sorted_cur else None,
        current_period_end=sorted_cur[-1] if sorted_cur else None,
        previous_period_start=sorted_prev[0] if sorted_prev else None,
        previous_period_end=sorted_prev[-1] if sorted_prev else None,
        items=metrics,
    )
