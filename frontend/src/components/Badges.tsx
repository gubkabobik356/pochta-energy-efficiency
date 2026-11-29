import type {
  AnomalySeverity,
  ReadingSource,
  ResourceType,
  TicketPriority,
  TicketStatus,
  TicketType,
  WorkType,
} from "../types/common";
import {
  READING_SOURCE_LABELS,
  RESOURCE_LABELS,
  SEVERITY_LABELS,
  TICKET_PRIORITY_LABELS,
  TICKET_STATUS_LABELS,
  TICKET_TYPE_LABELS,
  WORK_TYPE_LABELS,
} from "../utils/format";

export function SeverityBadge({ severity }: { severity: AnomalySeverity }) {
  const styles: Record<AnomalySeverity, string> = {
    normal: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    warning: "bg-amber-50 text-amber-800 ring-amber-200",
    critical: "bg-red-50 text-red-700 ring-red-200",
  };
  const dot: Record<AnomalySeverity, string> = {
    normal: "bg-emerald-500",
    warning: "bg-amber-500",
    critical: "bg-red-600",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${styles[severity]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot[severity]}`} />
      {SEVERITY_LABELS[severity]}
    </span>
  );
}

export function ResourceBadge({ resource }: { resource: ResourceType }) {
  const styles: Record<ResourceType, string> = {
    electricity: "bg-pochta-light text-pochta-blue ring-pochta-blue/20",
    heating: "bg-orange-50 text-orange-700 ring-orange-200",
    cold_water: "bg-sky-50 text-sky-700 ring-sky-200",
    hot_water: "bg-rose-50 text-rose-700 ring-rose-200",
    gas: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  };
  return (
    <span
      className={`inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${styles[resource]}`}
    >
      {RESOURCE_LABELS[resource]}
    </span>
  );
}

export function WorkTypeBadge({ workType }: { workType: WorkType }) {
  const styles: Record<WorkType, string> = {
    cleaning: "bg-teal-50 text-teal-700 ring-teal-200",
    maintenance: "bg-pochta-light text-pochta-blue ring-pochta-blue/20",
    meter_verification: "bg-violet-50 text-violet-700 ring-violet-200",
    repair: "bg-rose-50 text-rose-700 ring-rose-200",
  };
  return (
    <span
      className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${styles[workType]}`}
    >
      {WORK_TYPE_LABELS[workType]}
    </span>
  );
}

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const styles: Record<TicketStatus, string> = {
    pending_approval: "bg-orange-50 text-orange-800 ring-orange-300",
    open: "bg-pochta-light text-pochta-blue ring-pochta-blue/30",
    new: "bg-blue-50 text-blue-700 ring-blue-200",
    in_progress: "bg-amber-50 text-amber-800 ring-amber-200",
    done: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    rejected: "bg-slate-100 text-slate-600 ring-slate-300",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${styles[status]}`}
    >
      {status === "pending_approval" && (
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-600" />
      )}
      {TICKET_STATUS_LABELS[status]}
    </span>
  );
}

export function TicketPriorityBadge({ priority }: { priority: TicketPriority }) {
  const styles: Record<TicketPriority, string> = {
    low: "bg-slate-100 text-slate-600",
    medium: "bg-amber-100/80 text-amber-800",
    high: "bg-red-100 text-red-700",
  };
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${styles[priority]}`}
    >
      Приоритет: {TICKET_PRIORITY_LABELS[priority]}
    </span>
  );
}

export function TicketTypeBadge({ type }: { type: TicketType }) {
  const styles: Record<TicketType, string> = {
    planned: "bg-slate-100 text-slate-700",
    anomaly_auto: "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200",
    emergency: "bg-orange-100 text-orange-800",
  };
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${styles[type]}`}
    >
      {TICKET_TYPE_LABELS[type]}
    </span>
  );
}

export function ReadingSourceBadge({ source }: { source: ReadingSource }) {
  const styles: Record<ReadingSource, string> = {
    ocr_photo: "bg-pochta-light text-pochta-blue",
    excel_import: "bg-emerald-50 text-emerald-700",
    manual: "bg-slate-100 text-slate-700",
  };
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${styles[source]}`}
    >
      {READING_SOURCE_LABELS[source]}
    </span>
  );
}
