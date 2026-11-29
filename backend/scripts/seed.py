"""Idempotent seed script for ПочтаЭнерго (Stage 1 + Stage 2).

Safely runs both on an empty database and on an existing Stage-1 database without
duplicating records. Populates:
- 20 Russian Post offices (ОПС) in Rostov Oblast with extended passport fields
- Utility meters covering all 4 resources (electricity, cold_water, heating, gas)
- 12 months of realistic seasonal readings with Rostov-on-Don average temperatures
- Engineering equipment on balance for each office
- Auto-detected anomaly tickets with recommendations & annual savings in rubles
- Scheduled work log entries (cleaning, maintenance, meter verification, repair)
- Configurable ReferenceItem dictionaries & CustomFieldDefinitions
- 5 demo users covering all RBAC roles for jury demonstrations
"""

from __future__ import annotations

import asyncio
import logging
import random
import sys
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import select  # noqa: E402
from sqlalchemy.orm import selectinload  # noqa: E402

from app.core.database import AsyncSessionLocal, engine, init_db  # noqa: E402
from app.models import (  # noqa: E402
    AnomalySeverity,
    BuildingType,
    CustomFieldDefinition,
    CustomFieldEntityType,
    CustomFieldType,
    Equipment,
    EquipmentCategory,
    HeatingType,
    MaintenanceTicket,
    Meter,
    Office,
    Reading,
    ReadingSource,
    ReferenceCategory,
    ReferenceItem,
    ResourceType,
    TicketPriority,
    TicketStatus,
    TicketType,
    User,
    UserRole,
    WorkType,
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
    floors: int
    working_hours: str
    responsible_person: str
    year_built: int
    energy_audit_passed: bool
    region: str = "Ростовская область"
    wall_material: str | None = "Кирпич"
    has_cameras: bool | None = True
    has_pza: bool = False


@dataclass(frozen=True)
class AnomalySpec:
    postal_code: str
    resource_type: ResourceType
    multiplier: float
    reason: str
    ticket_title: str
    ticket_description: str
    recommendation_text: str
    equipment_category: EquipmentCategory
    priority: TicketPriority
    assignee: str
    contractor_name: str


# Monthly mean air temperatures (°C) by Russian region & calendar month (1..12)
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

REGIONAL_MONTHLY_TEMP_C: dict[str, dict[int, float]] = {
    "Ростовская область": ROSTOV_MONTHLY_TEMP_C,
    "Мурманская область": {
        1: -10.5, 2: -10.1, 3: -5.8, 4: -0.6, 5: 4.5, 6: 9.8,
        7: 13.1, 8: 11.4, 9: 6.9, 10: 1.2, 11: -4.5, 12: -8.3,
    },
    "Калининградская область": {
        1: -1.5, 2: -1.1, 3: 2.3, 4: 7.5, 5: 12.8, 6: 16.0,
        7: 18.2, 8: 17.8, 9: 13.4, 10: 8.5, 11: 3.6, 12: 0.2,
    },
    "Санкт-Петербург": {
        1: -5.5, 2: -5.3, 3: -0.8, 4: 5.4, 5: 11.8, 6: 16.2,
        7: 18.8, 8: 17.2, 9: 11.9, 10: 6.1, 11: 0.7, 12: -3.1,
    },
    "Москва": {
        1: -6.5, 2: -5.9, 3: -0.6, 4: 6.8, 5: 13.6, 6: 17.3,
        7: 19.7, 8: 17.6, 9: 11.9, 10: 5.8, 11: -0.5, 12: -4.4,
    },
    "Воронежская область": {
        1: -6.1, 2: -5.7, 3: -0.4, 4: 8.2, 5: 15.1, 6: 18.9,
        7: 20.9, 8: 19.8, 9: 13.9, 10: 7.2, 11: 0.4, 12: -4.1,
    },
    "Краснодарский край": {
        1: 6.1, 2: 6.3, 3: 8.6, 4: 12.4, 5: 16.8, 6: 20.9,
        7: 23.8, 8: 24.1, 9: 20.4, 10: 15.8, 11: 11.2, 12: 7.9,
    },
    "Нижегородская область": {
        1: -8.9, 2: -8.2, 3: -2.4, 4: 6.1, 5: 13.4, 6: 17.4,
        7: 19.5, 8: 17.2, 9: 11.4, 10: 4.9, 11: -1.9, 12: -6.7,
    },
    "Республика Татарстан": {
        1: -10.4, 2: -9.8, 3: -3.5, 4: 5.7, 5: 13.9, 6: 18.1,
        7: 20.2, 8: 17.9, 9: 11.8, 10: 4.8, 11: -2.9, 12: -8.1,
    },
    "Самарская область": {
        1: -9.9, 2: -9.5, 3: -3.1, 4: 7.1, 5: 15.2, 6: 19.5,
        7: 21.4, 8: 19.6, 9: 13.2, 10: 5.9, 11: -1.8, 12: -7.5,
    },
    "Свердловская область": {
        1: -12.6, 2: -11.1, 3: -4.2, 4: 4.6, 5: 12.1, 6: 16.9,
        7: 19.0, 8: 16.1, 9: 10.1, 10: 2.9, 11: -5.6, 12: -10.8,
    },
    "Новосибирская область": {
        1: -16.5, 2: -14.8, 3: -6.9, 4: 3.4, 5: 11.9, 6: 17.4,
        7: 19.4, 8: 16.6, 9: 10.2, 10: 2.4, 11: -7.8, 12: -14.2,
    },
    "Красноярский край": {
        1: -15.5, 2: -12.8, 3: -5.6, 4: 2.9, 5: 10.4, 6: 16.5,
        7: 18.8, 8: 15.9, 9: 9.2, 10: 1.8, 11: -7.5, 12: -13.6,
    },
    "Приморский край": {
        1: -11.9, 2: -8.1, 3: -1.5, 4: 5.3, 5: 10.4, 6: 13.9,
        7: 18.1, 8: 20.2, 9: 15.9, 10: 8.8, 11: -0.7, 12: -9.0,
    },
}

TARIFFS_RUB: dict[ResourceType, tuple[str, float]] = {
    ResourceType.ELECTRICITY: ("кВт·ч", 7.85),
    ResourceType.COLD_WATER: ("м³", 58.40),
    ResourceType.HEATING: ("Гкал", 2890.0),
    ResourceType.GAS: ("м³", 8.45),
}

OFFICES_DATA: list[OfficeBlueprint] = [
    OfficeBlueprint("344000", "ОПС 344000 (Главпочтамт)", "Ростов-на-Дону", "пр-т Соколова, д. 63", 450.0, BuildingType.DETACHED, HeatingType.CENTRAL, 28, 920, 3, "Пн-Пт 08:00-20:00, Сб-Вс 09:00-18:00", "Смирнова Е.В.", 1968, True),
    OfficeBlueprint("344002", "ОПС 344002", "Ростов-на-Дону", "ул. Большая Садовая, д. 48", 215.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 14, 540, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Волкова О.А.", 1974, True),
    OfficeBlueprint("344004", "ОПС 344004", "Ростов-на-Дону", "ул. Портовая, д. 193", 120.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 8, 290, 1, "Пн-Пт 09:00-19:00, Сб 09:00-16:00", "Морозова Т.И.", 1981, False),
    OfficeBlueprint("344006", "ОПС 344006", "Ростов-на-Дону", "ул. Пушкинская, д. 176", 185.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 11, 460, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Кузнецова Н.С.", 1979, True),
    OfficeBlueprint("344010", "ОПС 344010", "Ростов-на-Дону", "пр-т Ворошиловский, д. 89/80", 260.0, BuildingType.DETACHED, HeatingType.CENTRAL, 16, 610, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Соколов А.Н.", 1976, False),
    OfficeBlueprint("344011", "ОПС 344011", "Ростов-на-Дону", "ул. Малюгиной, д. 112", 95.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.GAS, 6, 230, 1, "Пн-Пт 09:00-18:00, Сб 09:00-15:00", "Попова М.Д.", 1985, True),
    OfficeBlueprint("344015", "ОПС 344015", "Ростов-на-Дону", "ул. Зорге, д. 33", 310.0, BuildingType.DETACHED, HeatingType.CENTRAL, 18, 690, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Лебедев И.П.", 1983, True),
    OfficeBlueprint("344018", "ОПС 344018", "Ростов-на-Дону", "пр-т Буденновский, д. 93", 160.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 10, 410, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Новикова Г.Л.", 1972, False),
    OfficeBlueprint("344019", "ОПС 344019", "Ростов-на-Дону", "ул. 18-я Линия, д. 24", 145.0, BuildingType.DETACHED, HeatingType.ELECTRIC, 9, 320, 1, "Пн-Пт 08:30-19:30, Сб 09:00-17:00", "Федоров К.С.", 1965, False),
    OfficeBlueprint("344022", "ОПС 344022", "Ростов-на-Дону", "ул. Станиславского, д. 167", 110.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 7, 275, 1, "Пн-Пт 09:00-19:00, Сб 09:00-16:00", "Егорова В.П.", 1978, True),
    OfficeBlueprint("344029", "ОПС 344029", "Ростов-на-Дону", "пр-т Сельмаш, д. 98/11", 290.0, BuildingType.DETACHED, HeatingType.CENTRAL, 17, 640, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Павлов Р.В.", 1980, True),
    OfficeBlueprint("344032", "ОПС 344032", "Ростов-на-Дону", "ул. Вятская, д. 41", 82.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.GAS, 5, 195, 1, "Пн-Пт 09:00-18:00, Сб 09:00-15:00", "Семенова А.Ю.", 1989, False),
    OfficeBlueprint("344034", "ОПС 344034", "Ростов-на-Дону", "пр-т Стачки, д. 28", 230.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 13, 510, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Голубев Д.А.", 1975, True),
    OfficeBlueprint("344038", "ОПС 344038", "Ростов-на-Дону", "пр-т Михаила Нагибина, д. 31", 340.0, BuildingType.DETACHED, HeatingType.CENTRAL, 20, 760, 2, "Пн-Пт 08:00-20:00, Сб-Вс 09:00-18:00", "Виноградова Л.М.", 1986, True),
    OfficeBlueprint("344056", "ОПС 344056", "Ростов-на-Дону", "ул. Белорусская, д. 199", 68.0, BuildingType.DETACHED, HeatingType.ELECTRIC, 4, 150, 1, "Пн-Пт 09:00-18:00, Сб 09:00-15:00", "Богданов В.Е.", 1991, False),
    OfficeBlueprint("344064", "ОПС 344064", "Ростов-на-Дону", "ул. Вавилова, д. 54", 175.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.GAS, 10, 385, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Воробьева С.К.", 1987, True),
    OfficeBlueprint("344068", "ОПС 344068", "Ростов-на-Дону", "пр-т Космонавтов, д. 15", 380.0, BuildingType.DETACHED, HeatingType.CENTRAL, 22, 810, 2, "Пн-Пт 08:00-20:00, Сб-Вс 09:00-18:00", "Зайцев М.О.", 1984, True),
    OfficeBlueprint("344079", "ОПС 344079", "Ростов-на-Дону", "ул. Нансена, д. 146", 45.0, BuildingType.DETACHED, HeatingType.ELECTRIC, 3, 115, 1, "Пн-Пт 09:00-17:00, Сб 09:00-14:00", "Орлова Н.В.", 1993, False),
    OfficeBlueprint("344082", "ОПС 344082", "Ростов-на-Дону", "ул. Красноармейская, д. 68", 205.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 12, 490, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Макарова Ю.Г.", 1977, True, "Ростовская область", "Панель ж/б", True, False),
    OfficeBlueprint("344092", "ОПС 344092", "Ростов-на-Дону", "б-р Комарова, д. 28", 275.0, BuildingType.DETACHED, HeatingType.CENTRAL, 15, 580, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Андреев С.И.", 1988, True, "Ростовская область", None, None, False),
    # Мурманская область (Крайний Север — эталонная климат-эффективность по ГСОП)
    OfficeBlueprint("183038", "ОПС 183038 (Мурманск-Центр)", "Мурманск", "пр-т Ленина, д. 82", 320.0, BuildingType.DETACHED, HeatingType.CENTRAL, 18, 620, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Северова О.И.", 1975, True, "Мурманская область", "Кирпич утеплённый", True, True),
    OfficeBlueprint("183032", "ОПС 183032 (Мурманск-Юг)", "Мурманск", "ул. Кольская, д. 14", 165.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 10, 340, 1, "Пн-Пт 09:00-19:00, Сб 09:00-16:00", "Белов А.П.", 1982, True, "Мурманская область", "Панель ж/б", True, True),
    OfficeBlueprint("184209", "ОПС 184209 (Апатиты)", "Апатиты", "ул. Ферсмана, д. 26", 140.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 8, 280, 1, "Пн-Пт 09:00-18:00, Сб 09:00-15:00", "Крылова М.Н.", 1984, True, "Мурманская область", None, None, False),
    OfficeBlueprint("184511", "ОПС 184511 (Мончегорск)", "Мончегорск", "пр-т Металлургов, д. 34", 150.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 9, 260, 1, "Пн-Пт 09:00-18:00, Сб 09:00-15:00", "Арктический С.В.", 1979, True, "Мурманская область", "Кирпич утеплённый", True, True),
    # Калининградская область (Запад — энергоэффективный кластер)
    OfficeBlueprint("236000", "ОПС 236000 (Калининград-Центр)", "Калининград", "пр-т Мира, д. 18", 285.0, BuildingType.DETACHED, HeatingType.CENTRAL, 16, 610, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Балтийская Е.А.", 1964, True, "Калининградская область", "Кирпич", True, True),
    OfficeBlueprint("236022", "ОПС 236022 (Калининград-Север)", "Калининград", "ул. Горького, д. 96", 155.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.GAS, 9, 340, 1, "Пн-Пт 09:00-19:00, Сб 09:00-16:00", "Западный Р.Н.", 1988, True, "Калининградская область", "Газобетон", True, True),
    OfficeBlueprint("238560", "ОПС 238560 (Светлогорск)", "Светлогорск", "ул. Ленина, д. 22", 110.0, BuildingType.DETACHED, HeatingType.GAS, 6, 230, 1, "Пн-Пт 09:00-18:00, Сб 09:00-15:00", "Морская О.В.", 1990, False, "Калининградская область", None, True, False),
    # Санкт-Петербург
    OfficeBlueprint("190000", "ОПС 190000 (Главпочтамт СПб)", "Санкт-Петербург", "ул. Почтамтская, д. 9", 490.0, BuildingType.DETACHED, HeatingType.CENTRAL, 32, 1150, 3, "Пн-Вс 08:00-20:00", "Невский В.С.", 1958, True, "Санкт-Петербург", "Кирпич", True, False),
    OfficeBlueprint("197110", "ОПС 197110 (Петроградская)", "Санкт-Петербург", "Большой пр-т П.С., д. 44", 190.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 12, 480, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Соловьева Е.К.", 1969, False, "Санкт-Петербург", None, True, False),
    OfficeBlueprint("191186", "ОПС 191186 (Невский пр-т)", "Санкт-Петербург", "Невский пр-т, д. 70", 240.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 15, 690, 1, "Пн-Вс 08:00-20:00", "Петрова Д.И.", 1954, True, "Санкт-Петербург", "Кирпич", True, True),
    OfficeBlueprint("196084", "ОПС 196084 (Московский р-н СПб)", "Санкт-Петербург", "Московский пр-т, д. 103", 175.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 11, 410, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Смирнов П.К.", 1977, True, "Санкт-Петербург", "Панель ж/б", True, False),
    # Москва
    OfficeBlueprint("101000", "ОПС 101000 (Московский почтамт)", "Москва", "ул. Мясницкая, д. 26", 540.0, BuildingType.DETACHED, HeatingType.CENTRAL, 36, 1420, 3, "Пн-Вс 08:00-21:00", "Тверской И.А.", 1962, True, "Москва", "Кирпич", True, True),
    OfficeBlueprint("119019", "ОПС 119019 (Арбат)", "Москва", "ул. Новый Арбат, д. 15", 220.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 14, 670, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Рябова А.Д.", 1978, True, "Москва", "Монолит", True, True),
    OfficeBlueprint("125009", "ОПС 125009 (Тверская)", "Москва", "ул. Тверская, д. 9", 180.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 12, 590, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Власов К.М.", 1971, True, "Москва", "Кирпич", True, False),
    OfficeBlueprint("109012", "ОПС 109012 (Китай-город)", "Москва", "ул. Ильинка, д. 11", 260.0, BuildingType.DETACHED, HeatingType.CENTRAL, 16, 780, 2, "Пн-Вс 08:00-20:00", "Григорьева Л.С.", 1968, True, "Москва", "Кирпич", True, True),
    # Воронежская область
    OfficeBlueprint("394000", "ОПС 394000 (Воронеж-Главный)", "Воронеж", "пр-т Революции, д. 25", 330.0, BuildingType.DETACHED, HeatingType.CENTRAL, 19, 710, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Черноземцев А.В.", 1967, True, "Воронежская область", "Кирпич", True, False),
    OfficeBlueprint("394036", "ОПС 394036 (Воронеж-Центр)", "Воронеж", "ул. Плехановская, д. 18", 165.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 10, 410, 1, "Пн-Пт 08:00-20:00, Сб 09:00-17:00", "Ильина М.С.", 1980, False, "Воронежская область", None, None, False),
    OfficeBlueprint("394018", "ОПС 394018 (Воронеж-Левобережный)", "Воронеж", "Ленинский пр-т, д. 94", 195.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.GAS, 11, 450, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Дмитриев О.Н.", 1986, True, "Воронежская область", "Панель ж/б", True, False),
    # Краснодарский край (Сочи — контрастный пример перетопа в тёплом климате!)
    OfficeBlueprint("354000", "ОПС 354000 (Сочи-Центр)", "Сочи", "ул. Воровского, д. 1/2", 115.0, BuildingType.DETACHED, HeatingType.CENTRAL, 8, 390, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Черноморская И.В.", 1970, False, "Краснодарский край", "Панель ж/б", False, False),
    OfficeBlueprint("354065", "ОПС 354065 (Сочи-Адлер)", "Сочи", "ул. Ленина, д. 54", 195.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.GAS, 11, 470, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Ковалев С.А.", 1989, True, "Краснодарский край", "Монолит", True, True),
    OfficeBlueprint("350000", "ОПС 350000 (Краснодар-Главпочтамт)", "Краснодар", "ул. Красная, д. 56", 420.0, BuildingType.DETACHED, HeatingType.CENTRAL, 25, 910, 3, "Пн-Вс 08:00-20:00", "Кубанская Н.В.", 1965, True, "Краснодарский край", "Кирпич", True, False),
    OfficeBlueprint("353900", "ОПС 353900 (Новороссийск)", "Новороссийск", "ул. Советов, д. 36", 210.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 13, 520, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Морской Д.П.", 1976, True, "Краснодарский край", None, True, False),
    # Нижегородская область
    OfficeBlueprint("603000", "ОПС 603000 (Нижний Новгород-Главный)", "Нижний Новгород", "пл. Максима Горького, д. 4", 360.0, BuildingType.DETACHED, HeatingType.CENTRAL, 21, 790, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Волжский А.Г.", 1971, True, "Нижегородская область", "Кирпич", True, True),
    OfficeBlueprint("603005", "ОПС 603005 (Нижний Новгород-Кремль)", "Нижний Новгород", "ул. Большая Покровская, д. 28", 185.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 11, 480, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Окатова Е.В.", 1963, True, "Нижегородская область", "Кирпич", True, True),
    OfficeBlueprint("603105", "ОПС 603105 (Нижний Новгород-Советский)", "Нижний Новгород", "ул. Ванеева, д. 25", 150.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 9, 350, 1, "Пн-Пт 09:00-19:00, Сб 09:00-16:00", "Тихонова С.И.", 1984, False, "Нижегородская область", None, None, False),
    # Республика Татарстан
    OfficeBlueprint("420111", "ОПС 420111 (Казань-Центр)", "Казань", "ул. Кремлёвская, д. 8", 295.0, BuildingType.DETACHED, HeatingType.CENTRAL, 17, 710, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Сафина Л.Р.", 1976, True, "Республика Татарстан", "Кирпич", True, True),
    OfficeBlueprint("420066", "ОПС 420066 (Казань-Московский)", "Казань", "пр-т Ямашева, д. 37", 170.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 10, 420, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Галимов Р.Ф.", 1986, True, "Республика Татарстан", None, None, False),
    OfficeBlueprint("423800", "ОПС 423800 (Набережные Челны)", "Набережные Челны", "пр-т Мира, д. 52", 245.0, BuildingType.DETACHED, HeatingType.CENTRAL, 14, 560, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Камалова Г.Ш.", 1981, True, "Республика Татарстан", "Панель ж/б", True, True),
    OfficeBlueprint("420015", "ОПС 420015 (Казань-Вахитовский)", "Казань", "ул. Карла Маркса, д. 41", 160.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 10, 390, 1, "Пн-Пт 08:00-20:00, Сб 09:00-17:00", "Нуриев А.Т.", 1974, True, "Республика Татарстан", "Кирпич", True, True),
    # Самарская область
    OfficeBlueprint("443099", "ОПС 443099 (Самара-Главпочтамт)", "Самара", "ул. Ленинградская, д. 24", 375.0, BuildingType.DETACHED, HeatingType.CENTRAL, 22, 810, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Жигулев В.М.", 1961, True, "Самарская область", "Кирпич", True, False),
    OfficeBlueprint("443010", "ОПС 443010 (Самара-Центр)", "Самара", "ул. Куйбышева, д. 88", 180.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 11, 430, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Степанова О.Е.", 1973, False, "Самарская область", None, True, False),
    OfficeBlueprint("445020", "ОПС 445020 (Тольятти)", "Тольятти", "ул. Ленинградская, д. 45", 225.0, BuildingType.DETACHED, HeatingType.CENTRAL, 13, 510, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Автозаводцев И.С.", 1979, True, "Самарская область", "Панель ж/б", True, False),
    # Свердловская область
    OfficeBlueprint("620014", "ОПС 620014 (Екатеринбург-Главный)", "Екатеринбург", "пр-т Ленина, д. 39", 410.0, BuildingType.DETACHED, HeatingType.CENTRAL, 24, 880, 3, "Пн-Пт 08:00-20:00, Сб-Вс 09:00-18:00", "Уральский Д.В.", 1966, True, "Свердловская область", "Кирпич", True, False),
    OfficeBlueprint("620144", "ОПС 620144 (Екатеринбург-Юг)", "Екатеринбург", "ул. 8 Марта, д. 127", 155.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 9, 360, 1, "Пн-Пт 09:00-19:00, Сб 09:00-16:00", "Мельникова Н.А.", 1983, False, "Свердловская область", None, None, False),
    OfficeBlueprint("622001", "ОПС 622001 (Нижний Тагил)", "Нижний Тагил", "пр-т Ленина, д. 28", 215.0, BuildingType.DETACHED, HeatingType.CENTRAL, 13, 490, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Демидов П.А.", 1972, True, "Свердловская область", "Кирпич", True, False),
    OfficeBlueprint("620075", "ОПС 620075 (Екатеринбург-Восток)", "Екатеринбург", "ул. Малышева, д. 71", 175.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 10, 420, 1, "Пн-Пт 08:00-20:00, Сб 09:00-17:00", "Бажова Т.Л.", 1980, True, "Свердловская область", "Панель ж/б", True, True),
    # Новосибирская область
    OfficeBlueprint("630099", "ОПС 630099 (Новосибирск-Центр)", "Новосибирск", "ул. Советская, д. 33", 350.0, BuildingType.DETACHED, HeatingType.CENTRAL, 21, 790, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Сибиряков Е.Н.", 1973, True, "Новосибирская область", "Панель ж/б", True, False),
    OfficeBlueprint("630087", "ОПС 630087 (Новосибирск-Левобережный)", "Новосибирск", "пр-т Карла Маркса, д. 22", 160.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 10, 390, 1, "Пн-Пт 08:00-20:00, Сб 09:00-17:00", "Коновалова Т.С.", 1985, False, "Новосибирская область", None, False, False),
    OfficeBlueprint("630090", "ОПС 630090 (Академгородок)", "Новосибирск", "Морской пр-т, д. 16", 205.0, BuildingType.DETACHED, HeatingType.CENTRAL, 12, 460, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Лаврентьев В.И.", 1968, True, "Новосибирская область", "Кирпич утеплённый", True, True),
    OfficeBlueprint("633010", "ОПС 633010 (Бердск)", "Бердск", "ул. Ленина, д. 38", 135.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 8, 290, 1, "Пн-Пт 09:00-19:00, Сб 09:00-16:00", "Обская Н.П.", 1982, False, "Новосибирская область", None, None, False),
    # Красноярский край
    OfficeBlueprint("660049", "ОПС 660049 (Красноярск-Главпочтамт)", "Красноярск", "пр-т Мира, д. 102", 340.0, BuildingType.DETACHED, HeatingType.CENTRAL, 20, 740, 2, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Енисейский С.В.", 1969, True, "Красноярский край", "Кирпич", True, False),
    OfficeBlueprint("660021", "ОПС 660021 (Красноярск-Железнодорожный)", "Красноярск", "ул. Бограда, д. 114", 165.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 10, 380, 1, "Пн-Пт 08:00-20:00, Сб 09:00-17:00", "Тайгина О.А.", 1981, True, "Красноярский край", "Панель ж/б", True, True),
    OfficeBlueprint("660077", "ОПС 660077 (Красноярск-Взлётка)", "Красноярск", "ул. Весны, д. 15", 190.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 11, 440, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Саянов К.Р.", 1992, False, "Красноярский край", None, None, False),
    # Приморский край (Дальний Восток)
    OfficeBlueprint("690090", "ОПС 690090 (Владивосток-Главпочтамт)", "Владивосток", "ул. Светланская, д. 41", 390.0, BuildingType.DETACHED, HeatingType.CENTRAL, 23, 830, 3, "Пн-Вс 08:00-20:00", "Тихоокеанский М.А.", 1960, False, "Приморский край", "Кирпич", True, False),
    OfficeBlueprint("690001", "ОПС 690001 (Владивосток-Центр)", "Владивосток", "Океанский пр-т, д. 19", 180.0, BuildingType.RESIDENTIAL_GROUND, HeatingType.CENTRAL, 11, 420, 1, "Пн-Пт 08:00-20:00, Сб 09:00-18:00", "Приморская Е.Д.", 1978, True, "Приморский край", "Панель ж/б", True, False),
    OfficeBlueprint("692519", "ОПС 692519 (Уссурийск)", "Уссурийск", "ул. Ленина, д. 82", 145.0, BuildingType.DETACHED, HeatingType.ELECTRIC, 8, 310, 1, "Пн-Пт 09:00-19:00, Сб 09:00-16:00", "Восточный П.Н.", 1984, False, "Приморский край", None, None, False),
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
        recommendation_text=(
            "Провести ревизию вводного вентиля, бачков санузла и установить датчики протечки; "
            "устранение скрытой утечки вернёт расход ХВС к медиане кластера."
        ),
        equipment_category=EquipmentCategory.METERING,
        priority=TicketPriority.HIGH,
        assignee="Иванов С.П. (инженер-сантехник)",
        contractor_name="ООО «ДонВодоСервис»",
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
        recommendation_text=(
            "Заменить реле терморегулятора электрокотла и настроить программируемый недельный "
            "график снижения температуры на 4 °C в нерабочие часы и выходные."
        ),
        equipment_category=EquipmentCategory.HEATING,
        priority=TicketPriority.HIGH,
        assignee="Петров А.В. (инженер-энергетик)",
        contractor_name="ООО «ЮгЭлектроМонтаж»",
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
        recommendation_text=(
            "Выполнить промывку и замену привода трёхходового клапана ИТП, откалибровать "
            "погодозависимый контроллер по температурному графику."
        ),
        equipment_category=EquipmentCategory.HEATING,
        priority=TicketPriority.HIGH,
        assignee="Козлов Д.Н. (инженер-теплотехник)",
        contractor_name="АО «РостовТеплоНаладка»",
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
        recommendation_text=(
            "Очистить теплообменники сплит-системы, заменить неисправные фотореле и "
            "перевести освещение складской зоны на светодиодные светильники с датчиками движения."
        ),
        equipment_category=EquipmentCategory.HVAC,
        priority=TicketPriority.MEDIUM,
        assignee="Сидоров М.И. (инженер ЭОМ)",
        contractor_name="ООО «КлиматЭнергоЮг»",
    ),
    ("354000", ResourceType.HEATING): AnomalySpec(
        postal_code="354000",
        resource_type=ResourceType.HEATING,
        multiplier=1.85,
        reason="Критический перетоп в тёплом климате (+85% к ГСОП-норме): открытые окна и отсутствие ПЗА на вводе ИТП",
        ticket_title="Перетоп и утечка тепла в ОПС 354000 Сочи (+85% к ГСОП)",
        ticket_description=(
            "[heating] При малой площади 115 м² и мягкой погоде (+11 °C) отделение расходует тепло "
            "на 85% выше климато-нормализованной нормы (хуже северных отделений Мурманска). "
            "Вероятно отсутствие балансировки стояков и перетоп без погодозависимой автоматики."
        ),
        recommendation_text=(
            "Установить погодозависимый контроллер ИТП (ПЗА) и прикрыть балансировочный вентиль; "
            "окупаемость оборудования составит менее 10 месяцев."
        ),
        equipment_category=EquipmentCategory.HEATING,
        priority=TicketPriority.HIGH,
        assignee="Оператор ОПС 354000",
        contractor_name="ООО «ЮгТеплоКонтроль»",
    ),
    ("630099", ResourceType.HEATING): AnomalySpec(
        postal_code="630099",
        resource_type=ResourceType.HEATING,
        multiplier=1.48,
        reason="Перерасход тепла в ОПС 630099 Новосибирск (+48% к ГСОП-кластеру): разгерметизация входной группы",
        ticket_title="Потери тепла через входную группу ОПС 630099 Новосибирск (+48%)",
        ticket_description=(
            "[heating] Удельный расход тепла на 1 м²·ГСОП превысил медиану сибирского кластера на 48%. "
            "Требуется регулировка доводчиков тамбура и настройка узла подмеса ИТП."
        ),
        recommendation_text=(
            "Утеплить тамбур, восстановить работу тепловой завесы и внедрить контроллер ПЗА."
        ),
        equipment_category=EquipmentCategory.HEATING,
        priority=TicketPriority.HIGH,
        assignee="Оператор ОПС 630099",
        contractor_name="АО «СибТеплоСервис»",
    ),
    ("190000", ResourceType.ELECTRICITY): AnomalySpec(
        postal_code="190000",
        resource_type=ResourceType.ELECTRICITY,
        multiplier=1.24,
        reason="Повышенное ночное электропотребление в ОПС 190000 СПб (+24%): требуется настройка графика освещения",
        ticket_title="Ревизия ночных нагрузок освещения ОПС 190000 СПб (+24%)",
        ticket_description=(
            "[electricity] Зафиксирован умеренный перерасход (+24%) в нерабочие часы исторического здания."
        ),
        recommendation_text=(
            "Внедрить реле времени на витринное и коридорное освещение."
        ),
        equipment_category=EquipmentCategory.LIGHTING,
        priority=TicketPriority.MEDIUM,
        assignee="Оператор ОПС 190000",
        contractor_name="ООО «НеваЭлектро»",
    ),
    ("620014", ResourceType.HEATING): AnomalySpec(
        postal_code="620014",
        resource_type=ResourceType.HEATING,
        multiplier=1.22,
        reason="Повышенный расход тепла в ОПС 620014 Екатеринбург (+22%): износ арматуры ИТП",
        ticket_title="Регулировка ИТП ОПС 620014 Екатеринбург (+22%)",
        ticket_description=(
            "[heating] Отклонение от кластерной ГСОП-нормы +22% в переходный период."
        ),
        recommendation_text=(
            "Выполнить промывку теплообменника и установить погодный контроллер ПЗА."
        ),
        equipment_category=EquipmentCategory.HEATING,
        priority=TicketPriority.MEDIUM,
        assignee="Оператор ОПС 620014",
        contractor_name="ООО «УралТеплоНаладка»",
    ),
    ("690090", ResourceType.HEATING): AnomalySpec(
        postal_code="690090",
        resource_type=ResourceType.HEATING,
        multiplier=1.52,
        reason="Критический перерасход тепла во Владивостоке ОПС 690090 (+52% к ГСОП-кластеру): продувание фасада и сбой узла ИТП",
        ticket_title="Перерасход тепла и сбой ИТП ОПС 690090 Владивосток (+52%)",
        ticket_description=(
            "[heating] В условиях высокой влажности и ветровой нагрузки зафиксировано превышение "
            "теплопотребления на 52% к ГСОП-норме. Требуется наладка ИТП и установка ПЗА."
        ),
        recommendation_text=(
            "Установить погодозависимую автоматику (ПЗА) и герметизировать входную группу."
        ),
        equipment_category=EquipmentCategory.HEATING,
        priority=TicketPriority.HIGH,
        assignee="Оператор ОПС 690090",
        contractor_name="ООО «ДальТеплоСервис»",
    ),
    ("443099", ResourceType.ELECTRICITY): AnomalySpec(
        postal_code="443099",
        resource_type=ResourceType.ELECTRICITY,
        multiplier=1.26,
        reason="Умеренный перерасход электроэнергии в ОПС 443099 Самара (+26%): круглосуточная работа вентиляции",
        ticket_title="Регулировка графика вентиляции ОПС 443099 Самара (+26%)",
        ticket_description=(
            "[electricity] Превышение базовой линии на 26% за счёт отсутствия ночного снижения мощности приточной установки."
        ),
        recommendation_text=(
            "Настроить таймер приточной вентиляции по графику работы отделения."
        ),
        equipment_category=EquipmentCategory.HVAC,
        priority=TicketPriority.MEDIUM,
        assignee="Оператор ОПС 443099",
        contractor_name="ООО «ВолгаКлиматСервис»",
    ),
    ("660049", ResourceType.HEATING): AnomalySpec(
        postal_code="660049",
        resource_type=ResourceType.HEATING,
        multiplier=1.25,
        reason="Повышенный расход тепла в ОПС 660049 Красноярск (+25% к ГСОП): требуется балансировка стояков",
        ticket_title="Балансировка отопления ОПС 660049 Красноярск (+25%)",
        ticket_description=(
            "[heating] Отклонение от сибирской ГСОП-нормы +25% из-за разбалансировки контуров отопления."
        ),
        recommendation_text=(
            "Выполнить гидравлическую балансировку стояков и установить датчики температуры обратной воды."
        ),
        equipment_category=EquipmentCategory.HEATING,
        priority=TicketPriority.MEDIUM,
        assignee="Оператор ОПС 660049",
        contractor_name="ООО «ЕнисейТеплоКонтроль»",
    ),
    ("394000", ResourceType.COLD_WATER): AnomalySpec(
        postal_code="394000",
        resource_type=ResourceType.COLD_WATER,
        multiplier=1.23,
        reason="Умеренное превышение расхода ХВС в ОПС 394000 Воронеж (+23%): подтекание арматуры санузла",
        ticket_title="Ревизия арматуры ХВС ОПС 394000 Воронеж (+23%)",
        ticket_description=(
            "[cold_water] Расход холодной воды превысил кластерную норму на 23%. Требуется проверка запорной арматуры."
        ),
        recommendation_text=(
            "Заменить прокладки и арматуру смывных бачков, проверить плотность закрытия вводного вентиля."
        ),
        equipment_category=EquipmentCategory.METERING,
        priority=TicketPriority.MEDIUM,
        assignee="Оператор ОПС 394000",
        contractor_name="ООО «ВоронежВодоСервис»",
    ),
}

REFERENCE_ITEMS_DATA: list[tuple[ReferenceCategory, str, str, dict[str, Any]]] = [
    # office_type
    (ReferenceCategory.OFFICE_TYPE, "detached", "Отдельно стоящее здание", {"heat_loss_coeff": 1.15}),
    (ReferenceCategory.OFFICE_TYPE, "residential_ground", "1-й этаж жилого дома", {"heat_loss_coeff": 0.92}),
    (ReferenceCategory.OFFICE_TYPE, "mall_point", "Отделение в ТЦ / МФЦ", {"heat_loss_coeff": 0.85}),
    # equipment_type
    (ReferenceCategory.EQUIPMENT_TYPE, "heating", "Теплоэнергетическое оборудование (ИТП/котлы)", {"service_interval_days": 365}),
    (ReferenceCategory.EQUIPMENT_TYPE, "hvac", "Вентиляция и кондиционирование (HVAC)", {"service_interval_days": 180}),
    (ReferenceCategory.EQUIPMENT_TYPE, "metering", "Приборы учёта энергоресурсов", {"service_interval_days": 365}),
    (ReferenceCategory.EQUIPMENT_TYPE, "lighting", "Системы освещения и автоматики", {"service_interval_days": 365}),
    # resource_type
    (ReferenceCategory.RESOURCE_TYPE, "electricity", "Электроэнергия", {"unit": "кВт·ч", "default_tariff_rub": 7.85}),
    (ReferenceCategory.RESOURCE_TYPE, "heating", "Тепловая энергия", {"unit": "Гкал", "default_tariff_rub": 2890.0}),
    (ReferenceCategory.RESOURCE_TYPE, "cold_water", "Холодное водоснабжение (ХВС)", {"unit": "м³", "default_tariff_rub": 58.40}),
    (ReferenceCategory.RESOURCE_TYPE, "gas", "Природный газ", {"unit": "м³", "default_tariff_rub": 8.45}),
    # work_type
    (ReferenceCategory.WORK_TYPE, "cleaning", "Уборка и санитарное содержание", {"sla_days": 7}),
    (ReferenceCategory.WORK_TYPE, "maintenance", "Плановое техническое обслуживание (ТО)", {"sla_days": 14}),
    (ReferenceCategory.WORK_TYPE, "meter_verification", "Поверка приборов учёта", {"sla_days": 30}),
    (ReferenceCategory.WORK_TYPE, "repair", "Аварийный и текущий ремонт", {"sla_days": 3}),
]

CUSTOM_FIELDS_DATA: list[tuple[CustomFieldEntityType, str, str, CustomFieldType, bool]] = [
    (
        CustomFieldEntityType.OFFICE,
        "wall_material",
        "Материал стен здания",
        CustomFieldType.TEXT,
        False,
    ),
    (
        CustomFieldEntityType.OFFICE,
        "has_cameras",
        "Наличие камер видеонаблюдения",
        CustomFieldType.BOOLEAN,
        False,
    ),
    (
        CustomFieldEntityType.OFFICE,
        "has_pza",
        "Установлена погодозависимая автоматика (ПЗА)",
        CustomFieldType.BOOLEAN,
        False,
    ),
    (
        CustomFieldEntityType.OFFICE,
        "air_curtains_count",
        "Количество тепловых завес / кондиционеров, шт.",
        CustomFieldType.NUMBER,
        False,
    ),
    (CustomFieldEntityType.OFFICE, "energy_audit_passed", "Пройден энергоаудит (261-ФЗ)", CustomFieldType.BOOLEAN, False),
    (CustomFieldEntityType.OFFICE, "last_audit_date", "Дата последнего энергоаудита", CustomFieldType.DATE, False),
    (CustomFieldEntityType.OFFICE, "energy_class", "Класс энергоэффективности здания", CustomFieldType.TEXT, False),
    (CustomFieldEntityType.EQUIPMENT, "manufacturer", "Производитель оборудования", CustomFieldType.TEXT, False),
    (CustomFieldEntityType.EQUIPMENT, "warranty_until", "Гарантия до", CustomFieldType.DATE, False),
]


def get_last_12_month_dates(reference_date: date | None = None) -> list[date]:
    """Return 12 consecutive monthly reading dates (25th of each month) ending with the latest month."""
    today = reference_date or date.today()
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
        base_kwh = blueprint.area_sqm * 8.5 + blueprint.staff_count * 45.0
        winter_factor = 1.0
        if month_num in (11, 12, 1, 2, 3):
            winter_factor += 0.22
            if blueprint.heating_type == HeatingType.ELECTRIC:
                heating_hdd = max(0.0, 18.0 - outside_temp_c)
                base_kwh += blueprint.area_sqm * heating_hdd * 0.85
        summer_factor = 1.28 if month_num in (6, 7, 8) else 1.0
        return round(base_kwh * winter_factor * summer_factor * noise, 2)

    if resource_type == ResourceType.COLD_WATER:
        base_m3 = (
            blueprint.staff_count * 1.45
            + blueprint.daily_traffic * 0.018
            + blueprint.area_sqm * 0.025
        )
        summer_bump = 1.12 if month_num in (6, 7, 8) else 1.0
        return round(base_m3 * summer_bump * noise, 2)

    if resource_type == ResourceType.HEATING:
        # In northern regions (outside_temp_c < 8°C), heating runs even in May/September
        if month_num in (6, 7, 8) or (month_num in (5, 9) and outside_temp_c >= 8.0):
            return 0.0
        heating_hdd = max(2.0, 18.0 - outside_temp_c)
        building_factor = (
            1.15 if blueprint.building_type == BuildingType.DETACHED else 0.92
        )
        system_factor = 1.0 if blueprint.heating_type == HeatingType.CENTRAL else 0.35
        pza_factor = 0.84 if blueprint.has_pza else 1.0
        gcal = (
            blueprint.area_sqm
            * heating_hdd
            * 0.0022
            * building_factor
            * system_factor
            * pza_factor
            * noise
        )
        return round(max(0.2, gcal), 2)

    if resource_type == ResourceType.GAS:
        if month_num in (5, 6, 7, 8, 9):
            # Minimal standby / hot water gas usage
            return round(blueprint.area_sqm * 0.12 * noise, 2)
        heating_hdd = max(2.0, 18.0 - outside_temp_c)
        gas_m3 = blueprint.area_sqm * heating_hdd * 0.28 * noise
        return round(max(12.0, gas_m3), 2)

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
        (heating_name, EquipmentCategory.HEATING, rng.randint(4, 11), "Danfoss / BAXI"),
        (
            "Сплит-система и приточная вентиляция клиентского зала",
            EquipmentCategory.HVAC,
            rng.randint(2, 8),
            "Ballu / Daikin",
        ),
        (
            "Комплексный узел учёта энергоресурсов (Меркурий / ВСХН)",
            EquipmentCategory.METERING,
            rng.randint(2, 7),
            "Инкотекс Меркурий",
        ),
        (
            "Система освещения операционного зала и зоны сортировки",
            EquipmentCategory.LIGHTING,
            rng.randint(3, 9),
            "Световые Технологии",
        ),
    ]

    equipment_list: list[Equipment] = []
    for name, category, age_years, manufacturer in specs:
        install_date = today - timedelta(days=age_years * 365 + rng.randint(10, 180))
        days_since_maint = rng.randint(45, 340)
        last_maint = today - timedelta(days=days_since_maint)
        next_maint = last_maint + timedelta(days=365)
        wear_percent = min(96, max(12, age_years * 8 + rng.randint(0, 14)))
        warranty_until = (install_date + timedelta(days=3 * 365)).isoformat()

        equipment_list.append(
            Equipment(
                office_id=office_id,
                name=name,
                category=category,
                install_date=install_date,
                last_maintenance_date=last_maint,
                next_maintenance_date=next_maint,
                wear_percent=wear_percent,
                custom_fields={
                    "manufacturer": manufacturer,
                    "warranty_until": warranty_until,
                },
            )
        )
    return equipment_list


async def _seed_references_and_custom_fields(session: Any) -> tuple[int, int]:
    """Idempotently seed ReferenceItem and CustomFieldDefinition records."""
    existing_refs = {
        (item.category, item.code)
        for item in (await session.scalars(select(ReferenceItem))).all()
    }
    created_refs = 0
    for category, code, name, meta_json in REFERENCE_ITEMS_DATA:
        if (category, code) not in existing_refs:
            session.add(
                ReferenceItem(
                    category=category,
                    code=code,
                    name=name,
                    meta_json=meta_json,
                    is_active=True,
                )
            )
            created_refs += 1

    # Remove legacy static year_built from editable custom field definitions if present
    legacy_year_built = (
        await session.scalars(
            select(CustomFieldDefinition).where(
                CustomFieldDefinition.entity_type == CustomFieldEntityType.OFFICE,
                CustomFieldDefinition.field_key == "year_built",
            )
        )
    ).all()
    for legacy_def in legacy_year_built:
        await session.delete(legacy_def)

    existing_fields = {
        (item.entity_type, item.field_key)
        for item in (await session.scalars(select(CustomFieldDefinition))).all()
    }
    created_fields = 0
    for entity_type, field_key, label, field_type, is_required in CUSTOM_FIELDS_DATA:
        if (entity_type, field_key) not in existing_fields:
            session.add(
                CustomFieldDefinition(
                    entity_type=entity_type,
                    field_key=field_key,
                    label=label,
                    field_type=field_type,
                    is_required=is_required,
                )
            )
            created_fields += 1

    return created_refs, created_fields


async def _seed_demo_users(session: Any, offices_by_code: dict[str, Office]) -> int:
    """Idempotently seed 4 focused RBAC demo users (merging local engineer into office_staff)."""
    existing_users = {
        u.username: u
        for u in (await session.scalars(select(User))).all()
    }
    main_office = offices_by_code.get("344000")
    pilot_office = offices_by_code.get("344010")

    # Deactivate legacy separate maintenance_lead so demo focuses on 4 crisp roles
    if "maintenance_lead" in existing_users:
        existing_users["maintenance_lead"].is_active = False

    demo_specs = [
        (
            "staff_344010",
            "Кузнецова Анна Сергеевна",
            "staff.344010@pochta-energo.ru",
            UserRole.OFFICE_STAFF,
            "Оператор ОПС 344010 (ввод показаний и локальное ТО)",
            pilot_office.id if pilot_office else None,
        ),
        (
            "head_344000",
            "Смирнова Елена Викторовна",
            "head.344000@pochta-energo.ru",
            UserRole.OFFICE_HEAD,
            "Начальник ОПС 344000 (Главпочтамт)",
            main_office.id if main_office else None,
        ),
        (
            "regional_director",
            "Громов Дмитрий Николаевич",
            "director.rostov@pochta-energo.ru",
            UserRole.REGIONAL_MANAGER,
            "Руководитель сети по энергоэффективности (РФ)",
            None,
        ),
        (
            "admin_system",
            "Морозов Игорь Олегович",
            "admin@pochta-energo.ru",
            UserRole.ADMIN,
            "Администратор платформы ПочтаЭнерго",
            None,
        ),
    ]

    created_users = 0
    for username, full_name, email, role, position, office_id in demo_specs:
        if username not in existing_users:
            session.add(
                User(
                    username=username,
                    full_name=full_name,
                    email=email,
                    role=role,
                    position=position,
                    office_id=office_id,
                    is_active=True,
                )
            )
            created_users += 1
        else:
            existing_users[username].position = position
            existing_users[username].is_active = True
    return created_users


async def _seed_stage2_work_schedules(
    session: Any,
    offices_by_code: dict[str, Office],
    today: date,
) -> int:
    """Idempotently add cleaning, meter verification, and repair schedule items."""
    existing_titles_by_office: set[tuple[int, str]] = {
        (ticket.office_id, ticket.title)
        for ticket in (await session.scalars(select(MaintenanceTicket))).all()
    }

    schedule_specs: list[dict[str, Any]] = [
        {
            "postal_code": "344000",
            "title": "Генеральная уборка клиентского зала и зоны сортировки",
            "description": "Регламентная еженедельная уборка помещений Главпочтамта (450 м²).",
            "ticket_type": TicketType.PLANNED,
            "work_type": WorkType.CLEANING,
            "priority": TicketPriority.LOW,
            "status": TicketStatus.DONE,
            "assignee": "Администратор АХЧ",
            "contractor_name": "ООО «Чистый Дом Юг»",
            "due_date": today - timedelta(days=2),
            "completed_at": datetime.now(timezone.utc) - timedelta(days=2),
            "completed_by_name": "Смирнова Елена Викторовна",
            "completed_by_role": "Начальник ОПС",
            "recommendation_text": "Совместить график уборки с рабочим освещением для исключения вечерних переработок ламп.",
            "estimated_savings_rub": 14500.0,
        },
        {
            "postal_code": "344000",
            "title": "Аномальный ночной расход электроэнергии в ОПС 344000 (+36%)",
            "description": (
                "[electricity] Критический перерасход электроэнергии (+36.0% к медиане кластера в текущем месяце). "
                "Учтён сезонный фактор (отопительный сезон) и тип отопления (центральное отопление): "
                "сравнение выполнено с медианным расходом аналогичных ОПС в текущем месяце. "
                "Заявка направлена на согласование начальнику ОПС перед выездом подрядчика."
            ),
            "ticket_type": TicketType.ANOMALY_AUTO,
            "work_type": WorkType.REPAIR,
            "priority": TicketPriority.HIGH,
            "status": TicketStatus.PENDING_APPROVAL,
            "assignee": "На согласовании у начальника ОПС",
            "contractor_name": "ООО «ЮгЭлектроМонтаж»",
            "due_date": today + timedelta(days=3),
            "completed_at": None,
            "recommendation_text": (
                "Проверить таймеры тепловых завес входной группы Главпочтамта и ночное освещение зала сортировки. "
                "Расчётный потенциал экономии: 148 000 ₽/год."
            ),
            "estimated_savings_rub": 148000.0,
        },
        {
            "postal_code": "344000",
            "title": "Перетоп в клиентском зале ОПС 344000 — отклонение графика ИТП (+32%)",
            "description": (
                "[heating] Зафиксирован повышенный расход тепловой энергии (+32.0% к медиане кластера в текущем месяце). "
                "Учтён сезонный фактор (отопительный сезон) и тип отопления (центральное отопление): "
                "сравнение выполнено с медианным расходом аналогичных ОПС в текущем месяце. "
                "Заявка направлена на согласование начальнику ОПС перед выездом подрядчика."
            ),
            "ticket_type": TicketType.ANOMALY_AUTO,
            "work_type": WorkType.REPAIR,
            "priority": TicketPriority.HIGH,
            "status": TicketStatus.PENDING_APPROVAL,
            "assignee": "На согласовании у начальника ОПС",
            "contractor_name": "АО «РостовТеплоНаладка»",
            "due_date": today + timedelta(days=2),
            "completed_at": None,
            "recommendation_text": (
                "Откалибровать погодный контроллер ИТП Главпочтамта и проверить клапан подмеса обратной линии. "
                "Расчётный потенциал экономии: 96 400 ₽/год."
            ),
            "estimated_savings_rub": 96400.0,
        },
        {
            "postal_code": "344000",
            "title": "Претензия РСО (штраф): недотоп и нарушение температурного графика в ОПС 344000",
            "description": (
                "[rso_penalty] [heating] Зафиксировано нарушение температурного графика подачи теплоносителя "
                "(факт подачи 74°C при температуре на улице -2°C, обратка 58°C). "
                "Сформирован акт-претензия в адрес РСО на перерасчёт и штрафную компенсацию по ПП РФ №354."
            ),
            "ticket_type": TicketType.PLANNED,
            "work_type": WorkType.REPAIR,
            "priority": TicketPriority.HIGH,
            "status": TicketStatus.OPEN,
            "assignee": "Смирнова Е.В. (Начальник ОПС 344000)",
            "contractor_name": "АО «Ростовские тепловые сети» (РСО)",
            "due_date": today + timedelta(days=10),
            "completed_at": None,
            "recommendation_text": (
                "Направить акт замера температуры подачи/обратки и требование перерасчёта в РСО; "
                "расчётная сумма возврата и штрафа: 42 500 ₽."
            ),
            "estimated_savings_rub": 42500.0,
        },
        {
            "postal_code": "344002",
            "title": "Плановая поверка электросчётчика Меркурий-230",
            "description": "Обязательная периодическая поверка прибора учёта электроэнергии по 102-ФЗ.",
            "ticket_type": TicketType.PLANNED,
            "work_type": WorkType.METER_VERIFICATION,
            "priority": TicketPriority.MEDIUM,
            "status": TicketStatus.NEW,
            "assignee": "Козлов Д.Н. (метролог)",
            "contractor_name": "ФБУ «Ростовский ЦСМ»",
            "due_date": today + timedelta(days=12),
            "completed_at": None,
            "recommendation_text": "Своевременная поверка предотвращает переход на расчёт по нормативу (+25% к счёту).",
            "estimated_savings_rub": 42000.0,
        },
        {
            "postal_code": "344011",
            "title": "Поверка счётчика газа и ТО газового котла BAXI",
            "description": "Ежегодная проверка герметичности газопровода и поверка газового счётчика.",
            "ticket_type": TicketType.PLANNED,
            "work_type": WorkType.METER_VERIFICATION,
            "priority": TicketPriority.HIGH,
            "status": TicketStatus.IN_PROGRESS,
            "assignee": "Соколов В.А. (инженер-газовщик)",
            "contractor_name": "ПАО «Газпром газораспределение Ростов-на-Дону»",
            "due_date": today + timedelta(days=7),
            "completed_at": None,
            "recommendation_text": "Регулировка горелки и поверка счётчика снижают перерасход газа в отопительный сезон до 12%.",
            "estimated_savings_rub": 28400.0,
        },
        {
            "postal_code": "344029",
            "title": "Регламентная уборка и очистка входных тепловых завес",
            "description": "Санитарная уборка зала и очистка фильтров тепловых завес от пыли.",
            "ticket_type": TicketType.PLANNED,
            "work_type": WorkType.CLEANING,
            "priority": TicketPriority.LOW,
            "status": TicketStatus.NEW,
            "assignee": "Завхоз ОПС 344029",
            "contractor_name": "ООО «Чистый Дом Юг»",
            "due_date": today + timedelta(days=5),
            "completed_at": None,
            "recommendation_text": "Чистые фильтры тепловых завес снижают теплопотери через входную группу на 8–10%.",
            "estimated_savings_rub": 18200.0,
        },
        {
            "postal_code": "344064",
            "title": "Поверка общедомового узла учёта ХВС",
            "description": "Истекает межповерочный интервал водосчётчика ВСХН-25.",
            "ticket_type": TicketType.PLANNED,
            "work_type": WorkType.METER_VERIFICATION,
            "priority": TicketPriority.MEDIUM,
            "status": TicketStatus.NEW,
            "assignee": "Иванов С.П. (инженер-сантехник)",
            "contractor_name": "ФБУ «Ростовский ЦСМ»",
            "due_date": today + timedelta(days=18),
            "completed_at": None,
            "recommendation_text": "Исключение повышающего коэффициента 1.5 за просроченную поверку водосчётчика.",
            "estimated_savings_rub": 19600.0,
        },
        {
            "postal_code": "344092",
            "title": "Модернизация освещения на LED с датчиками присутствия",
            "description": "Замена устаревших люминесцентных светильников в подсобных и складских помещениях.",
            "ticket_type": TicketType.PLANNED,
            "work_type": WorkType.REPAIR,
            "priority": TicketPriority.MEDIUM,
            "status": TicketStatus.NEW,
            "assignee": "Сидоров М.И. (инженер ЭОМ)",
            "contractor_name": "ООО «ЮгЭлектроМонтаж»",
            "due_date": today + timedelta(days=21),
            "completed_at": None,
            "recommendation_text": "Переход на LED и датчики движения сокращает потребление на освещение на 35–40%.",
            "estimated_savings_rub": 54000.0,
        },
    ]

    created = 0
    for spec in schedule_specs:
        office = offices_by_code.get(spec["postal_code"])
        if office is None:
            continue
        if (office.id, spec["title"]) in existing_titles_by_office:
            continue
        session.add(
            MaintenanceTicket(
                office_id=office.id,
                equipment_id=None,
                title=spec["title"],
                description=spec["description"],
                ticket_type=spec["ticket_type"],
                work_type=spec["work_type"],
                priority=spec["priority"],
                estimated_loss_per_day=0.0,
                estimated_savings_rub=spec["estimated_savings_rub"],
                recommendation_text=spec["recommendation_text"],
                status=spec["status"],
                assignee=spec["assignee"],
                contractor_name=spec["contractor_name"],
                scheduled_date=spec["due_date"],
                due_date=spec["due_date"],
                completed_at=spec["completed_at"],
                completed_by_name=spec.get("completed_by_name"),
                completed_by_role=spec.get("completed_by_role"),
            )
        )
        created += 1
    return created


async def seed_database() -> None:
    """Create tables if missing and seed/enrich hackathon data idempotently."""
    await init_db()

    async with AsyncSessionLocal() as session:
        rng = random.Random(42)
        today = date.today()
        reading_dates = get_last_12_month_dates(today)
        latest_date = reading_dates[-1]

        existing_offices_list = list(
            (
                await session.scalars(
                    select(Office).options(
                        selectinload(Office.meters).selectinload(Meter.readings),
                        selectinload(Office.equipment),
                        selectinload(Office.maintenance_tickets),
                    )
                )
            ).all()
        )
        offices_by_code: dict[str, Office] = {
            o.postal_code: o for o in existing_offices_list
        }

        created_offices = 0
        created_meters = 0
        created_readings = 0
        created_equipment = 0
        created_tickets = 0

        for idx, bp in enumerate(OFFICES_DATA, start=1):
            office = offices_by_code.get(bp.postal_code)
            audit_date = (today - timedelta(days=180 + idx * 12)).isoformat()
            energy_class = "B" if bp.energy_audit_passed else "C"
            air_curtains_default = max(1, round(bp.area_sqm / 110.0))
            default_custom_fields: dict[str, Any] = {
                "air_curtains_count": air_curtains_default,
                "energy_audit_passed": bp.energy_audit_passed,
                "last_audit_date": audit_date,
                "energy_class": energy_class,
                "has_pza": bp.has_pza,
            }
            if bp.wall_material is not None:
                default_custom_fields["wall_material"] = bp.wall_material
            if bp.has_cameras is not None:
                default_custom_fields["has_cameras"] = bp.has_cameras

            if office is None:
                office = Office(
                    postal_code=bp.postal_code,
                    name=bp.name,
                    region=bp.region,
                    city=bp.city,
                    address=bp.address,
                    area_sqm=bp.area_sqm,
                    building_type=bp.building_type,
                    heating_type=bp.heating_type,
                    staff_count=bp.staff_count,
                    daily_traffic=bp.daily_traffic,
                    floors=bp.floors,
                    year_built=bp.year_built,
                    working_hours=bp.working_hours,
                    responsible_person=bp.responsible_person,
                    photo_url=f"/images/offices/{bp.postal_code}.jpg",
                    custom_fields=default_custom_fields,
                )
                session.add(office)
                await session.flush()
                offices_by_code[bp.postal_code] = office
                created_offices += 1
                existing_meters_by_res: dict[ResourceType, Meter] = {}
                existing_equipment: list[Equipment] = []
                existing_tickets: list[MaintenanceTicket] = []
            else:
                # Enrich existing office idempotently: static year_built & editable operational custom_fields
                if office.year_built is None:
                    office.year_built = bp.year_built
                if office.responsible_person == "Начальник ОПС":
                    office.responsible_person = bp.responsible_person
                if office.floors == 1 and bp.floors > 1:
                    office.floors = bp.floors
                if not office.photo_url:
                    office.photo_url = f"/images/offices/{bp.postal_code}.jpg"
                current_cf = dict(office.custom_fields or {})
                cf_changed = False
                if "year_built" in current_cf:
                    current_cf.pop("year_built", None)
                    cf_changed = True
                if "air_curtains_count" not in current_cf:
                    current_cf["air_curtains_count"] = air_curtains_default
                    cf_changed = True
                for k, v in default_custom_fields.items():
                    if k not in current_cf:
                        current_cf[k] = v
                        cf_changed = True
                if cf_changed or not office.custom_fields:
                    office.custom_fields = current_cf
                office.working_hours = bp.working_hours
                existing_meters_by_res = {m.resource_type: m for m in office.meters}
                existing_equipment = list(office.equipment)
                existing_tickets = list(office.maintenance_tickets)

            # 1. Ensure office equipment exists
            if not existing_equipment:
                equipment_items = build_office_equipment(office.id, bp, rng, today)
                session.add_all(equipment_items)
                await session.flush()
                created_equipment += len(equipment_items)
                existing_equipment = equipment_items
            equipment_by_category = {item.category: item for item in existing_equipment}

            # 2. Ensure meters exist (3 base resources + GAS for gas-heated offices)
            required_resources = [
                ResourceType.ELECTRICITY,
                ResourceType.COLD_WATER,
                ResourceType.HEATING,
            ]
            if bp.heating_type == HeatingType.GAS:
                required_resources.append(ResourceType.GAS)

            for resource_type in required_resources:
                unit, tariff = TARIFFS_RUB[resource_type]
                prefix = {
                    ResourceType.ELECTRICITY: "EL",
                    ResourceType.COLD_WATER: "CW",
                    ResourceType.HEATING: "HT",
                    ResourceType.GAS: "GS",
                }[resource_type]

                meter = existing_meters_by_res.get(resource_type)
                if meter is None:
                    meter = Meter(
                        office_id=office.id,
                        resource_type=resource_type,
                        serial_number=f"{prefix}-{bp.postal_code}-{idx:03d}",
                        unit=unit,
                        tariff_rub=tariff,
                        next_verification_date=today + timedelta(days=90 + idx * 15),
                    )
                    session.add(meter)
                    await session.flush()
                    created_meters += 1
                    meter_readings: list[Reading] = []
                    existing_reading_dates: set[date] = set()
                else:
                    if meter.next_verification_date is None:
                        meter.next_verification_date = today + timedelta(days=90 + idx * 15)
                    meter_readings = list(meter.readings)
                    existing_reading_dates = {r.reading_date for r in meter_readings}
                    # Backfill anomaly_severity / deviation_pct on existing Stage-1 anomaly readings
                    anomaly_spec = ANOMALY_SPECS.get((bp.postal_code, resource_type))
                    for r in meter_readings:
                        if r.is_anomaly and r.anomaly_severity == AnomalySeverity.NORMAL:
                            r.anomaly_severity = AnomalySeverity.CRITICAL
                            if anomaly_spec is not None and r.deviation_pct is None:
                                r.deviation_pct = round(
                                    (anomaly_spec.multiplier - 1.0) * 100.0, 1
                                )

                existing_reading_months = {
                    (r.reading_date.year, r.reading_date.month) for r in meter_readings
                }
                if len(existing_reading_dates) >= 12 and (
                    latest_date.year,
                    latest_date.month,
                ) in existing_reading_months:
                    continue

                if meter_readings:
                    cumulative_value = max(
                        meter_readings, key=lambda r: r.reading_date
                    ).value
                else:
                    cumulative_value = {
                        ResourceType.ELECTRICITY: round(rng.uniform(45000, 180000), 2),
                        ResourceType.COLD_WATER: round(rng.uniform(400, 2600), 2),
                        ResourceType.HEATING: round(rng.uniform(120, 950), 2),
                        ResourceType.GAS: round(rng.uniform(1800, 9500), 2),
                    }[resource_type]

                for r_date in reading_dates:
                    if (
                        r_date in existing_reading_dates
                        or (r_date.year, r_date.month) in existing_reading_months
                    ):
                        continue
                    region_temps = REGIONAL_MONTHLY_TEMP_C.get(
                        bp.region, ROSTOV_MONTHLY_TEMP_C
                    )
                    temp_base = region_temps[r_date.month]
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
                    anomaly_severity = AnomalySeverity.NORMAL
                    deviation_pct: float | None = None
                    anomaly_reason: str | None = None
                    consumption = baseline_consumption

                    if is_latest and anomaly_spec is not None:
                        effective_base = (
                            baseline_consumption if baseline_consumption > 0 else 4.5
                        )
                        consumption = round(effective_base * anomaly_spec.multiplier, 2)
                        is_anomaly = True
                        anomaly_severity = (
                            AnomalySeverity.CRITICAL
                            if anomaly_spec.multiplier >= 1.30
                            else AnomalySeverity.WARNING
                        )
                        deviation_pct = round(
                            (anomaly_spec.multiplier - 1.0) * 100.0, 1
                        )
                        anomaly_reason = anomaly_spec.reason

                        excess_consumption = max(0.0, consumption - effective_base)
                        excess_cost_month = excess_consumption * tariff
                        estimated_loss_per_day = round(excess_cost_month / 30.0, 2)
                        annual_months = (
                            6
                            if resource_type in (ResourceType.HEATING, ResourceType.GAS)
                            else 12
                        )
                        estimated_savings_rub = round(
                            excess_cost_month * annual_months, 2
                        )

                        linked_eq = equipment_by_category.get(
                            anomaly_spec.equipment_category
                        )
                        if linked_eq is not None:
                            linked_eq.wear_percent = max(linked_eq.wear_percent, 78)

                        ticket_exists = any(
                            t.title == anomaly_spec.ticket_title
                            for t in existing_tickets
                        )
                        if not ticket_exists:
                            ticket = MaintenanceTicket(
                                office_id=office.id,
                                equipment_id=linked_eq.id if linked_eq else None,
                                title=anomaly_spec.ticket_title,
                                description=anomaly_spec.ticket_description,
                                ticket_type=TicketType.ANOMALY_AUTO,
                                work_type=WorkType.REPAIR,
                                priority=anomaly_spec.priority,
                                estimated_loss_per_day=estimated_loss_per_day,
                                estimated_savings_rub=estimated_savings_rub,
                                recommendation_text=anomaly_spec.recommendation_text,
                                status=TicketStatus.OPEN,
                                assignee=anomaly_spec.assignee,
                                contractor_name=anomaly_spec.contractor_name,
                                scheduled_date=today + timedelta(days=2),
                                due_date=today + timedelta(days=2),
                            )
                            session.add(ticket)
                            existing_tickets.append(ticket)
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
                        anomaly_severity=anomaly_severity,
                        deviation_pct=deviation_pct,
                        anomaly_reason=anomaly_reason,
                    )
                    session.add(reading)
                    created_readings += 1

            # Enrich existing Stage-1 tickets with Stage-2 fields if missing
            for ticket in existing_tickets:
                if ticket.due_date is None:
                    ticket.due_date = ticket.scheduled_date or (
                        today + timedelta(days=7)
                    )
                if ticket.ticket_type == TicketType.ANOMALY_AUTO:
                    ticket.work_type = WorkType.REPAIR
                    if (
                        bp.postal_code != "344000"
                        and ticket.status in (TicketStatus.NEW, TicketStatus.PENDING_APPROVAL)
                    ):
                        ticket.status = TicketStatus.OPEN
                        if ticket.assignee and "согласован" in ticket.assignee.lower():
                            ticket.assignee = "Дежурный инженер службы ОЭЗ"
                elif (
                    ticket.work_type == WorkType.CLEANING
                    and ticket.status == TicketStatus.DONE
                    and not ticket.completed_by_role
                ):
                    ticket.completed_by_name = bp.responsible_person
                    ticket.completed_by_role = "Начальник ОПС"
                if ticket.ticket_type == TicketType.ANOMALY_AUTO:
                    matching_spec = next(
                        (
                            spec
                            for spec in ANOMALY_SPECS.values()
                            if spec.ticket_title == ticket.title
                        ),
                        None,
                    )
                    if matching_spec is not None:
                        if not ticket.contractor_name:
                            ticket.contractor_name = matching_spec.contractor_name
                        if not ticket.recommendation_text:
                            ticket.recommendation_text = (
                                matching_spec.recommendation_text
                            )
                        if ticket.estimated_savings_rub <= 0:
                            annual_months = (
                                6
                                if matching_spec.resource_type
                                in (ResourceType.HEATING, ResourceType.GAS)
                                else 12
                            )
                            ticket.estimated_savings_rub = round(
                                ticket.estimated_loss_per_day * 30.0 * annual_months, 2
                            )
                elif ticket.ticket_type == TicketType.PLANNED:
                    if not ticket.contractor_name:
                        ticket.contractor_name = "ООО «РостовЭнергоСервис»"
                    if not ticket.recommendation_text:
                        ticket.recommendation_text = (
                            "Своевременное плановое ТО продлевает ресурс узла и "
                            "снижает риск аварийного перерасхода до 15%."
                        )
                    if ticket.estimated_savings_rub <= 0 and ticket.work_type != WorkType.CLEANING:
                        ticket.estimated_savings_rub = 0.0

            # 3. Ensure planned maintenance tickets for high-wear equipment
            if bp.postal_code in ("344000", "344015", "344068") and existing_equipment:
                highest_wear_eq = max(existing_equipment, key=lambda eq: eq.wear_percent)
                planned_title = f"Плановое ТО: {highest_wear_eq.name}"
                if not any(t.title == planned_title for t in existing_tickets):
                    planned_ticket = MaintenanceTicket(
                        office_id=office.id,
                        equipment_id=highest_wear_eq.id,
                        title=planned_title,
                        description=(
                            f"Плановая профилактика оборудования с износом "
                            f"{highest_wear_eq.wear_percent}% перед пиковыми нагрузками."
                        ),
                        ticket_type=TicketType.PLANNED,
                        work_type=WorkType.MAINTENANCE,
                        priority=TicketPriority.MEDIUM,
                        estimated_loss_per_day=0.0,
                        estimated_savings_rub=36000.0,
                        recommendation_text=(
                            "Профилактическое ТО снижает аварийные простои и поддерживает "
                            "паспортный КПД инженерной системы."
                        ),
                        status=TicketStatus.IN_PROGRESS
                        if bp.postal_code == "344000"
                        else TicketStatus.NEW,
                        assignee="Дежурная бригада ОЭЗ Ростов",
                        contractor_name="ООО «РостовЭнергоСервис»",
                        scheduled_date=today + timedelta(days=10),
                        due_date=today + timedelta(days=10),
                    )
                    session.add(planned_ticket)
                    existing_tickets.append(planned_ticket)
                    created_tickets += 1

            # 3b. Ensure every office has a rich, lively work schedule (cleaning, ТО, verification)
            baseline_tasks = [
                (
                    f"Регламентная уборка и очистка входной группы ({bp.postal_code})",
                    f"Еженедельная уборка клиентского зала ({int(bp.area_sqm)} м²) и чистка фильтров тепловых завес.",
                    WorkType.CLEANING,
                    TicketPriority.LOW,
                    TicketStatus.DONE if idx % 3 == 0 else TicketStatus.NEW,
                    today - timedelta(days=3) if idx % 3 == 0 else today + timedelta(days=2 + (idx % 6)),
                    "ООО «Чистый Сервис»",
                    f"Оператор ОПС {bp.postal_code}",
                    "Поддержание чистоты входных фильтров и тепловых завес.",
                    0.0,
                ),
                (
                    f"Сезонный осмотр и ТО инженерных систем ({bp.city})",
                    "Проверка герметичности арматуры ИТП/отопления, чистка кондиционеров и ревизия электрощита.",
                    WorkType.MAINTENANCE,
                    TicketPriority.MEDIUM,
                    TicketStatus.IN_PROGRESS if idx % 2 == 0 else TicketStatus.NEW,
                    today + timedelta(days=4 + (idx % 10)),
                    "ООО «ЭнергоСервис Регион»",
                    f"Оператор ОПС {bp.postal_code} / Подрядная бригада",
                    "Профилактический осмотр снижает риск внезапных перерасходов.",
                    12000.0 if idx % 4 == 0 else 0.0,
                ),
                (
                    f"Контроль сроков поверки приборов учёта ОПС {bp.postal_code}",
                    "Сверка пломб, паспортов счётчиков электроэнергии, тепла и ХВС по 102-ФЗ.",
                    WorkType.METER_VERIFICATION,
                    TicketPriority.MEDIUM if idx % 3 == 1 else TicketPriority.LOW,
                    TicketStatus.NEW if idx % 4 != 0 else TicketStatus.IN_PROGRESS,
                    today + timedelta(days=8 + (idx % 14)),
                    "ФБУ «Региональный ЦСМ»",
                    f"Оператор ОПС {bp.postal_code}",
                    "Своевременная поверка исключает расчёт по повышенному нормативу.",
                    0.0,
                ),
            ]
            existing_titles_office = {t.title for t in existing_tickets}
            for (
                t_title,
                t_desc,
                t_work,
                t_prio,
                t_status,
                t_due,
                t_contractor,
                t_assignee,
                t_rec,
                t_savings,
            ) in baseline_tasks:
                if t_title in existing_titles_office:
                    continue
                is_done = t_status == TicketStatus.DONE
                new_t = MaintenanceTicket(
                    office_id=office.id,
                    equipment_id=existing_equipment[0].id if existing_equipment and t_work == WorkType.MAINTENANCE else None,
                    title=t_title,
                    description=t_desc,
                    ticket_type=TicketType.PLANNED,
                    work_type=t_work,
                    priority=t_prio,
                    estimated_loss_per_day=0.0,
                    estimated_savings_rub=t_savings,
                    recommendation_text=t_rec,
                    status=t_status,
                    assignee=t_assignee,
                    contractor_name=t_contractor,
                    scheduled_date=t_due,
                    due_date=t_due,
                    completed_at=(datetime.now(timezone.utc) - timedelta(days=2)) if is_done else None,
                    completed_by_name=f"Оператор ОПС {bp.postal_code}" if is_done else None,
                    completed_by_role="Оператор ОПС" if is_done else None,
                )
                session.add(new_t)
                existing_tickets.append(new_t)
                existing_titles_office.add(t_title)
                created_tickets += 1

        # 4. Seed cleaning / verification / repair schedules
        created_tickets += await _seed_stage2_work_schedules(
            session, offices_by_code, today
        )

        # 5. Seed configurable dictionaries and custom field definitions
        created_refs, created_fields = await _seed_references_and_custom_fields(session)

        # 6. Seed 5 RBAC demo users
        created_users = await _seed_demo_users(session, offices_by_code)

        await session.commit()
        logger.info(
            "Seed completed: +%d offices, +%d meters, +%d readings, +%d equipment, "
            "+%d tickets, +%d references, +%d custom_fields, +%d users.",
            created_offices,
            created_meters,
            created_readings,
            created_equipment,
            created_tickets,
            created_refs,
            created_fields,
            created_users,
        )


async def main() -> None:
    """Entry point for CLI execution."""
    try:
        await seed_database()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
