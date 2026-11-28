"""Idempotent seed script for ПочтаЭнерго.

Creates database tables if needed and populates:
- 20 Russian Post offices (ОПС) in Rostov Oblast (postal codes 344000-344092)
- 3 meters per office (electricity, cold_water, heating)
- 12 months of realistic seasonal readings with Rostov-on-Don average temperatures
- Engineering equipment on balance for each office
- 4 explicit anomalies in the latest month with auto-generated MaintenanceTickets
- Several planned maintenance tickets for high-wear equipment
"""

from __future__ import annotations

import asyncio
import logging
import random
import sys
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

# Allow running both as `python -m scripts.seed` and `python scripts/seed.py`.
BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import func, select  # noqa: E402

from app.core.database import AsyncSessionLocal, engine, init_db  # noqa: E402
from app.models import (  # noqa: E402
    BuildingType,
    Equipment,
    EquipmentCategory,
    HeatingType,
    MaintenanceTicket,
    Meter,
    Office,
    Reading,
    ReadingSource,
    ResourceType,
    TicketPriority,
    TicketStatus,
    TicketType,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("pochta_energo.seed")


@dataclass(frozen=True)
class OfficeBlueprint:
    postal_code: str
    name: str
    city: str
    address: str
    area_sqm: float
    building_type: BuildingType
    heating_type: HeatingType
    staff_count: int
    daily_traffic: int


@dataclass(frozen=True)
class AnomalySpec:
    postal_code: str
    resource_type: ResourceType
    multiplier: float
    reason: str
    ticket_title: str
    ticket_description: str
    equipment_category: EquipmentCategory
    priority: TicketPriority
    assignee: str


# Monthly mean air temperatures (°C) in Rostov-on-Don by calendar month (1..12)
ROSTOV_MONTHLY_TEMP_C: dict[int, float] = {
    1: -3.2,
    2: -2.4,
    3: 3.1,
    4: 11.4,
    5: 17.8,
    6: 22.1,
    7: 24.9,
    8: 24.2,
    9: 17.9,
    10: 10.6,
    11: 3.7,
    12: -1.1,
}

TARIFFS_RUB: dict[ResourceType, tuple[str, float]] = {
    ResourceType.ELECTRICITY: ("кВт·ч", 7.85),
    ResourceType.COLD_WATER: ("м³", 58.40),
    ResourceType.HEATING: ("Гкал", 2890.0),
}

OFFICES_DATA: list[OfficeBlueprint] = [
    OfficeBlueprint("344000", "ОПС 344000 (Главпочтамт)", "Ростов-на-Дону", "пр-т Соколова, д. 63", 450.0, BuildingType.DETACHED, HeatingType.CENTRAL, 28, 920),
    OfficeBlueprint("344002", "ОПС 344002", "Ростов-на-Дону", "ул. Большая Садовая, д. 48", 215.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 14, 540),
    OfficeBlueprint("344004", "ОПС 344004", "Ростов-на-Дону", "ул. Портовая, д. 193", 120.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 8, 290),
    OfficeBlueprint("344006", "ОПС 344006", "Ростов-на-Дону", "ул. Пушкинская, д. 176", 185.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 11, 460),
    OfficeBlueprint("344010", "ОПС 344010", "Ростов-на-Дону", "пр-т Ворошиловский, д. 89/80", 260.0, BuildingType.DETACHED, HeatingType.CENTRAL, 16, 610),
    OfficeBlueprint("344011", "ОПС 344011", "Ростов-на-Дону", "ул. Малюгиной, д. 112", 95.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.GAS, 6, 230),
    OfficeBlueprint("344015", "ОПС 344015", "Ростов-на-Дону", "ул. Зорге, д. 33", 310.0, BuildingType.DETACHED, HeatingType.CENTRAL, 18, 690),
    OfficeBlueprint("344018", "ОПС 344018", "Ростов-на-Дону", "пр-т Буденновский, д. 93", 160.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 10, 410),
    OfficeBlueprint("344019", "ОПС 344019", "Ростов-на-Дону", "ул. 18-я Линия, д. 24", 145.0, BuildingType.DETACHED, HeatingType.ELECTRIC, 9, 320),
    OfficeBlueprint("344022", "ОПС 344022", "Ростов-на-Дону", "ул. Станиславского, д. 167", 110.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 7, 275),
    OfficeBlueprint("344029", "ОПС 344029", "Ростов-на-Дону", "пр-т Сельмаш, д. 98/11", 290.0, BuildingType.DETACHED, HeatingType.CENTRAL, 17, 640),
    OfficeBlueprint("344032", "ОПС 344032", "Ростов-на-Дону", "ул. Вятская, д. 41", 82.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.GAS, 5, 195),
    OfficeBlueprint("344034", "ОПС 344034", "Ростов-на-Дону", "пр-т Стачки, д. 28", 230.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 13, 510),
    OfficeBlueprint("344038", "ОПС 344038", "Ростов-на-Дону", "пр-т Михаила Нагибина, д. 31", 340.0, BuildingType.DETACHED, HeatingType.CENTRAL, 20, 760),
    OfficeBlueprint("344056", "ОПС 344056", "Ростов-на-Дону", "ул. Белорусская, д. 199", 68.0, BuildingType.DETACHED, HeatingType.ELECTRIC, 4, 150),
    OfficeBlueprint("344064", "ОПС 344064", "Ростов-на-Дону", "ул. Вавилова, д. 54", 175.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.GAS, 10, 385),
    OfficeBlueprint("344068", "ОПС 344068", "Ростов-на-Дону", "пр-т Космонавтов, д. 15", 380.0, BuildingType.DETACHED, HeatingType.CENTRAL, 22, 810),
    OfficeBlueprint("344079", "ОПС 344079", "Ростов-на-Дону", "ул. Нансена, д. 146", 45.0, BuildingType.DETACHED, HeatingType.ELECTRIC, 3, 115),
    OfficeBlueprint("344082", "ОПС 344082", "Ростов-на-Дону", "ул. Красноармейская, д. 68", 205.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 12, 490),
    OfficeBlueprint("344092", "ОПС 344092", "Ростов-на-Дону", "б-р Комарова, д. 28", 275.0, BuildingType.DETACHED, HeatingType.CENTRAL, 15, 580),
]

ANOMALY_SPECS: dict[tuple[str, ResourceType], AnomalySpec] = {
    ("344010", ResourceType.COLD_WATER): AnomalySpec(
        postal_code="344010",
        resource_type=ResourceType.COLD_WATER,
        multiplier=1.65,
        reason="Резкий скачок расхода холодной воды (+65% к норме): вероятна скрытая утечка на вводе ХВС",
        ticket_title="Скрытая утечка ХВС в ОПС 344010 (+65%)",
        ticket_description=(
            "Автоматический детектор зафиксировал превышение расхода холодной воды на 65% "
            "относительно сезонной нормы и аналогичных отделений. Требуется обследование узла "
            "учёта ХВС, запорной арматуры и трубопроводов санузла."
        ),
        equipment_category=EquipmentCategory.METERING,
        priority=TicketPriority.HIGH,
        assignee="Иванов С.П. (инженер-сантехник)",
    ),
    ("344019", ResourceType.ELECTRICITY): AnomalySpec(
        postal_code="344019",
        resource_type=ResourceType.ELECTRICITY,
        multiplier=1.48,
        reason="Ночной перерасход электроэнергии (+48% к норме): сбой терморегулятора электрокотла",
        ticket_title="Сбой терморегулятора электрокотла в ОПС 344019 (+48%)",
        ticket_description=(
            "Потребление электроэнергии выросло на 48% выше температурной модели здания. "
            "По характеру нагрузки предполагается залипание реле терморегулятора электрокотла "
            "и работа на максимальной мощности в ночные часы."
        ),
        equipment_category=EquipmentCategory.HEATING,
        priority=TicketPriority.HIGH,
        assignee="Петров А.В. (инженер-энергетик)",
    ),
    ("344038", ResourceType.HEATING): AnomalySpec(
        postal_code="344038",
        resource_type=ResourceType.HEATING,
        multiplier=1.54,
        reason="Перерасход тепловой энергии (+54% к норме): заклинивание клапана узла ИТП",
        ticket_title="Перетоп и сбой автоматики ИТП в ОПС 344038 (+54%)",
        ticket_description=(
            "Зафиксирован аномальный рост потребления тепловой энергии (+54% при стабильной "
            "уличной температуре). Вероятно заклинивание трёхходового регулирующего клапана "
            "индивидуального теплового пункта (ИТП)."
        ),
        equipment_category=EquipmentCategory.HEATING,
        priority=TicketPriority.HIGH,
        assignee="Козлов Д.Н. (инженер-теплотехник)",
    ),
    ("344082", ResourceType.ELECTRICITY): AnomalySpec(
        postal_code="344082",
        resource_type=ResourceType.ELECTRICITY,
        multiplier=1.42,
        reason="Избыточное электропотребление (+42% к норме): неисправность климат-системы и освещения",
        ticket_title="Диагностика HVAC и щита освещения в ОПС 344082 (+42%)",
        ticket_description=(
            "Среднемесячное потребление электроэнергии превысило расчётную базовую линию на 42%. "
            "Необходима ревизия автоматики приточно-вытяжной установки, сплит-системы и "
            "датчиков отключения освещения клиентского зала."
        ),
        equipment_category=EquipmentCategory.HVAC,
        priority=TicketPriority.MEDIUM,
        assignee="Сидоров М.И. (инженер ЭОМ)",
    ),
}


def get_last_12_month_dates(reference_date: date | None = None) -> list[date]:
    """Return 12 consecutive monthly reading dates (25th of each month) ending with the latest month."""
    today = reference_date or date.today()
    # Use current month if day >= 25, otherwise previous month as latest closed period.
    if today.day >= 25:
        end_year, end_month = today.year, today.month
    else:
        first_of_this_month = today.replace(day=1)
        prev_month_last_day = first_of_this_month - timedelta(days=1)
        end_year, end_month = prev_month_last_day.year, prev_month_last_day.month

    months: list[date] = []
    year, month = end_year, end_month
    for _ in range(12):
        months.append(date(year, month, 25))
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    months.reverse()
    return months


def compute_monthly_consumption(
    blueprint: OfficeBlueprint,
    resource_type: ResourceType,
    month_num: int,
    outside_temp_c: float,
    rng: random.Random,
) -> float:
    """Compute realistic monthly utility consumption given office profile and seasonality."""
    noise = rng.uniform(0.94, 1.06)

    if resource_type == ResourceType.ELECTRICITY:
        # Base load from lighting, POS terminals, servers, sorting equipment
        base_kwh = blueprint.area_sqm * 8.5 + blueprint.staff_count * 45.0
        # Winter lighting & electric heating bump
        winter_factor = 1.0
        if month_num in (11, 12, 1, 2, 3):
            winter_factor += 0.22
            if blueprint.heating_type == HeatingType.ELECTRIC:
                heating_hdd = max(0.0, 18.0 - outside_temp_c)
                base_kwh += blueprint.area_sqm * heating_hdd * 0.85
        # Hot Rostov summer AC load
        summer_factor = 1.28 if month_num in (6, 7, 8) else 1.0
        return round(base_kwh * winter_factor * summer_factor * noise, 2)

    if resource_type == ResourceType.COLD_WATER:
        # Driven primarily by staff & visitor traffic + cleaning proportional to area
        base_m3 = (
            blueprint.staff_count * 1.45
            + blueprint.daily_traffic * 0.018
            + blueprint.area_sqm * 0.025
        )
        summer_bump = 1.12 if month_num in (6, 7, 8) else 1.0
        return round(base_m3 * summer_bump * noise, 2)

    if resource_type == ResourceType.HEATING:
        # Heating season in Rostov Oblast: mid-October through mid-April
        if month_num in (5, 6, 7, 8, 9):
            return 0.0
        heating_hdd = max(2.0, 18.0 - outside_temp_c)
        building_factor = (
            1.15 if blueprint.building_type == BuildingType.DETACHED else 0.92
        )
        # Electric/gas offices still have small district/standby thermal equivalent in demo dataset
        system_factor = 1.0 if blueprint.heating_type == HeatingType.CENTRAL else 0.35
        # Typical specific heat consumption ~0.0022 Gcal / (m² * degree) per month
        gcal = (
            blueprint.area_sqm
            * heating_hdd
            * 0.0022
            * building_factor
            * system_factor
            * noise
        )
        return round(max(0.2, gcal), 2)

    return 0.0


def build_office_equipment(
    office_id: int,
    blueprint: OfficeBlueprint,
    rng: random.Random,
    today: date,
) -> list[Equipment]:
    """Create 4 realistic engineering assets for a postal office."""
    heating_name = {
        HeatingType.CENTRAL: "Индивидуальный тепловой пункт (ИТП) с узлом регулирования",
        HeatingType.ELECTRIC: "Электрокотёл ЭВПМ-18 с блоком терморегулирования",
        HeatingType.GAS: "Газовый котёл BAXI Slim с погодозависимой автоматикой",
    }[blueprint.heating_type]

    specs = [
        (heating_name, EquipmentCategory.HEATING, rng.randint(4, 11)),
        (
            "Сплит-система и приточная вентиляция клиентского зала",
            EquipmentCategory.HVAC,
            rng.randint(2, 8),
        ),
        (
            "Комплексный узел учёта энергоресурсов (Меркурий / ВСХН)",
            EquipmentCategory.METERING,
            rng.randint(2, 7),
        ),
        (
            "Система освещения операционного зала и зоны сортировки",
            EquipmentCategory.LIGHTING,
            rng.randint(3, 9),
        ),
    ]

    equipment_list: list[Equipment] = []
    for name, category, age_years in specs:
        install_date = today - timedelta(days=age_years * 365 + rng.randint(10, 180))
        days_since_maint = rng.randint(45, 340)
        last_maint = today - timedelta(days=days_since_maint)
        next_maint = last_maint + timedelta(days=365)
        wear_percent = min(96, max(12, age_years * 8 + rng.randint(0, 14)))

        equipment_list.append(
            Equipment(
                office_id=office_id,
                name=name,
                category=category,
                install_date=install_date,
                last_maintenance_date=last_maint,
                next_maintenance_date=next_maint,
                wear_percent=wear_percent,
            )
        )
    return equipment_list


async def seed_database() -> None:
    """Create tables if missing and seed initial hackathon data idempotently."""
    await init_db()

    async with AsyncSessionLocal() as session:
        existing_offices = await session.scalar(select(func.count(Office.id)))
        if existing_offices and existing_offices > 0:
            logger.info(
                "Seed skipped: database already contains %d offices.",
                existing_offices,
            )
            return

        logger.info("Seeding ПочтаЭнерго database with 20 Rostov Oblast offices...")
        rng = random.Random(42)
        today = date.today()
        reading_dates = get_last_12_month_dates(today)
        latest_date = reading_dates[-1]

        created_offices = 0
        created_meters = 0
        created_readings = 0
        created_equipment = 0
        created_tickets = 0

        for idx, bp in enumerate(OFFICES_DATA, start=1):
            office = Office(
                postal_code=bp.postal_code,
                name=bp.name,
                region="Ростовская область",
                city=bp.city,
                address=bp.address,
                area_sqm=bp.area_sqm,
                building_type=bp.building_type,
                heating_type=bp.heating_type,
                staff_count=bp.staff_count,
                daily_traffic=bp.daily_traffic,
            )
            session.add(office)
            await session.flush()
            created_offices += 1

            # 1. Create office equipment
            equipment_items = build_office_equipment(office.id, bp, rng, today)
            session.add_all(equipment_items)
            await session.flush()
            created_equipment += len(equipment_items)
            equipment_by_category = {item.category: item for item in equipment_items}

            # 2. Create 3 meters and 12 months of readings per meter
            for resource_type in (
                ResourceType.ELECTRICITY,
                ResourceType.COLD_WATER,
                ResourceType.HEATING,
            ):
                unit, tariff = TARIFFS_RUB[resource_type]
                prefix = {
                    ResourceType.ELECTRICITY: "EL",
                    ResourceType.COLD_WATER: "CW",
                    ResourceType.HEATING: "HT",
                }[resource_type]

                meter = Meter(
                    office_id=office.id,
                    resource_type=resource_type,
                    serial_number=f"{prefix}-{bp.postal_code}-{idx:03d}",
                    unit=unit,
                    tariff_rub=tariff,
                )
                session.add(meter)
                await session.flush()
                created_meters += 1

                cumulative_value = {
                    ResourceType.ELECTRICITY: round(rng.uniform(45000, 180000), 2),
                    ResourceType.COLD_WATER: round(rng.uniform(400, 2600), 2),
                    ResourceType.HEATING: round(rng.uniform(120, 950), 2),
                }[resource_type]

                for r_date in reading_dates:
                    temp_base = ROSTOV_MONTHLY_TEMP_C[r_date.month]
                    outside_temp_c = round(temp_base + rng.uniform(-0.8, 0.8), 1)

                    baseline_consumption = compute_monthly_consumption(
                        blueprint=bp,
                        resource_type=resource_type,
                        month_num=r_date.month,
                        outside_temp_c=outside_temp_c,
                        rng=rng,
                    )

                    anomaly_spec = ANOMALY_SPECS.get((bp.postal_code, resource_type))
                    is_latest = r_date == latest_date
                    is_anomaly = False
                    anomaly_reason: str | None = None
                    consumption = baseline_consumption

                    if is_latest and anomaly_spec is not None:
                        # Guarantee positive baseline even if run outside heating months
                        effective_base = (
                            baseline_consumption if baseline_consumption > 0 else 4.5
                        )
                        consumption = round(effective_base * anomaly_spec.multiplier, 2)
                        is_anomaly = True
                        anomaly_reason = anomaly_spec.reason

                        excess_consumption = max(0.0, consumption - effective_base)
                        excess_cost_month = excess_consumption * tariff
                        estimated_loss_per_day = round(excess_cost_month / 30.0, 2)

                        linked_eq = equipment_by_category.get(
                            anomaly_spec.equipment_category
                        )
                        if linked_eq is not None:
                            linked_eq.wear_percent = max(linked_eq.wear_percent, 78)

                        ticket = MaintenanceTicket(
                            office_id=office.id,
                            equipment_id=linked_eq.id if linked_eq else None,
                            title=anomaly_spec.ticket_title,
                            description=anomaly_spec.ticket_description,
                            ticket_type=TicketType.ANOMALY_AUTO,
                            priority=anomaly_spec.priority,
                            estimated_loss_per_day=estimated_loss_per_day,
                            status=TicketStatus.NEW,
                            assignee=anomaly_spec.assignee,
                            scheduled_date=today + timedelta(days=2),
                        )
                        session.add(ticket)
                        created_tickets += 1

                    cumulative_value = round(cumulative_value + consumption, 2)
                    cost_rub = round(consumption * tariff, 2)
                    source = rng.choices(
                        population=[
                            ReadingSource.MANUAL,
                            ReadingSource.OCR_PHOTO,
                            ReadingSource.EXCEL_IMPORT,
                        ],
                        weights=[0.5, 0.3, 0.2],
                        k=1,
                    )[0]

                    reading = Reading(
                        meter_id=meter.id,
                        reading_date=r_date,
                        value=cumulative_value,
                        consumption=consumption,
                        cost_rub=cost_rub,
                        outside_temp_c=outside_temp_c,
                        source=source,
                        is_anomaly=is_anomaly,
                        anomaly_reason=anomaly_reason,
                    )
                    session.add(reading)
                    created_readings += 1

            # 3. Add a few planned maintenance tickets for high-wear equipment
            if bp.postal_code in ("344000", "344015", "344068"):
                highest_wear_eq = max(equipment_items, key=lambda eq: eq.wear_percent)
                planned_ticket = MaintenanceTicket(
                    office_id=office.id,
                    equipment_id=highest_wear_eq.id,
                    title=f"Плановое ТО: {highest_wear_eq.name}",
                    description=(
                        f"Плановая профилактика оборудования с износом "
                        f"{highest_wear_eq.wear_percent}% перед пиковыми нагрузками."
                    ),
                    ticket_type=TicketType.PLANNED,
                    priority=TicketPriority.MEDIUM,
                    estimated_loss_per_day=0.0,
                    status=TicketStatus.IN_PROGRESS
                    if bp.postal_code == "344000"
                    else TicketStatus.NEW,
                    assignee="Дежурная бригада ОЭЗ Ростов",
                    scheduled_date=today + timedelta(days=10),
                )
                session.add(planned_ticket)
                created_tickets += 1

        await session.commit()
        logger.info(
            "Seed completed: %d offices, %d meters, %d readings, %d equipment, %d tickets.",
            created_offices,
            created_meters,
            created_readings,
            created_equipment,
            created_tickets,
        )


async def main() -> None:
    """Entry point for CLI execution."""
    try:
        await seed_database()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
