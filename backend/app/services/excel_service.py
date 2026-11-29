"""Excel (.xlsx) and CSV export, template generation, and bulk import service."""

from __future__ import annotations

import asyncio
import csv
import io
from datetime import date, datetime
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    AnomalySeverity,
    Meter,
    Office,
    Reading,
    ReadingSource,
    ResourceType,
    TicketStatus,
    WorkType,
    normalize_resource_type,
)
from app.schemas.reading import ExcelImportResponse
from app.services.anomaly_detector import (
    DAYS_PER_MONTH,
    evaluate_reading_anomaly,
    load_all_offices_graph,
)
from app.services.ocr_service import DEFAULT_MONTHLY_TEMP_C

WORK_TYPE_LABELS_RU: dict[WorkType, str] = {
    WorkType.CLEANING: "Уборка",
    WorkType.MAINTENANCE: "Плановое ТО",
    WorkType.METER_VERIFICATION: "Поверка ПУ",
    WorkType.REPAIR: "Ремонт",
}

RESOURCE_LABELS_SHORT_RU: dict[ResourceType, str] = {
    ResourceType.ELECTRICITY: "Электроэнергия",
    ResourceType.HEATING: "Тепловая энергия",
    ResourceType.COLD_WATER: "ХВС",
    ResourceType.HOT_WATER: "ГВС",
    ResourceType.GAS: "Газ",
}


def _style_header_row(ws: Any, headers: list[str]) -> None:
    """Populate and style a worksheet header row."""
    ws.append(headers)
    header_fill = PatternFill(start_color="0055A6", end_color="0055A6", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF")
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.freeze_panes = "A2"


def _autofit_columns(ws: Any, max_width: int = 42) -> None:
    """Adjust column widths to fit content neatly."""
    for col in ws.columns:
        col_letter = col[0].column_letter
        longest = 10
        for cell in col:
            val = "" if cell.value is None else str(cell.value)
            longest = max(longest, min(max_width, len(val) + 3))
        ws.column_dimensions[col_letter].width = longest


def _build_export_workbook_bytes(
    summary_rows: list[list[Any]],
    reading_rows: list[list[Any]],
    ticket_rows: list[list[Any]],
) -> bytes:
    """Construct the 3-sheet Excel report workbook synchronously (run in to_thread)."""
    wb = Workbook()

    # Sheet 1: Сводка по ОПС и экономика
    ws1 = wb.active
    ws1.title = "Сводка по ОПС и экономика"
    _style_header_row(
        ws1,
        [
            "Индекс ОПС",
            "Наименование",
            "Город",
            "Тип здания",
            "Площадь, м²",
            "Трафик, чел/день",
            "Ответственный",
            "Расход за последний месяц, ₽",
            "Расход за 12 мес, ₽",
            "Удельно на 1 м², ₽/м²",
            "Удельно на 1 посетителя, ₽",
            "Статус аномалий",
            "Потенциал экономии, ₽/год",
        ],
    )
    for row in summary_rows:
        ws1.append(row)
    _autofit_columns(ws1)

    # Sheet 2: Журнал показаний
    ws2 = wb.create_sheet(title="Журнал показаний")
    _style_header_row(
        ws2,
        [
            "Индекс ОПС",
            "Отделение",
            "Серийный № ПУ",
            "Ресурс",
            "Дата показания",
            "Показание",
            "Расход",
            "Ед. изм.",
            "Тариф, ₽",
            "Стоимость, ₽",
            "Т нар., °C",
            "Источник",
            "Статус аномалии",
            "Отклонение, %",
            "Причина аномалии",
        ],
    )
    for row in reading_rows:
        ws2.append(row)
    _autofit_columns(ws2)

    # Sheet 3: График ТО, уборок и поверок
    ws3 = wb.create_sheet(title="График ТО, уборок и поверок")
    _style_header_row(
        ws3,
        [
            "ID",
            "Индекс ОПС",
            "Отделение",
            "Вид работ",
            "Заголовок",
            "Приоритет",
            "Статус",
            "Подрядчик",
            "Исполнитель",
            "Плановая дата",
            "Выполнено",
            "Рекомендация",
            "Оценка экономии, ₽/год",
        ],
    )
    for row in ticket_rows:
        ws3.append(row)
    _autofit_columns(ws3)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


async def export_excel_report(
    db: AsyncSession,
    office_id: int | None = None,
) -> bytes:
    """Export 3-sheet Excel report: whole network or scoped to a single office."""
    offices = await load_all_offices_graph(db)
    if office_id is not None:
        offices = [o for o in offices if o.id == office_id]

    summary_rows: list[list[Any]] = []
    reading_rows: list[list[Any]] = []
    ticket_rows: list[list[Any]] = []

    for office in offices:
        all_readings = [
            (meter, r)
            for meter in office.meters
            for r in meter.readings
        ]
        latest_date = max((r.reading_date for _, r in all_readings), default=None)

        latest_cost = 0.0
        total_12m_cost = 0.0
        max_sev = AnomalySeverity.NORMAL

        for meter, r in sorted(
            all_readings, key=lambda pair: (pair[1].reading_date, pair[0].resource_type.value), reverse=True
        ):
            total_12m_cost += r.cost_rub
            if latest_date is not None and r.reading_date == latest_date:
                latest_cost += r.cost_rub
            if r.is_anomaly:
                sev = (
                    r.anomaly_severity
                    if r.anomaly_severity != AnomalySeverity.NORMAL
                    else AnomalySeverity.CRITICAL
                )
                if sev == AnomalySeverity.CRITICAL:
                    max_sev = AnomalySeverity.CRITICAL
                elif sev == AnomalySeverity.WARNING and max_sev == AnomalySeverity.NORMAL:
                    max_sev = AnomalySeverity.WARNING

            reading_rows.append(
                [
                    office.postal_code,
                    office.name,
                    meter.serial_number,
                    RESOURCE_LABELS_SHORT_RU.get(meter.resource_type, meter.resource_type.value),
                    r.reading_date.isoformat(),
                    round(r.value, 2),
                    round(r.consumption, 2),
                    meter.unit,
                    round(meter.tariff_rub, 2),
                    round(r.cost_rub, 2),
                    round(r.outside_temp_c, 1),
                    r.source.value,
                    r.anomaly_severity.value if r.is_anomaly else "normal",
                    round(r.deviation_pct, 1) if r.deviation_pct is not None else "",
                    r.anomaly_reason or "",
                ]
            )

        open_tickets = [
            t
            for t in office.maintenance_tickets
            if t.status not in (TicketStatus.DONE, TicketStatus.REJECTED)
        ]
        potential_savings = round(sum(t.estimated_savings_rub for t in open_tickets), 2)
        cost_per_sqm = round(latest_cost / office.area_sqm, 2) if office.area_sqm > 0 else 0.0
        cost_per_visitor = round(
            latest_cost / max(1, office.daily_traffic * DAYS_PER_MONTH), 4
        )
        sev_label = {
            AnomalySeverity.NORMAL: "Норма",
            AnomalySeverity.WARNING: "Предупреждение (+15..30%)",
            AnomalySeverity.CRITICAL: "Критическая (>+30%)",
        }[max_sev]

        summary_rows.append(
            [
                office.postal_code,
                office.name,
                office.city,
                office.building_type.value,
                office.area_sqm,
                office.daily_traffic,
                office.responsible_person,
                round(latest_cost, 2),
                round(total_12m_cost, 2),
                cost_per_sqm,
                cost_per_visitor,
                sev_label,
                potential_savings,
            ]
        )

        for t in sorted(
            office.maintenance_tickets,
            key=lambda x: (x.due_date or date.max, x.id),
        ):
            ticket_rows.append(
                [
                    t.id,
                    office.postal_code,
                    office.name,
                    WORK_TYPE_LABELS_RU.get(t.work_type, t.work_type.value),
                    t.title,
                    t.priority.value,
                    t.status.value,
                    t.contractor_name or "",
                    t.assignee or "",
                    t.due_date.isoformat() if t.due_date else "",
                    t.completed_at.strftime("%Y-%m-%d %H:%M") if t.completed_at else "",
                    t.recommendation_text or "",
                    round(t.estimated_savings_rub, 2),
                ]
            )

    return await asyncio.to_thread(
        _build_export_workbook_bytes, summary_rows, reading_rows, ticket_rows
    )


def _build_template_workbook_bytes(sample_rows: list[list[Any]]) -> bytes:
    """Build Excel import template with sample rows and instructions."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Шаблон импорта показаний"
    _style_header_row(
        ws,
        [
            "postal_code",
            "serial_number",
            "resource_type",
            "reading_date",
            "value",
            "outside_temp_c",
        ],
    )
    for row in sample_rows:
        ws.append(row)
    _autofit_columns(ws)

    ws_help = wb.create_sheet(title="Инструкция")
    _style_header_row(ws_help, ["Поле", "Описание", "Пример"])
    ws_help.append(["postal_code", "Индекс отделения ОПС (6 цифр)", "344000"])
    ws_help.append(["serial_number", "Серийный номер счётчика (приоритетный поиск)", "EL-344000-001"])
    ws_help.append(["resource_type", "Тип ресурса: electricity, heating, cold_water, gas", "electricity"])
    ws_help.append(["reading_date", "Дата снятия показаний (YYYY-MM-DD)", date.today().isoformat()])
    ws_help.append(["value", "Текущее накопительное показание счётчика", "125430.5"])
    ws_help.append(["outside_temp_c", "Средняя температура воздуха, °C (опционально)", "3.5"])
    _autofit_columns(ws_help, max_width=60)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


async def generate_import_template(
    db: AsyncSession,
    office_id: int | None = None,
) -> bytes:
    """Generate an Excel template pre-populated with realistic sample rows."""
    offices = await load_all_offices_graph(db)
    target_offices = (
        [o for o in offices if o.id == office_id]
        if office_id is not None
        else offices[:2]
    )
    sample_rows: list[list[Any]] = []
    today_str = date.today().isoformat()

    for office in target_offices:
        for meter in office.meters:
            last_val = (
                max(meter.readings, key=lambda r: r.reading_date).value
                if meter.readings
                else 1000.0
            )
            increment = 500.0 if meter.resource_type == ResourceType.ELECTRICITY else 15.0
            sample_rows.append(
                [
                    office.postal_code,
                    meter.serial_number,
                    meter.resource_type.value,
                    today_str,
                    round(last_val + increment, 2),
                    DEFAULT_MONTHLY_TEMP_C.get(date.today().month, 5.0),
                ]
            )

    if not sample_rows:
        sample_rows.append(["344000", "EL-344000-001", "electricity", today_str, 125000.0, 3.7])

    return await asyncio.to_thread(_build_template_workbook_bytes, sample_rows)


def _parse_date_cell(raw: Any) -> date:
    """Parse date from Excel cell (date/datetime/ISO string/DD.MM.YYYY)."""
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    text = str(raw).strip()
    for fmt in ("%Y-%m-%d", "%d.%m.%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"Некорректный формат даты: '{raw}'")


def _parse_rows_from_bytes(file_bytes: bytes, filename: str) -> list[dict[str, Any]]:
    """Parse rows from either .xlsx or .csv file bytes into normalized dicts."""
    lower_name = filename.lower()
    if lower_name.endswith(".csv"):
        decoded: str | None = None
        for encoding in ("utf-8-sig", "utf-8", "cp1251"):
            try:
                decoded = file_bytes.decode(encoding)
                break
            except UnicodeDecodeError:
                continue
        if decoded is None:
            raise ValueError("Не удалось декодировать CSV файл (используйте UTF-8 или CP1251)")

        # Auto-detect semicolon vs comma delimiter
        sample = decoded[:2048]
        delimiter = ";" if sample.count(";") > sample.count(",") else ","
        reader = csv.DictReader(io.StringIO(decoded), delimiter=delimiter)
        return [
            {str(k).strip().lower(): v for k, v in row.items() if k is not None}
            for row in reader
            if any(str(v or "").strip() for v in row.values())
        ]

    wb = load_workbook(io.BytesIO(file_bytes), data_only=True)
    ws = wb.active
    raw_rows = list(ws.iter_rows(values_only=True))
    if not raw_rows:
        return []
    headers = [str(cell).strip().lower() if cell is not None else "" for cell in raw_rows[0]]
    parsed: list[dict[str, Any]] = []
    for row in raw_rows[1:]:
        if not any(cell is not None and str(cell).strip() != "" for cell in row):
            continue
        item = {
            headers[idx]: row[idx]
            for idx in range(min(len(headers), len(row)))
            if headers[idx]
        }
        parsed.append(item)
    return parsed


async def import_readings_from_file(
    db: AsyncSession,
    file_bytes: bytes,
    filename: str,
    office_id: int | None = None,
) -> ExcelImportResponse:
    """Import meter readings from an uploaded .xlsx or .csv file and detect anomalies."""
    try:
        rows = await asyncio.to_thread(_parse_rows_from_bytes, file_bytes, filename)
    except Exception as exc:
        return ExcelImportResponse(
            imported_count=0,
            updated_count=0,
            skipped_count=0,
            anomalies_detected=0,
            tickets_created=0,
            errors=[f"Ошибка чтения файла '{filename}': {exc}"],
        )

    all_offices = await load_all_offices_graph(db)
    meter_by_serial: dict[str, tuple[Office, Meter]] = {}
    meter_by_office_resource: dict[tuple[str, ResourceType], tuple[Office, Meter]] = {}

    for office in all_offices:
        for meter in office.meters:
            meter_by_serial[meter.serial_number.strip().upper()] = (office, meter)
            meter_by_office_resource[(office.postal_code.strip(), meter.resource_type)] = (
                office,
                meter,
            )

    imported_count = 0
    updated_count = 0
    skipped_count = 0
    anomalies_detected = 0
    tickets_created = 0
    errors: list[str] = []

    for row_idx, row in enumerate(rows, start=2):
        try:
            serial_raw = str(row.get("serial_number") or "").strip()
            postal_raw = str(row.get("postal_code") or "").strip()
            res_raw = str(row.get("resource_type") or "").strip()
            date_raw = row.get("reading_date")
            val_raw = row.get("value")
            temp_raw = row.get("outside_temp_c")

            match: tuple[Office, Meter] | None = None
            if serial_raw:
                match = meter_by_serial.get(serial_raw.upper())
            if match is None and postal_raw and res_raw:
                res_type = normalize_resource_type(res_raw)
                match = meter_by_office_resource.get((postal_raw, res_type))

            if match is None:
                skipped_count += 1
                errors.append(
                    f"Строка {row_idx}: счётчик не найден (serial='{serial_raw}', postal='{postal_raw}', resource='{res_raw}')"
                )
                continue

            office, meter = match
            if office_id is not None and office.id != office_id:
                skipped_count += 1
                errors.append(
                    f"Строка {row_idx}: импорт ограничен вашим отделением (ОПС {office.postal_code} пропущено)"
                )
                continue
            r_date = _parse_date_cell(date_raw)
            if val_raw is None or str(val_raw).strip() == "":
                raise ValueError("отсутствует значение показания (value)")
            value = round(float(str(val_raw).replace(",", ".").strip()), 2)

            if temp_raw is not None and str(temp_raw).strip() != "":
                outside_temp = round(float(str(temp_raw).replace(",", ".").strip()), 1)
            else:
                outside_temp = DEFAULT_MONTHLY_TEMP_C.get(r_date.month, 10.0)

            prior_readings = [r for r in meter.readings if r.reading_date < r_date]
            prev_reading = (
                max(prior_readings, key=lambda r: r.reading_date)
                if prior_readings
                else None
            )
            if prev_reading is not None and value < prev_reading.value:
                skipped_count += 1
                errors.append(
                    f"Строка {row_idx}: показание {value} меньше предыдущего {prev_reading.value} для {meter.serial_number}"
                )
                continue

            consumption = (
                round(value - prev_reading.value, 2)
                if prev_reading is not None
                else round(value, 2)
            )
            cost_rub = round(consumption * meter.tariff_rub, 2)

            existing = next(
                (r for r in meter.readings if r.reading_date == r_date),
                None,
            )
            if existing is not None:
                existing.value = value
                existing.consumption = consumption
                existing.cost_rub = cost_rub
                existing.outside_temp_c = outside_temp
                existing.source = ReadingSource.EXCEL_IMPORT
                reading = existing
                updated_count += 1
            else:
                reading = Reading(
                    meter_id=meter.id,
                    reading_date=r_date,
                    value=value,
                    consumption=consumption,
                    cost_rub=cost_rub,
                    outside_temp_c=outside_temp,
                    source=ReadingSource.EXCEL_IMPORT,
                )
                db.add(reading)
                await db.flush()
                meter.readings.append(reading)
                imported_count += 1

            eval_item, created_ticket = await evaluate_reading_anomaly(
                db=db,
                reading=reading,
                meter=meter,
                office=office,
                all_offices=all_offices,
                create_tickets=True,
            )
            if eval_item.severity != AnomalySeverity.NORMAL:
                anomalies_detected += 1
            if created_ticket is not None:
                tickets_created += 1

        except Exception as exc:
            skipped_count += 1
            errors.append(f"Строка {row_idx}: {exc}")

    await db.commit()

    return ExcelImportResponse(
        imported_count=imported_count,
        updated_count=updated_count,
        skipped_count=skipped_count,
        anomalies_detected=anomalies_detected,
        tickets_created=tickets_created,
        errors=errors,
    )
