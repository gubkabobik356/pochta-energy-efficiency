import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Lock,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";

import {
  createCustomField,
  createReference,
  deleteCustomField,
  deleteReference,
  getCustomFields,
  getReferences,
  updateCustomField,
  updateReference,
} from "../api/references";
import { EmptyState, ErrorBanner, LoadingSpinner } from "../components/StateBlocks";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Link } from "../router";
import type {
  CustomFieldEntityType,
  CustomFieldType,
  ReferenceCategory,
} from "../types/common";
import type {
  CustomFieldDefinitionRead,
  ReferenceItemRead,
} from "../types/reference";
import {
  CUSTOM_FIELD_ENTITY_LABELS,
  CUSTOM_FIELD_TYPE_LABELS,
  REFERENCE_CATEGORY_LABELS,
  transliterateToKey,
} from "../utils/format";

type ConstructorTab = "references" | "custom_fields";

const REF_CATEGORIES: ReferenceCategory[] = [
  "office_type",
  "equipment_type",
  "resource_type",
  "work_type",
];

export function ReferencesPage() {
  const { currentUser, capabilities } = useAuth();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<ConstructorTab>("references");

  // References state
  const [refCategoryFilter, setRefCategoryFilter] = useState<
    ReferenceCategory | ""
  >("");
  const [references, setReferences] = useState<ReferenceItemRead[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [refError, setRefError] = useState<string | null>(null);

  const [newRefCategory, setNewRefCategory] =
    useState<ReferenceCategory>("office_type");
  const [newRefName, setNewRefName] = useState("");
  const [newRefCode, setNewRefCode] = useState("");
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [newRefDescription, setNewRefDescription] = useState("");
  const [creatingRef, setCreatingRef] = useState(false);

  // Custom fields state
  const [entityFilter, setEntityFilter] = useState<CustomFieldEntityType | "">(
    ""
  );
  const [customFields, setCustomFields] = useState<CustomFieldDefinitionRead[]>(
    []
  );
  const [loadingFields, setLoadingFields] = useState(true);
  const [fieldsError, setFieldsError] = useState<string | null>(null);

  const [newFieldEntity, setNewFieldEntity] =
    useState<CustomFieldEntityType>("office");
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldKey, setNewFieldKey] = useState("");
  const [fieldKeyManual, setFieldKeyManual] = useState(false);
  const [newFieldType, setNewFieldType] = useState<CustomFieldType>("text");
  const [newFieldRequired, setNewFieldRequired] = useState(false);
  const [creatingField, setCreatingField] = useState(false);

  const canManage = capabilities.canManageReferences;

  const loadReferences = useCallback(async () => {
    setLoadingRefs(true);
    setRefError(null);
    try {
      const res = await getReferences(refCategoryFilter || null, false);
      setReferences(res.items);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Не удалось загрузить справочники";
      setRefError(msg);
      toast.error("Ошибка загрузки справочников", msg);
    } finally {
      setLoadingRefs(false);
    }
  }, [refCategoryFilter, toast]);

  const loadCustomFields = useCallback(async () => {
    setLoadingFields(true);
    setFieldsError(null);
    try {
      const res = await getCustomFields(entityFilter || null);
      setCustomFields(res.items);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Не удалось загрузить пользовательские поля";
      setFieldsError(msg);
      toast.error("Ошибка загрузки полей", msg);
    } finally {
      setLoadingFields(false);
    }
  }, [entityFilter, toast]);

  useEffect(() => {
    void loadReferences();
  }, [loadReferences]);

  useEffect(() => {
    void loadCustomFields();
  }, [loadCustomFields]);

  const handleCreateReference = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage) return;

    const code = newRefCode.trim();
    const name = newRefName.trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(code)) {
      toast.warning(
        "Некорректный системный код",
        "Код должен содержать только латинские буквы, цифры, «_» или «-»."
      );
      return;
    }

    setCreatingRef(true);
    try {
      await createReference({
        category: newRefCategory,
        code,
        name,
        meta_json: newRefDescription.trim()
          ? { description: newRefDescription.trim() }
          : {},
        is_active: true,
      });
      toast.success("Элемент справочника добавлен", `${name} (${code})`);
      setNewRefName("");
      setNewRefCode("");
      setCodeManuallyEdited(false);
      setNewRefDescription("");
      await loadReferences();
    } catch (err) {
      toast.error(
        "Ошибка добавления элемента",
        err instanceof Error ? err.message : "Не удалось создать элемент"
      );
    } finally {
      setCreatingRef(false);
    }
  };

  const handleToggleReferenceActive = async (item: ReferenceItemRead) => {
    if (!canManage) return;
    try {
      const updated = await updateReference(item.id, {
        is_active: !item.is_active,
      });
      setReferences((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row))
      );
      toast.info(
        updated.is_active ? "Элемент активирован" : "Элемент отключён",
        updated.name
      );
    } catch (err) {
      toast.error(
        "Ошибка обновления",
        err instanceof Error ? err.message : "Не удалось изменить статус"
      );
    }
  };

  const handleDeleteReference = async (item: ReferenceItemRead) => {
    if (!canManage) return;
    if (!window.confirm(`Удалить элемент справочника «${item.name}»?`)) return;
    try {
      await deleteReference(item.id);
      setReferences((prev) => prev.filter((row) => row.id !== item.id));
      toast.success("Элемент удалён", item.name);
    } catch (err) {
      toast.error(
        "Ошибка удаления",
        err instanceof Error ? err.message : "Не удалось удалить элемент"
      );
    }
  };

  const handleCreateCustomField = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage) return;

    const fieldKey = newFieldKey.trim();
    const label = newFieldLabel.trim();
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(fieldKey)) {
      toast.warning(
        "Некорректный ключ поля",
        "Ключ должен начинаться с латинской буквы и содержать только буквы, цифры и «_»."
      );
      return;
    }

    setCreatingField(true);
    try {
      await createCustomField({
        entity_type: newFieldEntity,
        field_key: fieldKey,
        label,
        field_type: newFieldType,
        is_required: newFieldRequired,
      });
      toast.success(
        "Пользовательское поле создано!",
        newFieldEntity === "office"
          ? `Поле «${label}» сразу появилось в карточке каждого ОПС.`
          : `Поле «${label}» добавлено для оборудования.`
      );
      setNewFieldLabel("");
      setNewFieldKey("");
      setFieldKeyManual(false);
      setNewFieldRequired(false);
      await loadCustomFields();
    } catch (err) {
      toast.error(
        "Ошибка создания поля",
        err instanceof Error ? err.message : "Не удалось создать поле"
      );
    } finally {
      setCreatingField(false);
    }
  };

  const handleToggleFieldRequired = async (field: CustomFieldDefinitionRead) => {
    if (!canManage) return;
    try {
      const updated = await updateCustomField(field.id, {
        is_required: !field.is_required,
      });
      setCustomFields((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row))
      );
      toast.info("Обязательность поля обновлена", updated.label);
    } catch (err) {
      toast.error(
        "Ошибка обновления поля",
        err instanceof Error ? err.message : "Не удалось обновить поле"
      );
    }
  };

  const handleDeleteCustomField = async (field: CustomFieldDefinitionRead) => {
    if (!canManage) return;
    if (!window.confirm(`Удалить пользовательское поле «${field.label}»?`)) {
      return;
    }
    try {
      await deleteCustomField(field.id);
      setCustomFields((prev) => prev.filter((row) => row.id !== field.id));
      toast.success("Поле удалено", field.label);
    } catch (err) {
      toast.error(
        "Ошибка удаления поля",
        err instanceof Error ? err.message : "Не удалось удалить поле"
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-pochta-light px-3 py-1 text-xs font-semibold text-pochta-blue">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            No-Code администрирование системы
          </div>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Конструктор справочников и параметров
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Настройка справочников и добавление новых пользовательских полей
            карточек ОПС без привлечения программиста
          </p>
        </div>

        <Link to="/offices" className="btn-soft text-xs">
          Проверить в карточке ОПС
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* RBAC Guard Notice */}
      {!canManage && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">
                Режим только чтения для роли «{currentUser?.role_label}»
              </p>
              <p className="mt-0.5 text-xs text-amber-800">
                Управление справочниками и конструктором полей доступно роли{" "}
                <strong>«Администратор системы»</strong>.
                Переключите роль в правом верхнем углу шапки.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900">
            <Lock className="h-3.5 w-3.5" />
            RBAC защита активна
          </span>
        </div>
      )}

      {/* Main Two Tabs */}
      <div className="inline-flex rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
        <button
          type="button"
          onClick={() => setActiveTab("references")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
            activeTab === "references"
              ? "bg-pochta-blue text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-50 hover:text-pochta-blue"
          }`}
        >
          <BookOpen className="h-4 w-4" />
          Справочники ({references.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("custom_fields")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
            activeTab === "custom_fields"
              ? "bg-pochta-blue text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-50 hover:text-pochta-blue"
          }`}
        >
          <Sparkles className="h-4 w-4" />
          Пользовательские поля карточек ({customFields.length})
        </button>
      </div>

      {/* TAB 1: REFERENCES */}
      {activeTab === "references" && (
        <div className="grid gap-6 xl:grid-cols-12">
          {/* Creation Form */}
          <section className="card p-5 xl:col-span-4">
            <h2 className="text-base font-bold text-slate-900">
              Добавить элемент справочника
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Новые значения мгновенно сохраняются в БД и доступны во всех
              модулях
            </p>

            <form
              onSubmit={(e) => void handleCreateReference(e)}
              className="mt-4 space-y-3.5"
            >
              <div>
                <label className="label-base">Категория справочника *</label>
                <select
                  disabled={!canManage}
                  value={newRefCategory}
                  onChange={(e) =>
                    setNewRefCategory(e.target.value as ReferenceCategory)
                  }
                  className="input-base"
                >
                  {REF_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {REFERENCE_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label-base">Отображаемое название *</label>
                <input
                  type="text"
                  required
                  disabled={!canManage}
                  placeholder="Например, Солнечная панель / Тепловой насос"
                  value={newRefName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewRefName(val);
                    if (!codeManuallyEdited) {
                      setNewRefCode(transliterateToKey(val));
                    }
                  }}
                  className="input-base"
                />
              </div>

              <div>
                <label className="label-base">Системный код (латиница) *</label>
                <input
                  type="text"
                  required
                  disabled={!canManage}
                  placeholder="solar_panel"
                  value={newRefCode}
                  onChange={(e) => {
                    setCodeManuallyEdited(true);
                    setNewRefCode(e.target.value);
                  }}
                  className="input-base font-mono text-xs"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Только a-z, 0-9, «_» и «-»
                </p>
              </div>

              <div>
                <label className="label-base">Примечание (опционально)</label>
                <input
                  type="text"
                  disabled={!canManage}
                  placeholder="Единица измерения или пояснение..."
                  value={newRefDescription}
                  onChange={(e) => setNewRefDescription(e.target.value)}
                  className="input-base"
                />
              </div>

              <button
                type="submit"
                disabled={!canManage || creatingRef}
                className="btn-primary w-full"
              >
                <Plus className="h-4 w-4" />
                {creatingRef ? "Добавление..." : "Добавить в справочник"}
              </button>
            </form>
          </section>

          {/* References Table */}
          <section className="card overflow-hidden xl:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3.5">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setRefCategoryFilter("")}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    refCategoryFilter === ""
                      ? "bg-pochta-blue text-white"
                      : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-pochta-blue"
                  }`}
                >
                  Все категории
                </button>
                {REF_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setRefCategoryFilter(cat)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                      refCategoryFilter === cat
                        ? "bg-pochta-blue text-white"
                        : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-pochta-blue"
                    }`}
                  >
                    {REFERENCE_CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
            </div>

            {loadingRefs ? (
              <LoadingSpinner label="Загрузка справочников..." />
            ) : refError ? (
              <div className="p-5">
                <ErrorBanner
                  message={refError}
                  onRetry={() => void loadReferences()}
                />
              </div>
            ) : references.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<BookOpen className="h-5 w-5" />}
                  title="Элементов в этой категории нет"
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Категория</th>
                      <th className="px-4 py-3">Название</th>
                      <th className="px-4 py-3">Код</th>
                      <th className="px-4 py-3 text-center">Статус</th>
                      <th className="px-5 py-3 text-right">Действия</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {references.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-5 py-3 text-xs font-semibold text-pochta-blue">
                          {REFERENCE_CATEGORY_LABELS[item.category]}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">
                            {item.name}
                          </p>
                          {typeof item.meta_json?.description === "string" && (
                            <p className="text-xs text-slate-500">
                              {item.meta_json.description}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">
                          {item.code}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-center">
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() => void handleToggleReferenceActive(item)}
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold transition ${
                              item.is_active
                                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                                : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                            }`}
                          >
                            {item.is_active ? "Активен" : "Отключён"}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-right">
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() => void handleDeleteReference(item)}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-40"
                            title="Удалить элемент"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Удалить
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: CUSTOM FIELDS CONSTRUCTOR */}
      {activeTab === "custom_fields" && (
        <div className="grid gap-6 xl:grid-cols-12">
          {/* Create Field Form */}
          <section className="card p-5 xl:col-span-4">
            <h2 className="text-base font-bold text-slate-900">
              Новое пользовательское поле
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Созданное поле для «Карточки ОПС» автоматически появляется в
              каждом отделении с валидацией типа на бэкенде
            </p>

            <form
              onSubmit={(e) => void handleCreateCustomField(e)}
              className="mt-4 space-y-3.5"
            >
              <div>
                <label className="label-base">Сущность *</label>
                <select
                  disabled={!canManage}
                  value={newFieldEntity}
                  onChange={(e) =>
                    setNewFieldEntity(e.target.value as CustomFieldEntityType)
                  }
                  className="input-base"
                >
                  <option value="office">Карточка ОПС (office)</option>
                  <option value="equipment">Оборудование (equipment)</option>
                </select>
              </div>

              <div>
                <label className="label-base">Название поля (Label) *</label>
                <input
                  type="text"
                  required
                  disabled={!canManage}
                  placeholder="Например, Наличие солнечных панелей"
                  value={newFieldLabel}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewFieldLabel(val);
                    if (!fieldKeyManual) {
                      setNewFieldKey(transliterateToKey(val));
                    }
                  }}
                  className="input-base"
                />
              </div>

              <div>
                <label className="label-base">Ключ поля (field_key) *</label>
                <input
                  type="text"
                  required
                  disabled={!canManage}
                  placeholder="has_solar_panels"
                  value={newFieldKey}
                  onChange={(e) => {
                    setFieldKeyManual(true);
                    setNewFieldKey(e.target.value);
                  }}
                  className="input-base font-mono text-xs"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Латиница, начинается с буквы (a-z, 0-9, _)
                </p>
              </div>

              <div>
                <label className="label-base">Тип данных *</label>
                <select
                  disabled={!canManage}
                  value={newFieldType}
                  onChange={(e) =>
                    setNewFieldType(e.target.value as CustomFieldType)
                  }
                  className="input-base"
                >
                  <option value="text">Текст (text)</option>
                  <option value="number">Число (number)</option>
                  <option value="date">Дата (date)</option>
                  <option value="boolean">Флаг Да/Нет (boolean)</option>
                </select>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700">
                <span>Обязательное поле для заполнения</span>
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={newFieldRequired}
                  onChange={(e) => setNewFieldRequired(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-pochta-blue focus:ring-pochta-blue"
                />
              </label>

              <button
                type="submit"
                disabled={!canManage || creatingField}
                className="btn-primary w-full"
              >
                <Plus className="h-4 w-4" />
                {creatingField ? "Создание поля..." : "Добавить поле"}
              </button>
            </form>
          </section>

          {/* Existing Custom Fields */}
          <section className="card overflow-hidden xl:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3.5">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setEntityFilter("")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    entityFilter === ""
                      ? "bg-pochta-blue text-white"
                      : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-pochta-blue"
                  }`}
                >
                  Все сущности
                </button>
                <button
                  type="button"
                  onClick={() => setEntityFilter("office")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    entityFilter === "office"
                      ? "bg-pochta-blue text-white"
                      : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-pochta-blue"
                  }`}
                >
                  Карточка ОПС
                </button>
                <button
                  type="button"
                  onClick={() => setEntityFilter("equipment")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    entityFilter === "equipment"
                      ? "bg-pochta-blue text-white"
                      : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-pochta-blue"
                  }`}
                >
                  Оборудование
                </button>
              </div>

              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                Мгновенная синхронизация с карточками ОПС
              </span>
            </div>

            {loadingFields ? (
              <LoadingSpinner label="Загрузка пользовательских полей..." />
            ) : fieldsError ? (
              <div className="p-5">
                <ErrorBanner
                  message={fieldsError}
                  onRetry={() => void loadCustomFields()}
                />
              </div>
            ) : customFields.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<SlidersHorizontal className="h-5 w-5" />}
                  title="Пользовательские поля не настроены"
                  description="Добавьте первое поле в форме слева."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Сущность</th>
                      <th className="px-4 py-3">Название (Label)</th>
                      <th className="px-4 py-3">Ключ</th>
                      <th className="px-4 py-3">Тип</th>
                      <th className="px-4 py-3 text-center">Обязательно</th>
                      <th className="px-5 py-3 text-right">Действия</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {customFields.map((field) => (
                      <tr key={field.id} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-5 py-3 text-xs font-semibold text-pochta-blue">
                          {CUSTOM_FIELD_ENTITY_LABELS[field.entity_type]}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {field.label}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">
                          {field.field_key}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                            {CUSTOM_FIELD_TYPE_LABELS[field.field_type]}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-center">
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() => void handleToggleFieldRequired(field)}
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition ${
                              field.is_required
                                ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                                : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {field.is_required ? "Да" : "Нет"}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-right">
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() => void handleDeleteCustomField(field)}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Удалить
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
