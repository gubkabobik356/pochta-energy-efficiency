"""Pydantic v2 schemas for utility meters."""

from pydantic import BaseModel, ConfigDict

from app.models.enums import ResourceType


class MeterRead(BaseModel):
    """Public representation of a utility meter."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    office_id: int
    resource_type: ResourceType
    serial_number: str
    unit: str
    tariff_rub: float
