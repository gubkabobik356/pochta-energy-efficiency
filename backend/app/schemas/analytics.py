"""Pydantic v2 schemas for energy analytics, anomaly detection, and comparison."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from app.models.enums import (
    AnomalySeverity,
    BuildingType,
    ResourceType,
    TicketStatus,
    WorkType,
)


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
    pending_approval_count: int = 0
    open_count: int
    in_progress_count: int
    done_count: int
    overdue_count: int
    upcoming_14d_count: int


class MonthlyResourcePoint(BaseModel):
    """Monthly network-wide consumption totals by resource with anomaly peak count."""

    period_date: date
    electricity: float = 0.0
    heating: float = 0.0
    cold_water: float = 0.0
    hot_water: float = 0.0
    gas: float = 0.0
    total_cost_rub: float = 0.0
    anomaly_count: int = 0
    has_anomaly: bool = False
    avg_outside_temp_c: float | None = None


class SavingsBreakdownItem(BaseModel):
    """Transparent ISO 50001 savings calculation row for a single office/measure."""

    office_id: int
    postal_code: str
    office_name: str
    resource_type: ResourceType | None = None
    resource_label: str
    unit: str
    actual_consumption: float | None = None
    norm_consumption: float | None = None
    excess_consumption: float
    tariff_rub: float
    season_months: int
    annual_savings_rub: float
    category: Literal["quick_win", "investment", "rso_penalty"]
    cause: str
    status: TicketStatus
    ticket_id: int | None = None
    ticket_title: str


class PzaRoiItem(BaseModel):
    """Weather-dependent automation (ПЗА) payback calculation for a single office."""

    office_id: int
    postal_code: str
    office_name: str
    region: str
    area_sqm: float
    annual_heating_cost_rub: float
    capex_rub: float
    expected_annual_savings_rub: float
    payback_months: float
    is_fast_payback: bool


class PzaRoiSummary(BaseModel):
    """Network or office-level ROI summary for installing PZA (weather-dependent automation)."""

    eligible_offices_count: int
    installed_offices_count: int
    fast_payback_count: int
    unit_capex_rub: float
    total_capex_rub: float
    total_annual_savings_rub: float
    avg_payback_months: float | None = None
    items: list[PzaRoiItem] = Field(default_factory=list)


class SavingsBreakdownSummary(BaseModel):
    """Executive decomposition of potential annual savings into quick wins, investments & RSO penalties."""

    total_annual_savings_rub: float
    quick_wins_rub: float
    investment_rub: float
    rso_penalties_rub: float = 0.0
    pza_summary: PzaRoiSummary | None = None
    items: list[SavingsBreakdownItem] = Field(default_factory=list)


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
    avg_completeness_pct: float = 100.0
    incomplete_offices_count: int = 0
    consumption_by_resource: list[ResourceConsumptionSummary] = Field(
        default_factory=list
    )
    monthly_dynamics: list[MonthlyResourcePoint] = Field(default_factory=list)
    savings_breakdown: SavingsBreakdownSummary | None = None
    anomalies_summary: AnomaliesSummary
    maintenance_summary: MaintenanceSummary


class RegionOfficeBrief(BaseModel):
    """Compact office card shown inside Russia map drill-down and Top-3 rankings."""

    office_id: int
    postal_code: str
    name: str
    region: str
    city: str
    area_sqm: float
    status: Literal["green", "yellow", "red"]
    completeness_pct: int
    hdd_index: float | None = None
    latest_month_cost_rub: float
    potential_annual_savings_rub: float
    has_pza: bool = False
    anomaly_count: int = 0


class RegionMapSummary(BaseModel):
    """Aggregated traffic-light metrics for a single Russian region on /map."""

    region: str
    status: Literal["green", "yellow", "red"]
    offices_count: int
    critical_offices: int
    warning_offices: int
    normal_offices: int
    avg_completeness_pct: float
    avg_hdd_index: float | None = None
    latest_month_cost_rub: float
    potential_annual_savings_rub: float
    offices: list[RegionOfficeBrief] = Field(default_factory=list)


class RegionsMapResponse(BaseModel):
    """Response for GET /api/v1/analytics/regions-map (exclusive to regional_manager)."""

    total_regions: int
    total_offices: int
    green_regions: int
    yellow_regions: int
    red_regions: int
    avg_completeness_pct: float
    regions: list[RegionMapSummary] = Field(default_factory=list)
    top_best_offices: list[RegionOfficeBrief] = Field(default_factory=list)
    top_worst_offices: list[RegionOfficeBrief] = Field(default_factory=list)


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
