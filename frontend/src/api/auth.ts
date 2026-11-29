import type { DemoUsersResponse } from "../types/auth";
import { apiGet } from "./client";

export async function getDemoUsers(
  signal?: AbortSignal
): Promise<DemoUsersResponse> {
  return apiGet<DemoUsersResponse>("/auth/demo-users", undefined, signal);
}
