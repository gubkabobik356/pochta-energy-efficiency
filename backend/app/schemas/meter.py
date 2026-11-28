"""Pydantic v2 schemas for utility meters."""

from datetime import date

from pydantic import BaseModel, ConfigDict, computed_field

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
    next_verification_date: date | None = None

    @computed_field  # type: ignore[prop-decorator]
    @property
    def tariff_rate(self) -> float:
        """Tariff rate in rubles per unit of resource (alias for tariff_rub)."""
        return self.tariff_rub
