"""Pydantic v2 schemas for energy analytics, anomaly detection, and comparison."""

from datetime import date

from pydantic import BaseModel, Field

from app.models.enums import AnomalySeverity, BuildingType, ResourceType, WorkType


class AnomalyDetectionRequest(BaseModel):
    """Optional parameters for triggering anomaly recalculation."""

    office_id: int | None = None
    period_date: date | None = None


class AnomalyDetectionItem(BaseModel):
    """Single meter reading anomaly evaluation result."""

    office_id: int
    postal_code: str
    office_name: str
    meter_id: int
    reading_id: int
    reading_date: date
    resource_type: ResourceType
    unit: str
    consumption: float
    cost_rub: float
    consumption_per_sqm: float
    consumption_per_visitor: float
    history_baseline_per_sqm: float | None = None
    cluster_median_per_sqm: float | None = None
    history_deviation_pct: float | None = None
    cluster_deviation_pct: float | None = None
    deviation_pct: float
    severity: AnomalySeverity
    reason: str | None = None
    recommendation_text: str | None = None
    estimated_annual_savings_rub: float = 0.0
    ticket_created: bool = False
    ticket_id: int | None = None


class AnomalyDetectionResponse(BaseModel):
    """Aggregated response for POST /api/v1/analytics/detect-anomalies."""

    checked_readings: int
    normal_count: int
    warnings_count: int
    critical_count: int
    tickets_created: int
    total_potential_annual_savings_rub: float
    items: list[AnomalyDetectionItem] = Field(default_factory=list)


class ResourceConsumptionSummary(BaseModel):
    """Consumption and cost aggregated by resource type."""

    resource_type: ResourceType
    unit: str
    total_consumption: float
    total_cost_rub: float
    avg_tariff_rub: float


class AnomaliesSummary(BaseModel):
    """Network-wide anomaly status breakdown."""

    normal_offices: int
    warning_offices: int
    critical_offices: int
    total_anomaly_readings: int


class MaintenanceSummary(BaseModel):
    """Breakdown of operational work log (TO, cleaning, meter verifications, repairs)."""

    total_tickets: int
    by_work_type: dict[WorkType, int] = Field(default_factory=dict)
    open_count: int
    in_progress_count: int
    done_count: int
    overdue_count: int
    upcoming_14d_count: int


class DashboardSummaryResponse(BaseModel):
    """Executive KPI summary for GET /api/v1/analytics/dashboard-summary."""

    latest_period_date: date | None = None
    offices_count: int
    total_area_sqm: float
    total_daily_traffic: int
    latest_month_cost_rub: float
    total_12m_cost_rub: float
    latest_month_electricity_kwh: float
    total_12m_electricity_kwh: float
    avg_cost_per_sqm_rub: float
    avg_electricity_per_sqm_kwh: float
    avg_cost_per_visitor_rub: float
    avg_electricity_per_visitor_kwh: float
    potential_annual_savings_rub: float
    consumption_by_resource: list[ResourceConsumptionSummary] = Field(
        default_factory=list
    )
    anomalies_summary: AnomaliesSummary
    maintenance_summary: MaintenanceSummary


class OfficeCompareMetric(BaseModel):
    """Comparison row for a single postal office."""

    office_id: int
    postal_code: str
    name: str
    building_type: BuildingType
    area_sqm: float
    daily_traffic: int
    current_period_cost_rub: float
    previous_period_cost_rub: float
    cost_change_pct: float | None = None
    current_period_consumption: float
    previous_period_consumption: float
    consumption_change_pct: float | None = None
    cost_per_sqm_rub: float
    cost_per_visitor_rub: float
    consumption_per_sqm: float
    consumption_per_visitor: float
    consumption_by_resource: dict[ResourceType, float] = Field(default_factory=dict)
    cost_by_resource: dict[ResourceType, float] = Field(default_factory=dict)
    efficiency_rank: int


class OfficeCompareResponse(BaseModel):
    """Response for GET /api/v1/analytics/compare."""

    months: int
    resource_type: ResourceType | None = None
    current_period_start: date | None = None
    current_period_end: date | None = None
    previous_period_start: date | None = None
    previous_period_end: date | None = None
    items: list[OfficeCompareMetric] = Field(default_factory=list)
