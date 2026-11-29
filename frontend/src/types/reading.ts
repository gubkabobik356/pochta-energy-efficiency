import type { AnomalySeverity, ReadingSource, ResourceType } from "./common";
import type { MaintenanceTicketRead } from "./ticket";

export interface ReadingRead {
  id: number;
  meter_id: number;
  reading_date: string;
  value: number;
  consumption: number;
  cost_rub: number;
  outside_temp_c: number;
  source: ReadingSource;
  is_anomaly: boolean;
  anomaly_severity: AnomalySeverity;
  deviation_pct: number | null;
  anomaly_reason: string | null;
}

export interface OcrUploadResponse {
  meter_id: number;
  serial_number: string;
  resource_type: ResourceType;
  unit: string;
  recognized_value: number;
  raw_ocr_text: string;
  confidence: number;
  is_fallback: boolean;
  previous_value: number | null;
  estimated_consumption: number;
  estimated_cost_rub: number;
  reading_date: string;
  message: string;
}

export interface ReadingConfirmRequest {
  meter_id: number;
  reading_date: string;
  value: number;
  outside_temp_c?: number | null;
  source?: ReadingSource;
}

export interface ReadingConfirmResponse {
  reading: ReadingRead;
  anomaly_severity: AnomalySeverity;
  deviation_pct: number | null;
  anomaly_reason: string | null;
  created_ticket: MaintenanceTicketRead | null;
}

export interface ExcelImportResponse {
  imported_count: number;
  updated_count: number;
  skipped_count: number;
  anomalies_detected: number;
  tickets_created: number;
  errors: string[];
}
