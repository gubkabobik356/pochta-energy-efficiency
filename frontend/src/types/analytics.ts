import type {
  AnomalySeverity,
  BuildingType,
  ResourceType,
  TicketStatus,
  WorkType,
} from "./common";

export interface ResourceConsumptionSummary {
  resource_type: ResourceType;
  unit: string;
  total_consumption: number;
  total_cost_rub: number;
  avg_tariff_rub: number;
}

export interface AnomaliesSummary {
  normal_offices: number;
  warning_offices: number;
  critical_offices: number;
  total_anomaly_readings: number;
}

export interface MaintenanceSummary {
  total_tickets: number;
  by_work_type: Partial<Record<WorkType, number>>;
  pending_approval_count?: number;
  open_count: number;
  in_progress_count: number;
  done_count: number;
  overdue_count: number;
  upcoming_14d_count: number;
}

export interface MonthlyResourcePoint {
  period_date: string;
  electricity: number;
  heating: number;
  cold_water: number;
  hot_water: number;
  gas: number;
  total_cost_rub: number;
  anomaly_count: number;
  has_anomaly: boolean;
  avg_outside_temp_c: number | null;
}

export interface SavingsBreakdownItem {
  office_id: number;
  postal_code: string;
  office_name: string;
  resource_type: ResourceType | null;
  resource_label: string;
  unit: string;
  actual_consumption?: number | null;
  norm_consumption?: number | null;
  excess_consumption: number;
  tariff_rub: number;
  season_months: number;
  annual_savings_rub: number;
  category: "quick_win" | "investment";
  cause: string;
  status: TicketStatus;
  ticket_id: number | null;
  ticket_title: string;
}

export interface SavingsBreakdownSummary {
  total_annual_savings_rub: number;
  quick_wins_rub: number;
  investment_rub: number;
  items: SavingsBreakdownItem[];
}

export interface DashboardSummaryResponse {
  latest_period_date: string | null;
  offices_count: number;
  total_area_sqm: number;
  total_daily_traffic: number;
  latest_month_cost_rub: number;
  total_12m_cost_rub: number;
  latest_month_electricity_kwh: number;
  total_12m_electricity_kwh: number;
  avg_cost_per_sqm_rub: number;
  avg_electricity_per_sqm_kwh: number;
  avg_cost_per_visitor_rub: number;
  avg_electricity_per_visitor_kwh: number;
  potential_annual_savings_rub: number;
  consumption_by_resource: ResourceConsumptionSummary[];
  monthly_dynamics?: MonthlyResourcePoint[];
  savings_breakdown?: SavingsBreakdownSummary | null;
  anomalies_summary: AnomaliesSummary;
  maintenance_summary: MaintenanceSummary;
}

export interface OfficeCompareMetric {
  office_id: number;
  postal_code: string;
  name: string;
  building_type: BuildingType;
  area_sqm: number;
  daily_traffic: number;
  current_period_cost_rub: number;
  previous_period_cost_rub: number;
  cost_change_pct: number | null;
  current_period_consumption: number;
  previous_period_consumption: number;
  consumption_change_pct: number | null;
  cost_per_sqm_rub: number;
  cost_per_visitor_rub: number;
  consumption_per_sqm: number;
  consumption_per_visitor: number;
  consumption_by_resource: Partial<Record<ResourceType, number>>;
  cost_by_resource: Partial<Record<ResourceType, number>>;
  efficiency_rank: number;
}

export interface OfficeCompareResponse {
  months: number;
  resource_type: ResourceType | null;
  current_period_start: string | null;
  current_period_end: string | null;
  previous_period_start: string | null;
  previous_period_end: string | null;
  items: OfficeCompareMetric[];
}

export interface AnomalyDetectionRequest {
  office_id?: number | null;
  period_date?: string | null;
}

export interface AnomalyDetectionItem {
  office_id: number;
  postal_code: string;
  office_name: string;
  meter_id: number;
  reading_id: number;
  reading_date: string;
  resource_type: ResourceType;
  unit: string;
  consumption: number;
  cost_rub: number;
  consumption_per_sqm: number;
  consumption_per_visitor: number;
  history_baseline_per_sqm: number | null;
  cluster_median_per_sqm: number | null;
  history_deviation_pct: number | null;
  cluster_deviation_pct: number | null;
  deviation_pct: number;
  severity: AnomalySeverity;
  reason: string | null;
  recommendation_text: string | null;
  estimated_annual_savings_rub: number;
  ticket_created: boolean;
  ticket_id: number | null;
}

export interface AnomalyDetectionResponse {
  checked_readings: number;
  normal_count: number;
  warnings_count: number;
  critical_count: number;
  tickets_created: number;
  total_potential_annual_savings_rub: number;
  items: AnomalyDetectionItem[];
}
