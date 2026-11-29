export type BuildingType = "detached" | "residential_ground";
export type HeatingType = "central" | "electric" | "gas";
export type ResourceType =
  | "electricity"
  | "cold_water"
  | "hot_water"
  | "heating"
  | "gas";
export type ReadingSource = "manual" | "ocr_photo" | "excel_import";
export type AnomalySeverity = "normal" | "warning" | "critical";
export type EquipmentCategory = "heating" | "hvac" | "metering" | "lighting";
export type TicketType = "planned" | "anomaly_auto" | "emergency";
export type WorkType =
  | "cleaning"
  | "maintenance"
  | "meter_verification"
  | "repair";
export type TicketPriority = "low" | "medium" | "high";
export type TicketStatus =
  | "pending_approval"
  | "open"
  | "new"
  | "in_progress"
  | "done"
  | "rejected";
export type ReferenceCategory =
  | "office_type"
  | "equipment_type"
  | "resource_type"
  | "work_type";
export type CustomFieldEntityType = "office" | "equipment";
export type CustomFieldType = "text" | "number" | "date" | "boolean";
export type UserRole =
  | "office_staff"
  | "office_head"
  | "maintenance_service"
  | "regional_manager"
  | "admin";

export type CustomFieldValue = string | number | boolean | null;
export type CustomFieldsMap = Record<string, CustomFieldValue>;

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  database: "connected" | "unavailable";
}
