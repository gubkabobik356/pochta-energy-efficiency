"""Comprehensive pytest suite for Stage 2 backend models, services, and API."""

from __future__ import annotations

import io
from collections.abc import AsyncGenerator
from datetime import date, timedelta
from unittest.mock import patch

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from openpyxl import Workbook, load_workbook
from PIL import Image
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.database import Base, get_db
from app.main import app
from app.models import (
    AnomalySeverity,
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
    User,
    UserRole,
    WorkType,
)


@pytest_asyncio.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    """Create an isolated in-memory SQLite async database per test."""
    test_engine = create_async_engine("sqlite+aiosqlite:///:memory:", future=True)
    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(
        bind=test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    async with session_factory() as session:
        yield session

    await test_engine.dispose()


@pytest_asyncio.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    """FastAPI AsyncClient wired to the isolated test DB session."""

    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as async_client:
        yield async_client
    app.dependency_overrides.clear()


async def _seed_test_cluster(db: AsyncSession) -> dict[str, object]:
    """Seed 3 similar postal offices with 4 resource types, readings, equipment, tickets, and 5 users."""
    offices: list[Office] = []
    specs = [
        ("344100", "ОПС Тест-1", 200.0, 500),
        ("344101", "ОПС Тест-2", 210.0, 520),
        ("344102", "ОПС Тест-3", 190.0, 480),
    ]
    for idx, (code, name, area, traffic) in enumerate(specs, start=1):
        office = Office(
            postal_code=code,
            name=name,
            region="Ростовская область",
            city="Ростов-на-Дону",
            address=f"ул. Тестовая, д. {idx}",
            area_sqm=area,
            building_type=BuildingType.DETACHED,
            heating_type=HeatingType.GAS,
            staff_count=10,
            daily_traffic=traffic,
            floors=2,
            working_hours="Пн-Пт 08:00-20:00",
            responsible_person=f"Иванов И.{idx}.",
            custom_fields={"year_built": 1985},
        )
        db.add(office)
        offices.append(office)
    await db.flush()

    dates = [
        date(2025, 11, 25),
        date(2025, 12, 25),
        date(2026, 1, 25),
        date(2026, 2, 25),
        date(2026, 3, 25),
    ]
    temps = [3.5, -1.0, -3.0, -2.0, 3.0]
    tariffs = {
        ResourceType.ELECTRICITY: ("кВт·ч", 7.85, 2000.0),
        ResourceType.HEATING: ("Гкал", 2890.0, 6.0),
        ResourceType.COLD_WATER: ("м³", 58.40, 25.0),
        ResourceType.GAS: ("м³", 8.45, 400.0),
    }

    meters_map: dict[tuple[str, ResourceType], Meter] = {}
    for o_idx, office in enumerate(offices):
        eq = Equipment(
            office_id=office.id,
            name="Котёл BAXI",
            category=EquipmentCategory.HEATING,
            install_date=date(2020, 1, 10),
            last_maintenance_date=date(2025, 9, 1),
            next_maintenance_date=date(2026, 9, 1),
            wear_percent=45,
        )
        db.add(eq)

        for r_type, (unit, tariff, base_cons) in tariffs.items():
            meter = Meter(
                office_id=office.id,
                resource_type=r_type,
                serial_number=f"{r_type.value[:2].upper()}-{office.postal_code}",
                unit=unit,
                tariff_rub=tariff,
            )
            db.add(meter)
            await db.flush()
            meters_map[(office.postal_code, r_type)] = meter

            cum_val = 10000.0
            for d_idx, (r_date, temp) in enumerate(zip(dates, temps, strict=True)):
                scale = office.area_sqm / 200.0
                consumption = round(base_cons * scale, 2)
                # Inject +22% warning in office 1 cold_water and +50% critical in office 1 electricity
                if o_idx == 0 and d_idx == len(dates) - 1:
                    if r_type == ResourceType.COLD_WATER:
                        consumption = round(consumption * 1.22, 2)
                    elif r_type == ResourceType.ELECTRICITY:
                        consumption = round(consumption * 1.50, 2)
                cum_val = round(cum_val + consumption, 2)
                db.add(
                    Reading(
                        meter_id=meter.id,
                        reading_date=r_date,
                        value=cum_val,
                        consumption=consumption,
                        cost_rub=round(consumption * tariff, 2),
                        outside_temp_c=temp,
                        source=ReadingSource.MANUAL,
                    )
                )

    # Add work log entries (cleaning + meter_verification)
    db.add(
        MaintenanceTicket(
            office_id=offices[0].id,
            title="Плановая уборка",
            description="Еженедельная уборка клиентского зала",
            ticket_type=TicketType.PLANNED,
            work_type=WorkType.CLEANING,
            priority=TicketPriority.LOW,
            status=TicketStatus.NEW,
            contractor_name="ООО Клининг",
            due_date=date.today() + timedelta(days=5),
            estimated_savings_rub=10000.0,
        )
    )
    db.add(
        MaintenanceTicket(
            office_id=offices[1].id,
            title="Поверка электросчётчика",
            description="Периодическая поверка по 102-ФЗ",
            ticket_type=TicketType.PLANNED,
            work_type=WorkType.METER_VERIFICATION,
            priority=TicketPriority.MEDIUM,
            status=TicketStatus.IN_PROGRESS,
            contractor_name="ФБУ ЦСМ",
            due_date=date.today() + timedelta(days=10),
            estimated_savings_rub=25000.0,
        )
    )

    # Add 5 RBAC demo users
    for role in UserRole:
        db.add(
            User(
                username=f"demo_{role.value}",
                full_name=f"Пользователь {role.value}",
                email=f"{role.value}@pochta-energo.ru",
                role=role,
                position=f"Роль {role.value}",
                office_id=offices[0].id if role in (UserRole.OFFICE_STAFF, UserRole.OFFICE_HEAD) else None,
            )
        )

    await db.commit()
    return {"offices": offices, "meters": meters_map}


@pytest.mark.asyncio
async def test_anomaly_detection_warning_critical_and_idempotency(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """Verify +15..+30% warning, >+30% critical with auto-ticket, savings, and idempotency."""
    await _seed_test_cluster(db_session)

    resp = await client.post("/api/v1/analytics/detect-anomalies")
    assert resp.status_code == 200
    data = resp.json()
    assert data["checked_readings"] == 12  # 3 offices * 4 meters
    assert data["warnings_count"] >= 1
    assert data["critical_count"] >= 1
    assert data["tickets_created"] >= 1
    assert data["total_potential_annual_savings_rub"] > 0

    elec_item = next(
        i
        for i in data["items"]
        if i["postal_code"] == "344100" and i["resource_type"] == "electricity"
    )
    assert elec_item["severity"] == AnomalySeverity.CRITICAL.value
    assert elec_item["deviation_pct"] > 30.0
    assert elec_item["ticket_created"] is True
    assert elec_item["estimated_annual_savings_rub"] > 0
    assert elec_item["consumption_per_sqm"] > 0
    assert elec_item["consumption_per_visitor"] > 0

    water_item = next(
        i
        for i in data["items"]
        if i["postal_code"] == "344100" and i["resource_type"] == "cold_water"
    )
    assert water_item["severity"] == AnomalySeverity.WARNING.value
    assert 15.0 <= water_item["deviation_pct"] <= 30.0
    assert water_item["ticket_created"] is False

    # Re-running must NOT create duplicate critical tickets
    resp_second = await client.post("/api/v1/analytics/detect-anomalies")
    assert resp_second.status_code == 200
    assert resp_second.json()["tickets_created"] == 0


@pytest.mark.asyncio
async def test_dashboard_summary_and_office_comparison(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """Verify dashboard KPIs, specific metrics per m² and visitor, and office comparison."""
    seeded = await _seed_test_cluster(db_session)
    offices: list[Office] = seeded["offices"]  # type: ignore[assignment]

    await client.post("/api/v1/analytics/detect-anomalies")

    dash_resp = await client.get("/api/v1/analytics/dashboard-summary")
    assert dash_resp.status_code == 200
    dash = dash_resp.json()
    assert dash["offices_count"] == 3
    assert dash["latest_month_cost_rub"] > 0
    assert dash["latest_month_electricity_kwh"] > 0
    assert dash["avg_cost_per_sqm_rub"] > 0
    assert dash["avg_cost_per_visitor_rub"] > 0
    assert dash["potential_annual_savings_rub"] > 0
    assert dash["anomalies_summary"]["critical_offices"] == 1
    assert dash["maintenance_summary"]["by_work_type"]["cleaning"] == 1
    assert dash["maintenance_summary"]["by_work_type"]["meter_verification"] == 1
    assert dash["maintenance_summary"]["by_work_type"]["repair"] >= 1
    assert len(dash["consumption_by_resource"]) == 4  # all 4 resources represented

    cmp_resp = await client.get(
        "/api/v1/analytics/compare",
        params={"office_ids": [offices[0].id, offices[1].id], "months": 1},
    )
    assert cmp_resp.status_code == 200
    cmp_data = cmp_resp.json()
    assert len(cmp_data["items"]) == 2
    assert {item["efficiency_rank"] for item in cmp_data["items"]} == {1, 2}
    # Office 344100 has +50% electricity spike so its cost grew vs previous period
    office0_cmp = next(i for i in cmp_data["items"] if i["postal_code"] == "344100")
    assert office0_cmp["cost_change_pct"] is not None
    assert office0_cmp["cost_change_pct"] > 0


@pytest.mark.asyncio
async def test_references_custom_fields_and_office_validation(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """Verify CRUD for /references and /custom-fields plus custom_fields validation on office update."""
    seeded = await _seed_test_cluster(db_session)
    office: Office = seeded["offices"][0]  # type: ignore[index]

    # ReferenceItem CRUD
    ref_create = await client.post(
        "/api/v1/references",
        json={
            "category": "work_type",
            "code": "thermography",
            "name": "Тепловизионное обследование",
            "meta_json": {"sla_days": 14},
        },
    )
    assert ref_create.status_code == 201
    ref_id = ref_create.json()["id"]

    # Duplicate code conflict
    ref_dup = await client.post(
        "/api/v1/references",
        json={
            "category": "work_type",
            "code": "thermography",
            "name": "Дубликат",
        },
    )
    assert ref_dup.status_code == 409

    ref_list = await client.get("/api/v1/references", params={"category": "work_type"})
    assert ref_list.status_code == 200
    assert ref_list.json()["total"] == 1

    # CustomFieldDefinition CRUD (text, number, date, boolean)
    cf_defs = [
        ("office", "cadastre_no", "Кадастровый номер", "text", True),
        ("office", "year_built", "Год постройки", "number", False),
        ("office", "audit_date", "Дата энергоаудита", "date", False),
        ("office", "has_led", "Установлен LED", "boolean", False),
    ]
    created_cf_ids: list[int] = []
    for entity_type, key, label, ftype, required in cf_defs:
        cf_resp = await client.post(
            "/api/v1/custom-fields",
            json={
                "entity_type": entity_type,
                "field_key": key,
                "label": label,
                "field_type": ftype,
                "is_required": required,
            },
        )
        assert cf_resp.status_code == 201
        created_cf_ids.append(cf_resp.json()["id"])

    # Invalid custom_fields: missing required field + wrong types
    bad_patch = await client.patch(
        f"/api/v1/offices/{office.id}",
        json={"custom_fields": {"year_built": "not-a-number", "audit_date": "bad-date"}},
    )
    assert bad_patch.status_code == 422

    # Valid custom_fields update
    good_patch = await client.patch(
        f"/api/v1/offices/{office.id}",
        json={
            "floors": 3,
            "responsible_person": "Петрова М.В.",
            "custom_fields": {
                "cadastre_no": "61:44:0012345:12",
                "year_built": 1988,
                "audit_date": "2026-05-15",
                "has_led": True,
            },
        },
    )
    assert good_patch.status_code == 200
    body = good_patch.json()
    assert body["floors"] == 3
    assert body["custom_fields"]["cadastre_no"] == "61:44:0012345:12"
    assert body["custom_fields"]["has_led"] is True

    # Delete reference & custom field
    assert (await client.delete(f"/api/v1/references/{ref_id}")).status_code == 204
    assert (
        await client.delete(f"/api/v1/custom-fields/{created_cf_ids[0]}")
    ).status_code == 204


@pytest.mark.asyncio
async def test_demo_users_endpoint(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """Verify GET /api/v1/auth/demo-users returns all 5 RBAC roles."""
    await _seed_test_cluster(db_session)
    resp = await client.get("/api/v1/auth/demo-users")
    assert resp.status_code == 200
    data = resp.json()
    assert data["total"] == 5
    roles = {u["role"] for u in data["items"]}
    assert roles == {r.value for r in UserRole}
    assert all(len(u["permissions"]) > 0 for u in data["items"])


@pytest.mark.asyncio
async def test_ocr_smart_fallback_high_confidence_and_confirm(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """Verify OCR Smart Fallback (<0.6), high-confidence OCR, and /readings/confirm anomaly trigger."""
    seeded = await _seed_test_cluster(db_session)
    meters: dict[tuple[str, ResourceType], Meter] = seeded["meters"]  # type: ignore[assignment]
    meter = meters[("344101", ResourceType.ELECTRICITY)]

    # Build a small blank PNG image in memory
    img = Image.new("RGB", (200, 80), color=(240, 240, 240))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    png_bytes = buf.getvalue()

    # 1. Low-confidence OCR triggers Smart Fallback
    with patch(
        "app.services.ocr_service._run_local_tesseract",
        return_value=(None, 0.25, ""),
    ):
        resp_fb = await client.post(
            "/api/v1/readings/ocr-upload",
            data={"meter_id": str(meter.id), "reading_date": "2026-04-25"},
            files={"file": ("meter.png", png_bytes, "image/png")},
        )
    assert resp_fb.status_code == 200
    fb_data = resp_fb.json()
    assert fb_data["is_fallback"] is True
    assert fb_data["confidence"] < 0.6
    assert fb_data["previous_value"] is not None
    assert fb_data["recognized_value"] > fb_data["previous_value"]

    # 2. High-confidence OCR returns parsed value without fallback
    high_val = round(fb_data["previous_value"] + 2100.0, 2)
    with patch(
        "app.services.ocr_service._run_local_tesseract",
        return_value=(high_val, 0.94, str(high_val)),
    ):
        resp_ok = await client.post(
            "/api/v1/readings/ocr-upload",
            data={"meter_id": str(meter.id), "reading_date": "2026-04-25"},
            files={"file": ("meter.png", png_bytes, "image/png")},
        )
    assert resp_ok.status_code == 200
    assert resp_ok.json()["is_fallback"] is False
    assert resp_ok.json()["recognized_value"] == high_val

    # 3. Confirming an anomalous spike (+60%) immediately creates a critical ticket
    spike_val = round(fb_data["previous_value"] + 3400.0, 2)
    confirm_resp = await client.post(
        "/api/v1/readings/confirm",
        json={
            "meter_id": meter.id,
            "reading_date": "2026-04-25",
            "value": spike_val,
            "source": "ocr_photo",
        },
    )
    assert confirm_resp.status_code == 200
    confirm_data = confirm_resp.json()
    assert confirm_data["anomaly_severity"] == AnomalySeverity.CRITICAL.value
    assert confirm_data["created_ticket"] is not None
    assert confirm_data["created_ticket"]["estimated_savings_rub"] > 0

    # 4. Reject reading smaller than previous value
    bad_confirm = await client.post(
        "/api/v1/readings/confirm",
        json={
            "meter_id": meter.id,
            "reading_date": "2026-05-25",
            "value": 10.0,
        },
    )
    assert bad_confirm.status_code == 422


@pytest.mark.asyncio
async def test_excel_export_template_and_import(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """Verify 3-sheet Excel export, import template, and bulk .xlsx + .csv imports."""
    seeded = await _seed_test_cluster(db_session)
    meters: dict[tuple[str, ResourceType], Meter] = seeded["meters"]  # type: ignore[assignment]
    elec_meter = meters[("344102", ResourceType.ELECTRICITY)]

    # 1. Export Excel with 3 required sheets
    exp_resp = await client.get("/api/v1/reports/export-excel")
    assert exp_resp.status_code == 200
    wb = load_workbook(io.BytesIO(exp_resp.content))
    assert wb.sheetnames == [
        "Сводка по ОПС и экономика",
        "Журнал показаний",
        "График ТО, уборок и поверок",
    ]
    assert wb["Сводка по ОПС и экономика"].max_row == 4  # header + 3 offices
    assert wb["Журнал показаний"].max_row > 10
    assert wb["График ТО, уборок и поверок"].max_row >= 3

    # 2. Download import template
    tpl_resp = await client.get("/api/v1/reports/import-template")
    assert tpl_resp.status_code == 200
    tpl_wb = load_workbook(io.BytesIO(tpl_resp.content))
    assert "Шаблон импорта показаний" in tpl_wb.sheetnames

    # 3. Bulk import via .xlsx
    import_wb = Workbook()
    ws = import_wb.active
    ws.append(
        [
            "postal_code",
            "serial_number",
            "resource_type",
            "reading_date",
            "value",
            "outside_temp_c",
        ]
    )
    # Normal electricity reading for 344102 (last cumulative was ~19500)
    ws.append(["344102", elec_meter.serial_number, "electricity", "2026-04-25", 21500.0, 11.4])
    xlsx_buf = io.BytesIO()
    import_wb.save(xlsx_buf)

    imp_xlsx = await client.post(
        "/api/v1/readings/import-excel",
        files={
            "file": (
                "readings.xlsx",
                xlsx_buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert imp_xlsx.status_code == 200
    assert imp_xlsx.json()["imported_count"] == 1
    assert imp_xlsx.json()["skipped_count"] == 0

    # 4. Bulk import via .csv using resource alias 'water'
    csv_content = (
        "postal_code;serial_number;resource_type;reading_date;value;outside_temp_c\n"
        "344102;;water;2026-04-25;10160.0;11.4\n"
    ).encode("utf-8")
    imp_csv = await client.post(
        "/api/v1/readings/import-excel",
        files={"file": ("readings.csv", csv_content, "text/csv")},
    )
    assert imp_csv.status_code == 200
    assert imp_csv.json()["imported_count"] == 1
    assert imp_csv.json()["errors"] == []
