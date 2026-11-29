import type {
  OfficeDetail,
  OfficeListResponse,
  OfficeUpdate,
} from "../types/office";
import { apiGet, apiPatch } from "./client";

export async function getOffices(
  onlyAnomalies = false,
  signal?: AbortSignal
): Promise<OfficeListResponse> {
  return apiGet<OfficeListResponse>(
    "/offices",
    onlyAnomalies ? { only_anomalies: true } : undefined,
    signal
  );
}

export async function getOfficeDetail(
  officeId: number,
  signal?: AbortSignal
): Promise<OfficeDetail> {
  return apiGet<OfficeDetail>(`/offices/${officeId}`, undefined, signal);
}

export async function updateOffice(
  officeId: number,
  payload: OfficeUpdate
): Promise<OfficeDetail> {
  return apiPatch<OfficeDetail>(`/offices/${officeId}`, payload);
}
