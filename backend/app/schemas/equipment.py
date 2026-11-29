"""Pydantic v2 schemas for engineering equipment."""

from datetime import date
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import EquipmentCategory


class EquipmentRead(BaseModel):
    """Public representation of office equipment."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    office_id: int
    name: str
    category: EquipmentCategory
    install_date: date
    last_maintenance_date: date | None = None
    next_maintenance_date: date
    wear_percent: int = Field(ge=0, le=100)
    custom_fields: dict[str, Any] = Field(default_factory=dict)
