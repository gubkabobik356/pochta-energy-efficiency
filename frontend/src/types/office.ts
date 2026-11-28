export type BuildingType = "detached" | "residential_ground";
export type HeatingType = "central" | "electric" | "gas";
export type ResourceType =
  | "electricity"
  | "cold_water"
  | "hot_water"
  | "heating"
  | "gas";

export interface OfficeSummary {
  id: number;
  postal_code: string;
  name: string;
  region: string;
  city: string;
  address: string;
  area_sqm: number;
  building_type: BuildingType;
  heating_type: HeatingType;
  staff_count: number;
  daily_traffic: number;
  meters_count: number;
  latest_reading_date: string | null;
  latest_month_cost_rub: number;
  total_12m_cost_rub: number;
  cost_per_sqm_rub: number;
  latest_consumption_by_resource: Partial<Record<ResourceType, number>>;
  has_anomaly: boolean;
  anomaly_count: number;
  anomaly_reasons: string[];
  open_tickets_count: number;
  estimated_daily_loss_rub: number;
}

export interface OfficeListResponse {
  total: number;
  anomalous_offices_count: number;
  total_latest_month_cost_rub: number;
  total_estimated_daily_loss_rub: number;
  items: OfficeSummary[];
}
