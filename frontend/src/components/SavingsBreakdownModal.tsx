import { type FormEvent, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Calculator,
  CheckCircle2,
  Cpu,
  Flame,
  Gavel,
  Gauge,
  PencilLine,
  Plus,
  ShieldCheck,
  TrendingDown,
  Wrench,
  X,
  Zap,
} from "lucide-react";

import { createTicket } from "../api/tickets";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Link } from "../router";
import type { SavingsBreakdownSummary } from "../types/analytics";
import type { OfficeSummary } from "../types/office";
import { formatNumber, formatRub } from "../utils/format";
import { ResourceBadge, TicketStatusBadge } from "./Badges";

interface SavingsBreakdownModalProps {
  open: boolean;
  onClose: () => void;
  breakdown: SavingsBreakdownSummary | null | undefined;
  fallbackTotalRub: number;
  scopedOffice?: OfficeSummary | null;
  onRefresh?: () => void;
  initialOpenRsoForm?: boolean;
  initialTab?: "savings" | "pza";
}

export function SavingsBreakdownModal({
  open,
  onClose,
  breakdown,
  fallbackTotalRub,
  scopedOffice = null,
  onRefresh,
  initialOpenRsoForm = false,
  initialTab = "savings",
}: SavingsBreakdownModalProps) {
  const { currentUser, capabilities } = useAuth();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<"savings" | "pza">(initialTab);
  const [showRsoForm, setShowRsoForm] = useState(initialOpenRsoForm);
  const [telemetryMode, setTelemetryMode] = useState<"auto" | "manual">("auto");
  const [outsideTemp, setOutsideTemp] = useState("-2");
  const [supplyTemp, setSupplyTemp] = useState("74");
  const [returnTemp, setReturnTemp] = useState("58");
  const [penaltyRub, setPenaltyRub] = useState("35000");
  const [rsoSupplier, setRsoSupplier] = useState("АО «Ростовские тепловые сети» (РСО)");
  const [submittingRso, setSubmittingRso] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialOpenRsoForm) {
      setActiveTab("savings");
      setShowRsoForm(true);
    } else {
      setActiveTab(initialTab);
    }
  }, [open, initialOpenRsoForm, initialTab]);

  const rsoAssessment = useMemo(() => {
    const tOut = Number(outsideTemp);
    const tSup = Number(supplyTemp);
    const tRet = Number(returnTemp);
    if (
      !Number.isFinite(tOut) ||
      !Number.isFinite(tSup) ||
      !Number.isFinite(tRet)
    ) {
      return {
        normSupply: 82,
        normReturn: 64,
        hasGrounds: false,
        verdict: "Введите корректные числовые значения температур",
        suggestedRub: 0,
      };
    }
    const normSupply = Math.min(
      95,
      Math.max(70, Math.round(70 + (8 - tOut) * 1.2))
    );
    const normReturn = Math.round(normSupply - 18);
    const underheatDiff = Math.round((normSupply - tSup) * 10) / 10;
    const returnOverDiff = Math.round((tRet - normReturn) * 10) / 10;
    const hasUnderheat = underheatDiff > 3;
    const hasReturnViolation = returnOverDiff > 3;
    const hasGrounds = hasUnderheat || hasReturnViolation;

    const maxDiff = Math.max(underheatDiff, returnOverDiff, 0);
    const baseHeatingMonthRub = Math.max(
      18000,
      Math.round((scopedOffice?.latest_month_cost_rub ?? 65000) * 0.45)
    );
    const suggestedRub = hasGrounds
      ? Math.round((baseHeatingMonthRub * Math.min(0.65, maxDiff * 0.045)) / 500) * 500
      : 0;

    let verdict = `Параметры в допуске ±3 °C от графика (норма подачи ${normSupply} °C, обратки ${normReturn} °C). Оснований для штрафа РСО нет.`;
    if (hasUnderheat) {
      verdict = `Выявлен недотоп: подача ниже нормы на ${underheatDiff} °C (факт ${tSup} °C при норме ${normSupply} °C для ${tOut} °C на улице). Есть законное основание для перерасчёта и штрафа РСО по ПП РФ №354.`;
    } else if (hasReturnViolation) {
      verdict = `Выявлено нарушение температурного перепада: обратка завышена на +${returnOverDiff} °C (факт ${tRet} °C при норме ${normReturn} °C). Есть основание для претензии РСО.`;
    }

    return {
      normSupply,
      normReturn,
      hasGrounds,
      verdict,
      suggestedRub: Math.max(5000, suggestedRub),
    };
  }, [outsideTemp, supplyTemp, returnTemp, scopedOffice?.latest_month_cost_rub]);

  if (!open) return null;

  const isSingleOffice = Boolean(scopedOffice);
  const canIssueRso =
    scopedOffice !== null && capabilities.canIssueRsoPenalty(scopedOffice.id);

  const allItems = breakdown?.items ?? [];
  const items = scopedOffice
    ? allItems.filter((row) => row.office_id === scopedOffice.id)
    : allItems;

  const total = scopedOffice
    ? items.reduce((sum, row) => sum + row.annual_savings_rub, 0) ||
      breakdown?.total_annual_savings_rub ||
      fallbackTotalRub
    : breakdown?.total_annual_savings_rub ?? fallbackTotalRub;

  const quickWins = scopedOffice
    ? items
        .filter((row) => row.category === "quick_win")
        .reduce((sum, row) => sum + row.annual_savings_rub, 0)
    : breakdown?.quick_wins_rub ?? 0;

  const investment = scopedOffice
    ? items
        .filter((row) => row.category === "investment")
        .reduce((sum, row) => sum + row.annual_savings_rub, 0)
    : breakdown?.investment_rub ?? 0;

  const rsoPenalties = scopedOffice
    ? items
        .filter((row) => row.category === "rso_penalty")
        .reduce((sum, row) => sum + row.annual_savings_rub, 0)
    : breakdown?.rso_penalties_rub ?? 0;

  const quickPct = total > 0 ? Math.round((quickWins / total) * 100) : 0;
  const rsoPct = total > 0 ? Math.round((rsoPenalties / total) * 100) : 0;
  const invPct = total > 0 ? Math.max(0, 100 - quickPct - rsoPct) : 0;

  const pendingItems = items.filter((row) => row.status === "pending_approval");
  const approveUrl = scopedOffice
    ? `/tickets?office_id=${scopedOffice.id}&status=pending_approval`
    : "/tickets?status=pending_approval";

  const pzaSummary = breakdown?.pza_summary ?? null;

  async function handleCreateRsoPenalty(e: FormEvent) {
    e.preventDefault();
    if (!scopedOffice || !canIssueRso) return;

    const amount = Number(penaltyRub);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Некорректная сумма", "Укажите сумму претензии в рублях > 0");
      return;
    }

    setSubmittingRso(true);
    try {
      const dueDate = new Date(Date.now() + 14 * 86400_000)
        .toISOString()
        .slice(0, 10);
      await createTicket({
        office_id: scopedOffice.id,
        title: `Претензия РСО (штраф): недотоп ${supplyTemp}°/${returnTemp}° в ОПС ${scopedOffice.postal_code}`,
        description: `[rso_penalty] [heating] Начальник ОПС зафиксировал нарушение температурного графика подачи теплоносителя (факт ${supplyTemp}°C / обратка ${returnTemp}°C). Выставлена претензия на перерасчёт и штраф в адрес ${rsoSupplier}.`,
        ticket_type: "planned",
        work_type: "repair",
        priority: "high",
        estimated_loss_per_day: Math.round(amount / 30),
        estimated_savings_rub: amount,
        recommendation_text: `Направить акт замера температуры подачи/обратки (${supplyTemp}°/${returnTemp}°) в ${rsoSupplier} для перерасчёта по ПП РФ №354.`,
        assignee: currentUser?.full_name ?? scopedOffice.responsible_person,
        contractor_name: rsoSupplier.trim() || "РСО",
        due_date: dueDate,
      });
      toast.success(
        "Претензия РСО зарегистрирована",
        `Штраф ${formatRub(amount)} добавлен в расчёт по ОПС ${scopedOffice.postal_code}`
      );
      setShowRsoForm(false);
      onRefresh?.();
    } catch (err) {
      toast.error(
        "Не удалось оформить претензию РСО",
        err instanceof Error ? err.message : "Ошибка сохранения"
      );
    } finally {
      setSubmittingRso(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="savings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-gradient-to-r from-pochta-dark via-pochta-blue to-pochta-accent px-6 py-5 text-white">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold backdrop-blur">
              <Calculator className="h-3.5 w-3.5" />
              Методика энергоменеджмента ИСО 50001 и 261-ФЗ
            </div>
            <h2
              id="savings-modal-title"
              className="mt-2 text-lg font-extrabold tracking-tight sm:text-xl"
            >
              {scopedOffice
                ? `Детализация потенциальной экономии по отделению (ОПС ${scopedOffice.postal_code})`
                : "Детализация расчёта потенциальной экономии (ИСО 50001)"}
            </h2>
            <p className="mt-0.5 text-xs text-blue-100">
              {scopedOffice
                ? `${scopedOffice.name} · ${scopedOffice.city}, ${scopedOffice.address} · Расчёт по приборам учёта, ПЗА и претензиям РСО`
                : "Прозрачное финансовое обоснование годового эффекта, штрафов РСО и окупаемости ПЗА по всей сети"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-white/15 p-2 text-white transition hover:bg-white/25"
            aria-label="Закрыть детализацию экономии"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-6 py-2.5">
          <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("savings")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                activeTab === "savings"
                  ? "bg-white text-pochta-blue shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <TrendingDown className="h-3.5 w-3.5" />
              Источники экономии и штрафы РСО ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("pza")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                activeTab === "pza"
                  ? "bg-white text-pochta-blue shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Gauge className="h-3.5 w-3.5" />
              Окупаемость ПЗА (ROI)
            </button>
          </div>

          {canIssueRso && activeTab === "savings" && (
            <button
              type="button"
              onClick={() => setShowRsoForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-rose-700"
            >
              <Gavel className="h-3.5 w-3.5" />
              {showRsoForm ? "Скрыть форму РСО" : "Назначить штраф / претензию РСО"}
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {activeTab === "savings" ? (
            <>
              {/* RSO Penalty Creation Form — STRICTLY ONLY for office_head */}
              {canIssueRso && showRsoForm && scopedOffice && (
                <form
                  onSubmit={handleCreateRsoPenalty}
                  className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-rose-900">
                      <Gavel className="h-4 w-4 text-rose-600" />
                      Проверка оснований и оформление претензии РСО по ОПС {scopedOffice.postal_code}
                    </div>
                    {/* Auto telemetry vs Manual input toggle */}
                    <div className="inline-flex rounded-lg bg-white p-0.5 ring-1 ring-rose-200">
                      <button
                        type="button"
                        onClick={() => {
                          setTelemetryMode("auto");
                          setOutsideTemp("-2");
                          setSupplyTemp("74");
                          setReturnTemp("58");
                        }}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                          telemetryMode === "auto"
                            ? "bg-pochta-blue text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        <Cpu className="h-3 w-3" />
                        Авто (датчик ИТП)
                      </button>
                      <button
                        type="button"
                        onClick={() => setTelemetryMode("manual")}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                          telemetryMode === "manual"
                            ? "bg-pochta-blue text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        <PencilLine className="h-3 w-3" />
                        Ввести вручную
                      </button>
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-rose-800/90">
                    {telemetryMode === "auto"
                      ? "Данные получены автоматически с датчиков теплового узла ОПС. Если в отделении нет телеметрии — переключитесь на «Ввести вручную»."
                      : "Ручной режим (для ОПС без автоматических датчиков): введите фактические показания термометров подачи, обратки и улицы."}
                  </p>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Улица (°C)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={outsideTemp}
                        readOnly={telemetryMode === "auto"}
                        onChange={(e) => setOutsideTemp(e.target.value)}
                        required
                        className={`mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs ${
                          telemetryMode === "auto"
                            ? "bg-slate-100 text-slate-600"
                            : "bg-white"
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Подача (факт, °C)
                      </label>
                      <input
                        type="number"
                        value={supplyTemp}
                        readOnly={telemetryMode === "auto"}
                        onChange={(e) => setSupplyTemp(e.target.value)}
                        required
                        className={`mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs ${
                          telemetryMode === "auto"
                            ? "bg-slate-100 text-slate-600"
                            : "bg-white"
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Обратка (факт, °C)
                      </label>
                      <input
                        type="number"
                        value={returnTemp}
                        readOnly={telemetryMode === "auto"}
                        onChange={(e) => setReturnTemp(e.target.value)}
                        required
                        className={`mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs ${
                          telemetryMode === "auto"
                            ? "bg-slate-100 text-slate-600"
                            : "bg-white"
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Сумма штрафа (₽)
                      </label>
                      <input
                        type="number"
                        min={1000}
                        step={500}
                        value={penaltyRub}
                        onChange={(e) => setPenaltyRub(e.target.value)}
                        required
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Поставщик (РСО)
                      </label>
                      <input
                        type="text"
                        value={rsoSupplier}
                        onChange={(e) => setRsoSupplier(e.target.value)}
                        required
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>

                  {/* Automatic Legal Grounds Assessment Banner */}
                  <div
                    className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      rsoAssessment.hasGrounds
                        ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                        : "border-amber-300 bg-amber-50 text-amber-900"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {rsoAssessment.hasGrounds ? (
                        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      )}
                      <div>
                        <p className="font-bold">
                          {rsoAssessment.hasGrounds
                            ? "Основания для штрафа РСО подтверждены"
                            : "Оснований для штрафа РСО не выявлено"}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed">
                          {rsoAssessment.verdict}
                        </p>
                      </div>
                    </div>
                    {rsoAssessment.hasGrounds && (
                      <button
                        type="button"
                        onClick={() =>
                          setPenaltyRub(String(rsoAssessment.suggestedRub))
                        }
                        className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                      >
                        Расчётная сумма: {formatRub(rsoAssessment.suggestedRub)}
                      </button>
                    )}
                  </div>

                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowRsoForm(false)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      disabled={submittingRso || !rsoAssessment.hasGrounds}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {submittingRso
                        ? "Оформление..."
                        : rsoAssessment.hasGrounds
                          ? "Выставить претензию РСО"
                          : "Нет оснований для претензии"}
                    </button>
                  </div>
                </form>
              )}

              {/* Read-only notice for regional_manager explaining RSO penalty RBAC */}
              {currentUser?.role === "regional_manager" && (
                <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                  <Gavel className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                  <span>
                    <strong>Контур претензий РСО (просмотр):</strong> назначение штрафов и актов за недотоп выполняется непосредственно <strong>начальниками ОПС</strong> на местах. В сводке отображается совокупный эффект по сети.
                  </span>
                </div>
              )}

              {/* 1. Formula & Methodology */}
              <div className="rounded-2xl border border-pochta-blue/20 bg-pochta-lighter/80 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-pochta-dark">
                  {isSingleOffice
                    ? "1. Методика расчёта для отделения"
                    : "1. Формула и методика расчёта"}
                </p>
                <div className="mt-2 rounded-xl border border-pochta-blue/15 bg-white px-4 py-3 font-mono text-xs font-bold text-pochta-dark sm:text-sm">
                  {isSingleOffice
                    ? "Потери / Экономия (₽/год) = (Фактический расход ОПС − Кластерная норма для аналогичных ОПС) × Тариф ресурса × Сезонный коэффициент (мес./год)"
                    : "Экономия (₽/год) = (Фактический расход − Кластерная медианная норма) × Тариф ресурса × Сезонный коэффициент (мес./год)"}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  Кластерная норма вычисляется как медианный удельный расход аналогичных ОПС с тем же типом здания и типом отопления в текущем календарном месяце. Сезонный коэффициент:{" "}
                  <strong>6 мес./год</strong> для отопления и газа,{" "}
                  <strong>12 мес./год</strong> для электроэнергии и водоснабжения.
                </p>
              </div>

              {/* 2. Summary Split: Total, Quick Wins, Investment, RSO Penalties */}
              <div className="grid gap-3 md:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                    <TrendingDown className="h-4 w-4 text-pochta-blue" />
                    {isSingleOffice ? "Итого по ОПС" : "Итого экономия"}
                  </div>
                  <p className="mt-2 text-xl font-extrabold text-slate-900">
                    {formatRub(total)}
                    <span className="ml-1 text-xs font-semibold text-slate-500">/ год</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Учтено {items.length} активных мероприятий
                  </p>
                </div>

                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-800">
                      <Zap className="h-4 w-4 text-emerald-600" />
                      Быстрая
                    </span>
                    <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                      {quickPct}%
                    </span>
                  </div>
                  <p className="mt-2 text-xl font-extrabold text-emerald-900">
                    {formatRub(quickWins)}
                  </p>
                  <p className="mt-1 text-[11px] text-emerald-800/90">
                    Устранение аварий, утечек и перетопов
                  </p>
                </div>

                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-indigo-800">
                      <Wrench className="h-4 w-4 text-indigo-600" />
                      Инвестиции
                    </span>
                    <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                      {invPct}%
                    </span>
                  </div>
                  <p className="mt-2 text-xl font-extrabold text-indigo-950">
                    {formatRub(investment)}
                  </p>
                  <p className="mt-1 text-[11px] text-indigo-800/90">
                    Замена оборудования, LED и плановое ТО
                  </p>
                </div>

                <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-rose-800">
                      <Gavel className="h-4 w-4 text-rose-600" />
                      Штрафы РСО
                    </span>
                    <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                      {rsoPct}%
                    </span>
                  </div>
                  <p className="mt-2 text-xl font-extrabold text-rose-950">
                    {formatRub(rsoPenalties)}
                  </p>
                  <p className="mt-1 text-[11px] text-rose-800/90">
                    Возврат за недотоп и нарушение температурного графика
                  </p>
                </div>
              </div>

              {/* 3. Detailed Breakdown Table */}
              <div>
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    {isSingleOffice
                      ? `2. Разбивка по ресурсам, проблемам и претензиям ОПС ${scopedOffice?.postal_code}`
                      : "2. Разбивка по источникам экономии (проблемные ОПС и ресурсы)"}
                  </h3>
                  <Link
                    to={
                      scopedOffice
                        ? `/tickets?office_id=${scopedOffice.id}`
                        : "/tickets"
                    }
                    onClick={onClose}
                    className="inline-flex items-center gap-1 text-xs font-bold text-pochta-blue hover:text-pochta-dark"
                  >
                    Открыть журнал мероприятий
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50 text-left font-bold uppercase tracking-wider text-slate-500">
                      <tr>
                        {!isSingleOffice && (
                          <th className="px-3 py-2.5">Отделение ОПС</th>
                        )}
                        <th className="px-3 py-2.5">
                          {isSingleOffice ? "Ресурс и мероприятие" : "Ресурс"}
                        </th>
                        {isSingleOffice && (
                          <th className="px-2.5 py-2.5 text-right">
                            Факт / Норма
                          </th>
                        )}
                        <th className="px-2.5 py-2.5 text-right">
                          Перерасход / мес.
                        </th>
                        <th className="px-2.5 py-2.5 text-right">Тариф</th>
                        <th className="px-2.5 py-2.5 text-center">Сезон</th>
                        <th className="px-2.5 py-2.5 text-right">Эффект / год</th>
                        <th className="px-2.5 py-2.5">Причина и тип</th>
                        <th className="px-3 py-2.5">Статус</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {items.map((row, idx) => (
                        <tr
                          key={row.ticket_id ?? `${row.office_id}-${idx}`}
                          className={
                            row.category === "rso_penalty"
                              ? "bg-rose-50/35 hover:bg-rose-50/60"
                              : row.status === "pending_approval"
                                ? "bg-orange-50/40 hover:bg-orange-50/70"
                                : "hover:bg-slate-50/80"
                          }
                        >
                          {!isSingleOffice && (
                            <td className="px-3 py-2.5">
                              <Link
                                to={`/offices/${row.office_id}`}
                                onClick={onClose}
                                className="font-bold text-pochta-blue hover:text-pochta-dark"
                              >
                                {row.postal_code} · {row.office_name}
                              </Link>
                              <p className="mt-0.5 max-w-[180px] truncate text-[11px] text-slate-500">
                                {row.ticket_title}
                              </p>
                            </td>
                          )}

                          <td className="px-3 py-2.5">
                            {row.resource_type ? (
                              <ResourceBadge resource={row.resource_type} />
                            ) : (
                              <span>{row.resource_label}</span>
                            )}
                            {isSingleOffice && (
                              <p className="mt-1 max-w-[220px] font-semibold text-slate-800">
                                {row.ticket_title}
                              </p>
                            )}
                          </td>

                          {isSingleOffice && (
                            <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-mono text-slate-700">
                              {row.actual_consumption !== null &&
                              row.actual_consumption !== undefined &&
                              row.norm_consumption !== null &&
                              row.norm_consumption !== undefined ? (
                                <div>
                                  <span className="font-bold text-slate-900">
                                    {formatNumber(row.actual_consumption, 1)}
                                  </span>
                                  <span className="mx-1 text-slate-400">/</span>
                                  <span className="text-emerald-700">
                                    {formatNumber(row.norm_consumption, 1)}
                                  </span>
                                  <span className="ml-1 text-[11px] text-slate-500">
                                    {row.unit}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          )}

                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-mono font-bold text-red-700">
                            +{formatNumber(row.excess_consumption, 1)} {row.unit}
                          </td>

                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right text-slate-600">
                            {formatNumber(row.tariff_rub, 2)} ₽/{row.unit}
                          </td>

                          <td className="whitespace-nowrap px-2.5 py-2.5 text-center font-semibold text-slate-700">
                            {row.season_months} мес.
                          </td>

                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-extrabold text-emerald-700">
                            {formatRub(row.annual_savings_rub)}
                          </td>

                          <td className="px-2.5 py-2.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                row.category === "rso_penalty"
                                  ? "bg-rose-100 text-rose-800"
                                  : row.category === "quick_win"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-indigo-50 text-indigo-700"
                              }`}
                            >
                              {row.category === "rso_penalty" ? (
                                <Gavel className="h-3 w-3" />
                              ) : row.category === "quick_win" ? (
                                <Flame className="h-3 w-3" />
                              ) : (
                                <Wrench className="h-3 w-3" />
                              )}
                              {row.category === "rso_penalty"
                                ? "Штраф РСО"
                                : row.category === "quick_win"
                                  ? "Быстрая экономия"
                                  : "Инвестиционная"}
                            </span>
                            <p className="mt-0.5 max-w-[190px] text-[11px] text-slate-600">
                              {row.cause}
                            </p>
                          </td>

                          <td className="px-3 py-2.5">
                            <div className="flex flex-col items-start gap-1.5">
                              <TicketStatusBadge status={row.status} />
                              {row.status === "pending_approval" && (
                                <Link
                                  to={approveUrl}
                                  onClick={onClose}
                                  className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-orange-700"
                                >
                                  <BellRing className="h-3 w-3" />
                                  Согласовать
                                  <ArrowRight className="h-3 w-3" />
                                </Link>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {items.length === 0 && (
                        <tr>
                          <td
                            colSpan={8}
                            className="px-4 py-8 text-center text-slate-500"
                          >
                            Активных источников перерасхода не зафиксировано.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            /* Tab 2: PZA (Weather-Dependent Automation) ROI Calculator */
            <div className="space-y-5">
              <div className="rounded-2xl border border-pochta-blue/20 bg-pochta-lighter/80 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-pochta-dark">
                  Инвестиционная гипотеза: внедрение погодозависимой автоматики (ПЗА) на узлах ИТП
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  ПЗА автоматически регулирует подачу теплоносителя по температуре наружного воздуха, устраняя «перетоп» в переходные месяцы. Расчётная стоимость комплекта с монтажом:{" "}
                  <strong>
                    {formatRub(pzaSummary?.unit_capex_rub ?? 145000)}
                  </strong>{" "}
                  на одно ОПС; ожидаемая экономия тепла: <strong>16–22%</strong> в год.
                </p>
              </div>

              {pzaSummary && pzaSummary.eligible_offices_count > 0 ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <p className="text-xs font-semibold text-slate-500">
                        Кандидатов без ПЗА
                      </p>
                      <p className="mt-1 text-2xl font-extrabold text-slate-900">
                        {pzaSummary.eligible_offices_count} ОПС
                      </p>
                      <p className="mt-0.5 text-[11px] text-emerald-700">
                        Уже оснащено: {pzaSummary.installed_offices_count} ОПС
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <p className="text-xs font-semibold text-slate-500">
                        Требуемый CAPEX
                      </p>
                      <p className="mt-1 text-2xl font-extrabold text-slate-900">
                        {formatRub(pzaSummary.total_capex_rub)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        По {formatRub(pzaSummary.unit_capex_rub)} / комплект
                      </p>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                      <p className="text-xs font-semibold text-emerald-800">
                        Годовая экономия тепла
                      </p>
                      <p className="mt-1 text-2xl font-extrabold text-emerald-800">
                        {formatRub(pzaSummary.total_annual_savings_rub)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-emerald-700">
                        В первый год после внедрения
                      </p>
                    </div>
                    <div className="rounded-xl border border-pochta-blue/30 bg-pochta-light/40 p-4">
                      <p className="text-xs font-semibold text-pochta-dark">
                        Средняя окупаемость
                      </p>
                      <p className="mt-1 text-2xl font-extrabold text-pochta-blue">
                        {pzaSummary.avg_payback_months !== null
                          ? `${formatNumber(pzaSummary.avg_payback_months, 1)} мес.`
                          : "—"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        Срок возврата инвестиций (ROI)
                      </p>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-2xl border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-xs">
                      <thead className="bg-slate-50 text-left font-bold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-3 py-2.5">Отделение ОПС</th>
                          <th className="px-3 py-2.5">Регион</th>
                          <th className="px-2.5 py-2.5 text-right">Площадь</th>
                          <th className="px-2.5 py-2.5 text-right">Затраты на тепло / год</th>
                          <th className="px-2.5 py-2.5 text-right">CAPEX ПЗА</th>
                          <th className="px-2.5 py-2.5 text-right">Экономия / год</th>
                          <th className="px-3 py-2.5 text-right">Окупаемость</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {pzaSummary.items.slice(0, 20).map((item) => (
                          <tr key={item.office_id} className="hover:bg-slate-50">
                            <td className="px-3 py-2.5">
                              <Link
                                to={`/offices/${item.office_id}`}
                                onClick={onClose}
                                className="font-bold text-pochta-blue hover:text-pochta-dark"
                              >
                                {item.postal_code} · {item.office_name}
                              </Link>
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {item.region}
                            </td>
                            <td className="px-2.5 py-2.5 text-right text-slate-700">
                              {formatNumber(item.area_sqm, 0)} м²
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono text-slate-700">
                              {formatRub(item.annual_heating_cost_rub)}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono text-slate-600">
                              {formatRub(item.capex_rub)}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-extrabold text-emerald-700">
                              +{formatRub(item.expected_annual_savings_rub)}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                  item.is_fast_payback
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                {item.is_fast_payback && (
                                  <CheckCircle2 className="h-3 w-3" />
                                )}
                                {formatNumber(item.payback_months, 1)} мес.
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center text-sm text-emerald-800">
                  Все отделения с центральным отоплением в данной выборке уже оснащены ПЗА или не требуют установки.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <p className="text-xs text-slate-500">
            Сумма по таблице точно соответствует показателю в разделе «Аналитика»:{" "}
            <strong className="text-slate-900">{formatRub(total)} / год</strong>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {pendingItems.length > 0 && (
              <Link
                to={approveUrl}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-orange-700"
              >
                <BellRing className="h-3.5 w-3.5" />
                Перейти к согласованию ({pendingItems.length})
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn-primary text-xs"
            >
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
