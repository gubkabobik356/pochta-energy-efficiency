import type {
  AnomalySeverity,
  BuildingType,
  CustomFieldEntityType,
  CustomFieldType,
  EquipmentCategory,
  HeatingType,
  ReadingSource,
  ReferenceCategory,
  ResourceType,
  TicketPriority,
  TicketStatus,
  TicketType,
  WorkType,
} from "../types/common";

const rubFormatter = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  maximumFractionDigits: 0,
});

const rubPreciseFormatter = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const numberFormatter = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 1,
});

const numberPreciseFormatter = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 2,
});

const intFormatter = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 0,
});

const RU_MONTHS_SHORT = [
  "Янв",
  "Фев",
  "Мар",
  "Апр",
  "Май",
  "Июн",
  "Июл",
  "Авг",
  "Сен",
  "Окт",
  "Ноя",
  "Дек",
];

export function formatRub(value: number, precise = false): string {
  return precise
    ? rubPreciseFormatter.format(value)
    : rubFormatter.format(value);
}

export function formatNumber(value: number, decimals: 0 | 1 | 2 = 1): string {
  if (decimals === 0) return intFormatter.format(value);
  if (decimals === 2) return numberPreciseFormatter.format(value);
  return numberFormatter.format(value);
}

export function formatDateRu(iso: string | null | undefined): string {
  if (!iso) return "—";
  const datePart = iso.slice(0, 10);
  const parts = datePart.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function formatMonthShort(iso: string): string {
  const parts = iso.slice(0, 10).split("-");
  if (parts.length < 2) return iso;
  const year = parts[0].slice(-2);
  const monthIdx = Number(parts[1]) - 1;
  const monthLabel = RU_MONTHS_SHORT[monthIdx] ?? parts[1];
  return `${monthLabel} ${year}`;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function daysUntilDate(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const target = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export const RESOURCE_LABELS: Record<ResourceType, string> = {
  electricity: "Электроэнергия",
  heating: "Отопление",
  cold_water: "Холодная вода (ХВС)",
  hot_water: "Горячая вода (ГВС)",
  gas: "Природный газ",
};

export const RESOURCE_UNITS: Record<ResourceType, string> = {
  electricity: "кВт·ч",
  heating: "Гкал",
  cold_water: "м³",
  hot_water: "м³",
  gas: "м³",
};

export const RESOURCE_COLORS: Record<ResourceType, string> = {
  electricity: "#0055A5",
  heating: "#EA580C",
  cold_water: "#0284C7",
  hot_water: "#E11D48",
  gas: "#10B981",
};

export const BUILDING_TYPE_LABELS: Record<BuildingType, string> = {
  detached: "Отдельно стоящее здание",
  residential_ground: "1-й этаж жилого дома",
};

export const HEATING_TYPE_LABELS: Record<HeatingType, string> = {
  central: "Центральное отопление",
  electric: "Электроотопление",
  gas: "Газовое отопление",
};

export const READING_SOURCE_LABELS: Record<ReadingSource, string> = {
  manual: "Вручную",
  ocr_photo: "Фото OCR",
  excel_import: "Импорт Excel",
};

export const SEVERITY_LABELS: Record<AnomalySeverity, string> = {
  normal: "Норма",
  warning: "Повышенный расход",
  critical: "Критическая аномалия",
};

export const EQUIPMENT_CATEGORY_LABELS: Record<EquipmentCategory, string> = {
  heating: "Отопление / ИТП",
  hvac: "Вентиляция и климат",
  metering: "Приборы учёта",
  lighting: "Освещение",
};

export const WORK_TYPE_LABELS: Record<WorkType, string> = {
  cleaning: "Уборка",
  maintenance: "Плановое ТО",
  meter_verification: "Поверка счётчиков",
  repair: "Ремонт",
};

export const TICKET_TYPE_LABELS: Record<TicketType, string> = {
  planned: "Плановая",
  anomaly_auto: "Авто-аномалия",
  emergency: "Аварийная",
};

export const TICKET_PRIORITY_LABELS: Record<TicketPriority, string> = {
  low: "Низкий",
  medium: "Средний",
  high: "Высокий",
};

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  pending_approval: "На согласовании у начальника ОПС",
  open: "Подтверждена (в эксплуатацию)",
  new: "Новая",
  in_progress: "В работе",
  done: "Выполнена",
  rejected: "Отклонена (ложная тревога)",
};

export const REFERENCE_CATEGORY_LABELS: Record<ReferenceCategory, string> = {
  office_type: "Типы объектов ОПС",
  equipment_type: "Виды оборудования",
  resource_type: "Типы ресурсов",
  work_type: "Виды работ и ТО",
};

export const CUSTOM_FIELD_ENTITY_LABELS: Record<CustomFieldEntityType, string> =
  {
    office: "Карточка ОПС",
    equipment: "Оборудование",
  };

export const CUSTOM_FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: "Текст",
  number: "Число",
  date: "Дата",
  boolean: "Флаг (Да/Нет)",
};

const CYRILLIC_MAP: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "sch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

export function transliterateToKey(label: string): string {
  const raw = label
    .toLowerCase()
    .split("")
    .map((ch) => CYRILLIC_MAP[ch] ?? ch)
    .join("")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!raw) return "";
  return /^[a-z]/.test(raw) ? raw.slice(0, 48) : `f_${raw}`.slice(0, 48);
}
