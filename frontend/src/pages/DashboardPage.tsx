import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BellRing,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  Flame,
  Gauge,
  MapPin,
  RefreshCw,
  Sparkles,
  TrendingDown,
  Wallet,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  compareOffices,
  detectAnomalies,
  getDashboardSummary,
} from "../api/analytics";
import { getOffices } from "../api/offices";
import { downloadExcelReport } from "../api/readings";
import { getTickets } from "../api/tickets";
import { SeverityBadge } from "../components/Badges";
import { SavingsBreakdownModal } from "../components/SavingsBreakdownModal";
import {
  EmptyState,
  ErrorBanner,
  LoadingSpinner,
} from "../components/StateBlocks";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Link, useRouter } from "../router";
import type {
  AnomalyDetectionResponse,
  DashboardSummaryResponse,
  MonthlyResourcePoint,
  OfficeCompareResponse,
} from "../types/analytics";
import type { ResourceType } from "../types/common";
import type { OfficeSummary } from "../types/office";
import type { MaintenanceTicketRead } from "../types/ticket";
import {
  formatDateRu,
  formatMonthShort,
  formatNumber,
  formatRub,
  RESOURCE_COLORS,
  RESOURCE_LABELS,
  RESOURCE_UNITS,
} from "../utils/format";

type DynamicsMetric =
  | "total_cost_rub"
  | "electricity"
  | "heating"
  | "cold_water"
  | "gas";
type CompareBasis = "per_sqm" | "per_visitor";

interface DynamicsChartRow {
  period_date: string;
  label: string;
  value: number;
  total_cost_rub: number;
  anomaly_count: number;
  has_anomaly: boolean;
  avg_outside_temp_c: number | null;
}

const DYNAMICS_OPTIONS: Array<{
  key: DynamicsMetric;
  label: string;
  unit: string;
  color: string;
}> = [
  { key: "total_cost_rub", label: "Все ресурсы (₽)", unit: "₽", color: "#0055A5" },
  { key: "electricity", label: "Электричество", unit: "кВт·ч", color: "#0055A5" },
  { key: "heating", label: "Отопление", unit: "Гкал", color: "#EA580C" },
  { key: "cold_water", label: "Вода ХВС", unit: "м³", color: "#0284C7" },
  { key: "gas", label: "Газ", unit: "м³", color: "#10B981" },
];

export function DashboardPage() {
  const {
    currentUser,
    capabilities,
    pendingApprovals,
    refreshPendingApprovals,
  } = useAuth();
  const toast = useToast();

  const isOfficeHead =
    currentUser?.role === "office_head" && currentUser.office_id !== null;
  const isMaintenanceService = currentUser?.role === "maintenance_service";
  const scopedOfficeId = isOfficeHead ? currentUser.office_id : null;

  const compareSectionRef = useRef<HTMLElement | null>(null);

  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [offices, setOffices] = useState<OfficeSummary[]>([]);
  const [tickets, setTickets] = useState<MaintenanceTicketRead[]>([]);
  const [compareData, setCompareData] = useState<OfficeCompareResponse | null>(
    null
  );
  const [lastDetection, setLastDetection] =
    useState<AnomalyDetectionResponse | null>(null);

  const [loading, setLoading] = useState(true);
  const [compareLoading, setCompareLoading] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [dynamicsMetric, setDynamicsMetric] =
    useState<DynamicsMetric>("electricity");
  const [showHeadCompare, setShowHeadCompare] = useState(false);
  const { searchParams, navigate } = useRouter();
  const [savingsModalOpen, setSavingsModalOpen] = useState(false);
  const [savingsModalTab, setSavingsModalTab] = useState<"savings" | "pza">(
    "savings"
  );
  const [openRsoDirectly, setOpenRsoDirectly] = useState(false);

  useEffect(() => {
    if (isOfficeHead && searchParams.get("open_rso") === "1") {
      setOpenRsoDirectly(true);
      setSavingsModalOpen(true);
      navigate("/", { replace: true });
    }
  }, [isOfficeHead, searchParams, navigate]);
  const [selectedOfficeIds, setSelectedOfficeIds] = useState<number[]>([]);
  const [compareResource, setCompareResource] = useState<ResourceType | "">("");
  const [compareMonths, setCompareMonths] = useState<number>(1);
  const [compareBasis, setCompareBasis] = useState<CompareBasis>("per_sqm");

  useEffect(() => {
    setShowHeadCompare(false);
    setSavingsModalOpen(false);
    if (isMaintenanceService && dynamicsMetric === "total_cost_rub") {
      setDynamicsMetric("electricity");
    }
  }, [currentUser?.role, isMaintenanceService, dynamicsMetric]);

  // Smooth autoscroll when office_head opens "Сравнить моё ОПС с другими"
  useEffect(() => {
    if (isOfficeHead && showHeadCompare) {
      const timer = window.setTimeout(() => {
        compareSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 80);
      return () => window.clearTimeout(timer);
    }
  }, [isOfficeHead, showHeadCompare]);

  const loadMainData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, officesRes, ticketsRes] = await Promise.all([
        getDashboardSummary(scopedOfficeId),
        getOffices(false),
        getTickets({
          office_id: scopedOfficeId ?? undefined,
          exclude_pending_approval: isMaintenanceService,
        }),
      ]);
      setSummary(summaryRes);
      setOffices(officesRes.items);
      setTickets(ticketsRes);

      setSelectedOfficeIds((prev) => {
        if (scopedOfficeId) {
          const own = officesRes.items.find((o) => o.id === scopedOfficeId);
          if (own) {
            const peers = officesRes.items
              .filter(
                (o) =>
                  o.id !== own.id && o.building_type === own.building_type
              )
              .sort(
                (a, b) =>
                  Math.abs(a.area_sqm - own.area_sqm) -
                  Math.abs(b.area_sqm - own.area_sqm)
              )
              .slice(0, 4);
            return [own.id, ...peers.map((p) => p.id)];
          }
        }
        if (prev.length > 0 && !scopedOfficeId) return prev;
        const anomalous = officesRes.items
          .filter((o) => o.has_anomaly)
          .slice(0, 4);
        const normal = officesRes.items
          .filter((o) => !o.has_anomaly)
          .slice(0, Math.max(2, 6 - anomalous.length));
        return [...anomalous, ...normal].slice(0, 6).map((o) => o.id);
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Ошибка загрузки аналитики";
      setError(msg);
      toast.error("Ошибка загрузки аналитики", msg);
    } finally {
      setLoading(false);
    }
  }, [scopedOfficeId, isMaintenanceService, toast]);

  useEffect(() => {
    void loadMainData();
  }, [loadMainData]);

  const shouldRenderCompare = !isOfficeHead || showHeadCompare;

  useEffect(() => {
    if (offices.length === 0 || !shouldRenderCompare) return;
    const controller = new AbortController();
    let active = true;

    async function loadCompare() {
      setCompareLoading(true);
      try {
        const res = await compareOffices(
          {
            office_ids:
              selectedOfficeIds.length > 0 ? selectedOfficeIds : undefined,
            resource_type: compareResource || null,
            months: compareMonths,
          },
          controller.signal
        );
        if (active) setCompareData(res);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (active) {
          toast.error(
            "Ошибка сравнения ОПС",
            err instanceof Error ? err.message : "Не удалось сравнить отделения"
          );
        }
      } finally {
        if (active) setCompareLoading(false);
      }
    }

    void loadCompare();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    offices.length,
    shouldRenderCompare,
    selectedOfficeIds,
    compareResource,
    compareMonths,
    toast,
  ]);

  const handleDetectAnomalies = async () => {
    if (!capabilities.canDetectAnomalies) {
      toast.warning(
        "Недостаточно прав",
        "Пересчёт аномалий доступен службе эксплуатации, руководителю УФПС и администратору."
      );
      return;
    }
    setDetecting(true);
    try {
      const result = await detectAnomalies({});
      setLastDetection(result);
      toast.success(
        "Пересчёт аномалий завершён",
        `Проверено ${result.checked_readings} показаний: критических ${result.critical_count}, предупреждений ${result.warnings_count}. Новых заявок на согласовании: ${result.tickets_created}.`
      );
      await Promise.all([loadMainData(), refreshPendingApprovals()]);
    } catch (err) {
      toast.error(
        "Ошибка пересчёта аномалий",
        err instanceof Error ? err.message : "Не удалось выполнить пересчёт"
      );
    } finally {
      setDetecting(false);
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      await downloadExcelReport(scopedOfficeId);
      toast.success(
        "Отчёт Excel сформирован",
        scopedOfficeId
          ? "Выгружен аналитический отчёт по вашему отделению ОПС."
          : "Выгружен сводный аналитический отчёт по всей сети ОПС."
      );
    } catch (err) {
      toast.error(
        "Ошибка выгрузки Excel",
        err instanceof Error ? err.message : "Не удалось скачать отчёт"
      );
    } finally {
      setExporting(false);
    }
  };

  const handleToggleHeadCompare = () => {
    setShowHeadCompare((prev) => !prev);
  };

  const toggleOfficeInCompare = (officeId: number) => {
    setSelectedOfficeIds((prev) => {
      if (prev.includes(officeId)) {
        if (prev.length <= 2) return prev;
        if (scopedOfficeId && officeId === scopedOfficeId) return prev;
        return prev.filter((id) => id !== officeId);
      }
      if (prev.length >= 8) {
        toast.info(
          "Максимум 8 отделений",
          "Для наглядности графика выберите до 8 ОПС."
        );
        return prev;
      }
      return [...prev, officeId];
    });
  };

  const ownOffice = useMemo(
    () =>
      scopedOfficeId
        ? offices.find((o) => o.id === scopedOfficeId) ?? null
        : null,
    [offices, scopedOfficeId]
  );

  const visibleDynamicsOptions = useMemo(
    () =>
      isMaintenanceService
        ? DYNAMICS_OPTIONS.filter((opt) => opt.key !== "total_cost_rub")
        : DYNAMICS_OPTIONS,
    [isMaintenanceService]
  );

  const activeDynamicsOption =
    visibleDynamicsOptions.find((opt) => opt.key === dynamicsMetric) ??
    visibleDynamicsOptions[0];

  const dynamicsChartData: DynamicsChartRow[] = useMemo(() => {
    const raw: MonthlyResourcePoint[] = summary?.monthly_dynamics ?? [];
    return raw.map((point) => ({
      period_date: point.period_date,
      label: formatMonthShort(point.period_date),
      value: point[dynamicsMetric],
      total_cost_rub: point.total_cost_rub,
      anomaly_count: point.anomaly_count,
      has_anomaly: point.has_anomaly,
      avg_outside_temp_c: point.avg_outside_temp_c,
    }));
  }, [summary?.monthly_dynamics, dynamicsMetric]);

  const compareChartData = useMemo(() => {
    const items = compareData?.items ?? [];
    const usePhysical = Boolean(compareResource);
    const scaleFactor =
      usePhysical &&
      compareBasis === "per_visitor" &&
      (compareResource === "heating" || compareResource === "cold_water")
        ? 1000
        : 1;
    const decimals =
      compareResource === "heating" && compareBasis === "per_sqm"
        ? 3
        : compareBasis === "per_visitor" && scaleFactor === 1
          ? 3
          : 2;
    return items.map((row) => {
      const rawValue =
        compareBasis === "per_sqm"
          ? usePhysical
            ? row.consumption_per_sqm
            : row.cost_per_sqm_rub
          : usePhysical
            ? row.consumption_per_visitor
            : row.cost_per_visitor_rub;
      const scaledValue = rawValue * scaleFactor;
      const office = offices.find((o) => o.id === row.office_id);
      return {
        ...row,
        metricValue: Number(scaledValue.toFixed(decimals)),
        has_anomaly: office?.has_anomaly ?? false,
        isOwn: scopedOfficeId === row.office_id,
      };
    });
  }, [
    compareData?.items,
    compareBasis,
    compareResource,
    offices,
    scopedOfficeId,
  ]);

  const problematicOffices = useMemo(() => {
    const candidateOffices = scopedOfficeId
      ? offices.filter((o) => o.id === scopedOfficeId)
      : offices.filter((o) => o.has_anomaly);

    const sorted = [...candidateOffices].sort(
      (a, b) =>
        b.estimated_annual_savings_rub - a.estimated_annual_savings_rub ||
        b.anomaly_count - a.anomaly_count
    );

    return sorted
      .map((office) => {
        const detectionItems =
          lastDetection?.items.filter(
            (item) =>
              item.office_id === office.id && item.severity !== "normal"
          ) ?? [];
        const activeTickets = tickets.filter(
          (t) =>
            t.office_id === office.id &&
            t.status !== "done" &&
            t.status !== "rejected"
        );
        const pendingTicket = activeTickets.find(
          (t) => t.status === "pending_approval"
        );
        if (!office.has_anomaly && !pendingTicket && activeTickets.length === 0) {
          return null;
        }
        const recommendation =
          detectionItems[0]?.recommendation_text ??
          pendingTicket?.recommendation_text ??
          activeTickets.find((t) => t.recommendation_text)
            ?.recommendation_text ??
          "Рекомендуется выполнить энергоаудит узлов учёта, проверить режим работы HVAC/ИТП и устранить непроизводительный перерасход.";
        const rootCause =
          office.anomaly_reasons[0] ??
          pendingTicket?.description ??
          "Зафиксировано превышение удельного потребления относительно нормы.";
        const annualSavings =
          office.estimated_annual_savings_rub > 0
            ? office.estimated_annual_savings_rub
            : activeTickets.reduce((acc, t) => acc + t.estimated_savings_rub, 0);
        return {
          office,
          recommendation,
          rootCause,
          annualSavings,
          openTicketsCount: activeTickets.length,
          hasPendingApproval: Boolean(pendingTicket),
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [offices, tickets, lastDetection, scopedOfficeId]);

  if (loading && !summary) {
    return <LoadingSpinner label="Загрузка аналитики энергопотребления..." />;
  }

  if (error && !summary) {
    return <ErrorBanner message={error} onRetry={() => void loadMainData()} />;
  }

  const compareUnitLabel = compareResource
    ? compareBasis === "per_visitor" && compareResource === "heating"
      ? "мГкал/пос."
      : compareBasis === "per_visitor" && compareResource === "cold_water"
        ? "л/пос."
        : `${RESOURCE_UNITS[compareResource]}/${
            compareBasis === "per_sqm" ? "м²" : "пос."
          }`
    : `₽/${compareBasis === "per_sqm" ? "м²" : "пос."}`;

  const pendingCount =
    summary?.maintenance_summary.pending_approval_count ??
    pendingApprovals.length;

  const activeWorkCountForMaint =
    (summary?.maintenance_summary.open_count ?? 0) +
    (summary?.maintenance_summary.in_progress_count ?? 0);

  // Reusable Dynamics Section
  const dynamicsSection = (
    <section
      className={`card p-5 ${
        isMaintenanceService || !shouldRenderCompare
          ? "xl:col-span-12"
          : "xl:col-span-7"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {isOfficeHead && ownOffice
              ? `Динамика потребления ${ownOffice.name} за 12 месяцев`
              : "Динамика потребления по ресурсам за 12 месяцев"}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Красными точками выделены периоды с обнаруженными аномальными пиками
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {visibleDynamicsOptions.map((opt) => {
            const active = dynamicsMetric === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setDynamicsMetric(opt.key)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-pochta-blue text-white shadow-sm"
                    : "bg-slate-100 text-slate-600 hover:bg-pochta-light hover:text-pochta-blue"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 h-72 w-full">
        {dynamicsChartData.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={dynamicsChartData}
              margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
            >
              <defs>
                <linearGradient id="resourceFill" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="5%"
                    stopColor={activeDynamicsOption.color}
                    stopOpacity={0.28}
                  />
                  <stop
                    offset="95%"
                    stopColor={activeDynamicsOption.color}
                    stopOpacity={0.02}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 12, fill: "#64748b" }}
                axisLine={{ stroke: "#cbd5e1" }}
              />
              <YAxis
                tick={{ fontSize: 12, fill: "#64748b" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v: number) =>
                  v >= 1000000
                    ? `${(v / 1000000).toFixed(1)}M`
                    : v >= 1000
                      ? `${Math.round(v / 1000)}k`
                      : String(v)
                }
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0].payload as DynamicsChartRow;
                  return (
                    <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg">
                      <p className="font-bold text-slate-900">
                        {row.label} ({formatDateRu(row.period_date)})
                      </p>
                      <p className="mt-1 font-semibold text-pochta-blue">
                        {activeDynamicsOption.label}:{" "}
                        {dynamicsMetric === "total_cost_rub"
                          ? formatRub(row.value)
                          : `${formatNumber(row.value, 1)} ${
                              activeDynamicsOption.unit
                            }`}
                      </p>
                      {!isMaintenanceService && (
                        <p className="mt-0.5 text-slate-600">
                          Итого затраты: {formatRub(row.total_cost_rub)}
                        </p>
                      )}
                      {row.avg_outside_temp_c !== null && (
                        <p className="mt-0.5 text-slate-500">
                          Средняя t° улицы:{" "}
                          {row.avg_outside_temp_c > 0 ? "+" : ""}
                          {row.avg_outside_temp_c} °C
                        </p>
                      )}
                      {row.has_anomaly && (
                        <p className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 font-semibold text-red-700">
                          <AlertTriangle className="h-3 w-3" />
                          Аномальных показаний: {row.anomaly_count}
                        </p>
                      )}
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke={activeDynamicsOption.color}
                strokeWidth={2.5}
                fill="url(#resourceFill)"
                dot={(props: {
                  cx?: number;
                  cy?: number;
                  payload?: DynamicsChartRow;
                  index?: number;
                }) => {
                  const { cx, cy, payload, index } = props;
                  if (cx === undefined || cy === undefined || !payload) {
                    return <g key={`empty-${index ?? 0}`} />;
                  }
                  if (payload.has_anomaly) {
                    return (
                      <g key={`anom-${payload.period_date}`}>
                        <circle
                          cx={cx}
                          cy={cy}
                          r={8}
                          fill="#ef4444"
                          fillOpacity={0.2}
                        />
                        <circle
                          cx={cx}
                          cy={cy}
                          r={4.5}
                          fill="#dc2626"
                          stroke="#ffffff"
                          strokeWidth={2}
                        />
                      </g>
                    );
                  }
                  return (
                    <circle
                      key={`dot-${payload.period_date}`}
                      cx={cx}
                      cy={cy}
                      r={3.5}
                      fill={activeDynamicsOption.color}
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  );
                }}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <EmptyState
            icon={<Zap className="h-5 w-5" />}
            title="Нет помесячной истории"
            description="Загрузите показания счётчиков для отображения 12-месячного графика."
          />
        )}
      </div>

      {/* Latest Month Breakdown by Resource */}
      {summary && summary.consumption_by_resource.length > 0 && (
        <div className="mt-5 grid gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          {summary.consumption_by_resource.map((item) => (
            <div
              key={item.resource_type}
              className="rounded-xl border border-slate-100 bg-slate-50/70 p-3"
            >
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{
                    backgroundColor: RESOURCE_COLORS[item.resource_type],
                  }}
                />
                <span className="truncate text-xs font-semibold text-slate-700">
                  {RESOURCE_LABELS[item.resource_type]}
                </span>
              </div>
              {isMaintenanceService ? (
                <>
                  <p className="mt-1.5 text-sm font-bold text-slate-900">
                    {formatNumber(item.total_consumption, 1)} {item.unit}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Расход за расчётный месяц
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-1.5 text-sm font-bold text-slate-900">
                    {formatRub(item.total_cost_rub)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {formatNumber(item.total_consumption, 1)} {item.unit} ·{" "}
                    {formatNumber(item.avg_tariff_rub, 2)} ₽/{item.unit}
                  </p>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );

  // Reusable Peer Comparison Section
  const compareSection = (
    <section
      ref={compareSectionRef}
      className={`card flex scroll-mt-24 flex-col p-5 ${
        isMaintenanceService ? "xl:col-span-12" : "xl:col-span-5"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {isOfficeHead
              ? "Сравнение моего ОПС с похожими отделениями"
              : "Сравнение ОПС по удельным показателям"}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Сопоставление выбранных отделений на 1 м² и на 1 посетителя с
            предыдущим расчётным периодом
          </p>
        </div>
        {isOfficeHead && (
          <button
            type="button"
            onClick={() => setShowHeadCompare(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Свернуть сравнение"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Compare Controls */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setCompareBasis("per_sqm")}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              compareBasis === "per_sqm"
                ? "bg-white text-pochta-blue shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            На 1 м²
          </button>
          <button
            type="button"
            onClick={() => setCompareBasis("per_visitor")}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              compareBasis === "per_visitor"
                ? "bg-white text-pochta-blue shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            На 1 посетителя
          </button>
        </div>

        <select
          value={compareResource}
          onChange={(e) =>
            setCompareResource(e.target.value as ResourceType | "")
          }
          className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-pochta-blue focus:outline-none"
          aria-label="Ресурс для сравнения"
        >
          <option value="">Все ресурсы (₽)</option>
          <option value="electricity">Электричество (кВт·ч)</option>
          <option value="heating">Отопление (Гкал)</option>
          <option value="cold_water">Вода ХВС (м³)</option>
          <option value="gas">Газ (м³)</option>
        </select>

        <select
          value={compareMonths}
          onChange={(e) => setCompareMonths(Number(e.target.value))}
          className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-pochta-blue focus:outline-none"
          aria-label="Период сравнения"
        >
          <option value={1}>1 мес.</option>
          <option value={3}>3 мес.</option>
          <option value={6}>6 мес.</option>
        </select>
      </div>

      {/* Office Multi-Select Chips */}
      <div className="mt-3">
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Выбранные отделения ({selectedOfficeIds.length} из 8 макс.):
        </p>
        <div className="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto pr-1">
          {offices.map((office) => {
            const selected = selectedOfficeIds.includes(office.id);
            const isOwnChip = scopedOfficeId === office.id;
            return (
              <button
                key={office.id}
                type="button"
                onClick={() => toggleOfficeInCompare(office.id)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                  isOwnChip
                    ? "border-pochta-dark bg-pochta-blue text-white"
                    : selected
                      ? office.has_anomaly
                        ? "border-red-300 bg-red-50 text-red-700"
                        : "border-pochta-blue bg-pochta-light text-pochta-blue"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                {office.has_anomaly && !isOwnChip && (
                  <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                )}
                {office.postal_code}
                {isOwnChip ? " (моё)" : ""}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bar Chart */}
      <div className="mt-4 h-56 w-full">
        {compareLoading ? (
          <LoadingSpinner label="Сравнение отделений..." />
        ) : compareChartData.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={compareChartData}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="postal_code"
                tick={{ fontSize: 11, fill: "#64748b" }}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "#64748b" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const item =
                    payload[0].payload as (typeof compareChartData)[number];
                  return (
                    <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg">
                      <p className="font-bold text-slate-900">{item.name}</p>
                      <p className="mt-1 font-semibold text-pochta-blue">
                        Удельный показатель: {item.metricValue}{" "}
                        {compareUnitLabel}
                      </p>
                      <p className="mt-0.5 text-slate-600">
                        Затраты периода: {formatRub(item.current_period_cost_rub)}
                      </p>
                      {item.cost_change_pct !== null && (
                        <p
                          className={`mt-0.5 font-semibold ${
                            item.cost_change_pct > 5
                              ? "text-red-600"
                              : item.cost_change_pct < -2
                                ? "text-emerald-600"
                                : "text-slate-600"
                          }`}
                        >
                          К прошлому периоду:{" "}
                          {item.cost_change_pct > 0 ? "+" : ""}
                          {item.cost_change_pct}%
                        </p>
                      )}
                      <p className="mt-0.5 text-slate-500">
                        Рейтинг эффективности: #{item.efficiency_rank}
                      </p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="metricValue" radius={[8, 8, 0, 0]} maxBarSize={42}>
                {compareChartData.map((entry) => (
                  <Cell
                    key={entry.office_id}
                    fill={
                      entry.isOwn
                        ? "#0A74DA"
                        : entry.has_anomaly
                          ? "#DC2626"
                          : "#0055A5"
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <EmptyState
            icon={<Building2 className="h-5 w-5" />}
            title="Выберите отделения для сравнения"
          />
        )}
      </div>

      {/* Full Comparison Table (ALL selected offices up to 8, no 4-row truncation) */}
      {compareChartData.length > 0 && (
        <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100 pt-2">
          {compareChartData.map((row) => (
            <div
              key={row.office_id}
              className="flex items-center justify-between py-1.5 text-xs"
            >
              <div className="flex items-center gap-2 truncate">
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[11px] font-bold text-slate-700">
                  {row.efficiency_rank}
                </span>
                <Link
                  to={`/offices/${row.office_id}`}
                  className="truncate font-semibold text-slate-800 hover:text-pochta-blue"
                >
                  {row.name}
                </Link>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="font-semibold text-slate-900">
                  {row.metricValue} {compareUnitLabel}
                </span>
                {row.cost_change_pct !== null && (
                  <span
                    className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                      row.cost_change_pct > 5
                        ? "bg-red-50 text-red-700"
                        : row.cost_change_pct < -2
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {row.cost_change_pct > 0 ? (
                      <ArrowUpRight className="h-3 w-3" />
                    ) : (
                      <ArrowDownRight className="h-3 w-3" />
                    )}
                    {row.cost_change_pct > 0 ? "+" : ""}
                    {row.cost_change_pct}%
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  // Reusable Problematic Offices & Recommendations Section
  const problematicSection = (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            {isOfficeHead && ownOffice
              ? `Рекомендации по экономии и аномалии — ${ownOffice.name}`
              : "Топ проблемных ОПС и рекомендации"}
          </h2>
          <p className="text-xs text-slate-500">
            Автоматическая диагностика перерасхода с учётом отопительного
            сезона, типа отопления и медианы кластера аналогичных ОПС
          </p>
        </div>
        {isOfficeHead && ownOffice ? (
          <Link to={`/offices/${ownOffice.id}`} className="btn-soft text-xs">
            Паспорт моего ОПС
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        ) : (
          <Link to="/offices" className="btn-soft text-xs">
            Весь реестр ОПС
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>

      {problematicOffices.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="h-6 w-6 text-emerald-600" />}
          title={
            isOfficeHead
              ? "В вашем отделении аномалий перерасхода не выявлено"
              : "Аномалий перерасхода не обнаружено"
          }
          description="Потребление энергоресурсов находится в пределах нормативного коридора с учётом сезона."
        />
      ) : (
        <div
          className={`grid gap-4 ${
            isOfficeHead
              ? "md:grid-cols-1 lg:grid-cols-2"
              : "md:grid-cols-2 xl:grid-cols-3"
          }`}
        >
          {problematicOffices.map(
            ({
              office,
              recommendation,
              rootCause,
              annualSavings,
              openTicketsCount,
              hasPendingApproval,
            }) => (
              <article
                key={office.id}
                className="card card-hover flex flex-col justify-between p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-pochta-light px-2 py-0.5 text-xs font-bold text-pochta-blue">
                          {office.postal_code}
                        </span>
                        <SeverityBadge severity={office.max_anomaly_severity} />
                        {hasPendingApproval && !isMaintenanceService && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-bold text-orange-800">
                            <BellRing className="h-3 w-3" />
                            Ждёт согласования
                          </span>
                        )}
                      </div>
                      <h3 className="mt-2 truncate text-base font-bold text-slate-900">
                        {office.name}
                      </h3>
                      <p className="truncate text-xs text-slate-500">
                        {office.city}, {office.address} · {office.area_sqm} м²
                      </p>
                    </div>
                  </div>

                  {/* Root cause */}
                  <div className="mt-3.5 rounded-xl border border-red-100 bg-red-50/70 p-3">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-red-700">
                      <Flame className="h-3.5 w-3.5" />
                      Диагностика перерасхода
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-red-900">
                      {rootCause}
                    </p>
                  </div>

                  {/* Actionable Recommendation */}
                  <div className="mt-3 rounded-xl border border-pochta-blue/15 bg-pochta-lighter/70 p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-pochta-dark">
                      Техническая рекомендация ИСО 50001
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-700">
                      {recommendation}
                    </p>
                  </div>
                </div>

                {/* Card Footer */}
                <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
                  {isMaintenanceService ? (
                    <div>
                      <p className="text-[11px] font-medium text-slate-500">
                        Аномальных узлов
                      </p>
                      <p className="text-sm font-extrabold text-slate-900">
                        {office.anomaly_count} · Заявок: {openTicketsCount}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p className="text-[11px] font-medium text-slate-500">
                        Потенциал экономии
                      </p>
                      <p className="text-base font-extrabold text-emerald-700">
                        {formatRub(annualSavings)}{" "}
                        <span className="text-xs font-semibold text-emerald-600">
                          / год
                        </span>
                      </p>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    {openTicketsCount > 0 && (
                      <Link
                        to={
                          hasPendingApproval && !isMaintenanceService
                            ? `/tickets?office_id=${office.id}&status=pending_approval`
                            : `/tickets?office_id=${office.id}`
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        <Wrench className="h-3.5 w-3.5" />
                        {openTicketsCount}
                      </Link>
                    )}
                    <Link
                      to={`/offices/${office.id}`}
                      className="inline-flex items-center gap-1 rounded-xl bg-pochta-blue px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-pochta-dark"
                    >
                      Карточка
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </article>
            )
          )}

          {/* PZA (Weather-Dependent Automation) Recommendation Card for Office Head */}
          {isOfficeHead &&
            (() => {
              const ownPza = summary?.savings_breakdown?.pza_summary?.items.find(
                (item) =>
                  scopedOfficeId ? item.office_id === scopedOfficeId : true
              );
              if (!ownPza) return null;
              return (
                <article className="card card-hover flex flex-col justify-between border-pochta-blue/25 bg-gradient-to-br from-white via-pochta-lighter/30 to-emerald-50/30 p-5">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-pochta-light px-2.5 py-1 text-xs font-bold text-pochta-blue">
                        <Gauge className="h-3.5 w-3.5" />
                        Погодозависимое оборудование (ПЗА)
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          ownPza.is_fast_payback
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-indigo-100 text-indigo-800"
                        }`}
                      >
                        Окупаемость: {formatNumber(ownPza.payback_months, 1)} мес.
                      </span>
                    </div>

                    <h3 className="mt-2.5 text-base font-bold text-slate-900">
                      Установка контроллера ПЗА на узле ИТП ({ownPza.postal_code})
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Сейчас в отделении отсутствует погодозависимая автоматика отопления
                    </p>

                    <div className="mt-3.5 rounded-xl border border-pochta-blue/15 bg-white/90 p-3">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-pochta-dark">
                        Почему это рекомендовано для вашего ОПС
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700">
                        Погодозависимый контроллер автоматически регулирует подачу теплоносителя по температуре наружного воздуха, исключая перетоп в переходные месяцы и сокращая затраты на отопление на <strong>16–22%</strong> без участия персонала.
                      </p>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                        <p className="text-[11px] text-slate-500">
                          Стоимость комплекта (CAPEX)
                        </p>
                        <p className="mt-0.5 font-extrabold text-slate-900">
                          {formatRub(ownPza.capex_rub)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                        <p className="text-[11px] text-slate-500">
                          Текущие затраты на тепло / год
                        </p>
                        <p className="mt-0.5 font-extrabold text-slate-900">
                          {formatRub(ownPza.annual_heating_cost_rub)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
                    <div>
                      <p className="text-[11px] font-medium text-slate-500">
                        Экономия после установки ПЗА
                      </p>
                      <p className="text-base font-extrabold text-emerald-700">
                        +{formatRub(ownPza.expected_annual_savings_rub)}{" "}
                        <span className="text-xs font-semibold text-emerald-600">
                          / год
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenRsoDirectly(false);
                        setSavingsModalTab("pza");
                        setSavingsModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-pochta-blue px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-pochta-dark"
                    >
                      Расчёт ROI ПЗА
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })()}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      {/* Human-in-the-Loop Pending Approval Alert Banner */}
      {capabilities.canSeeNotifications && pendingApprovals.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-orange-300 bg-gradient-to-r from-orange-50 via-amber-50 to-white px-5 py-4 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700">
              <BellRing className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-extrabold text-orange-950">
                Требуется согласование начальника ОПС: {pendingApprovals.length}{" "}
                {pendingApprovals.length === 1 ? "заявка" : "заявки"} по
                аномальному перерасходу
              </p>
              <p className="mt-0.5 text-xs text-orange-900/90">
                Система обнаружила критический перерасход с учётом отопительного
                сезона и типа отопления. Подтвердите отправку в службу
                эксплуатации или отклоните как ложную тревогу.
              </p>
            </div>
          </div>
          <Link
            to="/tickets?status=pending_approval"
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-orange-700"
          >
            Перейти к согласованию
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* Top Page Title Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-pochta-light px-3 py-1 text-xs font-semibold text-pochta-blue">
              <Activity className="h-3.5 w-3.5" />
              {isOfficeHead && ownOffice
                ? `Моё отделение · ${ownOffice.postal_code} · ${formatNumber(
                    ownOffice.area_sqm,
                    0
                  )} м²`
                : `Сеть ОПС · ${summary?.offices_count ?? 0} отделений · ${formatNumber(
                    summary?.total_area_sqm ?? 0,
                    0
                  )} м²`}
            </div>
            {!isOfficeHead && summary?.avg_completeness_pct !== undefined && (
              <Link
                to="/offices"
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100"
              >
                Паспорта: {formatNumber(summary.avg_completeness_pct, 1)}%
                {(summary.incomplete_offices_count ?? 0) > 0 && (
                  <span className="text-amber-700">
                    ({summary.incomplete_offices_count} &lt;85%)
                  </span>
                )}
              </Link>
            )}
          </div>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            {isOfficeHead && ownOffice
              ? `Аналитика ${ownOffice.name}`
              : isMaintenanceService
                ? "Оперативная аналитика эксплуатации и ТО"
                : "Аналитика сети и энергопотребления"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {isOfficeHead && ownOffice
              ? `${ownOffice.city}, ${ownOffice.address} · Персональные KPI, рекомендации и плановые работы вашего отделения`
              : isMaintenanceService
                ? "Контроль аварийных отклонений, удельного энергопотребления и графика плановых работ ОЭЗ"
                : "Оперативный мониторинг потребления энергоресурсов, удельных показателей ИСО 50001 и потенциала экономии"}
            {summary?.latest_period_date
              ? ` · Расчётный период: ${formatDateRu(summary.latest_period_date)}`
              : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {currentUser?.role === "regional_manager" && (
            <Link to="/map" className="btn-soft">
              <MapPin className="h-4 w-4" />
              На карте
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          {isOfficeHead && (
            <button
              type="button"
              onClick={handleToggleHeadCompare}
              className="btn-soft"
            >
              <BarChart3 className="h-4 w-4" />
              {showHeadCompare
                ? "Скрыть сравнение с другими ОПС"
                : "Сравнить моё ОПС с другими"}
            </button>
          )}
          {capabilities.canExportReports && !isMaintenanceService && (
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              disabled={exporting}
              className="btn-secondary"
            >
              <Download className="h-4 w-4 text-pochta-blue" />
              {exporting
                ? "Формирование..."
                : isOfficeHead
                  ? "Отчёт Excel по ОПС"
                  : "Выгрузить отчёт Excel"}
            </button>
          )}
          {capabilities.canDetectAnomalies && (
            <button
              type="button"
              onClick={() => void handleDetectAnomalies()}
              disabled={detecting}
              className="btn-primary"
            >
              <RefreshCw
                className={`h-4 w-4 ${detecting ? "animate-spin" : ""}`}
              />
              {detecting
                ? "Пересчёт аномалий..."
                : "Запустить пересчёт аномалий"}
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards: 2-card Maintenance Layout vs 4-card Standard/Executive Layout */}
      {summary &&
        (isMaintenanceService ? (
          <section className="grid gap-4 md:grid-cols-2">
            <KpiCard
              title="Удельное потребление"
              value={`${formatNumber(
                summary.avg_electricity_per_sqm_kwh,
                2
              )} кВт·ч / м²`}
              accentText={`На 1 посетителя: ${formatNumber(
                summary.avg_electricity_per_visitor_kwh,
                2
              )} кВт·ч`}
              subtitle={`Суммарный расход эл-ва за период: ${formatNumber(
                summary.latest_month_electricity_kwh,
                0
              )} кВт·ч · Площадь сети: ${formatNumber(
                summary.total_area_sqm,
                0
              )} м²`}
              icon={<Gauge className="h-5 w-5 text-sky-600" />}
              iconBg="bg-sky-50"
            />

            <Link
              to="/tickets"
              className="group block rounded-2xl border border-pochta-blue/30 bg-white p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-pochta-blue hover:bg-pochta-lighter/30 hover:shadow-card-hover focus:outline-none focus:ring-2 focus:ring-pochta-blue/30"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-bold uppercase tracking-wider text-pochta-dark">
                  Плановые работы и поверки
                </span>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 transition group-hover:bg-pochta-blue group-hover:text-white">
                  <CalendarClock className="h-5 w-5" />
                </div>
              </div>
              <div className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
                {activeWorkCountForMaint} подтверждённых в работе
              </div>
              <div className="mt-1 text-xs font-semibold text-pochta-blue">
                {summary.maintenance_summary.overdue_count > 0
                  ? `${summary.maintenance_summary.overdue_count} просрочено · Ближайшие 14 дн.: ${summary.maintenance_summary.upcoming_14d_count}`
                  : `Просрочек нет · Ближайшие 14 дн.: ${summary.maintenance_summary.upcoming_14d_count}`}
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs font-bold text-pochta-blue group-hover:text-pochta-dark">
                <span>Перейти в журнал работ, ТО и поверок</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          </section>
        ) : (
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              title={
                isOfficeHead ? "Расход отделения за месяц" : "Расход за месяц"
              }
              value={formatRub(summary.latest_month_cost_rub)}
              accentText={`${formatNumber(
                summary.latest_month_electricity_kwh,
                0
              )} кВт·ч эл-ва`}
              subtitle={`За 12 мес.: ${formatRub(summary.total_12m_cost_rub)}`}
              icon={<Wallet className="h-5 w-5 text-pochta-blue" />}
              iconBg="bg-pochta-light"
            />

            <KpiCard
              title="Удельное потребление"
              value={`${formatRub(summary.avg_cost_per_sqm_rub, true)} / м²`}
              accentText={`${formatNumber(
                summary.avg_electricity_per_sqm_kwh,
                2
              )} кВт·ч/м²`}
              subtitle={`На 1 посетителя: ${formatRub(
                summary.avg_cost_per_visitor_rub,
                true
              )} · ${formatNumber(
                summary.avg_electricity_per_visitor_kwh,
                2
              )} кВт·ч`}
              icon={<Gauge className="h-5 w-5 text-sky-600" />}
              iconBg="bg-sky-50"
            />

            {/* Potential Savings Card: clickable with detailed modal for regional_manager & admin */}
            {capabilities.canViewSavingsDetails ? (
              <button
                type="button"
                onClick={() => setSavingsModalOpen(true)}
                className="group flex flex-col justify-between rounded-2xl border border-emerald-200 bg-white p-5 text-left shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-400 hover:bg-emerald-50/30 hover:shadow-card-hover focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Потенциальная экономия
                    </span>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 transition group-hover:bg-emerald-600 group-hover:text-white">
                      <TrendingDown className="h-5 w-5" />
                    </div>
                  </div>
                  <div className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
                    {formatRub(summary.potential_annual_savings_rub)}/год
                  </div>
                  <div className="mt-1 text-xs font-semibold text-pochta-blue">
                    {isOfficeHead
                      ? pendingCount > 0
                        ? `${pendingCount} на согласовании`
                        : `${summary.anomalies_summary.total_anomaly_readings} аном. показаний`
                      : `${summary.anomalies_summary.critical_offices} крит. · ${summary.anomalies_summary.warning_offices} вним.`}
                  </div>
                </div>
                <div className="mt-2.5 flex items-center justify-between border-t border-emerald-100 pt-2 text-xs font-bold text-emerald-700 group-hover:text-emerald-800">
                  <span>
                    {isOfficeHead
                      ? "Нажмите для детализации расчёта по ОПС"
                      : "Нажмите для детализации расчёта"}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                </div>
              </button>
            ) : (
              <KpiCard
                title="Потенциальная экономия"
                value={`${formatRub(summary.potential_annual_savings_rub)}/год`}
                accentText={
                  isOfficeHead
                    ? pendingCount > 0
                      ? `${pendingCount} на согласовании`
                      : `${summary.anomalies_summary.total_anomaly_readings} аном. показаний`
                    : `${summary.anomalies_summary.critical_offices} крит. · ${summary.anomalies_summary.warning_offices} вним.`
                }
                subtitle={
                  isOfficeHead
                    ? "По открытым и ожидающим согласования мероприятиям вашего ОПС"
                    : `Выявлено ${summary.anomalies_summary.total_anomaly_readings} аномальных показаний в сети`
                }
                icon={<TrendingDown className="h-5 w-5 text-emerald-600" />}
                iconBg="bg-emerald-50"
                highlight={
                  summary.anomalies_summary.critical_offices > 0 ||
                  pendingCount > 0
                    ? "alert"
                    : "normal"
                }
              />
            )}

            <Link
              to={
                scopedOfficeId
                  ? `/tickets?office_id=${scopedOfficeId}`
                  : "/tickets"
              }
              className={`group flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-pochta-blue hover:bg-pochta-lighter/30 hover:shadow-card-hover focus:outline-none focus:ring-2 focus:ring-pochta-blue/30 ${
                summary.maintenance_summary.overdue_count > 0 ||
                pendingCount > 0
                  ? "border-amber-300"
                  : "border-pochta-blue/30"
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Плановые работы и поверки
                  </span>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 transition group-hover:bg-pochta-blue group-hover:text-white">
                    <CalendarClock className="h-5 w-5" />
                  </div>
                </div>
                <div className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
                  {summary.maintenance_summary.open_count +
                    summary.maintenance_summary.in_progress_count +
                    pendingCount}{" "}
                  активных
                </div>
                <div className="mt-1 text-xs font-semibold text-pochta-blue">
                  {pendingCount > 0
                    ? `${pendingCount} на согласовании`
                    : summary.maintenance_summary.overdue_count > 0
                      ? `${summary.maintenance_summary.overdue_count} просрочено`
                      : "Просрочек нет"}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Ближайшие 14 дн.:{" "}
                  {summary.maintenance_summary.upcoming_14d_count} · Выполнено:{" "}
                  {summary.maintenance_summary.done_count} из{" "}
                  {summary.maintenance_summary.total_tickets}
                </p>
              </div>
              <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-xs font-bold text-pochta-blue group-hover:text-pochta-dark">
                <span>Перейти в график работ и ТО</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          </section>
        ))}

      {/* Anomaly Recalculation Result Banner */}
      {lastDetection && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-pochta-blue/25 bg-pochta-lighter px-5 py-4">
          <div className="flex items-start gap-3">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-pochta-blue" />
            <div>
              <p className="text-sm font-bold text-pochta-dark">
                Результаты последнего пересчёта аномалий (с учётом сезона и типа
                отопления)
              </p>
              <p className="mt-0.5 text-xs text-slate-700">
                Проверено показаний:{" "}
                <strong>{lastDetection.checked_readings}</strong> · Норма:{" "}
                <strong>{lastDetection.normal_count}</strong> · Повышенный
                расход: <strong>{lastDetection.warnings_count}</strong> ·
                Критических:{" "}
                <strong className="text-red-700">
                  {lastDetection.critical_count}
                </strong>{" "}
                · Отправлено на согласование:{" "}
                <strong>{lastDetection.tickets_created}</strong>
                {!isMaintenanceService && (
                  <>
                    {" "}
                    · Потенциал экономии:{" "}
                    <strong className="text-emerald-700">
                      {formatRub(
                        lastDetection.total_potential_annual_savings_rub
                      )}
                      /год
                    </strong>
                  </>
                )}
              </p>
            </div>
          </div>
          <Link
            to="/tickets"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-pochta-blue hover:text-pochta-dark"
          >
            Перейти к журналу заявок
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* Role-Specific Vertical Ordering */}
      {isMaintenanceService ? (
        /* Strict order for maintenance_service: 1) Problematic Offices -> 2) 12m Dynamics -> 3) Peer Comparison */
        <>
          {problematicSection}
          <div className="grid gap-6 xl:grid-cols-12">{dynamicsSection}</div>
          <div className="grid gap-6 xl:grid-cols-12">{compareSection}</div>
        </>
      ) : (
        <>
          <div className="grid gap-6 xl:grid-cols-12">
            {dynamicsSection}
            {shouldRenderCompare && compareSection}
          </div>
          {problematicSection}
        </>
      )}

      {/* Executive / Office-Head Savings Breakdown Modal */}
      <SavingsBreakdownModal
        open={savingsModalOpen}
        onClose={() => {
          setSavingsModalOpen(false);
          setOpenRsoDirectly(false);
          setSavingsModalTab("savings");
        }}
        breakdown={summary?.savings_breakdown}
        fallbackTotalRub={summary?.potential_annual_savings_rub ?? 0}
        scopedOffice={isOfficeHead ? ownOffice : null}
        onRefresh={() => void loadMainData()}
        initialOpenRsoForm={openRsoDirectly}
        initialTab={savingsModalTab}
      />
    </div>
  );
}

interface KpiCardProps {
  title: string;
  value: string;
  accentText: string;
  subtitle: string;
  icon: ReactNode;
  iconBg: string;
  highlight?: "normal" | "warning" | "alert";
}

function KpiCard({
  title,
  value,
  accentText,
  subtitle,
  icon,
  iconBg,
  highlight = "normal",
}: KpiCardProps) {
  const borderClass =
    highlight === "alert"
      ? "border-red-200/90"
      : highlight === "warning"
        ? "border-amber-200/90"
        : "border-slate-200/80";

  return (
    <div
      className={`rounded-2xl border bg-white p-5 shadow-card transition hover:shadow-card-hover ${borderClass}`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
          {title}
        </span>
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconBg}`}
        >
          {icon}
        </div>
      </div>
      <div className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
        {value}
      </div>
      <div className="mt-1 text-xs font-semibold text-pochta-blue">
        {accentText}
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
        {subtitle}
      </p>
    </div>
  );
}
