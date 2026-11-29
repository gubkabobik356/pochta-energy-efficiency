import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Thermometer,
  TrendingDown,
} from "lucide-react";

import { getRegionsMap } from "../api/analytics";
import { ErrorBanner, LoadingSpinner } from "../components/StateBlocks";
import { Link } from "../router";
import type { RegionMapSummary, RegionsMapResponse } from "../types/analytics";
import { formatNumber, formatRub } from "../utils/format";

interface RegionCoord {
  x: number;
  y: number;
  shortLabel: string;
  climateZone: string;
}

const REGION_COORDS: Record<string, RegionCoord> = {
  "Калининградская область": {
    x: 68,
    y: 235,
    shortLabel: "Калининград",
    climateZone: "Мягкий морской",
  },
  "Мурманская область": {
    x: 205,
    y: 105,
    shortLabel: "Мурманск",
    climateZone: "Крайний Север",
  },
  "Санкт-Петербург": {
    x: 158,
    y: 190,
    shortLabel: "СПб",
    climateZone: "Северо-Запад",
  },
  "Москва": {
    x: 192,
    y: 255,
    shortLabel: "Москва",
    climateZone: "Центр",
  },
  "Воронежская область": {
    x: 198,
    y: 315,
    shortLabel: "Воронеж",
    climateZone: "Черноземье",
  },
  "Ростовская область": {
    x: 178,
    y: 375,
    shortLabel: "Ростов",
    climateZone: "Юг (степь)",
  },
  "Краснодарский край": {
    x: 145,
    y: 425,
    shortLabel: "Сочи / Краснодар",
    climateZone: "Субтропики / Юг",
  },
  "Нижегородская область": {
    x: 258,
    y: 255,
    shortLabel: "Н. Новгород",
    climateZone: "Поволжье",
  },
  "Республика Татарстан": {
    x: 315,
    y: 280,
    shortLabel: "Казань",
    climateZone: "Поволжье",
  },
  "Самарская область": {
    x: 300,
    y: 330,
    shortLabel: "Самара",
    climateZone: "Поволжье",
  },
  "Свердловская область": {
    x: 412,
    y: 270,
    shortLabel: "Екатеринбург",
    climateZone: "Урал",
  },
  "Новосибирская область": {
    x: 545,
    y: 325,
    shortLabel: "Новосибирск",
    climateZone: "Зап. Сибирь",
  },
  "Красноярский край": {
    x: 650,
    y: 290,
    shortLabel: "Красноярск",
    climateZone: "Вост. Сибирь",
  },
  "Приморский край": {
    x: 875,
    y: 395,
    shortLabel: "Владивосток",
    climateZone: "Дальний Восток",
  },
};

const STATUS_STYLE = {
  green: {
    fill: "#10B981",
    ring: "#A7F3D0",
    badge: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    dot: "bg-emerald-500",
    label: "Норма / эталон",
  },
  yellow: {
    fill: "#F59E0B",
    ring: "#FDE68A",
    badge: "bg-amber-50 text-amber-800 ring-amber-200",
    dot: "bg-amber-500",
    label: "Внимание (отклонения)",
  },
  red: {
    fill: "#EF4444",
    ring: "#FECACA",
    badge: "bg-red-50 text-red-800 ring-red-200",
    dot: "bg-red-500",
    label: "Критическая зона",
  },
} as const;

export function RussiaMapPage() {
  const [data, setData] = useState<RegionsMapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedRegionName, setSelectedRegionName] = useState<string | null>(
    null
  );
  const [statusFilter, setStatusFilter] = useState<
    "all" | "red" | "yellow" | "green"
  >("all");

  const loadData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await getRegionsMap(signal);
      setData(res);
      setSelectedRegionName((prev) => {
        if (prev && res.regions.some((r) => r.region === prev)) return prev;
        return res.regions[0]?.region ?? null;
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(
        err instanceof Error
          ? err.message
          : "Не удалось загрузить данные карты регионов"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const filteredRegions = useMemo(() => {
    if (!data) return [];
    if (statusFilter === "all") return data.regions;
    return data.regions.filter((r) => r.status === statusFilter);
  }, [data, statusFilter]);

  const selectedRegion: RegionMapSummary | null = useMemo(() => {
    if (!data) return null;
    return (
      data.regions.find((r) => r.region === selectedRegionName) ??
      filteredRegions[0] ??
      data.regions[0] ??
      null
    );
  }, [data, selectedRegionName, filteredRegions]);

  if (loading && !data) {
    return <LoadingSpinner label="Загрузка федеральной карты регионов РФ..." />;
  }

  if (error || !data) {
    return (
      <ErrorBanner
        message={error ?? "Данные карты регионов недоступны"}
        onRetry={() => void loadData()}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-pochta-light px-2.5 py-0.5 text-xs font-semibold text-pochta-blue">
              <MapPin className="h-3.5 w-3.5" />
              Федеральный контур · Руководитель сети
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Карта энергоэффективности отделений РФ
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Светофор регионов и отделений Почты России с климато-нормализацией по ГСОП — нажмите на регион для перехода к ОПС.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Обновить карту
        </button>
      </div>

      {/* Top Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Регионов на карте</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {data.total_regions}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {data.total_offices} отделений ОПС
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((prev) => (prev === "red" ? "all" : "red"))
          }
          className={`rounded-xl border p-4 text-left shadow-sm transition-all ${
            statusFilter === "red"
              ? "border-red-400 bg-red-50 ring-2 ring-red-200"
              : "border-slate-200 bg-white hover:border-red-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-red-700">Красные зоны</p>
            <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
          </div>
          <p className="mt-1 text-2xl font-bold text-red-700">
            {data.red_regions}
          </p>
          <p className="mt-0.5 text-[11px] text-red-600/80">
            Критические перерасходы
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((prev) => (prev === "yellow" ? "all" : "yellow"))
          }
          className={`rounded-xl border p-4 text-left shadow-sm transition-all ${
            statusFilter === "yellow"
              ? "border-amber-400 bg-amber-50 ring-2 ring-amber-200"
              : "border-slate-200 bg-white hover:border-amber-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-amber-800">Жёлтые зоны</p>
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
          </div>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            {data.yellow_regions}
          </p>
          <p className="mt-0.5 text-[11px] text-amber-700/80">
            Умеренные отклонения
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((prev) => (prev === "green" ? "all" : "green"))
          }
          className={`rounded-xl border p-4 text-left shadow-sm transition-all ${
            statusFilter === "green"
              ? "border-emerald-400 bg-emerald-50 ring-2 ring-emerald-200"
              : "border-slate-200 bg-white hover:border-emerald-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-emerald-800">Зелёные зоны</p>
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </div>
          <p className="mt-1 text-2xl font-bold text-emerald-700">
            {data.green_regions}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-700/80">
            В пределах ГСОП-нормы
          </p>
        </button>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">
              Заполненность паспортов
            </p>
            <ClipboardCheck className="h-4 w-4 text-pochta-blue" />
          </div>
          <p className="mt-1 text-2xl font-bold text-pochta-blue">
            {formatNumber(data.avg_completeness_pct, 1)}%
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            По всем {data.total_offices} ОПС сети
          </p>
        </div>
      </div>

      {/* Main Map + Region Drill-down */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Interactive SVG Map */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              Интерактивная карта регионов России
            </h2>
            <div className="flex items-center gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                Норма
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                Внимание
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                Аномалия
              </span>
              {statusFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => setStatusFilter("all")}
                  className="font-semibold text-pochta-blue underline"
                >
                  Сбросить фильтр
                </button>
              )}
            </div>
          </div>

          <div className="relative overflow-hidden rounded-xl border border-slate-100 bg-gradient-to-br from-slate-50 via-blue-50/40 to-slate-100/80 p-2">
            <svg
              viewBox="0 0 960 470"
              className="h-auto w-full select-none"
              role="img"
              aria-label="Карта энергоэффективности регионов России"
            >
              {/* Subtle coordinate grid */}
              <g stroke="#CBD5E1" strokeWidth="0.6" strokeDasharray="3 4" opacity="0.55">
                <line x1="0" y1="115" x2="960" y2="115" />
                <line x1="0" y1="235" x2="960" y2="235" />
                <line x1="0" y1="355" x2="960" y2="355" />
                <line x1="200" y1="0" x2="200" y2="470" />
                <line x1="420" y1="0" x2="420" y2="470" />
                <line x1="650" y1="0" x2="650" y2="470" />
              </g>

              {/* Stylized Russia silhouette */}
              <path
                d="M 110,175 L 155,140 L 185,90 L 235,88 L 285,125 L 350,110 L 420,95 L 515,72 L 620,68 L 720,82 L 825,100 L 905,125 L 925,165 L 875,215 L 895,280 L 910,365 L 875,425 L 835,410 L 810,345 L 745,350 L 680,365 L 610,355 L 545,365 L 470,350 L 405,365 L 340,360 L 285,380 L 225,405 L 165,445 L 125,435 L 125,380 L 145,345 L 130,295 L 120,230 Z"
                fill="#DBEAFE"
                fillOpacity="0.65"
                stroke="#93C5FD"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              {/* Kaliningrad exclave */}
              <path
                d="M 52,225 L 82,222 L 86,245 L 56,248 Z"
                fill="#DBEAFE"
                fillOpacity="0.75"
                stroke="#93C5FD"
                strokeWidth="1.5"
              />

              {/* Subtle macro-region watermarks */}
              <text x="200" y="160" fill="#64748B" fontSize="10" opacity="0.45" fontWeight="600">
                СЕВЕРО-ЗАПАД
              </text>
              <text x="385" y="195" fill="#64748B" fontSize="10" opacity="0.45" fontWeight="600">
                УРАЛ
              </text>
              <text x="575" y="195" fill="#64748B" fontSize="10" opacity="0.45" fontWeight="600">
                СИБИРЬ
              </text>
              <text x="775" y="245" fill="#64748B" fontSize="10" opacity="0.45" fontWeight="600">
                ДАЛЬНИЙ ВОСТОК
              </text>

              {/* Interactive Region Pins */}
              {filteredRegions.map((reg) => {
                const coord = REGION_COORDS[reg.region];
                if (!coord) return null;
                const style = STATUS_STYLE[reg.status];
                const isSelected = selectedRegion?.region === reg.region;
                const radius = Math.min(18, 9 + Math.sqrt(reg.offices_count) * 1.9);

                return (
                  <g
                    key={reg.region}
                    transform={`translate(${coord.x}, ${coord.y})`}
                    onClick={() => setSelectedRegionName(reg.region)}
                    className="cursor-pointer"
                  >
                    {/* Outer pulse/selection halo */}
                    <circle
                      r={isSelected ? radius + 9 : radius + 4}
                      fill={style.ring}
                      opacity={isSelected ? 0.9 : 0.5}
                    />
                    {isSelected && (
                      <circle
                        r={radius + 11}
                        fill="none"
                        stroke="#0055A5"
                        strokeWidth="2.5"
                      />
                    )}
                    {/* Main traffic-light pin */}
                    <circle
                      r={radius}
                      fill={style.fill}
                      stroke="#FFFFFF"
                      strokeWidth="2.2"
                    />
                    {/* Office count inside circle */}
                    <text
                      textAnchor="middle"
                      dy="0.35em"
                      fill="#FFFFFF"
                      fontSize="10"
                      fontWeight="700"
                    >
                      {reg.offices_count}
                    </text>
                    {/* Region short label */}
                    <text
                      y={radius + 14}
                      textAnchor="middle"
                      fill={isSelected ? "#0055A5" : "#1E293B"}
                      fontSize="10.5"
                      fontWeight={isSelected ? "700" : "600"}
                    >
                      {coord.shortLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Quick Region Selector Chips */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {filteredRegions.map((reg) => {
              const style = STATUS_STYLE[reg.status];
              const isSelected = selectedRegion?.region === reg.region;
              return (
                <button
                  key={reg.region}
                  type="button"
                  onClick={() => setSelectedRegionName(reg.region)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                    isSelected
                      ? "bg-pochta-blue text-white shadow-sm"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isSelected ? "bg-white" : style.dot
                    }`}
                  />
                  {REGION_COORDS[reg.region]?.shortLabel ?? reg.region} ({reg.offices_count})
                </button>
              );
            })}
          </div>
        </div>

        {/* Region Drill-Down Side Panel */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-5">
          {selectedRegion ? (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                      STATUS_STYLE[selectedRegion.status].badge
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        STATUS_STYLE[selectedRegion.status].dot
                      }`}
                    />
                    {STATUS_STYLE[selectedRegion.status].label}
                  </span>
                  <h2 className="mt-1.5 text-lg font-bold text-slate-900">
                    {selectedRegion.region}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Климатическая зона:{" "}
                    {REGION_COORDS[selectedRegion.region]?.climateZone ?? "РФ"} ·{" "}
                    {selectedRegion.offices_count} ОПС
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-medium text-slate-500">
                    Потенциал экономии
                  </p>
                  <p className="text-base font-bold text-emerald-700">
                    {formatRub(selectedRegion.potential_annual_savings_rub)}/год
                  </p>
                </div>
              </div>

              {/* Region KPIs */}
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <p className="text-[11px] text-slate-500">ГСОП-индекс</p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900">
                    {selectedRegion.avg_hdd_index !== null
                      ? formatNumber(selectedRegion.avg_hdd_index, 2)
                      : "—"}
                  </p>
                  <p className="text-[10px] text-slate-400">мГкал/(м²·ГСОП)</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <p className="text-[11px] text-slate-500">Паспорта</p>
                  <p className="mt-0.5 text-sm font-bold text-pochta-blue">
                    {formatNumber(selectedRegion.avg_completeness_pct, 0)}%
                  </p>
                  <p className="text-[10px] text-slate-400">заполненность</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <p className="text-[11px] text-slate-500">Расход/мес</p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900">
                    {formatRub(selectedRegion.latest_month_cost_rub)}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    Крит: {selectedRegion.critical_offices} · Вним:{" "}
                    {selectedRegion.warning_offices}
                  </p>
                </div>
              </div>

              {/* Offices List inside Selected Region */}
              <div className="mt-4 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Отделения региона (от проблемных к эталонным)
                </h3>
                <span className="text-[11px] text-slate-400">
                  Нажмите для перехода в ОПС
                </span>
              </div>

              <div className="mt-2 max-h-[340px] space-y-2 overflow-y-auto pr-1">
                {selectedRegion.offices.map((office) => {
                  const st = STATUS_STYLE[office.status];
                  return (
                    <Link
                      key={office.office_id}
                      to={`/offices/${office.office_id}`}
                      className="group flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3 transition-all hover:border-pochta-blue hover:bg-pochta-light/25"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${st.dot}`} />
                          <p className="truncate text-xs font-bold text-slate-900 group-hover:text-pochta-blue">
                            {office.name}
                          </p>
                          {office.has_pza && (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              ПЗА
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                          <span>{office.city}</span>
                          <span>{formatNumber(office.area_sqm, 0)} м²</span>
                          <span>Паспорт: {office.completeness_pct}%</span>
                          {office.hdd_index !== null && (
                            <span className="font-medium text-slate-700">
                              ГСОП: {formatNumber(office.hdd_index, 2)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-right">
                        <div>
                          {office.potential_annual_savings_rub > 0 ? (
                            <p className="text-xs font-bold text-emerald-700">
                              +{formatRub(office.potential_annual_savings_rub)}
                            </p>
                          ) : (
                            <p className="text-xs font-semibold text-slate-600">
                              {formatRub(office.latest_month_cost_rub)}/мес
                            </p>
                          )}
                        </div>
                        <ArrowRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-pochta-blue" />
                      </div>
                    </Link>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-slate-500">
              Выберите регион на карте слева
            </div>
          )}
        </div>
      </div>

      {/* Top-3 Best vs Top-3 Worst Climate-Normalized (HDD / ГСОП) Comparison */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Top-3 Best */}
        <div className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-emerald-100 pb-3">
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5 text-emerald-600" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Топ-3 эталонных ОПС (по климат-индексу ГСОП)
                </h2>
                <p className="text-xs text-slate-500">
                  Минимальный удельный расход тепла с поправкой на погоду и площадь
                </p>
              </div>
            </div>
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          </div>

          <div className="mt-3 space-y-2.5">
            {data.top_best_offices.map((office, idx) => (
              <Link
                key={office.office_id}
                to={`/offices/${office.office_id}`}
                className="flex items-center justify-between gap-3 rounded-lg border border-emerald-100 bg-emerald-50/40 p-3 transition-colors hover:border-emerald-300 hover:bg-emerald-50"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
                    #{idx + 1}
                  </span>
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      {office.name}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {office.region} · {formatNumber(office.area_sqm, 0)} м² ·{" "}
                      {office.has_pza ? "Установлена ПЗА" : "Стандарт ИТП"}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                    <Thermometer className="h-3.5 w-3.5" />
                    {office.hdd_index !== null
                      ? formatNumber(office.hdd_index, 2)
                      : "—"}
                  </p>
                  <p className="text-[10px] text-slate-500">мГкал/(м²·ГСОП)</p>
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* Top-3 Worst */}
        <div className="rounded-xl border border-red-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-red-100 pb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-red-600" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Топ-3 проблемных ОПС (приоритет на аудит и ПЗА)
                </h2>
                <p className="text-xs text-slate-500">
                  Наибольший перерасход относительно климатической нормы региона
                </p>
              </div>
            </div>
            <AlertTriangle className="h-5 w-5 text-red-500" />
          </div>

          <div className="mt-3 space-y-2.5">
            {data.top_worst_offices.map((office, idx) => (
              <Link
                key={office.office_id}
                to={`/offices/${office.office_id}`}
                className="flex items-center justify-between gap-3 rounded-lg border border-red-100 bg-red-50/40 p-3 transition-colors hover:border-red-300 hover:bg-red-50"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-xs font-bold text-white">
                    !{idx + 1}
                  </span>
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      {office.name}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {office.region} · {formatNumber(office.area_sqm, 0)} м² ·{" "}
                      {office.has_pza ? "ПЗА" : "Нет ПЗА"}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="inline-flex items-center gap-1 text-xs font-bold text-red-700">
                    <TrendingDown className="h-3.5 w-3.5" />
                    {office.hdd_index !== null
                      ? formatNumber(office.hdd_index, 2)
                      : "—"}
                  </p>
                  <p className="text-[10px] font-semibold text-emerald-700">
                    Экономия: {formatRub(office.potential_annual_savings_rub)}/год
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Footer note */}
      <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-4 py-3 text-xs text-slate-600">
        <Building2 className="h-4 w-4 shrink-0 text-pochta-blue" />
        <span>
          <strong>Методика ГСОП-нормализации:</strong> удельный расход тепла делится на площадь и градусо-сутки отопительного периода (18 °C − t<sub>ул</sub>). Это позволяет справедливо сравнивать отделения Крайнего Севера (Мурманск) и юга (Сочи) на единой шкале.
        </span>
      </div>
    </div>
  );
}
