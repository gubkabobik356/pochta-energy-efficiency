"""Meter readings API router: OCR photo upload, confirmation, and Excel/CSV import."""

from datetime import date

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.schemas.reading import (
    ExcelImportResponse,
    OcrUploadResponse,
    ReadingConfirmRequest,
    ReadingConfirmResponse,
)
from app.services.excel_service import import_readings_from_file
from app.services.ocr_service import (
    ReadingValidationError,
    confirm_meter_reading,
    process_meter_ocr_upload,
)
from app.services.reference_service import NotFoundError

router = APIRouter(prefix="/readings", tags=["readings"])


@router.post(
    "/ocr-upload",
    response_model=OcrUploadResponse,
    summary="Распознавание показаний счётчика по фото (локальный OCR + Smart Fallback)",
)
async def ocr_upload_reading(
    meter_id: int = Form(..., description="ID прибора учёта"),
    reading_date: date | None = Form(
        default=None, description="Дата показания (по умолчанию сегодня)"
    ),
    file: UploadFile = File(..., description="Фотография циферблата счётчика"),
    db: AsyncSession = Depends(get_db),
) -> OcrUploadResponse:
    """Run local pytesseract OCR on an uploaded photo with Smart Fallback."""
    image_bytes = await file.read()
    try:
        return await process_meter_ocr_upload(
            db=db,
            meter_id=meter_id,
            image_bytes=image_bytes,
            reading_date=reading_date,
        )
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc


@router.post(
    "/confirm",
    response_model=ReadingConfirmResponse,
    summary="Подтверждение и сохранение показания с мгновенной проверкой аномалий",
)
async def confirm_reading(
    payload: ReadingConfirmRequest,
    db: AsyncSession = Depends(get_db),
) -> ReadingConfirmResponse:
    """Persist confirmed meter reading and run immediate anomaly detection."""
    try:
        return await confirm_meter_reading(db=db, payload=payload)
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        ) from exc
    except ReadingValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc


@router.post(
    "/import-excel",
    response_model=ExcelImportResponse,
    summary="Пакетный импорт показаний счётчиков из Excel (.xlsx) или CSV",
)
async def import_excel_readings(
    file: UploadFile = File(..., description="Файл Excel (.xlsx) или CSV"),
    office_id: int | None = Query(
        default=None,
        description="Ограничить импорт строками указанного ОПС",
    ),
    db: AsyncSession = Depends(get_db),
) -> ExcelImportResponse:
    """Import readings from an uploaded .xlsx or .csv file."""
    file_bytes = await file.read()
    return await import_readings_from_file(
        db=db,
        file_bytes=file_bytes,
        filename=file.filename or "readings.xlsx",
        office_id=office_id,
    )
