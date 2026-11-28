"""Local OCR service for utility meter photos (pytesseract + Pillow) with Smart Fallback.

Strictly local processing without external cloud APIs. If OCR confidence is below 0.6
or digits cannot be reliably extracted, Smart Fallback estimates the next reading
from the meter's historical average consumption and returns is_fallback=True.
"""

from __future__ import annotations

import asyncio
import io
import re
from datetime import date
from statistics import mean

from PIL import Image, ImageFilter, ImageOps
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import Meter, Office, Reading, ResourceType
from app.schemas.maintenance_ticket import MaintenanceTicketRead
from app.schemas.reading import (
    OcrUploadResponse,
    ReadingConfirmRequest,
    ReadingConfirmResponse,
    ReadingRead,
)
from app.services.anomaly_detector import (
    evaluate_reading_anomaly,
    load_all_offices_graph,
)
from app.services.reference_service import NotFoundError

OCR_CONFIDENCE_THRESHOLD = 0.6

DEFAULT_MONTHLY_TEMP_C: dict[int, float] = {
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

DEFAULT_FALLBACK_CONSUMPTION: dict[ResourceType, float] = {
    ResourceType.ELECTRICITY: 1800.0,
    ResourceType.COLD_WATER: 22.0,
    ResourceType.HOT_WATER: 10.0,
    ResourceType.HEATING: 5.5,
    ResourceType.GAS: 180.0,
}

NUMBER_PATTERN = re.compile(r"\d+(?:[.,]\d{1,3})?")


class ReadingValidationError(ValueError):
    """Raised when a submitted meter reading fails domain validation."""


def _run_local_tesseract(image_bytes: bytes) -> tuple[float | None, float, str]:
    """Run local Pillow preprocessing + pytesseract OCR synchronously (called via to_thread).

    Returns (parsed_value, confidence_0_to_1, raw_text).
    """
    try:
        import pytesseract  # type: ignore[import-untyped]
    except ImportError:
        return None, 0.0, ""

    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            gray = ImageOps.grayscale(img)
            # Upscale small photos so Tesseract reads digits cleanly
            if gray.width < 600:
                scale = max(2, int(600 / max(1, gray.width)))
                gray = gray.resize(
                    (gray.width * scale, gray.height * scale),
                    Image.Resampling.LANCZOS,
                )
            enhanced = ImageOps.autocontrast(gray)
            sharpened = enhanced.filter(ImageFilter.SHARPEN)

            best_value: float | None = None
            best_conf = 0.0
            best_raw = ""

            for psm in (7, 6):
                config = f"--psm {psm} -c tessedit_char_whitelist=0123456789.,"
                data = pytesseract.image_to_data(
                    sharpened,
                    config=config,
                    output_type=pytesseract.Output.DICT,
                )
                tokens: list[str] = []
                confs: list[float] = []
                for text_val, conf_val in zip(
                    data.get("text", []), data.get("conf", []), strict=False
                ):
                    cleaned = str(text_val).strip()
                    if not cleaned:
                        continue
                    try:
                        conf_num = float(conf_val)
                    except (TypeError, ValueError):
                        conf_num = -1.0
                    if conf_num >= 0:
                        tokens.append(cleaned)
                        confs.append(conf_num / 100.0)

                raw_text = " ".join(tokens).strip()
                matches = NUMBER_PATTERN.findall(raw_text.replace(" ", ""))
                if not matches:
                    matches = NUMBER_PATTERN.findall(raw_text)

                if matches:
                    # Pick the longest numeric token (typical meter dial)
                    candidate_str = max(matches, key=len).replace(",", ".")
                    try:
                        candidate_val = float(candidate_str)
                    except ValueError:
                        continue
                    avg_conf = round(mean(confs), 3) if confs else 0.0
                    if avg_conf > best_conf or (
                        avg_conf == best_conf and best_value is None
                    ):
                        best_value = round(candidate_val, 2)
                        best_conf = min(1.0, max(0.0, avg_conf))
                        best_raw = raw_text

            return best_value, best_conf, best_raw
    except Exception:
        # Includes UnidentifiedImageError, TesseractNotFoundError, or corrupted uploads
        return None, 0.0, ""


def _estimate_fallback_reading(meter: Meter) -> tuple[float | None, float]:
    """Return (previous_value, expected_next_value) from meter's historical average consumption."""
    ordered = sorted(meter.readings, key=lambda r: r.reading_date)
    prev_value = ordered[-1].value if ordered else None

    positive_consumptions = [r.consumption for r in ordered if r.consumption > 0]
    if positive_consumptions:
        recent = positive_consumptions[-6:]
        avg_consumption = mean(recent)
    else:
        avg_consumption = DEFAULT_FALLBACK_CONSUMPTION.get(meter.resource_type, 100.0)

    base = prev_value if prev_value is not None else 0.0
    expected_value = round(base + avg_consumption, 2)
    return prev_value, expected_value


async def process_meter_ocr_upload(
    db: AsyncSession,
    meter_id: int,
    image_bytes: bytes,
    reading_date: date | None = None,
) -> OcrUploadResponse:
    """Run local OCR on uploaded meter photo with Smart Fallback if confidence < 0.6."""
    stmt = (
        select(Meter)
        .where(Meter.id == meter_id)
        .options(selectinload(Meter.readings))
    )
    meter = (await db.execute(stmt)).scalar_one_or_none()
    if meter is None:
        raise NotFoundError(f"Прибор учёта id={meter_id} не найден")

    effective_date = reading_date or date.today()
    prev_value, fallback_value = _estimate_fallback_reading(meter)

    ocr_value, confidence, raw_text = await asyncio.to_thread(
        _run_local_tesseract, image_bytes
    )

    # Trigger Smart Fallback if OCR failed, confidence < 0.6, or recognized value < prev_value
    is_implausible = (
        ocr_value is not None
        and prev_value is not None
        and ocr_value < prev_value
    )
    if (
        ocr_value is None
        or confidence < OCR_CONFIDENCE_THRESHOLD
        or is_implausible
    ):
        is_fallback = True
        recognized_value = fallback_value
        if is_implausible:
            message = (
                f"Распознанное значение ({ocr_value}) меньше предыдущего показания ({prev_value}). "
                f"Применён Smart Fallback по среднему расходу — проверьте и подтвердите значение."
            )
        else:
            message = (
                f"Низкая уверенность OCR ({confidence:.0%} < 60%): применён Smart Fallback "
                f"по среднему историческому расходу счётчика. Проверьте и подтвердите показание."
            )
    else:
        is_fallback = False
        recognized_value = ocr_value
        message = (
            f"Показание успешно распознано локальным OCR (уверенность {confidence:.0%}). "
            f"Подтвердите сохранение."
        )

    est_consumption = (
        round(max(0.0, recognized_value - prev_value), 2)
        if prev_value is not None
        else round(recognized_value, 2)
    )
    est_cost = round(est_consumption * meter.tariff_rub, 2)

    return OcrUploadResponse(
        meter_id=meter.id,
        serial_number=meter.serial_number,
        resource_type=meter.resource_type,
        unit=meter.unit,
        recognized_value=recognized_value,
        raw_ocr_text=raw_text,
        confidence=round(confidence, 3),
        is_fallback=is_fallback,
        previous_value=prev_value,
        estimated_consumption=est_consumption,
        estimated_cost_rub=est_cost,
        reading_date=effective_date,
        message=message,
    )


async def confirm_meter_reading(
    db: AsyncSession,
    payload: ReadingConfirmRequest,
) -> ReadingConfirmResponse:
    """Persist a confirmed meter reading and run immediate anomaly detection."""
    all_offices = await load_all_offices_graph(db)

    target_office: Office | None = None
    target_meter: Meter | None = None
    for office in all_offices:
        for meter in office.meters:
            if meter.id == payload.meter_id:
                target_office = office
                target_meter = meter
                break
        if target_meter is not None:
            break

    if target_meter is None or target_office is None:
        raise NotFoundError(f"Прибор учёта id={payload.meter_id} не найден")

    # Find latest reading strictly before payload.reading_date
    prior_readings = [
        r for r in target_meter.readings if r.reading_date < payload.reading_date
    ]
    prev_reading = (
        max(prior_readings, key=lambda r: r.reading_date) if prior_readings else None
    )

    if prev_reading is not None:
        if payload.value < prev_reading.value:
            raise ReadingValidationError(
                f"Новое показание ({payload.value}) не может быть меньше предыдущего "
                f"({prev_reading.value} от {prev_reading.reading_date.isoformat()})"
            )
        consumption = round(payload.value - prev_reading.value, 2)
    else:
        consumption = round(payload.value, 2)

    cost_rub = round(consumption * target_meter.tariff_rub, 2)
    outside_temp_c = (
        payload.outside_temp_c
        if payload.outside_temp_c is not None
        else DEFAULT_MONTHLY_TEMP_C.get(payload.reading_date.month, 10.0)
    )

    existing = next(
        (r for r in target_meter.readings if r.reading_date == payload.reading_date),
        None,
    )
    if existing is not None:
        existing.value = payload.value
        existing.consumption = consumption
        existing.cost_rub = cost_rub
        existing.outside_temp_c = outside_temp_c
        existing.source = payload.source
        reading = existing
    else:
        reading = Reading(
            meter_id=target_meter.id,
            reading_date=payload.reading_date,
            value=payload.value,
            consumption=consumption,
            cost_rub=cost_rub,
            outside_temp_c=outside_temp_c,
            source=payload.source,
        )
        db.add(reading)
        await db.flush()
        target_meter.readings.append(reading)

    eval_item, created_ticket = await evaluate_reading_anomaly(
        db=db,
        reading=reading,
        meter=target_meter,
        office=target_office,
        all_offices=all_offices,
        create_tickets=True,
    )
    await db.commit()
    await db.refresh(reading)
    if created_ticket is not None:
        await db.refresh(created_ticket)

    return ReadingConfirmResponse(
        reading=ReadingRead.model_validate(reading),
        anomaly_severity=eval_item.severity,
        deviation_pct=eval_item.deviation_pct,
        anomaly_reason=eval_item.reason,
        created_ticket=(
            MaintenanceTicketRead.model_validate(created_ticket)
            if created_ticket is not None
            else None
        ),
    )
