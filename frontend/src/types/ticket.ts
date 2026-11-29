import type {
  TicketPriority,
  TicketStatus,
  TicketType,
  WorkType,
} from "./common";

export interface MaintenanceTicketRead {
  id: number;
  office_id: number;
  equipment_id: number | null;
  title: string;
  description: string;
  ticket_type: TicketType;
  work_type: WorkType;
  priority: TicketPriority;
  estimated_loss_per_day: number;
  estimated_savings_rub: number;
  recommendation_text: string | null;
  status: TicketStatus;
  assignee: string | null;
  contractor_name: string | null;
  created_at: string;
  scheduled_date: string | null;
  due_date: string | null;
  completed_at: string | null;
  completed_by_name?: string | null;
  completed_by_role?: string | null;
  approved_by_name?: string | null;
  approved_by_role?: string | null;
  approved_at?: string | null;
  rejection_reason?: string | null;
}

export interface MaintenanceTicketCreate {
  office_id: number;
  equipment_id?: number | null;
  title: string;
  description: string;
  ticket_type?: TicketType;
  work_type?: WorkType;
  priority?: TicketPriority;
  estimated_loss_per_day?: number;
  estimated_savings_rub?: number;
  recommendation_text?: string | null;
  assignee?: string | null;
  contractor_name?: string | null;
  scheduled_date?: string | null;
  due_date?: string | null;
}

export interface MaintenanceTicketUpdate {
  title?: string | null;
  description?: string | null;
  work_type?: WorkType | null;
  priority?: TicketPriority | null;
  status?: TicketStatus | null;
  assignee?: string | null;
  contractor_name?: string | null;
  scheduled_date?: string | null;
  due_date?: string | null;
  completed_at?: string | null;
  completed_by_name?: string | null;
  completed_by_role?: string | null;
  approved_by_name?: string | null;
  approved_by_role?: string | null;
  rejection_reason?: string | null;
  recommendation_text?: string | null;
  estimated_savings_rub?: number | null;
}
