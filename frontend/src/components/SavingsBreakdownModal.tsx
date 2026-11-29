import {
  ArrowRight,
  BellRing,
  Calculator,
  Flame,
  TrendingDown,
  Wrench,
  X,
  Zap,
} from "lucide-react";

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
}

export function SavingsBreakdownModal({
  open,
  onClose,
  breakdown,
  fallbackTotalRub,
  scopedOffice = null,
}: SavingsBreakdownModalProps) {
  if (!open) return null;

  const isSingleOffice = Boolean(scopedOffice);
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

  const quickPct = total > 0 ? Math.round((quickWins / total) * 100) : 0;
  const invPct = total > 0 ? 100 - quickPct : 0;

  const pendingItems = items.filter((row) => row.status === "pending_approval");
  const approveUrl = scopedOffice
    ? `/tickets?office_id=${scopedOffice.id}&status=pending_approval`
    : "/tickets?status=pending_approval";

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
                ? `${scopedOffice.name} · ${scopedOffice.city}, ${scopedOffice.address} · Расчёт по приборам учёта и оборудованию вашего ОПС`
                : "Прозрачное финансовое обоснование годового эффекта по каждому ОПС, ресурсу и мероприятию"}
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

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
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
              Кластерная норма вычисляется как медианный удельный расход
              аналогичных ОПС с тем же типом здания и типом отопления в текущем
              календарном месяце. Сезонный коэффициент:{" "}
              <strong>6 мес./год</strong> для отопления и газа,{" "}
              <strong>12 мес./год</strong> для электроэнергии и водоснабжения.
            </p>
          </div>

          {/* 2. Summary Split: Quick Wins vs Investment */}
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                <TrendingDown className="h-4 w-4 text-pochta-blue" />
                {isSingleOffice
                  ? "Итого потенциал по ОПС"
                  : "Итого потенциал экономии"}
              </div>
              <p className="mt-2 text-2xl font-extrabold text-slate-900">
                {formatRub(total)}
                <span className="ml-1 text-xs font-semibold text-slate-500">
                  / год
                </span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Учтено {items.length}{" "}
                {items.length === 1
                  ? "активное мероприятие"
                  : "активных мероприятий"}
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-800">
                  <Zap className="h-4 w-4 text-emerald-600" />
                  Быстрая экономия
                </span>
                <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                  {quickPct}%
                </span>
              </div>
              <p className="mt-2 text-2xl font-extrabold text-emerald-900">
                {formatRub(quickWins)}
                <span className="ml-1 text-xs font-semibold text-emerald-700">
                  / год
                </span>
              </p>
              <p className="mt-1 text-xs text-emerald-800/90">
                Устранение аварий, скрытых утечек ХВС, перетопов и сбоев
                автоматики
              </p>
            </div>

            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-indigo-800">
                  <Wrench className="h-4 w-4 text-indigo-600" />
                  Инвестиционная экономия
                </span>
                <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                  {invPct}%
                </span>
              </div>
              <p className="mt-2 text-2xl font-extrabold text-indigo-950">
                {formatRub(investment)}
                <span className="ml-1 text-xs font-semibold text-indigo-700">
                  / год
                </span>
              </p>
              <p className="mt-1 text-xs text-indigo-800/90">
                Замена изношенного оборудования, модернизация LED и плановое ТО
              </p>
            </div>
          </div>

          {/* Visual Proportion Bar */}
          {total > 0 && (
            <div className="space-y-1.5">
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="bg-emerald-500 transition-all"
                  style={{ width: `${quickPct}%` }}
                  title={`Быстрая экономия: ${quickPct}%`}
                />
                <div
                  className="bg-indigo-500 transition-all"
                  style={{ width: `${invPct}%` }}
                  title={`Инвестиционная экономия: ${invPct}%`}
                />
              </div>
              <div className="flex justify-between text-[11px] font-semibold text-slate-500">
                <span className="text-emerald-700">
                  ● Быстрая экономия ({quickPct}%)
                </span>
                <span className="text-indigo-700">
                  ● Инвестиционная экономия ({invPct}%)
                </span>
              </div>
            </div>
          )}

          {/* 3. Detailed Breakdown Table */}
          <div>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                {isSingleOffice
                  ? `2. Разбивка по ресурсам и выявленным проблемам ОПС ${scopedOffice?.postal_code}`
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
                    <th className="px-2.5 py-2.5 text-right">Экономия / год</th>
                    <th className="px-2.5 py-2.5">Причина и тип</th>
                    <th className="px-3 py-2.5">Статус</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {items.map((row, idx) => (
                    <tr
                      key={row.ticket_id ?? `${row.office_id}-${idx}`}
                      className={
                        row.status === "pending_approval"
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
                            row.category === "quick_win"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-indigo-50 text-indigo-700"
                          }`}
                        >
                          {row.category === "quick_win" ? (
                            <Flame className="h-3 w-3" />
                          ) : (
                            <Wrench className="h-3 w-3" />
                          )}
                          {row.category === "quick_win"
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
                        colSpan={isSingleOffice ? 8 : 8}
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
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <p className="text-xs text-slate-500">
            Сумма по таблице точно соответствует показателю на дашборде:{" "}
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
