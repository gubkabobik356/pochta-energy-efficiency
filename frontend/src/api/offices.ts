import type { OfficeListResponse } from "../types/office";

const RAW_API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8000";
export const API_BASE_URL = RAW_API_URL.replace(/\/+$/, "");

export async function fetchOffices(
  onlyAnomalies = false,
  signal?: AbortSignal
): Promise<OfficeListResponse> {
  const query = onlyAnomalies ? "?only_anomalies=true" : "";
  const url = `${API_BASE_URL}/api/v1/offices${query}`;

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Ошибка API (${response.status}): ${response.statusText}`);
  }

  return (await response.json()) as OfficeListResponse;
}
