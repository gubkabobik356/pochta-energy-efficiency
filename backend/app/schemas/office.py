"""Pydantic v2 schemas for postal offices and aggregated metrics."""

from datetime import date
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import AnomalySeverity, BuildingType, HeatingType, ResourceType
from app.schemas.equipment import EquipmentRead
from app.schemas.maintenance_ticket import MaintenanceTicketRead
from app.schemas.meter import MeterRead
from app.schemas.reading import ReadingRead


class OfficeBase(BaseModel):
    """Base fields describing a postal office."""

    postal_code: str
    name: str
    region: str
    city: str
    address: str
    area_sqm: float
    building_type: BuildingType
    heating_type: HeatingType
    staff_count: int
    daily_traffic: int
    floors: int = 1
    year_built: int | None = None
    working_hours: str = "Пн-Пт 08:00-20:00, Сб 09:00-18:00"
    responsible_person: str = "Начальник ОПС"
    photo_url: str | None = None
    custom_fields: dict[str, Any] = Field(default_factory=dict)


class OfficeSummary(OfficeBase):
    """Office overview enriched with aggregated consumption and anomaly flags."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    meters_count: int = 0
    latest_reading_date: date | None = None
    latest_month_cost_rub: float = 0.0
    total_12m_cost_rub: float = 0.0
    cost_per_sqm_rub: float = 0.0
    cost_per_visitor_rub: float = 0.0
    latest_consumption_by_resource: dict[ResourceType, float] = Field(
        default_factory=dict
    )
    has_anomaly: bool = False
    max_anomaly_severity: AnomalySeverity = AnomalySeverity.NORMAL
    anomaly_count: int = 0
    anomaly_reasons: list[str] = Field(default_factory=list)
    open_tickets_count: int = 0
    estimated_daily_loss_rub: float = 0.0
    estimated_annual_savings_rub: float = 0.0
    completeness_pct: int = 100
    missing_criteria: list[str] = Field(default_factory=list)
    hdd_index: float | None = None


class OfficeDetail(OfficeSummary):
    """Detailed postal office passport including meters, equipment, readings, and work log."""

    meters: list[MeterRead] = Field(default_factory=list)
    equipment: list[EquipmentRead] = Field(default_factory=list)
    readings: list[ReadingRead] = Field(default_factory=list)
    maintenance_tickets: list[MaintenanceTicketRead] = Field(default_factory=list)


class OfficeUpdate(BaseModel):
    """Partial update payload for an office card including validated custom_fields."""

    name: str | None = Field(default=None, min_length=2, max_length=255)
    address: str | None = Field(default=None, min_length=3, max_length=255)
    area_sqm: float | None = Field(default=None, gt=0)
    building_type: BuildingType | None = None
    heating_type: HeatingType | None = None
    staff_count: int | None = Field(default=None, ge=1)
    daily_traffic: int | None = Field(default=None, ge=1)
    floors: int | None = Field(default=None, ge=1)
    working_hours: str | None = Field(default=None, max_length=120)
    responsible_person: str | None = Field(default=None, max_length=160)
    photo_url: str | None = Field(default=None, max_length=500)
    custom_fields: dict[str, Any] | None = None


class OfficeListResponse(BaseModel):
    """Paginated/summary response for GET /api/v1/offices."""

    total: int
    anomalous_offices_count: int
    total_latest_month_cost_rub: float
    total_estimated_daily_loss_rub: float
    items: list[OfficeSummary]
