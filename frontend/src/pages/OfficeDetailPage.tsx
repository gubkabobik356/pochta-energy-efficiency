import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Edit3,
  Gauge,
  Layers,
  Lock,
  MapPin,
  Save,
  Settings2,
  SlidersHorizontal,
  UserCheck,
  Users,
  Wrench,
  X,
} from "lucide-react";

import { getOfficeDetail, updateOffice } from "../api/offices";
import { getCustomFields } from "../api/references";
import {
  ReadingSourceBadge,
  ResourceBadge,
  SeverityBadge,
  TicketStatusBadge,
  WorkTypeBadge,
} from "../components/Badges";
import { EmptyState, ErrorBanner, LoadingSpinner } from "../components/StateBlocks";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Link } from "../router";
import type {
  BuildingType,
  CustomFieldsMap,
  CustomFieldValue,
  HeatingType,
  ResourceType,
} from "../types/common";
import type { MeterRead, OfficeDetail } from "../types/office";
import type { CustomFieldDefinitionRead } from "../types/reference";
import {
  BUILDING_TYPE_LABELS,
  daysUntilDate,
  EQUIPMENT_CATEGORY_LABELS,
  formatDateRu,
  formatNumber,
  formatRub,
  HEATING_TYPE_LABELS,
  RESOURCE_LABELS,
} from "../utils/format";

interface OfficeDetailPageProps {
  officeId: number;
}

interface PassportFormState {
  name: string;
  address: string;
  area_sqm: string;
  floors: string;
  staff_count: string;
  daily_traffic: string;
  building_type: BuildingType;
  heating_type: HeatingType;
  working_hours: string;
  responsible_person: string;
  photo_url: string;
}

export function OfficeDetailPage({ officeId }: OfficeDetailPageProps) {
  const { capabilities } = useAuth();
  const toast = useToast();

  const [office, setOffice] = useState<OfficeDetail | null>(null);
  const [customFieldDefs, setCustomFieldDefs] = useState<
    CustomFieldDefinitionRead[]
  >([]);
  const [customValues, setCustomValues] = useState<CustomFieldsMap>({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingCustom, setSavingCustom] = useState(false);

  const [editingPassport, setEditingPassport] = useState(false);
  const [savingPassport, setSavingPassport] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [passportForm, setPassportForm] = useState<PassportFormState | null>(
    null
  );

  const [readingsResourceFilter, setReadingsResourceFilter] = useState<
    ResourceType | ""
  >("");
  const [readingsOnlyAnomalies, setReadingsOnlyAnomalies] = useState(false);
  const [hoveredAnomaly, setHoveredAnomaly] = useState<{
    x: number;
    y: number;
    reason: string;
    deviation: number | null;
    isCritical: boolean;
  } | null>(null);
  const [activeBottomTab, setActiveBottomTab] = useState<
    "readings" | "equipment" | "tickets"
  >("readings");

  const canEdit = capabilities.canEditOffice(officeId);
  const showFinancials = capabilities.canViewFinancials;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [detailRes, fieldsRes] = await Promise.all([
        getOfficeDetail(officeId),
        getCustomFields("office"),
      ]);
      setOffice(detailRes);
      setPhotoFailed(false);
      setCustomFieldDefs(fieldsRes.items);
      setCustomValues({ ...(detailRes.custom_fields ?? {}) });
      setPassportForm({
        name: detailRes.name,
        address: detailRes.address,
        area_sqm: String(detailRes.area_sqm),
        floors: String(detailRes.floors),
        staff_count: String(detailRes.staff_count),
        daily_traffic: String(detailRes.daily_traffic),
        building_type: detailRes.building_type,
        heating_type: detailRes.heating_type,
        working_hours: detailRes.working_hours,
        responsible_person: detailRes.responsible_person,
        photo_url: detailRes.photo_url ?? "",
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Не удалось загрузить карточку отделения";
      setError(msg);
      toast.error("Ошибка загрузки ОПС", msg);
    } finally {
      setLoading(false);
    }
  }, [officeId, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const meterById = useMemo(() => {
    const map = new Map<number, MeterRead>();
    for (const meter of office?.meters ?? []) {
      map.set(meter.id, meter);
    }
    return map;
  }, [office?.meters]);

  const filteredReadings = useMemo(() => {
    return (office?.readings ?? []).filter((reading) => {
      const meter = meterById.get(reading.meter_id);
      if (readingsResourceFilter && meter?.resource_type !== readingsResourceFilter) {
        return false;
      }
      if (readingsOnlyAnomalies && !reading.is_anomaly) {
        return false;
      }
      return true;
    });
  }, [office?.readings, meterById, readingsResourceFilter, readingsOnlyAnomalies]);

  const handleCustomFieldChange = (
    fieldKey: string,
    value: CustomFieldValue
  ) => {
    setCustomValues((prev) => ({ ...prev, [fieldKey]: value }));
  };

  const handleSaveCustomFields = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || !office) return;

    const payloadFields: CustomFieldsMap = {};
    for (const def of customFieldDefs) {
      const rawVal = customValues[def.field_key];
      if (def.field_type === "boolean") {
        payloadFields[def.field_key] = Boolean(rawVal);
      } else if (def.field_type === "number") {
        if (rawVal === "" || rawVal === null || rawVal === undefined) {
          if (def.is_required) {
            toast.warning(
              "Заполните обязательное поле",
              `Поле «${def.label}» обязательно для заполнения.`
            );
            return;
          }
          payloadFields[def.field_key] = null;
        } else {
          const parsed = Number(rawVal);
          if (Number.isNaN(parsed)) {
            toast.warning(
              "Некорректное число",
              `Поле «${def.label}» должно содержать число.`
            );
            return;
          }
          payloadFields[def.field_key] = parsed;
        }
      } else {
        const strVal =
          rawVal === null || rawVal === undefined ? "" : String(rawVal).trim();
        if (!strVal && def.is_required) {
          toast.warning(
            "Заполните обязательное поле",
            `Поле «${def.label}» обязательно для заполнения.`
          );
          return;
        }
        payloadFields[def.field_key] = strVal || null;
      }
    }

    setSavingCustom(true);
    try {
      const updated = await updateOffice(office.id, {
        custom_fields: payloadFields,
      });
      setOffice(updated);
      setCustomValues({ ...(updated.custom_fields ?? {}) });
      toast.success(
        "Параметры ОПС сохранены",
        "Пользовательские поля прошли валидацию и обновлены в базе данных."
      );
    } catch (err) {
      toast.error(
        "Ошибка сохранения параметров",
        err instanceof Error ? err.message : "Не удалось сохранить параметры"
      );
    } finally {
      setSavingCustom(false);
    }
  };

  const handleSavePassport = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || !office || !passportForm) return;

    const area = Number(passportForm.area_sqm);
    const floors = Number(passportForm.floors);
    const staff = Number(passportForm.staff_count);
    const traffic = Number(passportForm.daily_traffic);

    if (
      Number.isNaN(area) ||
      area <= 0 ||
      Number.isNaN(floors) ||
      floors < 1 ||
      Number.isNaN(staff) ||
      staff < 1 ||
      Number.isNaN(traffic) ||
      traffic < 1
    ) {
      toast.warning(
        "Проверьте числовые значения",
        "Площадь, этажность, штат и посещаемость должны быть положительными числами."
      );
      return;
    }

    setSavingPassport(true);
    try {
      const updated = await updateOffice(office.id, {
        name: passportForm.name.trim(),
        address: passportForm.address.trim(),
        area_sqm: area,
        floors,
        staff_count: staff,
        daily_traffic: traffic,
        building_type: passportForm.building_type,
        heating_type: passportForm.heating_type,
        working_hours: passportForm.working_hours.trim(),
        responsible_person: passportForm.responsible_person.trim(),
        photo_url: passportForm.photo_url.trim() || null,
      });
      setOffice(updated);
      setEditingPassport(false);
      toast.success("Паспорт ОПС обновлён");
    } catch (err) {
      toast.error(
        "Ошибка обновления паспорта",
        err instanceof Error ? err.message : "Не удалось сохранить паспорт"
      );
    } finally {
      setSavingPassport(false);
    }
  };

  if (loading && !office) {
    return <LoadingSpinner label="Загрузка паспорта отделения ОПС..." />;
  }

  if (error && !office) {
    return (
      <div className="space-y-4">
        <Link
          to="/offices"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-pochta-blue hover:text-pochta-dark"
        >
          <ArrowLeft className="h-4 w-4" />
          Вернуться в реестр ОПС
        </Link>
        <ErrorBanner message={error} onRetry={() => void loadData()} />
      </div>
    );
  }

  if (!office) return null;

  return (
    <div className="space-y-6">
      {/* Breadcrumb + Top Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/offices"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-pochta-blue transition hover:text-pochta-dark"
        >
          <ArrowLeft className="h-4 w-4" />
          Назад к реестру ОПС
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {capabilities.canSubmitReadings && (
            <Link
              to={`/readings?office_id=${office.id}`}
              className="btn-soft text-xs"
            >
              <Camera className="h-4 w-4" />
              Передать показания (OCR)
            </Link>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setEditingPassport((prev) => !prev)}
              className="btn-secondary text-xs"
            >
              {editingPassport ? (
                <>
                  <X className="h-4 w-4" />
                  Закрыть редактор
                </>
              ) : (
                <>
                  <Edit3 className="h-4 w-4 text-pochta-blue" />
                  Редактировать паспорт
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Hero Passport Card */}
      <section className="card overflow-hidden">
        <div className="grid lg:grid-cols-12">
          {/* Office Photo / Visual Hero */}
          <div className="relative flex min-h-[210px] flex-col justify-between overflow-hidden bg-gradient-to-br from-pochta-dark via-pochta-blue to-pochta-accent p-6 text-white lg:col-span-4">
            {office.photo_url && !photoFailed ? (
              <>
                <img
                  src={office.photo_url}
                  alt={office.name}
                  onError={() => setPhotoFailed(true)}
                  className="absolute inset-0 h-full w-full object-cover opacity-40"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-pochta-dark/90 via-pochta-dark/40 to-transparent" />
              </>
            ) : (
              <>
                <div className="pointer-events-none absolute -right-8 -top-8 h-40 w-40 rounded-full bg-white/10" />
                <div className="pointer-events-none absolute -bottom-10 right-6 opacity-10">
                  <Building2 className="h-36 w-36" />
                </div>
              </>
            )}

            <div className="relative z-10 flex items-center justify-between gap-2">
              <span className="rounded-xl bg-white/20 px-3 py-1 text-xs font-bold backdrop-blur">
                Индекс {office.postal_code}
              </span>
              <SeverityBadge severity={office.max_anomaly_severity} />
            </div>

            <div className="relative z-10 mt-6">
              <h1 className="text-xl font-extrabold leading-tight sm:text-2xl">
                {office.name}
              </h1>
              <p className="mt-1.5 flex items-start gap-1.5 text-xs text-blue-100">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {office.region}, {office.city}, {office.address}
                </span>
              </p>
            </div>
          </div>

          {/* Key Passport Attributes & Economics */}
          <div className="flex flex-col justify-between p-6 lg:col-span-8">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <PassportAttr
                icon={<Building2 className="h-4 w-4 text-pochta-blue" />}
                label="Тип здания и отопление"
                value={BUILDING_TYPE_LABELS[office.building_type]}
                sub={HEATING_TYPE_LABELS[office.heating_type]}
              />
              <PassportAttr
                icon={<Layers className="h-4 w-4 text-pochta-blue" />}
                label="Площадь, этажность, год"
                value={`${formatNumber(office.area_sqm, 1)} м² · ${office.floors} эт.`}
                sub={
                  office.year_built
                    ? `Год постройки: ${office.year_built} г.`
                    : "Год постройки не указан"
                }
              />
              <PassportAttr
                icon={<Clock className="h-4 w-4 text-pochta-blue" />}
                label="Режим работы"
                value={office.working_hours}
                sub={`Штат: ${office.staff_count} сотр.`}
              />
              <PassportAttr
                icon={<UserCheck className="h-4 w-4 text-pochta-blue" />}
                label="Ответственный"
                value={office.responsible_person}
                sub={`Счётчиков: ${office.meters.length}`}
              />
              <PassportAttr
                icon={<Users className="h-4 w-4 text-pochta-blue" />}
                label="Посещаемость"
                value={`${formatNumber(office.daily_traffic, 0)} чел/день`}
                sub={`~${formatNumber(office.daily_traffic * 30, 0)} в месяц`}
              />
              {showFinancials ? (
                <PassportAttr
                  icon={<Gauge className="h-4 w-4 text-emerald-600" />}
                  label="Затраты / Удельно"
                  value={formatRub(office.latest_month_cost_rub)}
                  sub={`${formatRub(office.cost_per_sqm_rub, true)}/м² · 12 мес: ${formatRub(office.total_12m_cost_rub)}`}
                />
              ) : (
                <PassportAttr
                  icon={<Gauge className="h-4 w-4 text-pochta-blue" />}
                  label="Приборы учёта и техника"
                  value={`${office.meters.length} счётчиков`}
                  sub={`Оборудования на балансе: ${office.equipment.length} ед.`}
                />
              )}
            </div>

            {office.has_anomaly && office.anomaly_reasons.length > 0 && (
              <div className="mt-5 rounded-xl border border-red-200 bg-red-50/80 p-3.5 text-xs text-red-900">
                <p className="flex items-center gap-1.5 font-bold text-red-800">
                  <AlertTriangle className="h-4 w-4" />
                  Выявленные аномалии ({office.anomaly_count})
                  {showFinancials
                    ? ` · Потенциал экономии: ${formatRub(
                        office.estimated_annual_savings_rub
                      )}/год`
                    : ""}
                </p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                  {office.anomaly_reasons.slice(0, 3).map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Passport Completeness Tracker */}
            {(() => {
              const pct = office.completeness_pct ?? 100;
              const missing = office.missing_criteria ?? [];
              const barColor =
                pct >= 85
                  ? "bg-emerald-500"
                  : pct >= 70
                    ? "bg-amber-500"
                    : "bg-red-500";
              return (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Трекер заполненности паспорта объекта
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                          pct >= 85
                            ? "bg-emerald-100 text-emerald-800"
                            : pct >= 70
                              ? "bg-amber-100 text-amber-800"
                              : "bg-red-100 text-red-800"
                        }`}
                      >
                        {pct}%
                      </span>
                    </div>
                    {office.hdd_index !== null && office.hdd_index !== undefined && (
                      <span className="rounded-md bg-pochta-light px-2 py-0.5 text-[11px] font-semibold text-pochta-blue">
                        ГСОП-индекс тепла: {formatNumber(office.hdd_index, 2)} мГкал/(м²·ГСОП)
                      </span>
                    )}
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {missing.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {missing.map((item) => (
                        <span
                          key={item}
                          className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 ring-1 ring-inset ring-amber-200"
                        >
                          <AlertTriangle className="h-3 w-3 text-amber-600" />
                          {item}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[11px] font-medium text-emerald-700">
                      Все 7 критериев энергопаспорта (реквизиты, материал стен, камеры, энергоаудит, поверки, оборудование, история 12 мес.) заполнены.
                    </p>
                  )}
                </div>
              );
            })()}
          </div>
        </div>

        {/* Inline Passport Editor */}
        {editingPassport && passportForm && (
          <form
            onSubmit={(e) => void handleSavePassport(e)}
            className="border-t border-slate-200 bg-slate-50/80 p-6"
          >
            <h2 className="text-sm font-bold text-slate-900">
              Редактирование основных реквизитов паспорта ОПС
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="label-base">Наименование ОПС</label>
                <input
                  type="text"
                  required
                  value={passportForm.name}
                  onChange={(e) =>
                    setPassportForm({ ...passportForm, name: e.target.value })
                  }
                  className="input-base"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label-base">Адрес</label>
                <input
                  type="text"
                  required
                  value={passportForm.address}
                  onChange={(e) =>
                    setPassportForm({ ...passportForm, address: e.target.value })
                  }
                  className="input-base"
                />
              </div>
              <div>
                <label className="label-base">Площадь (м²)</label>
                <input
                  type="number"
                  step="0.1"
                  min="1"
                  required
                  value={passportForm.area_sqm}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      area_sqm: e.target.value,
                    })
                  }
                  className="input-base"
                />
              </div>
              <div>
                <label className="label-base">Этажность</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={passportForm.floors}
                  onChange={(e) =>
                    setPassportForm({ ...passportForm, floors: e.target.value })
                  }
                  className="input-base"
                />
              </div>
              <div>
                <label className="label-base">Штат (чел.)</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={passportForm.staff_count}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      staff_count: e.target.value,
                    })
                  }
                  className="input-base"
                />
              </div>
              <div>
                <label className="label-base">Посещаемость (чел/день)</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={passportForm.daily_traffic}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      daily_traffic: e.target.value,
                    })
                  }
                  className="input-base"
                />
              </div>
              <div>
                <label className="label-base">Тип здания</label>
                <select
                  value={passportForm.building_type}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      building_type: e.target.value as BuildingType,
                    })
                  }
                  className="input-base"
                >
                  <option value="detached">Отдельно стоящее здание</option>
                  <option value="residential_ground">1-й этаж жилого дома</option>
                </select>
              </div>
              <div>
                <label className="label-base">Тип отопления</label>
                <select
                  value={passportForm.heating_type}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      heating_type: e.target.value as HeatingType,
                    })
                  }
                  className="input-base"
                >
                  <option value="central">Центральное</option>
                  <option value="electric">Электрическое</option>
                  <option value="gas">Газовое</option>
                </select>
              </div>
              <div>
                <label className="label-base">Режим работы</label>
                <input
                  type="text"
                  value={passportForm.working_hours}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      working_hours: e.target.value,
                    })
                  }
                  className="input-base"
                />
              </div>
              <div>
                <label className="label-base">Ответственный</label>
                <input
                  type="text"
                  value={passportForm.responsible_person}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      responsible_person: e.target.value,
                    })
                  }
                  className="input-base"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label-base">URL фотографии фасада (опционально)</label>
                <input
                  type="url"
                  placeholder="https://..."
                  value={passportForm.photo_url}
                  onChange={(e) =>
                    setPassportForm({
                      ...passportForm,
                      photo_url: e.target.value,
                    })
                  }
                  className="input-base"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPassport(false)}
                className="btn-secondary"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={savingPassport}
                className="btn-primary"
              >
                <Save className="h-4 w-4" />
                {savingPassport ? "Сохранение..." : "Сохранить паспорт"}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Two-column middle section: Custom Fields + Meters */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Dynamic Custom Fields Block */}
        <section className="card p-5 xl:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <SlidersHorizontal className="h-4 w-4 text-pochta-blue" />
                Пользовательские параметры ОПС
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Поля формируются динамически из конструктора справочников
              </p>
            </div>
            {capabilities.canManageReferences && (
              <Link
                to="/references"
                className="text-xs font-semibold text-pochta-blue hover:text-pochta-dark"
              >
                + Настроить поля
              </Link>
            )}
          </div>

          {!canEdit && (
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              Режим просмотра. Редактирование доступно начальнику ОПС,
              руководителю УФПС и администратору.
            </div>
          )}

          {customFieldDefs.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={<Settings2 className="h-5 w-5" />}
                title="Пользовательские поля ещё не добавлены"
                description="Создайте дополнительные поля в разделе «Справочники», и они сразу появятся здесь."
              />
            </div>
          ) : (
            <form
              onSubmit={(e) => void handleSaveCustomFields(e)}
              className="mt-4 space-y-3.5"
            >
              {customFieldDefs.map((def) => {
                const rawValue = customValues[def.field_key];
                const inputId = `cf-${def.field_key}`;

                if (def.field_type === "boolean") {
                  return (
                    <label
                      key={def.id}
                      htmlFor={inputId}
                      className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5"
                    >
                      <div>
                        <span className="text-sm font-semibold text-slate-800">
                          {def.label}
                          {def.is_required && (
                            <span className="ml-1 text-red-500">*</span>
                          )}
                        </span>
                        <p className="text-[11px] text-slate-400">
                          Ключ: <code>{def.field_key}</code>
                        </p>
                      </div>
                      <input
                        id={inputId}
                        type="checkbox"
                        disabled={!canEdit}
                        checked={Boolean(rawValue)}
                        onChange={(e) =>
                          handleCustomFieldChange(
                            def.field_key,
                            e.target.checked
                          )
                        }
                        className="h-5 w-5 rounded border-slate-300 text-pochta-blue focus:ring-pochta-blue"
                      />
                    </label>
                  );
                }

                return (
                  <div key={def.id}>
                    <label htmlFor={inputId} className="label-base">
                      {def.label}
                      {def.is_required && (
                        <span className="ml-1 text-red-500">*</span>
                      )}
                      <span className="ml-1.5 font-normal normal-case text-slate-400">
                        ({def.field_key})
                      </span>
                    </label>
                    <input
                      id={inputId}
                      type={
                        def.field_type === "number"
                          ? "number"
                          : def.field_type === "date"
                            ? "date"
                            : "text"
                      }
                      step={def.field_type === "number" ? "any" : undefined}
                      required={def.is_required}
                      disabled={!canEdit}
                      value={
                        rawValue === null || rawValue === undefined
                          ? ""
                          : String(rawValue)
                      }
                      onChange={(e) =>
                        handleCustomFieldChange(def.field_key, e.target.value)
                      }
                      placeholder={`Введите значение (${def.label.toLowerCase()})`}
                      className="input-base"
                    />
                  </div>
                );
              })}

              {canEdit && (
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingCustom}
                    className="btn-primary w-full"
                  >
                    <Save className="h-4 w-4" />
                    {savingCustom
                      ? "Сохранение..."
                      : "Сохранить пользовательские параметры"}
                  </button>
                </div>
              )}
            </form>
          )}
        </section>

        {/* Meters & Verification Dates */}
        <section className="card p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Gauge className="h-4 w-4 text-pochta-blue" />
                Приборы учёта и график поверки ({office.meters.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Действующие тарифы, серийные номера и контроль сроков поверки
              </p>
            </div>
          </div>

          {office.meters.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={<Gauge className="h-5 w-5" />}
                title="Приборы учёта не зарегистрированы"
              />
            </div>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {office.meters.map((meter) => {
                const daysLeft = daysUntilDate(meter.next_verification_date);
                const isOverdue = daysLeft !== null && daysLeft < 0;
                const isSoon =
                  daysLeft !== null && daysLeft >= 0 && daysLeft <= 60;
                const latestVal =
                  office.latest_consumption_by_resource[meter.resource_type];

                return (
                  <div
                    key={meter.id}
                    className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                      isOverdue
                        ? "border-red-200 bg-red-50/40"
                        : isSoon
                          ? "border-amber-200 bg-amber-50/40"
                          : "border-slate-200 bg-slate-50/50"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <ResourceBadge resource={meter.resource_type} />
                        <span className="font-mono text-xs font-semibold text-slate-600">
                          № {meter.serial_number}
                        </span>
                      </div>

                      <div
                        className={`mt-3 grid gap-2 text-xs ${
                          showFinancials ? "grid-cols-2" : "grid-cols-1"
                        }`}
                      >
                        {showFinancials && (
                          <div>
                            <p className="text-slate-500">Тариф</p>
                            <p className="font-bold text-slate-900">
                              {formatNumber(meter.tariff_rub, 2)} ₽/{meter.unit}
                            </p>
                          </div>
                        )}
                        <div>
                          <p className="text-slate-500">Посл. расход</p>
                          <p className="font-bold text-slate-900">
                            {latestVal !== undefined
                              ? `${formatNumber(latestVal, 1)} ${meter.unit}`
                              : "—"}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-3">
                      <div className="flex items-center gap-1.5 text-xs">
                        <Calendar
                          className={`h-3.5 w-3.5 ${
                            isOverdue
                              ? "text-red-600"
                              : isSoon
                                ? "text-amber-600"
                                : "text-slate-400"
                          }`}
                        />
                        <span className="text-slate-600">Поверка:</span>
                        <span
                          className={`font-bold ${
                            isOverdue
                              ? "text-red-700"
                              : isSoon
                                ? "text-amber-700"
                                : "text-slate-800"
                          }`}
                        >
                          {formatDateRu(meter.next_verification_date)}
                        </span>
                      </div>

                      {capabilities.canSubmitReadings && (
                        <Link
                          to={`/readings?office_id=${office.id}&meter_id=${meter.id}`}
                          className="text-xs font-bold text-pochta-blue hover:text-pochta-dark"
                        >
                          Внести →
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Tabbed Panel: Reading History / Equipment / Work Log */}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setActiveBottomTab("readings")}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                activeBottomTab === "readings"
                  ? "bg-pochta-blue text-white shadow-sm"
                  : "text-slate-600 hover:bg-white hover:text-pochta-blue"
              }`}
            >
              История показаний ({office.readings?.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveBottomTab("equipment")}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                activeBottomTab === "equipment"
                  ? "bg-pochta-blue text-white shadow-sm"
                  : "text-slate-600 hover:bg-white hover:text-pochta-blue"
              }`}
            >
              Оборудование ({office.equipment.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveBottomTab("tickets")}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                activeBottomTab === "tickets"
                  ? "bg-pochta-blue text-white shadow-sm"
                  : "text-slate-600 hover:bg-white hover:text-pochta-blue"
              }`}
            >
              Журнал работ и ТО ({office.maintenance_tickets.length})
            </button>
          </div>

          {activeBottomTab === "readings" && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={readingsResourceFilter}
                onChange={(e) =>
                  setReadingsResourceFilter(e.target.value as ResourceType | "")
                }
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-pochta-blue focus:outline-none"
                aria-label="Фильтр показаний по ресурсу"
              >
                <option value="">Все ресурсы</option>
                {Array.from(
                  new Set(office.meters.map((m) => m.resource_type))
                ).map((res) => (
                  <option key={res} value={res}>
                    {RESOURCE_LABELS[res]}
                  </option>
                ))}
              </select>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={readingsOnlyAnomalies}
                  onChange={(e) => setReadingsOnlyAnomalies(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-red-600"
                />
                Только аномалии
              </label>
            </div>
          )}
        </div>

        {/* Tab 1: Reading History */}
        {activeBottomTab === "readings" && (
          <div className="overflow-x-auto">
            {filteredReadings.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Gauge className="h-5 w-5" />}
                  title="Нет показаний по выбранному фильтру"
                />
              </div>
            ) : (
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50/70 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Дата</th>
                    <th className="px-4 py-3">Ресурс / Счётчик</th>
                    <th className="px-4 py-3 text-right">Показание</th>
                    <th className="px-4 py-3 text-right">Расход</th>
                    {showFinancials && (
                      <th className="px-4 py-3 text-right">Стоимость</th>
                    )}
                    <th className="px-4 py-3 text-right">t° улицы</th>
                    <th className="px-4 py-3">Источник</th>
                    <th className="px-5 py-3">Статус</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredReadings.slice(0, 60).map((reading) => {
                    const meter = meterById.get(reading.meter_id);
                    return (
                      <tr
                        key={reading.id}
                        className={
                          reading.is_anomaly ? "bg-red-50/30" : "hover:bg-slate-50"
                        }
                      >
                        <td className="whitespace-nowrap px-5 py-3 font-semibold text-slate-900">
                          {formatDateRu(reading.reading_date)}
                        </td>
                        <td className="px-4 py-3">
                          {meter ? (
                            <div className="flex items-center gap-2">
                              <ResourceBadge resource={meter.resource_type} />
                              <span className="font-mono text-xs text-slate-500">
                                {meter.serial_number}
                              </span>
                            </div>
                          ) : (
                            `Счётчик #${reading.meter_id}`
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-700">
                          {formatNumber(reading.value, 2)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-900">
                          {formatNumber(reading.consumption, 2)}{" "}
                          <span className="text-xs font-normal text-slate-500">
                            {meter?.unit ?? ""}
                          </span>
                        </td>
                        {showFinancials && (
                          <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-900">
                            {formatRub(reading.cost_rub)}
                          </td>
                        )}
                        <td className="whitespace-nowrap px-4 py-3 text-right text-xs text-slate-600">
                          {reading.outside_temp_c > 0 ? "+" : ""}
                          {formatNumber(reading.outside_temp_c, 1)} °C
                        </td>
                        <td className="px-4 py-3">
                          <ReadingSourceBadge source={reading.source} />
                        </td>
                        <td className="px-5 py-3">
                          {reading.is_anomaly ? (
                            <div
                              tabIndex={0}
                              onMouseEnter={(e) => {
                                const rect =
                                  e.currentTarget.getBoundingClientRect();
                                const fallbackReason =
                                  office.anomaly_reasons[0] ??
                                  "Зафиксировано превышение удельного расхода относительно сезонной и кластерной нормы.";
                                setHoveredAnomaly({
                                  x: rect.left,
                                  y: rect.top,
                                  reason:
                                    reading.anomaly_reason || fallbackReason,
                                  deviation: reading.deviation_pct,
                                  isCritical:
                                    reading.anomaly_severity === "critical",
                                });
                              }}
                              onMouseLeave={() => setHoveredAnomaly(null)}
                              onFocus={(e) => {
                                const rect =
                                  e.currentTarget.getBoundingClientRect();
                                const fallbackReason =
                                  office.anomaly_reasons[0] ??
                                  "Зафиксировано превышение удельного расхода относительно сезонной и кластерной нормы.";
                                setHoveredAnomaly({
                                  x: rect.left,
                                  y: rect.top,
                                  reason:
                                    reading.anomaly_reason || fallbackReason,
                                  deviation: reading.deviation_pct,
                                  isCritical:
                                    reading.anomaly_severity === "critical",
                                });
                              }}
                              onBlur={() => setHoveredAnomaly(null)}
                              className="inline-block cursor-help space-y-0.5 rounded-lg p-1 -m-1 transition hover:bg-amber-50/80 focus:outline-none focus:ring-2 focus:ring-pochta-blue/30"
                            >
                              <SeverityBadge severity={reading.anomaly_severity} />
                              {reading.deviation_pct !== null && (
                                <p className="text-[11px] font-semibold text-red-700 underline decoration-red-300 decoration-dashed underline-offset-2">
                                  Отклонение:{" "}
                                  {reading.deviation_pct > 0 ? "+" : ""}
                                  {reading.deviation_pct}%
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Норма
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Tab 2: Equipment */}
        {activeBottomTab === "equipment" && (
          <div className="p-5">
            {office.equipment.length === 0 ? (
              <EmptyState
                icon={<Cpu className="h-5 w-5" />}
                title="Оборудование на балансе не указано"
              />
            ) : (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {office.equipment.map((eq) => (
                  <div
                    key={eq.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        {eq.name}
                      </h3>
                      <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                        {EQUIPMENT_CATEGORY_LABELS[eq.category]}
                      </span>
                    </div>
                    <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                      <p>Ввод в эксплуатацию: {formatDateRu(eq.install_date)}</p>
                      <p>
                        Следующее ТО:{" "}
                        <strong className="text-slate-900">
                          {formatDateRu(eq.next_maintenance_date)}
                        </strong>
                      </p>
                      <div>
                        <div className="flex justify-between text-[11px]">
                          <span>Износ оборудования</span>
                          <span className="font-bold">{eq.wear_percent}%</span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full ${
                              eq.wear_percent >= 75
                                ? "bg-red-500"
                                : eq.wear_percent >= 50
                                  ? "bg-amber-500"
                                  : "bg-emerald-500"
                            }`}
                            style={{ width: `${Math.min(100, eq.wear_percent)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Office Tickets */}
        {activeBottomTab === "tickets" && (
          <div className="p-5">
            {office.maintenance_tickets.length === 0 ? (
              <EmptyState
                icon={<Wrench className="h-5 w-5" />}
                title="Записей в журнале работ пока нет"
              />
            ) : (
              <div className="space-y-3">
                {office.maintenance_tickets.map((ticket) => (
                  <div
                    key={ticket.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <WorkTypeBadge workType={ticket.work_type} />
                        <TicketStatusBadge status={ticket.status} />
                        {ticket.due_date && (
                          <span className="text-xs text-slate-500">
                            Срок: {formatDateRu(ticket.due_date)}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-bold text-slate-900">
                        {ticket.title}
                      </p>
                      <p className="text-xs text-slate-600">
                        {ticket.description}
                      </p>
                      {ticket.contractor_name && (
                        <p className="text-xs text-slate-500">
                          Подрядчик: <strong>{ticket.contractor_name}</strong>
                        </p>
                      )}
                    </div>
                    <Link
                      to={`/tickets?office_id=${office.id}`}
                      className="btn-soft text-xs"
                    >
                      В журнал работ →
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Hover Tooltip with Probable Anomaly Cause */}
      {hoveredAnomaly && (
        <div
          role="tooltip"
          style={{
            left: Math.max(16, Math.min(hoveredAnomaly.x - 180, window.innerWidth - 336)),
            top: Math.max(16, hoveredAnomaly.y - 12),
            transform: "translateY(-100%)",
          }}
          className={`pointer-events-none fixed z-50 w-80 rounded-xl border p-3.5 shadow-xl ${
            hoveredAnomaly.isCritical
              ? "border-red-200 bg-white text-slate-800"
              : "border-amber-200 bg-white text-slate-800"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide ${
                hoveredAnomaly.isCritical ? "text-red-700" : "text-amber-700"
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Предполагаемая причина аномалии
            </span>
            {hoveredAnomaly.deviation !== null && (
              <span className="rounded-md bg-red-50 px-1.5 py-0.5 text-[11px] font-extrabold text-red-700">
                {hoveredAnomaly.deviation > 0 ? "+" : ""}
                {hoveredAnomaly.deviation}%
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
            {hoveredAnomaly.reason}
          </p>
        </div>
      )}
    </div>
  );
}

function PassportAttr({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {icon}
        <span>{label}</span>
      </div>
      <p className="mt-1.5 text-sm font-bold text-slate-900">{value}</p>
      <p className="mt-0.5 text-xs text-slate-500">{sub}</p>
    </div>
  );
}
