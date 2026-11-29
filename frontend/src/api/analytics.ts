import type {
  AnomalyDetectionRequest,
  AnomalyDetectionResponse,
  DashboardSummaryResponse,
  OfficeCompareResponse,
  RegionsMapResponse,
} from "../types/analytics";
import type { ResourceType } from "../types/common";
import { apiGet, apiPost } from "./client";

export async function getRegionsMap(
  signal?: AbortSignal
): Promise<RegionsMapResponse> {
  return apiGet<RegionsMapResponse>("/analytics/regions-map", undefined, signal);
}

export async function getDashboardSummary(
  officeId?: number | null,
  signal?: AbortSignal
): Promise<DashboardSummaryResponse> {
  return apiGet<DashboardSummaryResponse>(
    "/analytics/dashboard-summary",
    officeId ? { office_id: officeId } : undefined,
    signal
  );
}

export interface CompareOfficesParams {
  office_ids?: number[];
  resource_type?: ResourceType | null;
  months?: number;
}

export async function compareOffices(
  params?: CompareOfficesParams,
  signal?: AbortSignal
): Promise<OfficeCompareResponse> {
  return apiGet<OfficeCompareResponse>(
    "/analytics/compare",
    {
      office_ids: params?.office_ids?.length ? params.office_ids : undefined,
      resource_type: params?.resource_type ?? undefined,
      months: params?.months ?? 1,
    },
    signal
  );
}

export async function detectAnomalies(
  payload?: AnomalyDetectionRequest
): Promise<AnomalyDetectionResponse> {
  return apiPost<AnomalyDetectionResponse>(
    "/analytics/detect-anomalies",
    payload ?? {}
  );
}
