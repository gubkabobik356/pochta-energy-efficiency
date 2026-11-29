import type {
  AnomalySeverity,
  BuildingType,
  CustomFieldsMap,
  EquipmentCategory,
  HeatingType,
  ResourceType,
} from "./common";
import type { ReadingRead } from "./reading";
import type { MaintenanceTicketRead } from "./ticket";

export interface MeterRead {
  id: number;
  office_id: number;
  resource_type: ResourceType;
  serial_number: string;
  unit: string;
  tariff_rub: number;
  tariff_rate: number;
  next_verification_date: string | null;
}

export interface EquipmentRead {
  id: number;
  office_id: number;
  name: string;
  category: EquipmentCategory;
  install_date: string;
  last_maintenance_date: string | null;
  next_maintenance_date: string;
  wear_percent: number;
  custom_fields: CustomFieldsMap;
}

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
  floors: number;
  year_built: number | null;
  working_hours: string;
  responsible_person: string;
  photo_url: string | null;
  custom_fields: CustomFieldsMap;
  meters_count: number;
  latest_reading_date: string | null;
  latest_month_cost_rub: number;
  total_12m_cost_rub: number;
  cost_per_sqm_rub: number;
  cost_per_visitor_rub: number;
  latest_consumption_by_resource: Partial<Record<ResourceType, number>>;
  has_anomaly: boolean;
  max_anomaly_severity: AnomalySeverity;
  anomaly_count: number;
  anomaly_reasons: string[];
  open_tickets_count: number;
  estimated_daily_loss_rub: number;
  estimated_annual_savings_rub: number;
  completeness_pct?: number;
  missing_criteria?: string[];
  hdd_index?: number | null;
}

export interface OfficeDetail extends OfficeSummary {
  meters: MeterRead[];
  equipment: EquipmentRead[];
  readings?: ReadingRead[];
  maintenance_tickets: MaintenanceTicketRead[];
}

export interface OfficeUpdate {
  name?: string | null;
  address?: string | null;
  area_sqm?: number | null;
  building_type?: BuildingType | null;
  heating_type?: HeatingType | null;
  staff_count?: number | null;
  daily_traffic?: number | null;
  floors?: number | null;
  working_hours?: string | null;
  responsible_person?: string | null;
  photo_url?: string | null;
  custom_fields?: CustomFieldsMap | null;
}

export interface OfficeListResponse {
  total: number;
  anomalous_offices_count: number;
  total_latest_month_cost_rub: number;
  total_estimated_daily_loss_rub: number;
  items: OfficeSummary[];
}
