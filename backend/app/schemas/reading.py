"""Pydantic v2 schemas for meter readings, OCR upload, confirmation, and Excel import."""

from datetime import date

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import AnomalySeverity, ReadingSource, ResourceType
from app.schemas.maintenance_ticket import MaintenanceTicketRead


class ReadingRead(BaseModel):
    """Public representation of a monthly meter reading."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    meter_id: int
    reading_date: date
    value: float
    consumption: float
    cost_rub: float
    outside_temp_c: float
    source: ReadingSource
    is_anomaly: bool
    anomaly_severity: AnomalySeverity = AnomalySeverity.NORMAL
    deviation_pct: float | None = None
    anomaly_reason: str | None = None


class OcrUploadResponse(BaseModel):
    """Result of local OCR recognition on an uploaded meter photo."""

    meter_id: int
    serial_number: str
    resource_type: ResourceType
    unit: str
    recognized_value: float
    raw_ocr_text: str
    confidence: float = Field(ge=0.0, le=1.0)
    is_fallback: bool
    previous_value: float | None = None
    estimated_consumption: float = 0.0
    estimated_cost_rub: float = 0.0
    reading_date: date
    message: str


class ReadingConfirmRequest(BaseModel):
    """Confirmation payload to persist a meter reading and trigger anomaly detection."""

    meter_id: int
    reading_date: date
    value: float = Field(ge=0.0)
    outside_temp_c: float | None = None
    source: ReadingSource = ReadingSource.OCR_PHOTO


class ReadingConfirmResponse(BaseModel):
    """Response after persisting a confirmed reading and evaluating anomalies."""

    reading: ReadingRead
    anomaly_severity: AnomalySeverity
    deviation_pct: float | None = None
    anomaly_reason: str | None = None
    created_ticket: MaintenanceTicketRead | None = None


class ExcelImportResponse(BaseModel):
    """Summary of bulk readings import from Excel/CSV."""

    imported_count: int
    updated_count: int
    skipped_count: int
    anomalies_detected: int
    tickets_created: int
    errors: list[str] = Field(default_factory=list)
