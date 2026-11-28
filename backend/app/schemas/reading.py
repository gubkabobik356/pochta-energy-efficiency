"""Pydantic v2 schemas for meter readings."""

from datetime import date

from pydantic import BaseModel, ConfigDict

from app.models.enums import ReadingSource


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
    anomaly_reason: str | None = None
