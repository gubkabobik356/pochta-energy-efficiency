import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Filter,
  MapPin,
  Search,
  Sparkles,
  Users,
  Wrench,
} from "lucide-react";

import { getOffices } from "../api/offices";
import { SeverityBadge } from "../components/Badges";
import { EmptyState, ErrorBanner, LoadingSpinner } from "../components/StateBlocks";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Link } from "../router";
import type { BuildingType } from "../types/common";
import type { OfficeListResponse, OfficeSummary } from "../types/office";
import {
  BUILDING_TYPE_LABELS,
  formatNumber,
  formatRub,
} from "../utils/format";

export function OfficesPage() {
  const { currentUser, capabilities } = useAuth();
  const toast = useToast();
  const showFinancials = capabilities.canViewFinancials;

  const [data, setData] = useState<OfficeListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [onlyAnomalies, setOnlyAnomalies] = useState(false);
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRegion, setSelectedRegion] = useState("");
  const [selectedBuildingType, setSelectedBuildingType] = useState<
    BuildingType | ""
  >("");

  const loadOffices = useCallback(
    async (anomaliesOnly: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const res = await getOffices(anomaliesOnly);
        setData(res);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Не удалось загрузить реестр ОПС";
        setError(msg);
        toast.error("Ошибка загрузки отделений", msg);
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    void loadOffices(onlyAnomalies);
  }, [loadOffices, onlyAnomalies]);

  const regions = useMemo(() => {
    const set = new Set<string>();
    for (const office of data?.items ?? []) {
      if (office.region) set.add(office.region);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ru"));
  }, [data?.items]);

  const filteredOffices = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return (data?.items ?? []).filter((office) => {
      if (selectedRegion && office.region !== selectedRegion) return false;
      if (selectedBuildingType && office.building_type !== selectedBuildingType)
        return false;
      if (onlyIncomplete && (office.completeness_pct ?? 100) >= 85) return false;
      if (query) {
        const haystack = [
          office.postal_code,
          office.name,
          office.city,
          office.address,
          office.responsible_person,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [data?.items, searchQuery, selectedRegion, selectedBuildingType, onlyIncomplete]);

  const resetFilters = () => {
    setSearchQuery("");
    setSelectedRegion("");
    setSelectedBuildingType("");
    setOnlyAnomalies(false);
    setOnlyIncomplete(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-pochta-light px-3 py-1 text-xs font-semibold text-pochta-blue">
            <Building2 className="h-3.5 w-3.5" />
            Паспортизация объектов сети
          </div>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Реестр отделений почтовой связи (ОПС)
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Просмотр энергопрофилей, приборов учёта, пользовательских параметров
            и статуса аномалий по каждому отделению
          </p>
        </div>

        {currentUser?.office_id && (
          <Link
            to={`/offices/${currentUser.office_id}`}
            className="btn-primary"
          >
            <Sparkles className="h-4 w-4" />
            Открыть моё ОПС ({currentUser.office_postal_code ?? currentUser.office_id})
          </Link>
        )}
      </div>

      {/* Quick Summary Strip */}
      {data && (
        <section
          className={`grid gap-3 sm:grid-cols-2 ${
            showFinancials ? "lg:grid-cols-4" : "lg:grid-cols-2"
          }`}
        >
          <div className="card p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Отделений в выборке
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-slate-900">
              {filteredOffices.length}{" "}
              <span className="text-sm font-medium text-slate-400">
                из {data.total}
              </span>
            </p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              С выявленными аномалиями
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-red-600">
              {data.anomalous_offices_count}
            </p>
          </div>
          {showFinancials && (
            <>
              <div className="card p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Затраты за последний месяц
                </p>
                <p className="mt-1.5 text-2xl font-extrabold text-pochta-dark">
                  {formatRub(data.total_latest_month_cost_rub)}
                </p>
              </div>
              <div className="card p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Оценка потерь в день
                </p>
                <p className="mt-1.5 text-2xl font-extrabold text-amber-600">
                  {formatRub(data.total_estimated_daily_loss_rub)}
                </p>
              </div>
            </>
          )}
        </section>
      )}

      {/* Filter Toolbar */}
      <section className="card p-4">
        <div className="grid gap-3 md:grid-cols-12 md:items-end">
          <div className="md:col-span-4">
            <label htmlFor="office-search" className="label-base">
              Поиск по индексу, адресу или ОПС
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="office-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Например, 344010 или Садовая..."
                className="input-base pl-9"
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="region-filter" className="label-base">
              Регион
            </label>
            <select
              id="region-filter"
              value={selectedRegion}
              onChange={(e) => setSelectedRegion(e.target.value)}
              className="input-base"
            >
              <option value="">Все регионы</option>
              {regions.map((region) => (
                <option key={region} value={region}>
                  {region}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="building-type-filter" className="label-base">
              Тип здания
            </label>
            <select
              id="building-type-filter"
              value={selectedBuildingType}
              onChange={(e) =>
                setSelectedBuildingType(e.target.value as BuildingType | "")
              }
              className="input-base"
            >
              <option value="">Все типы зданий</option>
              <option value="detached">Отдельно стоящее здание</option>
              <option value="residential_ground">1-й этаж жилого дома</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 md:col-span-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-red-200 hover:bg-red-50/40">
              <input
                type="checkbox"
                checked={onlyAnomalies}
                onChange={(e) => setOnlyAnomalies(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-red-600 focus:ring-red-500"
              />
              <span>Аномалии</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-amber-200 hover:bg-amber-50/40">
              <input
                type="checkbox"
                checked={onlyIncomplete}
                onChange={(e) => setOnlyIncomplete(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
              />
              <span>Паспорт &lt;85%</span>
            </label>
          </div>
        </div>
      </section>

      {/* Main List */}
      {loading && !data ? (
        <LoadingSpinner label="Загрузка реестра ОПС..." />
      ) : error && !data ? (
        <ErrorBanner
          message={error}
          onRetry={() => void loadOffices(onlyAnomalies)}
        />
      ) : filteredOffices.length === 0 ? (
        <EmptyState
          icon={<Filter className="h-6 w-6" />}
          title="Отделения по заданным фильтрам не найдены"
          description="Попробуйте изменить поисковый запрос или сбросить фильтры."
          action={
            <button type="button" onClick={resetFilters} className="btn-secondary">
              Сбросить фильтры
            </button>
          }
        />
      ) : (
        <section className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50/90 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Индекс / Отделение</th>
                  <th className="px-4 py-3.5">Тип и параметры</th>
                  {showFinancials ? (
                    <>
                      <th className="px-4 py-3.5 text-right">Расход / мес.</th>
                      <th className="px-4 py-3.5 text-right">Удельно (₽/м²)</th>
                    </>
                  ) : (
                    <th className="px-4 py-3.5">Приборы учёта</th>
                  )}
                  <th className="px-4 py-3.5">Паспорт</th>
                  <th className="px-4 py-3.5">Статус потребления</th>
                  <th className="px-4 py-3.5 text-center">Заявки ТО</th>
                  <th className="px-5 py-3.5 text-right">Действие</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredOffices.map((office: OfficeSummary) => {
                  const isOwnOffice = currentUser?.office_id === office.id;
                  return (
                    <tr
                      key={office.id}
                      className={`transition ${
                        office.has_anomaly
                          ? "bg-red-50/30 hover:bg-red-50/60"
                          : "hover:bg-pochta-lighter/50"
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-start gap-3">
                          <div
                            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                              office.has_anomaly
                                ? "bg-red-100 text-red-700"
                                : "bg-pochta-light text-pochta-blue"
                            }`}
                          >
                            ОПС
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                to={`/offices/${office.id}`}
                                className="font-bold text-slate-900 hover:text-pochta-blue"
                              >
                                {office.name}
                              </Link>
                              {isOwnOffice && (
                                <span className="rounded-md bg-pochta-blue px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  Ваше ОПС
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                              <MapPin className="h-3 w-3 shrink-0" />
                              {office.city}, {office.address}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <p className="text-xs font-semibold text-slate-800">
                          {BUILDING_TYPE_LABELS[office.building_type]}
                        </p>
                        <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                          <span>{formatNumber(office.area_sqm, 0)} м²</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="h-3 w-3" />
                            {office.daily_traffic} чел/день
                          </span>
                        </p>
                      </td>

                      {showFinancials ? (
                        <>
                          <td className="whitespace-nowrap px-4 py-3.5 text-right">
                            <p className="font-bold text-slate-900">
                              {formatRub(office.latest_month_cost_rub)}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatNumber(
                                office.latest_consumption_by_resource
                                  .electricity ?? 0,
                                0
                              )}{" "}
                              кВт·ч
                            </p>
                          </td>

                          <td className="whitespace-nowrap px-4 py-3.5 text-right">
                            <p className="font-semibold text-slate-800">
                              {formatRub(office.cost_per_sqm_rub, true)}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatRub(office.cost_per_visitor_rub, true)}/пос.
                            </p>
                          </td>
                        </>
                      ) : (
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <p className="text-xs font-semibold text-slate-800">
                            Счётчиков: {office.meters_count}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Эл-во:{" "}
                            {formatNumber(
                              office.latest_consumption_by_resource
                                .electricity ?? 0,
                              0
                            )}{" "}
                            кВт·ч
                          </p>
                        </td>
                      )}

                      <td className="whitespace-nowrap px-4 py-3.5">
                        {(() => {
                          const pct = office.completeness_pct ?? 100;
                          const barColor =
                            pct >= 85
                              ? "bg-emerald-500"
                              : pct >= 70
                                ? "bg-amber-500"
                                : "bg-red-500";
                          return (
                            <div className="w-24">
                              <div className="flex items-center justify-between text-[11px] font-bold">
                                <span
                                  className={
                                    pct >= 85
                                      ? "text-emerald-700"
                                      : pct >= 70
                                        ? "text-amber-700"
                                        : "text-red-700"
                                  }
                                >
                                  {pct}%
                                </span>
                              </div>
                              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full ${barColor}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })()}
                      </td>

                      <td className="px-4 py-3.5">
                        {office.has_anomaly ? (
                          <div className="space-y-1">
                            <SeverityBadge severity={office.max_anomaly_severity} />
                            {office.anomaly_reasons[0] && (
                              <p className="max-w-xs truncate text-xs text-red-700">
                                {office.anomaly_reasons[0]}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Норма
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-center">
                        {office.open_tickets_count > 0 ? (
                          <Link
                            to={`/tickets?office_id=${office.id}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800 ring-1 ring-inset ring-amber-200 hover:bg-amber-100"
                          >
                            <Wrench className="h-3.5 w-3.5" />
                            {office.open_tickets_count}
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-400">0</span>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-5 py-3.5 text-right">
                        <Link
                          to={`/offices/${office.id}`}
                          className="inline-flex items-center gap-1 rounded-xl border border-pochta-blue/25 bg-pochta-lighter px-3 py-1.5 text-xs font-semibold text-pochta-blue transition hover:bg-pochta-blue hover:text-white"
                        >
                          Открыть
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {onlyAnomalies && (
            <div className="flex items-center gap-2 border-t border-slate-100 bg-red-50/40 px-5 py-2.5 text-xs text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Включён фильтр «Только с аномалиями» — отображаются отделения с
              зафиксированным перерасходом ресурсов.
            </div>
          )}
        </section>
      )}
    </div>
  );
}
