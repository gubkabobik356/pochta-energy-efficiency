import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Keyboard,
  Loader2,
  Lock,
  ScanLine,
  Sparkles,
  Upload,
  Wrench,
} from "lucide-react";

import { getOfficeDetail, getOffices } from "../api/offices";
import {
  confirmReading,
  downloadExcelReport,
  downloadImportTemplate,
  importExcelReadings,
  uploadOcrReading,
} from "../api/readings";
import { ResourceBadge, SeverityBadge } from "../components/Badges";
import { ErrorBanner, LoadingSpinner } from "../components/StateBlocks";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { Link, useRouter } from "../router";
import type { OfficeDetail, OfficeSummary } from "../types/office";
import type {
  ExcelImportResponse,
  OcrUploadResponse,
  ReadingConfirmResponse,
} from "../types/reading";
import {
  formatDateRu,
  formatNumber,
  formatRub,
  RESOURCE_LABELS,
  todayIsoDate,
} from "../utils/format";

type EntryMode = "ocr" | "manual";

export function ReadingsPage() {
  const { searchParams } = useRouter();
  const { currentUser, capabilities, refreshPendingApprovals } = useAuth();
  const toast = useToast();

  const isOfficeHead =
    currentUser?.role === "office_head" && currentUser.office_id !== null;
  const excelOfficeScopeId = isOfficeHead ? currentUser.office_id : null;
  const showExcelPanel = capabilities.showExcelSection;

  const [offices, setOffices] = useState<OfficeSummary[]>([]);
  const [selectedOfficeId, setSelectedOfficeId] = useState<number | null>(null);
  const [officeDetail, setOfficeDetail] = useState<OfficeDetail | null>(null);
  const [selectedMeterId, setSelectedMeterId] = useState<number | null>(null);

  const [loadingOffices, setLoadingOffices] = useState(true);
  const [loadingMeters, setLoadingMeters] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<EntryMode>("ocr");
  const [readingDate, setReadingDate] = useState<string>(todayIsoDate());
  const [outsideTemp, setOutsideTemp] = useState<string>("");

  // OCR state
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrResult, setOcrResult] = useState<OcrUploadResponse | null>(null);
  const [ocrConfirmedValue, setOcrConfirmedValue] = useState<string>("");

  // Manual state
  const [manualValue, setManualValue] = useState<string>("");

  // Confirm result state
  const [confirming, setConfirming] = useState(false);
  const [confirmResult, setConfirmResult] =
    useState<ReadingConfirmResponse | null>(null);

  // Excel import/export state
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [importingExcel, setImportingExcel] = useState(false);
  const [importReport, setImportReport] = useState<ExcelImportResponse | null>(
    null
  );
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [downloadingExport, setDownloadingExport] = useState(false);

  const loadOfficesList = useCallback(async () => {
    setLoadingOffices(true);
    setError(null);
    try {
      const res = await getOffices(false);
      setOffices(res.items);

      const urlOfficeId = Number(searchParams.get("office_id"));
      const preferredOffice =
        res.items.find((o) => o.id === urlOfficeId) ??
        (currentUser?.office_id
          ? res.items.find((o) => o.id === currentUser.office_id)
          : undefined) ??
        res.items[0];
      if (preferredOffice) {
        setSelectedOfficeId(preferredOffice.id);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Не удалось загрузить отделения";
      setError(msg);
      toast.error("Ошибка загрузки ОПС", msg);
    } finally {
      setLoadingOffices(false);
    }
  }, [currentUser?.office_id, searchParams, toast]);

  useEffect(() => {
    void loadOfficesList();
  }, [loadOfficesList]);

  useEffect(() => {
    if (!selectedOfficeId) return;
    const controller = new AbortController();
    let active = true;

    async function loadDetail(id: number) {
      setLoadingMeters(true);
      try {
        const detail = await getOfficeDetail(id, controller.signal);
        if (!active) return;
        setOfficeDetail(detail);
        const urlMeterId = Number(searchParams.get("meter_id"));
        const nextMeter =
          detail.meters.find((m) => m.id === urlMeterId) ??
          detail.meters[0] ??
          null;
        setSelectedMeterId(nextMeter?.id ?? null);
        setOcrResult(null);
        setConfirmResult(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (active) {
          toast.error(
            "Ошибка загрузки приборов учёта",
            err instanceof Error ? err.message : "Не удалось загрузить счётчики"
          );
        }
      } finally {
        if (active) setLoadingMeters(false);
      }
    }

    void loadDetail(selectedOfficeId);
    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedOfficeId, searchParams, toast]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    };
  }, [photoPreviewUrl]);

  const selectedMeter = useMemo(
    () => officeDetail?.meters.find((m) => m.id === selectedMeterId) ?? null,
    [officeDetail, selectedMeterId]
  );

  const latestReadingForMeter = useMemo(() => {
    if (!officeDetail?.readings || !selectedMeterId) return null;
    return (
      officeDetail.readings.find((r) => r.meter_id === selectedMeterId) ?? null
    );
  }, [officeDetail?.readings, selectedMeterId]);

  const handlePhotoSelect = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(file);
    setOcrResult(null);
    setConfirmResult(null);
    setPhotoPreviewUrl(file ? URL.createObjectURL(file) : null);
  };

  const handleRunOcr = async () => {
    if (!selectedMeterId) {
      toast.warning("Выберите прибор учёта");
      return;
    }
    if (!photoFile) {
      toast.warning("Прикрепите фотографию счётчика");
      return;
    }

    setOcrLoading(true);
    setConfirmResult(null);
    try {
      const result = await uploadOcrReading(
        selectedMeterId,
        photoFile,
        readingDate
      );
      setOcrResult(result);
      setOcrConfirmedValue(String(result.recognized_value));
      if (result.is_fallback) {
        toast.warning(
          "Применён Smart Fallback",
          "Проверьте предложенное значение перед подтверждением."
        );
      } else {
        toast.success(
          "Показание распознано",
          `Значение: ${result.recognized_value} ${result.unit} (уверенность ${Math.round(
            result.confidence * 100
          )}%).`
        );
      }
    } catch (err) {
      toast.error(
        "Ошибка распознавания OCR",
        err instanceof Error ? err.message : "Не удалось обработать фото"
      );
    } finally {
      setOcrLoading(false);
    }
  };

  const submitConfirmedReading = async (
    valueStr: string,
    source: "ocr_photo" | "manual"
  ) => {
    if (!selectedMeterId) {
      toast.warning("Выберите прибор учёта");
      return;
    }
    const numericVal = Number(valueStr.replace(",", "."));
    if (Number.isNaN(numericVal) || numericVal < 0) {
      toast.warning(
        "Некорректное значение показания",
        "Введите неотрицательное число."
      );
      return;
    }

    const parsedTemp =
      outsideTemp.trim() === "" ? null : Number(outsideTemp.replace(",", "."));
    if (parsedTemp !== null && Number.isNaN(parsedTemp)) {
      toast.warning("Некорректная температура", "Введите число в °C.");
      return;
    }

    setConfirming(true);
    try {
      const response = await confirmReading({
        meter_id: selectedMeterId,
        reading_date: readingDate,
        value: numericVal,
        outside_temp_c: parsedTemp,
        source,
      });
      setConfirmResult(response);
      if (response.anomaly_severity === "critical") {
        toast.warning(
          "Сохранено · Критическая аномалия!",
          response.created_ticket
            ? `Автоматически создана заявка #${response.created_ticket.id}.`
            : response.anomaly_reason ?? "Зафиксирован сильный перерасход."
        );
      } else if (response.anomaly_severity === "warning") {
        toast.warning(
          "Сохранено · Повышенный расход",
          response.anomaly_reason ?? "Показание превышает норму."
        );
      } else {
        toast.success(
          "Показание подтверждено и сохранено",
          `Расход: ${formatNumber(response.reading.consumption, 2)} (${formatRub(
            response.reading.cost_rub
          )}) · Аномалий нет.`
        );
      }

      if (selectedOfficeId) {
        const refreshed = await getOfficeDetail(selectedOfficeId);
        setOfficeDetail(refreshed);
      }
      if (response.created_ticket) {
        await refreshPendingApprovals();
      }
    } catch (err) {
      toast.error(
        "Не удалось сохранить показание",
        err instanceof Error ? err.message : "Ошибка сохранения показания"
      );
    } finally {
      setConfirming(false);
    }
  };

  const handleManualSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await submitConfirmedReading(manualValue, "manual");
  };

  const handleImportExcel = async () => {
    if (!excelFile) {
      toast.warning("Выберите файл .xlsx или .csv");
      return;
    }
    setImportingExcel(true);
    try {
      const report = await importExcelReadings(excelFile, excelOfficeScopeId);
      setImportReport(report);
      toast.success(
        "Импорт завершён",
        `Добавлено: ${report.imported_count}, обновлено: ${report.updated_count}, аномалий: ${report.anomalies_detected}.`
      );
      if (selectedOfficeId) {
        const refreshed = await getOfficeDetail(selectedOfficeId);
        setOfficeDetail(refreshed);
      }
      if (report.tickets_created > 0) {
        await refreshPendingApprovals();
      }
    } catch (err) {
      toast.error(
        "Ошибка импорта Excel/CSV",
        err instanceof Error ? err.message : "Не удалось импортировать файл"
      );
    } finally {
      setImportingExcel(false);
    }
  };

  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      await downloadImportTemplate(excelOfficeScopeId);
      toast.success(
        "Шаблон скачан",
        excelOfficeScopeId
          ? `Сформирован шаблон строго для счётчиков ОПС ${
              currentUser?.office_postal_code ?? excelOfficeScopeId
            }.`
          : "Заполните таблицу и загрузите её обратно."
      );
    } catch (err) {
      toast.error(
        "Ошибка скачивания шаблона",
        err instanceof Error ? err.message : "Не удалось скачать шаблон"
      );
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleDownloadExport = async () => {
    setDownloadingExport(true);
    try {
      await downloadExcelReport(excelOfficeScopeId);
      toast.success(
        "Отчёт Excel выгружен",
        excelOfficeScopeId
          ? `Выгружен отчёт по отделению ОПС ${
              currentUser?.office_postal_code ?? excelOfficeScopeId
            }.`
          : "Файл содержит 3 вкладки: ОПС, показания за 12 мес. и график ТО."
      );
    } catch (err) {
      toast.error(
        "Ошибка выгрузки отчёта",
        err instanceof Error ? err.message : "Не удалось скачать отчёт"
      );
    } finally {
      setDownloadingExport(false);
    }
  };

  if (loadingOffices) {
    return <LoadingSpinner label="Загрузка списка ОПС и приборов учёта..." />;
  }

  if (error && offices.length === 0) {
    return (
      <ErrorBanner message={error} onRetry={() => void loadOfficesList()} />
    );
  }

  const confidencePct = ocrResult ? Math.round(ocrResult.confidence * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-pochta-light px-3 py-1 text-xs font-semibold text-pochta-blue">
            <ScanLine className="h-3.5 w-3.5" />
            {showExcelPanel
              ? "Локальный OCR + Smart Fallback + Пакетный Excel"
              : "Локальный OCR + Smart Fallback + Ручной ввод"}
          </div>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Учёт ресурсов и приём показаний
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {showExcelPanel
              ? "Распознавание показаний по фотографии счётчика, ручной ввод и пакетный обмен данными через Excel/CSV с мгновенным контролем аномалий"
              : "Распознавание показаний по фотографии счётчика и ручной ввод с мгновенной проверкой аномалий"}
          </p>
        </div>

        {showExcelPanel && capabilities.canExportReports && (
          <button
            type="button"
            onClick={() => void handleDownloadExport()}
            disabled={downloadingExport}
            className="btn-secondary"
          >
            <Download className="h-4 w-4 text-pochta-blue" />
            {downloadingExport
              ? "Выгрузка..."
              : excelOfficeScopeId
                ? `Отчёт Excel по ОПС ${currentUser?.office_postal_code ?? ""}`
                : "Выгрузить полный отчёт Excel"}
          </button>
        )}
      </div>

      {/* RBAC Hint when current role isn't primary reading submitter */}
      {!capabilities.canSubmitReadings && (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
          <Lock className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Для роли <strong>{currentUser?.role_label}</strong> приём показаний
            ограничен. Переключитесь в шапке на{" "}
            <strong>«Сотрудник ОПС»</strong>,{" "}
            <strong>«Начальник ОПС»</strong> или{" "}
            <strong>«Администратор системы»</strong> для отправки показаний.
          </span>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left: OCR & Manual Reading Intake */}
        <section
          className={`card p-6 ${
            showExcelPanel ? "xl:col-span-7" : "xl:col-span-8 xl:col-start-3"
          }`}
        >
          {/* Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("ocr");
                  setConfirmResult(null);
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                  mode === "ocr"
                    ? "bg-pochta-blue text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Camera className="h-4 w-4" />
                Фото-распознавание (OCR)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("manual");
                  setConfirmResult(null);
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                  mode === "manual"
                    ? "bg-pochta-blue text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Keyboard className="h-4 w-4" />
                Ручной ввод
              </button>
            </div>

            {selectedMeter && (
              <div className="flex items-center gap-2">
                <ResourceBadge resource={selectedMeter.resource_type} />
                <span className="font-mono text-xs text-slate-500">
                  {selectedMeter.serial_number}
                </span>
              </div>
            )}
          </div>

          {/* Shared Selectors: Office + Meter + Date */}
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="readings-office" className="label-base">
                Отделение почтовой связи (ОПС)
              </label>
              <select
                id="readings-office"
                value={selectedOfficeId ?? ""}
                onChange={(e) => setSelectedOfficeId(Number(e.target.value))}
                className="input-base"
              >
                {offices.map((office) => (
                  <option key={office.id} value={office.id}>
                    {office.postal_code} — {office.name} ({office.address})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="readings-meter" className="label-base">
                Прибор учёта (счётчик)
              </label>
              <select
                id="readings-meter"
                disabled={loadingMeters || !officeDetail?.meters.length}
                value={selectedMeterId ?? ""}
                onChange={(e) => {
                  setSelectedMeterId(Number(e.target.value));
                  setOcrResult(null);
                  setConfirmResult(null);
                }}
                className="input-base"
              >
                {(officeDetail?.meters ?? []).map((meter) => (
                  <option key={meter.id} value={meter.id}>
                    {RESOURCE_LABELS[meter.resource_type]} · №{" "}
                    {meter.serial_number} ({meter.unit}, {meter.tariff_rub} ₽)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="readings-date" className="label-base">
                Дата снятия показаний
              </label>
              <input
                id="readings-date"
                type="date"
                value={readingDate}
                onChange={(e) => setReadingDate(e.target.value)}
                className="input-base"
              />
            </div>

            <div>
              <label htmlFor="readings-temp" className="label-base">
                Температура улицы, °C (опционально)
              </label>
              <input
                id="readings-temp"
                type="number"
                step="0.1"
                placeholder="Авто по климату региона"
                value={outsideTemp}
                onChange={(e) => setOutsideTemp(e.target.value)}
                className="input-base"
              />
            </div>
          </div>

          {/* Previous Reading Reference Bar */}
          {selectedMeter && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-2.5 text-xs">
              <span className="text-slate-600">
                Предыдущее показание счётчика{" "}
                <strong className="font-mono">{selectedMeter.serial_number}</strong>:
              </span>
              {latestReadingForMeter ? (
                <span className="font-bold text-slate-900">
                  {formatNumber(latestReadingForMeter.value, 2)}{" "}
                  {selectedMeter.unit}{" "}
                  <span className="font-normal text-slate-500">
                    от {formatDateRu(latestReadingForMeter.reading_date)} (расход{" "}
                    {formatNumber(latestReadingForMeter.consumption, 1)}{" "}
                    {selectedMeter.unit})
                  </span>
                </span>
              ) : (
                <span className="text-slate-500">Нет предыдущих записей</span>
              )}
            </div>
          )}

          {/* MODE A: OCR Photo Widget */}
          {mode === "ocr" && (
            <div className="mt-5 space-y-4">
              <div className="rounded-2xl border-2 border-dashed border-pochta-blue/30 bg-pochta-lighter/50 p-5 text-center transition hover:border-pochta-blue/60">
                <input
                  id="ocr-photo-input"
                  type="file"
                  accept="image/*"
                  disabled={!capabilities.canSubmitReadings}
                  onChange={handlePhotoSelect}
                  className="hidden"
                />
                <label
                  htmlFor="ocr-photo-input"
                  className={`flex flex-col items-center justify-center gap-2 ${
                    capabilities.canSubmitReadings
                      ? "cursor-pointer"
                      : "cursor-not-allowed opacity-60"
                  }`}
                >
                  {photoPreviewUrl ? (
                    <img
                      src={photoPreviewUrl}
                      alt="Предпросмотр фото счётчика"
                      className="max-h-44 rounded-xl border border-slate-200 object-contain shadow-sm"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-pochta-light text-pochta-blue">
                      <Camera className="h-6 w-6" />
                    </div>
                  )}
                  <span className="text-sm font-bold text-pochta-dark">
                    {photoFile
                      ? `Выбран файл: ${photoFile.name}`
                      : "Нажмите, чтобы загрузить фото циферблата счётчика"}
                  </span>
                  <span className="text-xs text-slate-500">
                    PNG, JPG, WEBP · Локальная обработка pytesseract без облака
                  </span>
                </label>
              </div>

              <button
                type="button"
                disabled={
                  !capabilities.canSubmitReadings ||
                  !photoFile ||
                  !selectedMeterId ||
                  ocrLoading
                }
                onClick={() => void handleRunOcr()}
                className="btn-primary w-full"
              >
                {ocrLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Распознавание циферблата...
                  </>
                ) : (
                  <>
                    <ScanLine className="h-4 w-4" />
                    Распознать показание по фото
                  </>
                )}
              </button>

              {/* OCR Recognition Result Card */}
              {ocrResult && (
                <div className="space-y-4 rounded-2xl border border-pochta-blue/25 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Результат распознавания OCR
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        confidencePct >= 80
                          ? "bg-emerald-50 text-emerald-700"
                          : confidencePct >= 60
                            ? "bg-amber-50 text-amber-800"
                            : "bg-red-50 text-red-700"
                      }`}
                    >
                      Уверенность OCR: {confidencePct}%
                    </span>
                  </div>

                  {/* Confidence Bar */}
                  <div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all ${
                          confidencePct >= 80
                            ? "bg-emerald-500"
                            : confidencePct >= 60
                              ? "bg-amber-500"
                              : "bg-red-500"
                        }`}
                        style={{ width: `${Math.max(4, confidencePct)}%` }}
                      />
                    </div>
                  </div>

                  {/* Smart Fallback Notice */}
                  {ocrResult.is_fallback && (
                    <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <div>
                        <p className="font-bold text-amber-900">
                          Активирован режим Smart Fallback
                        </p>
                        <p className="mt-0.5 leading-relaxed">
                          {ocrResult.message}
                        </p>
                      </div>
                    </div>
                  )}

                  {!ocrResult.is_fallback && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <p>{ocrResult.message}</p>
                    </div>
                  )}

                  {/* Editable Recognized Value */}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-1">
                      <label htmlFor="ocr-confirm-val" className="label-base">
                        Показание ({ocrResult.unit})
                      </label>
                      <input
                        id="ocr-confirm-val"
                        type="number"
                        step="0.01"
                        value={ocrConfirmedValue}
                        onChange={(e) => setOcrConfirmedValue(e.target.value)}
                        className="input-base font-mono text-base font-bold text-pochta-dark"
                      />
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-[11px] font-semibold uppercase text-slate-500">
                        Оценка расхода
                      </p>
                      <p className="mt-1 text-base font-bold text-slate-900">
                        {formatNumber(ocrResult.estimated_consumption, 2)}{" "}
                        {ocrResult.unit}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-[11px] font-semibold uppercase text-slate-500">
                        Расчётная сумма
                      </p>
                      <p className="mt-1 text-base font-bold text-pochta-blue">
                        {formatRub(ocrResult.estimated_cost_rub)}
                      </p>
                    </div>
                  </div>

                  {ocrResult.raw_ocr_text && (
                    <p className="text-[11px] text-slate-500">
                      Сырой текст OCR:{" "}
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">
                        {ocrResult.raw_ocr_text}
                      </code>
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={!capabilities.canSubmitReadings || confirming}
                    onClick={() =>
                      void submitConfirmedReading(ocrConfirmedValue, "ocr_photo")
                    }
                    className="btn-primary w-full bg-emerald-600 hover:bg-emerald-700"
                  >
                    {confirming ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Сохранение и проверка аномалий...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        Подтвердить и сохранить показание
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* MODE B: Manual Entry */}
          {mode === "manual" && (
            <form
              onSubmit={(e) => void handleManualSubmit(e)}
              className="mt-5 space-y-4"
            >
              <div>
                <label htmlFor="manual-value" className="label-base">
                  Текущее показание счётчика{" "}
                  {selectedMeter ? `(${selectedMeter.unit})` : ""}
                </label>
                <input
                  id="manual-value"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  disabled={!capabilities.canSubmitReadings}
                  placeholder={
                    latestReadingForMeter
                      ? `Больше ${latestReadingForMeter.value}`
                      : "Введите текущее показание"
                  }
                  value={manualValue}
                  onChange={(e) => setManualValue(e.target.value)}
                  className="input-base font-mono text-base font-bold"
                />
                {latestReadingForMeter && (
                  <p className="mt-1 text-xs text-slate-500">
                    Новое показание не должно быть меньше предыдущего (
                    {formatNumber(latestReadingForMeter.value, 2)}).
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={
                  !capabilities.canSubmitReadings ||
                  !selectedMeterId ||
                  confirming
                }
                className="btn-primary w-full"
              >
                {confirming ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Сохранение и проверка аномалий...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Сохранить показание и проверить аномалию
                  </>
                )}
              </button>
            </form>
          )}

          {/* Instant Confirmation + Anomaly Detection Feedback */}
          {confirmResult && (
            <div
              className={`mt-5 rounded-2xl border p-4 ${
                confirmResult.anomaly_severity === "critical"
                  ? "border-red-200 bg-red-50/80"
                  : confirmResult.anomaly_severity === "warning"
                    ? "border-amber-200 bg-amber-50/80"
                    : "border-emerald-200 bg-emerald-50/80"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {confirmResult.anomaly_severity === "normal" ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <AlertTriangle
                      className={`h-5 w-5 ${
                        confirmResult.anomaly_severity === "critical"
                          ? "text-red-600"
                          : "text-amber-600"
                      }`}
                    />
                  )}
                  <h3 className="text-sm font-bold text-slate-900">
                    Показание сохранено — результат мгновенного контроля
                  </h3>
                </div>
                <SeverityBadge severity={confirmResult.anomaly_severity} />
              </div>

              <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
                <div className="rounded-xl bg-white/80 p-2.5">
                  <span className="text-slate-500">Расход за период</span>
                  <p className="mt-0.5 font-bold text-slate-900">
                    {formatNumber(confirmResult.reading.consumption, 2)}{" "}
                    {selectedMeter?.unit ?? ""}
                  </p>
                </div>
                <div className="rounded-xl bg-white/80 p-2.5">
                  <span className="text-slate-500">Начислено</span>
                  <p className="mt-0.5 font-bold text-slate-900">
                    {formatRub(confirmResult.reading.cost_rub)}
                  </p>
                </div>
                <div className="rounded-xl bg-white/80 p-2.5">
                  <span className="text-slate-500">Отклонение от нормы</span>
                  <p className="mt-0.5 font-bold text-slate-900">
                    {confirmResult.deviation_pct !== null
                      ? `${confirmResult.deviation_pct > 0 ? "+" : ""}${
                          confirmResult.deviation_pct
                        }%`
                      : "0%"}
                  </p>
                </div>
              </div>

              {confirmResult.anomaly_reason && (
                <p className="mt-3 text-xs leading-relaxed text-slate-800">
                  {confirmResult.anomaly_reason}
                </p>
              )}

              {confirmResult.created_ticket && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200 bg-white p-3 text-xs">
                  <div className="flex items-start gap-2">
                    <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
                    <div>
                      <p className="font-bold text-orange-900">
                        Создана заявка #{confirmResult.created_ticket.id} (на
                        согласовании у начальника ОПС)
                      </p>
                      <p className="text-slate-600">
                        {confirmResult.created_ticket.title}
                      </p>
                    </div>
                  </div>
                  <Link
                    to="/tickets?status=pending_approval"
                    className="inline-flex items-center gap-1 font-bold text-pochta-blue hover:text-pochta-dark"
                  >
                    Открыть журнал
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right: Bulk Excel/CSV Import & Reporting (hidden for office_staff) */}
        {showExcelPanel && (
          <section className="space-y-6 xl:col-span-5">
            <div className="card p-6">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {excelOfficeScopeId
                      ? `Импорт и отчёт Excel — ОПС ${
                          currentUser?.office_postal_code ?? ""
                        }`
                      : "Массовый импорт и экспорт Excel"}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {excelOfficeScopeId
                      ? "Шаблон, пакетный импорт и выгрузка отчёта строго по приборам учёта вашего отделения"
                      : "Пакетная загрузка показаний по сети ОПС с автоматическим расчётом отклонений и выгрузка сводного отчёта"}
                  </p>
                </div>
              </div>

            {/* Step 1: Download Template */}
            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-xs font-bold text-slate-800">
                Шаг 1. Скачайте актуальный шаблон импорта
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Содержит примеры серийных номеров приборов учёта из текущей БД и
                требуемый формат колонок.
              </p>
              <button
                type="button"
                onClick={() => void handleDownloadTemplate()}
                disabled={downloadingTemplate}
                className="btn-secondary mt-3 w-full text-xs"
              >
                <Download className="h-4 w-4 text-pochta-blue" />
                {downloadingTemplate
                  ? "Скачивание шаблона..."
                  : "Скачать шаблон Excel (.xlsx)"}
              </button>
            </div>

            {/* Step 2: Upload Excel/CSV */}
            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-bold text-slate-800">
                Шаг 2. Загрузите заполненный файл Excel или CSV
              </p>

              <div className="mt-3">
                <input
                  id="excel-upload-input"
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  disabled={!capabilities.canImportExcel}
                  onChange={(e) => {
                    setExcelFile(e.target.files?.[0] ?? null);
                    setImportReport(null);
                  }}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-pochta-light file:px-3 file:py-2 file:text-xs file:font-semibold file:text-pochta-blue hover:file:bg-pochta-blue hover:file:text-white"
                />
              </div>

              {!capabilities.canImportExcel && (
                <p className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-700">
                  <Lock className="h-3.5 w-3.5" />
                  Массовый импорт доступен начальнику ОПС, руководителю УФПС и
                  администратору.
                </p>
              )}

              <button
                type="button"
                disabled={
                  !capabilities.canImportExcel || !excelFile || importingExcel
                }
                onClick={() => void handleImportExcel()}
                className="btn-primary mt-3 w-full text-xs"
              >
                {importingExcel ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Импорт показаний...
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" />
                    Загрузить Excel / CSV
                  </>
                )}
              </button>
            </div>

            {/* Import Report */}
            {importReport && (
              <div className="mt-4 rounded-xl border border-pochta-blue/25 bg-pochta-lighter/70 p-4">
                <p className="text-xs font-bold text-pochta-dark">
                  Отчёт о пакетном импорте
                </p>
                <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                  <div className="rounded-lg bg-white p-2.5">
                    <span className="text-slate-500">Добавлено</span>
                    <p className="text-base font-extrabold text-emerald-700">
                      {importReport.imported_count}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white p-2.5">
                    <span className="text-slate-500">Обновлено</span>
                    <p className="text-base font-extrabold text-pochta-blue">
                      {importReport.updated_count}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white p-2.5">
                    <span className="text-slate-500">Пропущено</span>
                    <p className="text-base font-extrabold text-slate-600">
                      {importReport.skipped_count}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white p-2.5">
                    <span className="text-slate-500">Аномалий</span>
                    <p className="text-base font-extrabold text-red-600">
                      {importReport.anomalies_detected}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white p-2.5 sm:col-span-2">
                    <span className="text-slate-500">Создано заявок ТО</span>
                    <p className="text-base font-extrabold text-amber-700">
                      {importReport.tickets_created}
                    </p>
                  </div>
                </div>

                {importReport.errors.length > 0 && (
                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                    <p className="font-bold">
                      Замечания ({importReport.errors.length}):
                    </p>
                    <ul className="mt-1 max-h-32 list-disc space-y-0.5 overflow-y-auto pl-4">
                      {importReport.errors.map((errMsg, idx) => (
                        <li key={idx}>{errMsg}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Step 3: Full Analytical Report Export */}
            <div className="mt-4 rounded-xl border border-pochta-blue/20 bg-gradient-to-br from-pochta-dark to-pochta-blue p-4 text-white">
              <p className="text-xs font-bold">
                Полный аналитический отчёт Excel (ИСО 50001)
              </p>
              <p className="mt-1 text-xs text-blue-100">
                3 вкладки: сводка по ОПС и удельным показателям, история
                показаний и реестр плановых работ / аномальных заявок.
              </p>
              <button
                type="button"
                onClick={() => void handleDownloadExport()}
                disabled={downloadingExport}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-bold text-pochta-dark transition hover:bg-blue-50 disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                {downloadingExport
                  ? "Подготовка отчёта..."
                  : excelOfficeScopeId
                    ? `Выгрузить отчёт по ОПС ${
                        currentUser?.office_postal_code ?? ""
                      }`
                    : "Выгрузить полный отчёт Excel"}
              </button>
            </div>
          </div>

          {/* Info Note */}
          <div className="card flex items-start gap-3 p-4 text-xs text-slate-600">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-pochta-blue" />
            <p className="leading-relaxed">
              При загрузке нечёткого фото (уверенность OCR ниже 60%) или
              показания меньше предыдущего система автоматически включает{" "}
              <strong className="text-slate-900">Smart Fallback</strong> —
              предлагает расчётное значение по среднему потреблению прибора,
              которое оператор может скорректировать перед сохранением.
            </p>
          </div>
        </section>
        )}
      </div>
    </div>
  );
}
