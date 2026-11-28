"""Pydantic v2 schemas for postal offices and aggregated metrics."""

from datetime import date

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import BuildingType, HeatingType, ResourceType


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


class OfficeSummary(OfficeBase):
    """Office overview enriched with aggregated consumption and anomaly flags."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    meters_count: int = 0
    latest_reading_date: date | None = None
    latest_month_cost_rub: float = 0.0
    total_12m_cost_rub: float = 0.0
    cost_per_sqm_rub: float = 0.0
    latest_consumption_by_resource: dict[ResourceType, float] = Field(
        default_factory=dict
    )
    has_anomaly: bool = False
    anomaly_count: int = 0
    anomaly_reasons: list[str] = Field(default_factory=list)
    open_tickets_count: int = 0
    estimated_daily_loss_rub: float = 0.0


class OfficeListResponse(BaseModel):
    """Paginated/summary response for GET /api/v1/offices."""

    total: int
    anomalous_offices_count: int
    total_latest_month_cost_rub: float
    total_estimated_daily_loss_rub: float
    items: list[OfficeSummary]
