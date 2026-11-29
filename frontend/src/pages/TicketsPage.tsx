import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Hammer,
  PlayCircle,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  User,
  Wrench,
  X,
  XCircle,
} from "lucide-react";

import { getOffices } from "../api/offices";
import { createTicket, getTickets, updateTicket } from "../api/tickets";
import {
  TicketPriorityBadge,
  TicketStatusBadge,
  TicketTypeBadge,
  WorkTypeBadge,
} from "../components/Badges";
import { EmptyState, ErrorBanner, LoadingSpinner } from "../components/StateBlocks";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Link, useRouter } from "../router";
import type {
  TicketPriority,
  TicketStatus,
  TicketType,
  WorkType,
} from "../types/common";
import type { OfficeSummary } from "../types/office";
import type { MaintenanceTicketRead } from "../types/ticket";
import {
  daysUntilDate,
  formatDateRu,
  formatRub,
  todayIsoDate,
  WORK_TYPE_LABELS,
} from "../utils/format";

const WORK_TYPE_TABS: Array<{ value: WorkType | ""; label: string }> = [
  { value: "", label: "Все работы" },
  { value: "cleaning", label: "Уборка" },
  { value: "maintenance", label: "ТО" },
  { value: "meter_verification", label: "Поверка счётчиков" },
  { value: "repair", label: "Ремонт" },
];

interface NewTicketFormState {
  office_id: string;
  work_type: WorkType;
  ticket_type: TicketType;
  priority: TicketPriority;
  title: string;
  description: string;
  contractor_name: string;
  assignee: string;
  scheduled_date: string;
  due_date: string;
  estimated_savings_rub: string;
  recommendation_text: string;
}

export function TicketsPage() {
  const { searchParams } = useRouter();
  const {
    currentUser,
    capabilities,
    pendingApprovals,
    refreshPendingApprovals,
  } = useAuth();
  const toast = useToast();

  const initialOfficeParam = searchParams.get("office_id");
  const initialStatusParam = searchParams.get("status") as TicketStatus | null;

  const [filterWorkType, setFilterWorkType] = useState<WorkType | "">("");
  const [filterStatus, setFilterStatus] = useState<TicketStatus | "">(
    initialStatusParam ?? ""
  );
  const [filterOfficeId, setFilterOfficeId] = useState<string>(
    initialOfficeParam ?? ""
  );

  const [tickets, setTickets] = useState<MaintenanceTicketRead[]>([]);
  const [offices, setOffices] = useState<OfficeSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  // Reject reason modal/inline state
  const [rejectingTicket, setRejectingTicket] =
    useState<MaintenanceTicketRead | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<NewTicketFormState>({
    office_id: initialOfficeParam ?? "",
    work_type: "maintenance",
    ticket_type: "planned",
    priority: "medium",
    title: "",
    description: "",
    contractor_name: "",
    assignee: "",
    scheduled_date: todayIsoDate(),
    due_date: "",
    estimated_savings_rub: "0",
    recommendation_text: "",
  });

  useEffect(() => {
    const paramStatus = searchParams.get("status") as TicketStatus | null;
    if (paramStatus) {
      setFilterStatus(paramStatus);
    }
    const paramOffice = searchParams.get("office_id");
    if (paramOffice) {
      setFilterOfficeId(paramOffice);
    }
  }, [searchParams]);

  const isMaintenanceRole = currentUser?.role === "maintenance_service";

  useEffect(() => {
    if (isMaintenanceRole && filterStatus === "pending_approval") {
      setFilterStatus("");
    }
  }, [isMaintenanceRole, filterStatus]);

  useEffect(() => {
    let active = true;
    async function loadOfficesList() {
      try {
        const res = await getOffices(false);
        if (!active) return;
        setOffices(res.items);
        setForm((prev) => ({
          ...prev,
          office_id:
            prev.office_id ||
            (currentUser?.office_id ? String(currentUser.office_id) : "") ||
            (res.items[0] ? String(res.items[0].id) : ""),
        }));
      } catch {
        // Handled if tickets also fail
      }
    }
    void loadOfficesList();
    return () => {
      active = false;
    };
  }, [currentUser?.office_id]);

  const loadTicketsList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getTickets({
        office_id: filterOfficeId ? Number(filterOfficeId) : null,
        work_type: filterWorkType || null,
        status: filterStatus || null,
        exclude_pending_approval: isMaintenanceRole,
      });
      setTickets(res);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Не удалось загрузить журнал работ";
      setError(msg);
      toast.error("Ошибка загрузки журнала работ", msg);
    } finally {
      setLoading(false);
    }
  }, [
    filterOfficeId,
    filterWorkType,
    filterStatus,
    isMaintenanceRole,
    toast,
  ]);

  useEffect(() => {
    void loadTicketsList();
  }, [loadTicketsList]);

  const officeById = useMemo(() => {
    const map = new Map<number, OfficeSummary>();
    for (const office of offices) {
      map.set(office.id, office);
    }
    return map;
  }, [offices]);

  const stats = useMemo(() => {
    let overdue = 0;
    let activeCount = 0;
    let pendingCount = 0;
    let totalSavings = 0;
    for (const t of tickets) {
      if (t.status === "pending_approval") {
        pendingCount++;
      }
      if (t.status !== "done" && t.status !== "rejected") {
        activeCount++;
        totalSavings += t.estimated_savings_rub;
        const days = daysUntilDate(t.due_date ?? t.scheduled_date);
        if (days !== null && days < 0) overdue++;
      }
    }
    return {
      total: tickets.length,
      overdue,
      activeCount,
      pendingCount,
      totalSavings,
    };
  }, [tickets]);

  const handleStatusChange = async (
    ticket: MaintenanceTicketRead,
    nextStatus: TicketStatus
  ) => {
    if (nextStatus === "in_progress" && !capabilities.canStartTicket(ticket)) {
      toast.warning(
        "Недостаточно прав",
        ticket.work_type === "cleaning"
          ? "Задачи уборки берут в работу сотрудник ОПС, начальник ОПС или администратор."
          : "Технические работы берут в работу служба эксплуатации и администратор."
      );
      return;
    }
    if (nextStatus === "done" && !capabilities.canCompleteTicket(ticket)) {
      toast.warning(
        "Недостаточно прав",
        ticket.work_type === "cleaning"
          ? "Отмечать уборку выполненной могут сотрудник ОПС, начальник ОПС или администратор."
          : "Закрывать технические задачи могут служба эксплуатации, администратор или начальник ОПС для своего отделения."
      );
      return;
    }

    setUpdatingId(ticket.id);
    try {
      const updated = await updateTicket(ticket.id, {
        status: nextStatus,
        completed_at:
          nextStatus === "done" ? new Date().toISOString() : undefined,
        completed_by_name:
          nextStatus === "done" ? currentUser?.full_name ?? null : undefined,
        completed_by_role:
          nextStatus === "done" ? currentUser?.role_label ?? null : undefined,
      });
      setTickets((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      toast.success(
        nextStatus === "done"
          ? "Работа отмечена выполненной"
          : "Статус заявки обновлён",
        nextStatus === "done" && currentUser
          ? `${updated.title} · Подтвердил: ${currentUser.role_label}`
          : updated.title
      );
      await refreshPendingApprovals();
    } catch (err) {
      toast.error(
        "Ошибка обновления заявки",
        err instanceof Error ? err.message : "Не удалось обновить статус"
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleApproveTicket = async (ticket: MaintenanceTicketRead) => {
    if (!capabilities.canApproveAnomalyTicket(ticket.office_id)) {
      toast.warning(
        "Недостаточно прав",
        "Согласовывать заявки по аномалиям могут начальник данного ОПС и администратор."
      );
      return;
    }
    setUpdatingId(ticket.id);
    try {
      const updated = await updateTicket(ticket.id, {
        status: "open",
        approved_by_name: currentUser?.full_name ?? null,
        approved_by_role: currentUser?.role_label ?? null,
      });
      setTickets((prev) =>
        filterStatus === "pending_approval"
          ? prev.filter((item) => item.id !== updated.id)
          : prev.map((item) => (item.id === updated.id ? updated : item))
      );
      toast.success(
        "Заявка согласована и отправлена в эксплуатацию",
        `#${updated.id} теперь видна службе эксплуатации как подтверждённая к выезду.`
      );
      await refreshPendingApprovals();
    } catch (err) {
      toast.error(
        "Ошибка согласования заявки",
        err instanceof Error ? err.message : "Не удалось согласовать заявку"
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmReject = async (event: FormEvent) => {
    event.preventDefault();
    if (!rejectingTicket) return;
    const reasonText = rejectionReason.trim();
    if (reasonText.length < 3) {
      toast.warning(
        "Укажите причину отклонения",
        "Введите короткий комментарий (например: «Проводились плановые ремонтные работы»)."
      );
      return;
    }

    setUpdatingId(rejectingTicket.id);
    try {
      const updated = await updateTicket(rejectingTicket.id, {
        status: "rejected",
        rejection_reason: reasonText,
        approved_by_name: currentUser?.full_name ?? null,
        approved_by_role: currentUser?.role_label ?? null,
      });
      setTickets((prev) =>
        filterStatus === "pending_approval"
          ? prev.filter((item) => item.id !== updated.id)
          : prev.map((item) => (item.id === updated.id ? updated : item))
      );
      toast.info(
        "Заявка отклонена (ложная тревога)",
        `#${updated.id} закрыта без выезда бригады.`
      );
      setRejectingTicket(null);
      setRejectionReason("");
      await refreshPendingApprovals();
    } catch (err) {
      toast.error(
        "Ошибка отклонения заявки",
        err instanceof Error ? err.message : "Не удалось отклонить заявку"
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCreateSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!capabilities.canCreateTickets) {
      toast.warning("Недостаточно прав для создания заявки");
      return;
    }
    const officeId = Number(form.office_id);
    if (!officeId) {
      toast.warning("Выберите отделение ОПС");
      return;
    }
    const savings = Number(form.estimated_savings_rub || 0);

    setCreating(true);
    try {
      await createTicket({
        office_id: officeId,
        work_type: form.work_type,
        ticket_type: form.ticket_type,
        priority: form.priority,
        title: form.title.trim(),
        description: form.description.trim(),
        contractor_name: form.contractor_name.trim() || null,
        assignee: form.assignee.trim() || null,
        scheduled_date: form.scheduled_date || null,
        due_date: form.due_date || null,
        estimated_savings_rub: Number.isNaN(savings) ? 0 : Math.max(0, savings),
        recommendation_text: form.recommendation_text.trim() || null,
      });
      toast.success("Плановая работа добавлена в журнал");
      setModalOpen(false);
      setForm((prev) => ({
        ...prev,
        title: "",
        description: "",
        contractor_name: "",
        assignee: "",
        due_date: "",
        estimated_savings_rub: "0",
        recommendation_text: "",
      }));
      await loadTicketsList();
    } catch (err) {
      toast.error(
        "Не удалось создать работу",
        err instanceof Error ? err.message : "Ошибка создания заявки"
      );
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Pending Approval Alert Banner for Head of ОПС & Admin */}
      {capabilities.canSeeNotifications && pendingApprovals.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-orange-300 bg-gradient-to-r from-orange-50 via-amber-50 to-white px-5 py-4 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700">
              <BellRing className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-extrabold text-orange-950">
                На согласовании у начальника ОПС: {pendingApprovals.length}{" "}
                {pendingApprovals.length === 1 ? "заявка" : "заявки"} по
                аномалиям
              </p>
              <p className="mt-0.5 text-xs text-orange-900/90">
                Подтвердите отправку в службу эксплуатации или отклоните с
                комментарием, чтобы исключить ложный выезд бригады.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              setFilterStatus(
                filterStatus === "pending_approval" ? "" : "pending_approval"
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-orange-700"
          >
            {filterStatus === "pending_approval"
              ? "Показать все заявки"
              : "Показать на согласовании"}
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-pochta-light px-3 py-1 text-xs font-semibold text-pochta-blue">
            <Wrench className="h-3.5 w-3.5" />
            Эксплуатация, подрядчики и согласование аномалий
          </div>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Графики работ, ТО, уборок и поверок
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Контроль плановых и аварийных мероприятий, согласование аномалий с
            начальником ОПС и фиксация подтверждения выполнения
          </p>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          disabled={!capabilities.canCreateTickets}
          title={
            !capabilities.canCreateTickets
              ? "Создание работ доступно начальнику ОПС, службе эксплуатации, руководителю УФПС и администратору"
              : "Создать плановую работу или заявку на ТО"
          }
          className="btn-primary"
        >
          <Plus className="h-4 w-4" />
          Новая плановая работа
        </button>
      </div>

      {/* Summary Strip */}
      <section
        className={`grid gap-3 sm:grid-cols-2 ${
          capabilities.canViewFinancials ? "lg:grid-cols-4" : "lg:grid-cols-3"
        }`}
      >
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Всего записей в выборке
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">
            {stats.total}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Активных (в т.ч. на согласовании)
          </p>
          <p className="mt-1 text-2xl font-extrabold text-pochta-blue">
            {stats.activeCount}
            {stats.pendingCount > 0 && (
              <span className="ml-2 text-xs font-bold text-orange-600">
                ({stats.pendingCount} соглас.)
              </span>
            )}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Просрочено по сроку
          </p>
          <p
            className={`mt-1 text-2xl font-extrabold ${
              stats.overdue > 0 ? "text-red-600" : "text-emerald-600"
            }`}
          >
            {stats.overdue}
          </p>
        </div>
        {capabilities.canViewFinancials && (
          <div className="card p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Оценка экономии (открытые)
            </p>
            <p className="mt-1 text-2xl font-extrabold text-emerald-700">
              {formatRub(stats.totalSavings)}
            </p>
          </div>
        )}
      </section>

      {/* Filters */}
      <section className="card p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="label-base">Тип работ</p>
            <div className="flex flex-wrap gap-1.5">
              {WORK_TYPE_TABS.map((tab) => {
                const active = filterWorkType === tab.value;
                return (
                  <button
                    key={tab.value || "all"}
                    type="button"
                    onClick={() => setFilterWorkType(tab.value)}
                    className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
                      active
                        ? "bg-pochta-blue text-white shadow-sm"
                        : "bg-slate-100 text-slate-600 hover:bg-pochta-light hover:text-pochta-blue"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:min-w-[440px]">
            <div>
              <label htmlFor="ticket-status-filter" className="label-base">
                Статус
              </label>
              <select
                id="ticket-status-filter"
                value={filterStatus}
                onChange={(e) =>
                  setFilterStatus(e.target.value as TicketStatus | "")
                }
                className="input-base"
              >
                <option value="">Все статусы</option>
                {!isMaintenanceRole && (
                  <option value="pending_approval">
                    На согласовании у начальника ОПС
                  </option>
                )}
                <option value="open">Подтверждена (в эксплуатацию)</option>
                <option value="new">Новая</option>
                <option value="in_progress">В работе</option>
                <option value="done">Выполнена</option>
                <option value="rejected">Отклонена (ложная тревога)</option>
              </select>
            </div>

            <div>
              <label htmlFor="ticket-office-filter" className="label-base">
                Отделение ОПС
              </label>
              <select
                id="ticket-office-filter"
                value={filterOfficeId}
                onChange={(e) => setFilterOfficeId(e.target.value)}
                className="input-base"
              >
                <option value="">Все отделения сети</option>
                {offices.map((office) => (
                  <option key={office.id} value={office.id}>
                    {office.postal_code} — {office.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Tickets List */}
      {loading && tickets.length === 0 ? (
        <LoadingSpinner label="Загрузка графика работ и поверок..." />
      ) : error && tickets.length === 0 ? (
        <ErrorBanner message={error} onRetry={() => void loadTicketsList()} />
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={<Hammer className="h-6 w-6" />}
          title="Заявок по выбранным фильтрам нет"
          description="Измените фильтры или создайте новую плановую работу."
        />
      ) : (
        <div className="space-y-3.5">
          {tickets.map((ticket) => {
            const office = officeById.get(ticket.office_id);
            const daysLeft = daysUntilDate(ticket.due_date);
            const isClosed =
              ticket.status === "done" || ticket.status === "rejected";
            const isOverdue = !isClosed && daysLeft !== null && daysLeft < 0;
            const isUrgentSoon =
              !isClosed &&
              daysLeft !== null &&
              daysLeft >= 0 &&
              daysLeft <= 3;

            const isPending = ticket.status === "pending_approval";
            const canApprove = capabilities.canApproveAnomalyTicket(
              ticket.office_id
            );
            const canStart = capabilities.canStartTicket(ticket);
            const canComplete = capabilities.canCompleteTicket(ticket);

            const isHeadConfirmingTech =
              currentUser?.role === "office_head" &&
              ticket.work_type !== "cleaning";

            return (
              <article
                key={ticket.id}
                className={`card p-5 transition ${
                  isPending
                    ? "border-orange-300 bg-orange-50/25"
                    : isOverdue
                      ? "border-red-300 bg-red-50/25"
                      : isClosed
                        ? "opacity-85"
                        : "hover:border-pochta-blue/30"
                }`}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  {/* Left: Main Content */}
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-400">
                        #{ticket.id}
                      </span>
                      <WorkTypeBadge workType={ticket.work_type} />
                      <TicketStatusBadge status={ticket.status} />
                      <TicketTypeBadge type={ticket.ticket_type} />
                      <TicketPriorityBadge priority={ticket.priority} />
                      {isOverdue && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-bold text-white shadow-sm">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Просрочено на {Math.abs(daysLeft)} дн.
                        </span>
                      )}
                      {isUrgentSoon && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                          <Clock className="h-3 w-3" />
                          Срок через {daysLeft} дн.
                        </span>
                      )}
                    </div>

                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        {ticket.title}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <Link
                          to={`/offices/${ticket.office_id}`}
                          className="inline-flex items-center gap-1 font-semibold text-pochta-blue hover:text-pochta-dark"
                        >
                          <Building2 className="h-3.5 w-3.5" />
                          {office
                            ? `${office.postal_code} · ${office.name}`
                            : `ОПС #${ticket.office_id}`}
                        </Link>
                        {ticket.contractor_name && (
                          <span className="inline-flex items-center gap-1">
                            <Wrench className="h-3.5 w-3.5 text-slate-400" />
                            Подрядчик:{" "}
                            <strong className="text-slate-800">
                              {ticket.contractor_name}
                            </strong>
                          </span>
                        )}
                        {ticket.assignee && (
                          <span className="inline-flex items-center gap-1">
                            <User className="h-3.5 w-3.5 text-slate-400" />
                            Ответственный: {ticket.assignee}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-700">
                      {ticket.description}
                    </p>

                    {ticket.recommendation_text && (
                      <div className="flex items-start gap-2 rounded-xl border border-pochta-blue/15 bg-pochta-lighter/70 p-3 text-xs text-slate-700">
                        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-pochta-blue" />
                        <div>
                          <span className="font-bold text-pochta-dark">
                            Рекомендация:{" "}
                          </span>
                          {ticket.recommendation_text}
                        </div>
                      </div>
                    )}

                    {/* Approval / Rejection / Completion Attribution Notes */}
                    {ticket.status === "open" && ticket.approved_by_role && (
                      <div className="inline-flex items-center gap-1.5 rounded-lg bg-pochta-light/80 px-3 py-1.5 text-xs font-semibold text-pochta-dark">
                        <ShieldCheck className="h-4 w-4 text-pochta-blue" />
                        Согласовано в эксплуатацию: {ticket.approved_by_role}
                        {ticket.approved_by_name
                          ? ` (${ticket.approved_by_name})`
                          : ""}
                      </div>
                    )}

                    {ticket.status === "rejected" && (
                      <div className="rounded-xl border border-slate-200 bg-slate-100/90 p-3 text-xs text-slate-700">
                        <p className="font-bold text-slate-800">
                          Отклонено как ложная тревога
                          {ticket.approved_by_role
                            ? ` · ${ticket.approved_by_role}`
                            : ""}
                          {ticket.approved_by_name
                            ? ` (${ticket.approved_by_name})`
                            : ""}
                        </p>
                        {ticket.rejection_reason && (
                          <p className="mt-0.5 text-slate-600">
                            Причина: {ticket.rejection_reason}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right: Dates, Economics & Role-Based Actions */}
                  <div className="flex shrink-0 flex-col justify-between gap-3 border-t border-slate-100 pt-3 lg:w-72 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1 text-slate-500">
                          <Calendar className="h-3.5 w-3.5" />
                          План:
                        </span>
                        <span className="font-semibold text-slate-800">
                          {formatDateRu(ticket.scheduled_date)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1 text-slate-500">
                          <Clock className="h-3.5 w-3.5" />
                          Срок (due):
                        </span>
                        <span
                          className={`font-bold ${
                            isOverdue ? "text-red-700" : "text-slate-900"
                          }`}
                        >
                          {formatDateRu(ticket.due_date)}
                        </span>
                      </div>

                      {capabilities.canViewFinancials &&
                        ticket.estimated_savings_rub > 0 && (
                          <div className="rounded-xl bg-emerald-50 p-2.5 text-emerald-900">
                          <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <TrendingDown className="h-3.5 w-3.5" />
                            Оценка экономии
                          </div>
                          <p className="mt-0.5 text-sm font-extrabold">
                            {formatRub(ticket.estimated_savings_rub)} / год
                          </p>
                          {ticket.estimated_loss_per_day > 0 && (
                            <p className="text-[11px] text-emerald-700">
                              Потери: {formatRub(ticket.estimated_loss_per_day)}
                              /день
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Action Buttons by Status & Role */}
                    {isPending ? (
                      canApprove ? (
                        <div className="flex flex-col gap-2">
                          <button
                            type="button"
                            disabled={updatingId === ticket.id}
                            onClick={() => void handleApproveTicket(ticket)}
                            className="btn-primary w-full py-2 text-xs"
                          >
                            <Send className="h-3.5 w-3.5" />
                            {updatingId === ticket.id
                              ? "Отправка..."
                              : "Согласовать и отправить в эксплуатацию"}
                          </button>
                          <button
                            type="button"
                            disabled={updatingId === ticket.id}
                            onClick={() => {
                              setRejectingTicket(ticket);
                              setRejectionReason("");
                            }}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Отклонить (ложная тревога)
                          </button>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-orange-200 bg-orange-50 p-2.5 text-center text-[11px] font-semibold text-orange-800">
                          Ожидает решения начальника ОПС
                        </div>
                      )
                    ) : ticket.status === "done" ? (
                      <div className="rounded-xl bg-emerald-50 p-2.5 text-center text-xs text-emerald-800">
                        <p className="flex items-center justify-center gap-1.5 font-bold text-emerald-700">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          Выполнено{" "}
                          {ticket.completed_at
                            ? formatDateRu(ticket.completed_at)
                            : ""}
                        </p>
                        {(ticket.completed_by_role ||
                          ticket.completed_by_name) && (
                          <p className="mt-1 text-[11px] font-medium text-emerald-700/90">
                            Подтвердил:{" "}
                            <strong>
                              {ticket.completed_by_role ??
                                ticket.completed_by_name}
                            </strong>
                            {ticket.completed_by_role &&
                            ticket.completed_by_name
                              ? ` (${ticket.completed_by_name})`
                              : ""}
                          </p>
                        )}
                      </div>
                    ) : ticket.status === "rejected" ? (
                      <div className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 py-2 text-xs font-bold text-slate-600">
                        <XCircle className="h-4 w-4" />
                        Закрыто без выезда
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {(ticket.status === "new" ||
                          ticket.status === "open") &&
                          canStart && (
                            <button
                              type="button"
                              disabled={updatingId === ticket.id}
                              onClick={() =>
                                void handleStatusChange(ticket, "in_progress")
                              }
                              className="btn-secondary w-full py-2 text-xs"
                            >
                              <PlayCircle className="h-4 w-4 text-pochta-blue" />
                              Взять в работу
                            </button>
                          )}

                        {canComplete ? (
                          <button
                            type="button"
                            disabled={updatingId === ticket.id}
                            onClick={() =>
                              void handleStatusChange(ticket, "done")
                            }
                            className="btn-primary w-full bg-emerald-600 py-2 text-xs hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            {updatingId === ticket.id
                              ? "Обновление..."
                              : isHeadConfirmingTech
                                ? "Подтвердить выполнение"
                                : "Отметить выполненным"}
                          </button>
                        ) : (
                          <div className="rounded-xl bg-slate-50 px-3 py-2 text-center text-[11px] text-slate-500">
                            {ticket.work_type === "cleaning"
                              ? "Закрывается сотрудником или начальником ОПС"
                              : "Выполняется службой эксплуатации / подтверждается начальником ОПС"}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal: Reject False-Alarm Anomaly Ticket */}
      {rejectingTicket && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-ticket-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2
                  id="reject-ticket-title"
                  className="text-base font-extrabold text-slate-900"
                >
                  Отклонить заявку #{rejectingTicket.id} (ложная тревога)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {rejectingTicket.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectingTicket(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Закрыть окно"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleConfirmReject(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label htmlFor="rejection-reason" className="label-base">
                  Причина отклонения *
                </label>
                <textarea
                  id="rejection-reason"
                  required
                  minLength={3}
                  rows={3}
                  placeholder="Например: Проводились плановые ремонтные работы / временное подключение обогревателей"
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  className="input-base"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[
                    "Проводились плановые ремонтные работы",
                    "Временный рост нагрузки при пиковой рассылке",
                    "Ошибка передачи показаний, скорректировано",
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRejectionReason(preset)}
                      className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-pochta-light hover:text-pochta-blue"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setRejectingTicket(null)}
                  className="btn-secondary text-xs"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={updatingId === rejectingTicket.id}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-red-700 disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" />
                  Отклонить без выезда бригады
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Create New Planned Work */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-ticket-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2
                  id="create-ticket-title"
                  className="text-lg font-extrabold text-slate-900"
                >
                  Создать плановую работу / заявку на ТО
                </h2>
                <p className="text-xs text-slate-500">
                  Запись сразу появится в журнале работ и в сводке аналитики
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Закрыть окно"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleCreateSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="label-base">Отделение ОПС *</label>
                  <select
                    required
                    value={form.office_id}
                    onChange={(e) =>
                      setForm({ ...form, office_id: e.target.value })
                    }
                    className="input-base"
                  >
                    <option value="">Выберите отделение...</option>
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.postal_code} — {o.name} ({o.address})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="label-base">Вид работы *</label>
                  <select
                    value={form.work_type}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        work_type: e.target.value as WorkType,
                      })
                    }
                    className="input-base"
                  >
                    {(Object.keys(WORK_TYPE_LABELS) as WorkType[]).map((wt) => (
                      <option key={wt} value={wt}>
                        {WORK_TYPE_LABELS[wt]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="label-base">Приоритет</label>
                  <select
                    value={form.priority}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        priority: e.target.value as TicketPriority,
                      })
                    }
                    className="input-base"
                  >
                    <option value="low">Низкий</option>
                    <option value="medium">Средний</option>
                    <option value="high">Высокий</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="label-base">Наименование работы *</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    placeholder="Например, Поверка электросчётчика Меркурий-230"
                    value={form.title}
                    onChange={(e) =>
                      setForm({ ...form, title: e.target.value })
                    }
                    className="input-base"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="label-base">
                    Описание / диагностическая гипотеза *
                  </label>
                  <textarea
                    required
                    minLength={3}
                    rows={3}
                    placeholder="Подробности задачи, перечень работ или причина перерасхода..."
                    value={form.description}
                    onChange={(e) =>
                      setForm({ ...form, description: e.target.value })
                    }
                    className="input-base"
                  />
                </div>

                <div>
                  <label className="label-base">Подрядчик</label>
                  <input
                    type="text"
                    placeholder="ООО «ЮгЭлектроМонтаж»"
                    value={form.contractor_name}
                    onChange={(e) =>
                      setForm({ ...form, contractor_name: e.target.value })
                    }
                    className="input-base"
                  />
                </div>

                <div>
                  <label className="label-base">Ответственный</label>
                  <input
                    type="text"
                    placeholder="Инженер службы ОЭЗ"
                    value={form.assignee}
                    onChange={(e) =>
                      setForm({ ...form, assignee: e.target.value })
                    }
                    className="input-base"
                  />
                </div>

                <div>
                  <label className="label-base">Плановая дата начала</label>
                  <input
                    type="date"
                    value={form.scheduled_date}
                    onChange={(e) =>
                      setForm({ ...form, scheduled_date: e.target.value })
                    }
                    className="input-base"
                  />
                </div>

                <div>
                  <label className="label-base">Крайний срок (due date)</label>
                  <input
                    type="date"
                    value={form.due_date}
                    onChange={(e) =>
                      setForm({ ...form, due_date: e.target.value })
                    }
                    className="input-base"
                  />
                </div>

                <div>
                  <label className="label-base">Оценка экономии, ₽/год</label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={form.estimated_savings_rub}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        estimated_savings_rub: e.target.value,
                      })
                    }
                    className="input-base"
                  />
                </div>

                <div>
                  <label className="label-base">Тип заявки</label>
                  <select
                    value={form.ticket_type}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        ticket_type: e.target.value as TicketType,
                      })
                    }
                    className="input-base"
                  >
                    <option value="planned">Плановая</option>
                    <option value="emergency">Аварийная</option>
                    <option value="anomaly_auto">По аномалии</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="label-base">
                    Рекомендация (опционально)
                  </label>
                  <input
                    type="text"
                    placeholder="Дополнительные технические указания подрядчику..."
                    value={form.recommendation_text}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        recommendation_text: e.target.value,
                      })
                    }
                    className="input-base"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="btn-secondary"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="btn-primary"
                >
                  <Plus className="h-4 w-4" />
                  {creating ? "Создание..." : "Создать работу"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
