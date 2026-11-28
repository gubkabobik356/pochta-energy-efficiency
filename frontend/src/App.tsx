import { type ReactNode, useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Flame,
  RefreshCw,
  Wallet,
  Zap,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { API_BASE_URL, fetchOffices } from "./api/offices";
import type { OfficeListResponse, OfficeSummary } from "./types/office";

const currencyFormatter = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 1,
});

export function App() {
  const [data, setData] = useState<OfficeListResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [onlyAnomalies, setOnlyAnomalies] = useState<boolean>(false);

  const loadOffices = useCallback(async (filterAnomalies: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchOffices(filterAnomalies);
      setData(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Не удалось подключиться к API";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOffices(onlyAnomalies);
  }, [loadOffices, onlyAnomalies]);

  const chartData = (data?.items ?? []).slice(0, 12).map((office) => ({
    postal_code: office.postal_code,
    cost: Math.round(office.latest_month_cost_rub),
    has_anomaly: office.has_anomaly,
  }));

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-pochta-blue text-white shadow-sm">
              <Zap className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">ПочтаЭнерго</h1>
              <p className="text-xs text-slate-500">
                Ростовская область · Проверка подключения к{" "}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                  {API_BASE_URL || "(proxy)"}/api/v1/offices
                </code>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                error
                  ? "bg-red-50 text-red-700"
                  : loading
                    ? "bg-amber-50 text-amber-700"
                    : "bg-emerald-50 text-emerald-700"
              }`}
            >
              {error ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              {error
                ? "Нет связи с API"
                : loading
                  ? "Загрузка данных..."
                  : "API и БД подключены"}
            </span>

            <button
              type="button"
              onClick={() => void loadOffices(onlyAnomalies)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              />
              Обновить
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-6">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p className="font-semibold">Ошибка запроса к /api/v1/offices</p>
            <p className="mt-1">{error}</p>
          </div>
        )}

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            title="Отделений в выборке"
            value={data ? String(data.total) : "—"}
            subtitle="ОПС Ростовской области"
            icon={<Building2 className="h-5 w-5 text-pochta-blue" />}
          />
          <KpiCard
            title="Отделений с аномалиями"
            value={data ? String(data.anomalous_offices_count) : "—"}
            subtitle="Автозаявки на ТО созданы"
            icon={<AlertTriangle className="h-5 w-5 text-red-600" />}
            highlight={Boolean(data && data.anomalous_offices_count > 0)}
          />
          <KpiCard
            title="Расходы за последний месяц"
            value={
              data
                ? currencyFormatter.format(data.total_latest_month_cost_rub)
                : "—"
            }
            subtitle="Электроэнергия, ХВС, отопление"
            icon={<Wallet className="h-5 w-5 text-emerald-600" />}
          />
          <KpiCard
            title="Оценка потерь в день"
            value={
              data
                ? currencyFormatter.format(data.total_estimated_daily_loss_rub)
                : "—"
            }
            subtitle="По открытым заявкам"
            icon={<Flame className="h-5 w-5 text-amber-600" />}
          />
        </section>

        {chartData.length > 0 && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Затраты на энергоресурсы за последний месяц (₽)
                </h2>
                <p className="text-xs text-slate-500">
                  Красным выделены отделения с обнаруженными аномалиями
                </p>
              </div>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="postal_code" fontSize={12} />
                  <YAxis fontSize={12} />
                  <Tooltip
                    formatter={(value) => [
                      currencyFormatter.format(Number(value ?? 0)),
                      "Расход за месяц",
                    ]}
                  />
                  <Bar dataKey="cost" radius={[6, 6, 0, 0]}>
                    {chartData.map((entry) => (
                      <Cell
                        key={entry.postal_code}
                        fill={entry.has_anomaly ? "#dc2626" : "#0055A6"}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        )}

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <h2 className="text-base font-semibold text-slate-900">
              Реестр отделений (GET /api/v1/offices)
            </h2>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={onlyAnomalies}
                onChange={(event) => setOnlyAnomalies(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-pochta-blue focus:ring-pochta-blue"
              />
              Только с аномалиями
            </label>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Индекс / ОПС</th>
                  <th className="px-4 py-3">Площадь</th>
                  <th className="px-4 py-3">Эл-во, кВт·ч</th>
                  <th className="px-4 py-3">ХВС, м³</th>
                  <th className="px-4 py-3">Отопление, Гкал</th>
                  <th className="px-4 py-3">Месяц, ₽</th>
                  <th className="px-4 py-3">Статус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {(data?.items ?? []).map((office: OfficeSummary) => (
                  <tr
                    key={office.id}
                    className={
                      office.has_anomaly
                        ? "bg-red-50/40 hover:bg-red-50/70"
                        : "hover:bg-slate-50"
                    }
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">
                        {office.name}
                      </div>
                      <div className="text-xs text-slate-500">
                        {office.city}, {office.address}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {numberFormatter.format(office.area_sqm)} м²
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {numberFormatter.format(
                        office.latest_consumption_by_resource.electricity ?? 0
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {numberFormatter.format(
                        office.latest_consumption_by_resource.cold_water ?? 0
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {numberFormatter.format(
                        office.latest_consumption_by_resource.heating ?? 0
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                      {currencyFormatter.format(office.latest_month_cost_rub)}
                    </td>
                    <td className="px-4 py-3">
                      {office.has_anomaly ? (
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                            <AlertTriangle className="h-3 w-3" />
                            Аномалия ({office.anomaly_count})
                          </span>
                          {office.anomaly_reasons[0] && (
                            <p className="max-w-xs text-xs text-red-700">
                              {office.anomaly_reasons[0]}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          Норма
                        </span>
                      )}
                    </td>
                  </tr>
                ))}

                {!loading && (data?.items.length ?? 0) === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      Нет данных для отображения.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}

interface KpiCardProps {
  title: string;
  value: string;
  subtitle: string;
  icon: ReactNode;
  highlight?: boolean;
}

function KpiCard({ title, value, subtitle, icon, highlight }: KpiCardProps) {
  return (
    <div
      className={`rounded-xl border p-4 shadow-sm ${
        highlight
          ? "border-red-200 bg-red-50/50"
          : "border-slate-200 bg-white"
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {title}
        </span>
        {icon}
      </div>
      <div className="mt-2 text-2xl font-bold text-slate-900">{value}</div>
      <div className="mt-1 text-xs text-slate-500">{subtitle}</div>
    </div>
  );
}

export default App;
