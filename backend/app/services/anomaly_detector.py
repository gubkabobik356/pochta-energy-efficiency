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
    HeatingType,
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
    MonthlyResourcePoint,
    OfficeCompareMetric,
    OfficeCompareResponse,
    PzaRoiItem,
    PzaRoiSummary,
    RegionMapSummary,
    RegionOfficeBrief,
    RegionsMapResponse,
    ResourceConsumptionSummary,
    SavingsBreakdownItem,
    SavingsBreakdownSummary,
)

PZA_UNIT_CAPEX_RUB = 145000.0

DAYS_PER_MONTH = 30
WARNING_THRESHOLD_PCT = 15.0
CRITICAL_THRESHOLD_PCT = 30.0
HEATING_SEASON_MONTHS = {10, 11, 12, 1, 2, 3, 4}
TRANSITION_HEATING_MONTHS = {10, 11, 3, 4}

HEATING_TYPE_LABELS_RU: dict[HeatingType, str] = {
    HeatingType.CENTRAL: "центральное отопление",
    HeatingType.ELECTRIC: "электроотопление",
    HeatingType.GAS: "газовое отопление",
}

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


def _electric_heating_coeff(outside_temp_c: float, month_num: int) -> float:
    """Seasonal multiplier for offices using electric heating during heating season."""
    if month_num not in HEATING_SEASON_MONTHS:
        return 1.0
    return 1.0 + 0.04 * max(0.0, 18.0 - outside_temp_c)


def _compute_history_baseline_per_sqm(
    target: Reading,
    meter: Meter,
    office: Office,
    area_sqm: float,
) -> float | None:
    """Compute seasonal historical baseline per 1 m² respecting heating season & heating_type."""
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

    target_month = target.reading_date.month
    target_season = _season_bucket(target_month)
    same_calendar_month = [
        r for r in prior_readings if r.reading_date.month == target_month
    ]

    # 1. Heating in transition months (Oct, Nov, Mar, Apr):
    # Strictly prohibit direct comparison against previous month (e.g. Sept -> Oct startup).
    # Use ONLY same calendar month from previous years (HDD-normalized); otherwise defer to peer cluster.
    if (
        meter.resource_type == ResourceType.HEATING
        and target_month in TRANSITION_HEATING_MONTHS
    ):
        if same_calendar_month:
            per_sqm_per_hdd = [
                (r.consumption / area_sqm) / _hdd(r.outside_temp_c)
                for r in same_calendar_month
            ]
            return median(per_sqm_per_hdd) * _hdd(target.outside_temp_c)
        return None

    # 2. Heating or Gas-heated office in heating season (Oct..Apr): HDD-normalized baseline
    if (
        meter.resource_type == ResourceType.HEATING
        or (
            meter.resource_type == ResourceType.GAS
            and office.heating_type == HeatingType.GAS
        )
    ) and target_month in HEATING_SEASON_MONTHS:
        if meter.resource_type == ResourceType.GAS and target_month in TRANSITION_HEATING_MONTHS:
            if same_calendar_month:
                per_sqm_per_hdd = [
                    (r.consumption / area_sqm) / _hdd(r.outside_temp_c)
                    for r in same_calendar_month
                ]
                return median(per_sqm_per_hdd) * _hdd(target.outside_temp_c)
            return None

        heating_prior = [
            r for r in prior_readings if r.reading_date.month in HEATING_SEASON_MONTHS
        ]
        if heating_prior:
            per_sqm_per_hdd = [
                (r.consumption / area_sqm) / _hdd(r.outside_temp_c)
                for r in heating_prior
            ]
            return median(per_sqm_per_hdd) * _hdd(target.outside_temp_c)
        return None

    # 3. Electric-heated office on electricity in heating season: apply seasonal electric heating coeff
    if (
        meter.resource_type == ResourceType.ELECTRICITY
        and office.heating_type == HeatingType.ELECTRIC
        and target_month in HEATING_SEASON_MONTHS
    ):
        target_coeff = _electric_heating_coeff(target.outside_temp_c, target_month)
        if same_calendar_month:
            normalized = [
                (r.consumption / area_sqm)
                / _electric_heating_coeff(r.outside_temp_c, r.reading_date.month)
                for r in same_calendar_month
            ]
            return median(normalized) * target_coeff
        heating_prior = [
            r for r in prior_readings if r.reading_date.month in HEATING_SEASON_MONTHS
        ]
        if heating_prior:
            normalized = [
                (r.consumption / area_sqm)
                / _electric_heating_coeff(r.outside_temp_c, r.reading_date.month)
                for r in heating_prior
            ]
            return median(normalized) * target_coeff
        base_non_heating = median([r.consumption / area_sqm for r in prior_readings])
        return base_non_heating * target_coeff

    # 4. Standard seasonal bucket comparison for non-heating resources
    same_season = [
        r for r in prior_readings if _season_bucket(r.reading_date.month) == target_season
    ]
    if len(same_season) >= 2:
        return median([r.consumption / area_sqm for r in same_season])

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
    """Compute median specific consumption (per 1 m²) across similar peer offices.

    Strictly isolates sub-clusters by heating_type for heating, gas-heated gas,
    and electric-heated electricity; for heating in transition/heating months,
    matches ONLY peer readings from the exact same calendar month.
    """
    area_min = office.area_sqm * 0.6
    area_max = office.area_sqm * 1.4

    strict_peers = [
        o
        for o in all_offices
        if o.id != office.id
        and o.building_type == office.building_type
        and area_min <= o.area_sqm <= area_max
    ]

    requires_same_heating = (
        resource_type == ResourceType.HEATING
        or (
            resource_type == ResourceType.ELECTRICITY
            and office.heating_type == HeatingType.ELECTRIC
        )
        or (
            resource_type == ResourceType.GAS
            and office.heating_type == HeatingType.GAS
        )
    )

    if requires_same_heating:
        same_heating_strict = [
            o for o in strict_peers if o.heating_type == office.heating_type
        ]
        same_heating_same_btype = [
            o
            for o in all_offices
            if o.id != office.id
            and o.building_type == office.building_type
            and o.heating_type == office.heating_type
        ]
        same_heating_any = [
            o
            for o in all_offices
            if o.id != office.id and o.heating_type == office.heating_type
        ]
        if len(same_heating_strict) >= 2:
            peers = same_heating_strict
        elif same_heating_same_btype:
            peers = same_heating_same_btype
        else:
            peers = same_heating_any
    elif resource_type == ResourceType.ELECTRICITY:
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

    target_month = target.reading_date.month
    target_season = _season_bucket(target_month)
    exact_date_values: list[float] = []
    same_month_values: list[float] = []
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
                elif r.reading_date.month == target_month:
                    same_month_values.append(r.consumption / peer.area_sqm)
                elif _season_bucket(r.reading_date.month) == target_season:
                    same_season_values.append(r.consumption / peer.area_sqm)

    if exact_date_values:
        return median(exact_date_values)
    if same_month_values:
        return median(same_month_values)
    # In transition/heating months for heating/gas, do not mix non-matching months
    if (
        resource_type in (ResourceType.HEATING, ResourceType.GAS)
        and target_month in TRANSITION_HEATING_MONTHS
    ):
        return None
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

    history_base = _compute_history_baseline_per_sqm(reading, meter, office, area_sqm)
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
            parts.append(f"{history_dev:+.1f}% к аналогичному периоду истории ОПС")
        if cluster_dev is not None:
            parts.append(f"{cluster_dev:+.1f}% к медиане кластера в текущем месяце")
        comparison_note = ", ".join(parts) if parts else f"{deviation_pct:+.1f}%"
        level_ru = (
            "Критический перерасход"
            if severity == AnomalySeverity.CRITICAL
            else "Повышенный расход"
        )
        heating_label = HEATING_TYPE_LABELS_RU.get(
            office.heating_type, office.heating_type.value
        )
        season_note = (
            "отопительный сезон"
            if reading.reading_date.month in HEATING_SEASON_MONTHS
            else "межотопительный период"
        )
        reason = (
            f"{level_ru} {resource_label} ({deviation_pct:+.1f}%: {comparison_note}). "
            f"Удельный расход: {consumption_per_sqm:.2f} {meter.unit}/м². "
            f"Учтён сезонный фактор ({season_note}) и тип отопления ({heating_label}): "
            f"сравнение выполнено с медианным расходом аналогичных ОПС в текущем месяце."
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
        # Check if an active/pending auto-anomaly ticket already exists for this office & resource
        resource_marker = f"[{meter.resource_type.value}]"
        existing_open = [
            t
            for t in office.maintenance_tickets
            if t.ticket_type == TicketType.ANOMALY_AUTO
            and t.status not in (TicketStatus.DONE, TicketStatus.REJECTED)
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
                    f"{reading.consumption:.2f} {meter.unit} ({cost_rub:.2f} ₽). "
                    f"Заявка направлена на согласование начальнику ОПС перед выездом подрядчика."
                ),
                ticket_type=TicketType.ANOMALY_AUTO,
                work_type=WorkType.REPAIR,
                priority=TicketPriority.HIGH,
                estimated_loss_per_day=estimated_loss_per_day,
                estimated_savings_rub=estimated_annual_savings,
                recommendation_text=recommendation_text,
                status=TicketStatus.PENDING_APPROVAL,
                assignee="На согласовании у начальника ОПС",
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


RESOURCE_NAMES_NOMINATIVE_RU: dict[ResourceType, str] = {
    ResourceType.ELECTRICITY: "Электроэнергия",
    ResourceType.HEATING: "Отопление",
    ResourceType.COLD_WATER: "Холодная вода (ХВС)",
    ResourceType.HOT_WATER: "Горячая вода (ГВС)",
    ResourceType.GAS: "Природный газ",
}

DEFAULT_RESOURCE_TARIFFS: dict[ResourceType, tuple[str, float]] = {
    ResourceType.ELECTRICITY: ("кВт·ч", 7.85),
    ResourceType.HEATING: ("Гкал", 2890.0),
    ResourceType.COLD_WATER: ("м³", 58.40),
    ResourceType.HOT_WATER: ("м³", 210.0),
    ResourceType.GAS: ("м³", 8.45),
}


def _infer_ticket_resource(ticket: MaintenanceTicket) -> ResourceType:
    """Infer primary utility resource impacted by a maintenance/anomaly ticket."""
    text = f"{ticket.title} {ticket.description} {ticket.recommendation_text or ''}".lower()
    # Explicit resource tags take top priority
    if "[electricity]" in text:
        return ResourceType.ELECTRICITY
    if "[heating]" in text:
        return ResourceType.HEATING
    if "[cold_water]" in text:
        return ResourceType.COLD_WATER
    if "[hot_water]" in text:
        return ResourceType.HOT_WATER
    if "[gas]" in text:
        return ResourceType.GAS
    # Fallback to title/description keywords
    title_desc = f"{ticket.title} {ticket.description}".lower()
    if "итп" in title_desc or "перетоп" in title_desc or "отоплен" in title_desc or "теплов" in title_desc:
        return ResourceType.HEATING
    if "хвс" in title_desc or "водосчётчик" in title_desc or "утечка" in title_desc:
        return ResourceType.COLD_WATER
    if "газ" in title_desc:
        return ResourceType.GAS
    if "гвс" in title_desc:
        return ResourceType.HOT_WATER
    return ResourceType.ELECTRICITY


def _build_pza_roi_summary(offices: list[Office]) -> PzaRoiSummary:
    """Compute weather-dependent automation (ПЗА) ROI hypothesis for offices without PZA."""
    installed_count = 0
    roi_items: list[PzaRoiItem] = []

    for office in offices:
        cf = office.custom_fields or {}
        if cf.get("has_pza") is True:
            installed_count += 1
            continue
        if office.heating_type != HeatingType.CENTRAL:
            continue

        heating_cost_12m = 0.0
        has_heating_anomaly = False
        for meter in office.meters:
            if meter.resource_type == ResourceType.HEATING:
                for r in meter.readings:
                    heating_cost_12m += r.cost_rub
                    if r.is_anomaly:
                        has_heating_anomaly = True

        if heating_cost_12m <= 0:
            continue

        # Typical PZA (погодозависимая автоматика ИТП) yields 16% savings, or 22% on overheated offices
        savings_rate = 0.22 if has_heating_anomaly else 0.16
        annual_savings = round(heating_cost_12m * savings_rate, 2)
        if annual_savings <= 0:
            continue

        payback_months = round((PZA_UNIT_CAPEX_RUB / annual_savings) * 12.0, 1)
        roi_items.append(
            PzaRoiItem(
                office_id=office.id,
                postal_code=office.postal_code,
                office_name=office.name,
                region=office.region,
                area_sqm=office.area_sqm,
                annual_heating_cost_rub=round(heating_cost_12m, 2),
                capex_rub=PZA_UNIT_CAPEX_RUB,
                expected_annual_savings_rub=annual_savings,
                payback_months=payback_months,
                is_fast_payback=payback_months <= 12.0,
            )
        )

    roi_items.sort(key=lambda item: (item.payback_months, -item.expected_annual_savings_rub))
    total_capex = round(len(roi_items) * PZA_UNIT_CAPEX_RUB, 2)
    total_savings = round(sum(i.expected_annual_savings_rub for i in roi_items), 2)
    avg_payback = (
        round((total_capex / total_savings) * 12.0, 1)
        if total_savings > 0
        else None
    )
    fast_count = sum(1 for i in roi_items if i.is_fast_payback)

    return PzaRoiSummary(
        eligible_offices_count=len(roi_items),
        installed_offices_count=installed_count,
        fast_payback_count=fast_count,
        unit_capex_rub=PZA_UNIT_CAPEX_RUB,
        total_capex_rub=total_capex,
        total_annual_savings_rub=total_savings,
        avg_payback_months=avg_payback,
        items=roi_items,
    )


def _build_savings_breakdown(offices: list[Office]) -> SavingsBreakdownSummary:
    """Build transparent ISO 50001 decomposition of potential annual savings."""
    items: list[SavingsBreakdownItem] = []
    quick_wins = 0.0
    investment = 0.0
    rso_penalties = 0.0

    for office in offices:
        meters_by_res = {m.resource_type: m for m in office.meters}
        equipment_by_id = {eq.id: eq for eq in office.equipment}
        for ticket in office.maintenance_tickets:
            if (
                ticket.status in (TicketStatus.DONE, TicketStatus.REJECTED)
                or ticket.estimated_savings_rub <= 0
            ):
                continue

            res_type = _infer_ticket_resource(ticket)
            meter = meters_by_res.get(res_type)
            default_unit, default_tariff = DEFAULT_RESOURCE_TARIFFS[res_type]
            unit = meter.unit if meter else default_unit
            tariff = meter.tariff_rub if meter and meter.tariff_rub > 0 else default_tariff
            season_months = (
                6 if res_type in (ResourceType.HEATING, ResourceType.GAS) else 12
            )
            excess_consumption = round(
                ticket.estimated_savings_rub / max(0.01, tariff * season_months),
                2,
            )

            latest_meter_reading = (
                max(meter.readings, key=lambda r: r.reading_date)
                if meter and meter.readings
                else None
            )
            if latest_meter_reading is not None and latest_meter_reading.consumption > 0:
                actual_consumption = round(latest_meter_reading.consumption, 2)
                norm_consumption = round(
                    max(0.0, actual_consumption - excess_consumption), 2
                )
            else:
                actual_consumption = None
                norm_consumption = None

            linked_eq = (
                equipment_by_id.get(ticket.equipment_id)
                if ticket.equipment_id is not None
                else None
            )

            text_lower = f"{ticket.title} {ticket.description}".lower()
            is_rso_penalty = (
                "[rso_penalty]" in text_lower
                or "претензия рсо" in text_lower
                or "штраф рсо" in text_lower
            )
            is_quick = (
                ticket.ticket_type in (TicketType.ANOMALY_AUTO, TicketType.EMERGENCY)
                or ticket.work_type
                in (WorkType.CLEANING, WorkType.METER_VERIFICATION)
            )

            if is_rso_penalty:
                category_val: str = "rso_penalty"
                rso_penalties += ticket.estimated_savings_rub
                cause = "Претензия / штраф РСО за нарушение температурного графика"
            elif is_quick:
                category_val = "quick_win"
                quick_wins += ticket.estimated_savings_rub
                if ticket.ticket_type != TicketType.PLANNED:
                    cause = (
                        f"Аномалия по счётчику ({meter.serial_number})"
                        if meter
                        else "Аномальный перерасход / аварийное отклонение"
                    )
                else:
                    cause = "Операционная оптимизация / контроль учёта"
            else:
                category_val = "investment"
                investment += ticket.estimated_savings_rub
                if linked_eq is not None:
                    cause = f"Износ оборудования: {linked_eq.name} ({linked_eq.wear_percent}%)"
                else:
                    cause = "Высокий износ оборудования / плановая модернизация"

            items.append(
                SavingsBreakdownItem(
                    office_id=office.id,
                    postal_code=office.postal_code,
                    office_name=office.name,
                    resource_type=res_type,
                    resource_label=RESOURCE_NAMES_NOMINATIVE_RU[res_type],
                    unit=unit,
                    actual_consumption=actual_consumption,
                    norm_consumption=norm_consumption,
                    excess_consumption=excess_consumption,
                    tariff_rub=round(tariff, 2),
                    season_months=season_months,
                    annual_savings_rub=round(ticket.estimated_savings_rub, 2),
                    category=(
                        "rso_penalty"
                        if category_val == "rso_penalty"
                        else ("quick_win" if category_val == "quick_win" else "investment")
                    ),
                    cause=cause,
                    status=ticket.status,
                    ticket_id=ticket.id,
                    ticket_title=ticket.title,
                )
            )

    items.sort(key=lambda x: (-x.annual_savings_rub, x.postal_code))
    total = round(quick_wins + investment + rso_penalties, 2)
    return SavingsBreakdownSummary(
        total_annual_savings_rub=total,
        quick_wins_rub=round(quick_wins, 2),
        investment_rub=round(investment, 2),
        rso_penalties_rub=round(rso_penalties, 2),
        pza_summary=_build_pza_roi_summary(offices),
        items=items,
    )


async def get_dashboard_summary(
    db: AsyncSession,
    office_id: int | None = None,
) -> DashboardSummaryResponse:
    """Build executive dashboard summary (network-wide or scoped to a single office)."""
    offices = await load_all_offices_graph(db)
    if office_id is not None:
        offices = [o for o in offices if o.id == office_id]
    today = date.today()
    upcoming_horizon = today + timedelta(days=14)

    # Determine the latest complete calendar month with network-wide readings
    offices_per_month: dict[date, set[int]] = defaultdict(set)
    max_date_per_month: dict[date, date] = {}
    for o in offices:
        for m in o.meters:
            for r in m.readings:
                mk = date(r.reading_date.year, r.reading_date.month, 1)
                offices_per_month[mk].add(o.id)
                if mk not in max_date_per_month or r.reading_date > max_date_per_month[mk]:
                    max_date_per_month[mk] = r.reading_date

    min_office_coverage = max(1, len(offices) // 2) if offices else 1
    complete_months = sorted(
        mk for mk, oids in offices_per_month.items() if len(oids) >= min_office_coverage
    )
    latest_month = (
        complete_months[-1]
        if complete_months
        else (max(offices_per_month.keys()) if offices_per_month else None)
    )
    latest_date = max_date_per_month.get(latest_month) if latest_month else None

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

    monthly_res: dict[date, dict[ResourceType, float]] = defaultdict(
        lambda: defaultdict(float)
    )
    monthly_cost: dict[date, float] = defaultdict(float)
    monthly_anomalies: dict[date, int] = defaultdict(int)
    monthly_temps: dict[date, list[float]] = defaultdict(list)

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

                # Aggregate monthly network-wide dynamics (last 12+ months)
                month_key = date(r.reading_date.year, r.reading_date.month, 1)
                monthly_res[month_key][meter.resource_type] += r.consumption
                monthly_cost[month_key] += r.cost_rub
                monthly_temps[month_key].append(r.outside_temp_c)
                if r.is_anomaly:
                    monthly_anomalies[month_key] += 1

                if latest_month is not None and month_key == latest_month:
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
            if t.status not in (TicketStatus.DONE, TicketStatus.REJECTED)
        ),
        2,
    )

    by_work_type: dict[WorkType, int] = {wt: 0 for wt in WorkType}
    pending_approval_count = 0
    open_count = 0
    in_progress_count = 0
    done_count = 0
    overdue_count = 0
    upcoming_14d_count = 0

    for t in all_tickets:
        by_work_type[t.work_type] = by_work_type.get(t.work_type, 0) + 1
        if t.status == TicketStatus.DONE:
            done_count += 1
        elif t.status == TicketStatus.REJECTED:
            continue
        else:
            if t.status == TicketStatus.PENDING_APPROVAL:
                pending_approval_count += 1
            elif t.status == TicketStatus.IN_PROGRESS:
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

    sorted_months = sorted(monthly_res.keys())[-12:]
    monthly_dynamics = [
        MonthlyResourcePoint(
            period_date=m_date,
            electricity=round(monthly_res[m_date].get(ResourceType.ELECTRICITY, 0.0), 2),
            heating=round(monthly_res[m_date].get(ResourceType.HEATING, 0.0), 2),
            cold_water=round(monthly_res[m_date].get(ResourceType.COLD_WATER, 0.0), 2),
            hot_water=round(monthly_res[m_date].get(ResourceType.HOT_WATER, 0.0), 2),
            gas=round(monthly_res[m_date].get(ResourceType.GAS, 0.0), 2),
            total_cost_rub=round(monthly_cost[m_date], 2),
            anomaly_count=monthly_anomalies[m_date],
            has_anomaly=monthly_anomalies[m_date] > 0,
            avg_outside_temp_c=(
                round(sum(monthly_temps[m_date]) / len(monthly_temps[m_date]), 1)
                if monthly_temps[m_date]
                else None
            ),
        )
        for m_date in sorted_months
    ]

    from app.services.office_service import compute_office_completeness

    completeness_scores = [compute_office_completeness(o)[0] for o in offices]
    avg_completeness_pct = (
        round(sum(completeness_scores) / len(completeness_scores), 1)
        if completeness_scores
        else 100.0
    )
    incomplete_offices_count = sum(1 for score in completeness_scores if score < 85)

    savings_breakdown = _build_savings_breakdown(offices)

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
        avg_completeness_pct=avg_completeness_pct,
        incomplete_offices_count=incomplete_offices_count,
        consumption_by_resource=consumption_by_resource,
        monthly_dynamics=monthly_dynamics,
        savings_breakdown=savings_breakdown,
        anomalies_summary=AnomaliesSummary(
            normal_offices=normal_offices,
            warning_offices=warning_offices,
            critical_offices=critical_offices,
            total_anomaly_readings=total_anomaly_readings,
        ),
        maintenance_summary=MaintenanceSummary(
            total_tickets=len(all_tickets),
            by_work_type=by_work_type,
            pending_approval_count=pending_approval_count,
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

    # Group by calendar month (year, month) and anchor to the latest complete billing month
    offices_per_month: dict[date, set[int]] = defaultdict(set)
    for o in offices:
        for m in o.meters:
            if resource_type is not None and m.resource_type != resource_type:
                continue
            for r in m.readings:
                mk = date(r.reading_date.year, r.reading_date.month, 1)
                offices_per_month[mk].add(o.id)

    min_coverage = max(1, len(offices) // 2) if offices else 1
    complete_months = sorted(
        mk for mk, oids in offices_per_month.items() if len(oids) >= min_coverage
    )
    all_months = complete_months if complete_months else sorted(offices_per_month.keys())

    current_months = set(all_months[-months:]) if all_months else set()
    previous_months = (
        set(all_months[-(2 * months) : -months])
        if len(all_months) > months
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
                mk = date(r.reading_date.year, r.reading_date.month, 1)
                if mk in current_months:
                    cur_cost += r.cost_rub
                    cur_cons += r.consumption
                    cons_by_res[meter.resource_type] += r.consumption
                    cost_by_res[meter.resource_type] += r.cost_rub
                elif mk in previous_months:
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
        period_visitors = max(
            1, office.daily_traffic * DAYS_PER_MONTH * max(1, len(current_months))
        )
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

    sorted_cur = sorted(current_months)
    sorted_prev = sorted(previous_months)

    return OfficeCompareResponse(
        months=months,
        resource_type=resource_type,
        current_period_start=sorted_cur[0] if sorted_cur else None,
        current_period_end=sorted_cur[-1] if sorted_cur else None,
        previous_period_start=sorted_prev[0] if sorted_prev else None,
        previous_period_end=sorted_prev[-1] if sorted_prev else None,
        items=metrics,
    )


async def get_regions_map_summary(db: AsyncSession) -> RegionsMapResponse:
    """Aggregate nationwide regional traffic-light map & Top-3 Best/Worst HDD offices."""
    from app.services.office_service import (
        compute_office_completeness,
        compute_office_hdd_index,
    )

    offices = await load_all_offices_graph(db)

    # Determine latest complete billing month
    offices_per_month: dict[date, set[int]] = defaultdict(set)
    for o in offices:
        for m in o.meters:
            for r in m.readings:
                mk = date(r.reading_date.year, r.reading_date.month, 1)
                offices_per_month[mk].add(o.id)
    min_cov = max(1, len(offices) // 2) if offices else 1
    complete_months = sorted(
        mk for mk, oids in offices_per_month.items() if len(oids) >= min_cov
    )
    latest_month = (
        complete_months[-1]
        if complete_months
        else (max(offices_per_month.keys()) if offices_per_month else None)
    )

    offices_by_region: dict[str, list[RegionOfficeBrief]] = defaultdict(list)
    all_briefs: list[RegionOfficeBrief] = []

    for office in offices:
        latest_cost = 0.0
        anomaly_count = 0
        max_sev = AnomalySeverity.NORMAL
        for meter in office.meters:
            for r in meter.readings:
                mk = date(r.reading_date.year, r.reading_date.month, 1)
                if latest_month is not None and mk == latest_month:
                    latest_cost += r.cost_rub
                if r.is_anomaly:
                    anomaly_count += 1
                    sev = (
                        r.anomaly_severity
                        if r.anomaly_severity != AnomalySeverity.NORMAL
                        else AnomalySeverity.CRITICAL
                    )
                    if sev == AnomalySeverity.CRITICAL:
                        max_sev = AnomalySeverity.CRITICAL
                    elif sev == AnomalySeverity.WARNING and max_sev == AnomalySeverity.NORMAL:
                        max_sev = AnomalySeverity.WARNING

        open_savings = sum(
            t.estimated_savings_rub
            for t in office.maintenance_tickets
            if t.status not in (TicketStatus.DONE, TicketStatus.REJECTED)
        )
        comp_pct, _ = compute_office_completeness(office)
        hdd_idx = compute_office_hdd_index(office)

        office_status: str = (
            "red"
            if max_sev == AnomalySeverity.CRITICAL
            else ("yellow" if max_sev == AnomalySeverity.WARNING else "green")
        )
        brief = RegionOfficeBrief(
            office_id=office.id,
            postal_code=office.postal_code,
            name=office.name,
            region=office.region,
            city=office.city,
            area_sqm=office.area_sqm,
            status=(
                "red"
                if office_status == "red"
                else ("yellow" if office_status == "yellow" else "green")
            ),
            completeness_pct=comp_pct,
            hdd_index=hdd_idx,
            latest_month_cost_rub=round(latest_cost, 2),
            potential_annual_savings_rub=round(open_savings, 2),
            has_pza=bool((office.custom_fields or {}).get("has_pza")),
            anomaly_count=anomaly_count,
        )
        offices_by_region[office.region].append(brief)
        all_briefs.append(brief)

    severity_rank = {"red": 0, "yellow": 1, "green": 2}
    region_summaries: list[RegionMapSummary] = []

    for region_name, reg_offices in sorted(offices_by_region.items()):
        # Sort offices inside region from worst to best
        reg_offices.sort(
            key=lambda b: (
                severity_rank[b.status],
                -(b.potential_annual_savings_rub),
                -(b.hdd_index or 0.0),
                b.postal_code,
            )
        )
        crit = sum(1 for b in reg_offices if b.status == "red")
        warn = sum(1 for b in reg_offices if b.status == "yellow")
        norm = sum(1 for b in reg_offices if b.status == "green")

        total_reg = max(1, len(reg_offices))
        crit_share = crit / total_reg
        warn_share = warn / total_reg
        if crit_share > 0.25:
            reg_status: str = "red"
        elif crit > 0 or warn_share > 0.25:
            reg_status = "yellow"
        else:
            reg_status = "green"
        hdd_vals = [b.hdd_index for b in reg_offices if b.hdd_index is not None]
        avg_hdd = round(sum(hdd_vals) / len(hdd_vals), 2) if hdd_vals else None
        avg_comp = round(
            sum(b.completeness_pct for b in reg_offices) / len(reg_offices), 1
        )

        region_summaries.append(
            RegionMapSummary(
                region=region_name,
                status=(
                    "red"
                    if reg_status == "red"
                    else ("yellow" if reg_status == "yellow" else "green")
                ),
                offices_count=len(reg_offices),
                critical_offices=crit,
                warning_offices=warn,
                normal_offices=norm,
                avg_completeness_pct=avg_comp,
                avg_hdd_index=avg_hdd,
                latest_month_cost_rub=round(
                    sum(b.latest_month_cost_rub for b in reg_offices), 2
                ),
                potential_annual_savings_rub=round(
                    sum(b.potential_annual_savings_rub for b in reg_offices), 2
                ),
                offices=reg_offices,
            )
        )

    region_summaries.sort(
        key=lambda r: (
            severity_rank[r.status],
            -r.potential_annual_savings_rub,
            r.region,
        )
    )

    with_hdd = [b for b in all_briefs if b.hdd_index is not None]
    best_candidates = sorted(
        [b for b in with_hdd if b.status == "green"],
        key=lambda b: (b.hdd_index or 999.0, -b.completeness_pct, b.postal_code),
    )
    top_best = best_candidates[:3]
    worst_candidates = sorted(
        with_hdd,
        key=lambda b: (
            severity_rank[b.status],
            -(b.hdd_index or 0.0),
            -b.potential_annual_savings_rub,
        ),
    )
    top_worst = worst_candidates[:3]

    avg_network_comp = (
        round(sum(b.completeness_pct for b in all_briefs) / len(all_briefs), 1)
        if all_briefs
        else 100.0
    )

    return RegionsMapResponse(
        total_regions=len(region_summaries),
        total_offices=len(all_briefs),
        green_regions=sum(1 for r in region_summaries if r.status == "green"),
        yellow_regions=sum(1 for r in region_summaries if r.status == "yellow"),
        red_regions=sum(1 for r in region_summaries if r.status == "red"),
        avg_completeness_pct=avg_network_comp,
        regions=region_summaries,
        top_best_offices=top_best,
        top_worst_offices=top_worst,
    )
