import type {
  ExcelImportResponse,
  OcrUploadResponse,
  ReadingConfirmRequest,
  ReadingConfirmResponse,
} from "../types/reading";
import { apiDownloadBlob, apiPost, apiUpload, buildQuery } from "./client";

export async function uploadOcrReading(
  meterId: number,
  file: File,
  readingDate?: string
): Promise<OcrUploadResponse> {
  const formData = new FormData();
  formData.append("meter_id", String(meterId));
  if (readingDate) {
    formData.append("reading_date", readingDate);
  }
  formData.append("file", file);
  return apiUpload<OcrUploadResponse>("/readings/ocr-upload", formData);
}

export async function confirmReading(
  payload: ReadingConfirmRequest
): Promise<ReadingConfirmResponse> {
  return apiPost<ReadingConfirmResponse>("/readings/confirm", payload);
}

export async function importExcelReadings(
  file: File,
  officeId?: number | null
): Promise<ExcelImportResponse> {
  const formData = new FormData();
  formData.append("file", file);
  const qs = buildQuery(officeId ? { office_id: officeId } : undefined);
  return apiUpload<ExcelImportResponse>(`/readings/import-excel${qs}`, formData);
}

export async function downloadImportTemplate(
  officeId?: number | null
): Promise<void> {
  const qs = buildQuery(officeId ? { office_id: officeId } : undefined);
  const filename = officeId
    ? `pochta_energo_template_office_${officeId}.xlsx`
    : "pochta_energo_import_template.xlsx";
  return apiDownloadBlob(`/reports/import-template${qs}`, filename);
}

export async function downloadExcelReport(
  officeId?: number | null
): Promise<void> {
  const qs = buildQuery(officeId ? { office_id: officeId } : undefined);
  const filename = officeId
    ? `pochta_energo_report_office_${officeId}.xlsx`
    : "pochta_energo_report.xlsx";
  return apiDownloadBlob(`/reports/export-excel${qs}`, filename);
}
