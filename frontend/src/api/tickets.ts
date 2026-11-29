import type { TicketStatus, WorkType } from "../types/common";
import type {
  MaintenanceTicketCreate,
  MaintenanceTicketRead,
  MaintenanceTicketUpdate,
} from "../types/ticket";
import { apiGet, apiPatch, apiPost } from "./client";

export interface TicketsFilterParams {
  office_id?: number | null;
  work_type?: WorkType | null;
  status?: TicketStatus | null;
  exclude_pending_approval?: boolean;
}

export async function getTickets(
  params?: TicketsFilterParams,
  signal?: AbortSignal
): Promise<MaintenanceTicketRead[]> {
  return apiGet<MaintenanceTicketRead[]>(
    "/tickets",
    {
      office_id: params?.office_id ?? undefined,
      work_type: params?.work_type ?? undefined,
      status: params?.status ?? undefined,
      exclude_pending_approval: params?.exclude_pending_approval || undefined,
    },
    signal
  );
}

export async function createTicket(
  payload: MaintenanceTicketCreate
): Promise<MaintenanceTicketRead> {
  return apiPost<MaintenanceTicketRead>("/tickets", payload);
}

export async function updateTicket(
  ticketId: number,
  payload: MaintenanceTicketUpdate
): Promise<MaintenanceTicketRead> {
  return apiPatch<MaintenanceTicketRead>(`/tickets/${ticketId}`, payload);
}
