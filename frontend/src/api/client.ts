const RAW_ENV_URL: string | undefined = import.meta.env.VITE_API_URL;

function resolveApiBaseUrl(rawUrl: string | undefined): string {
  if (rawUrl === undefined) {
    return "http://localhost:8000/api/v1";
  }
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (trimmed === "") {
    return "/api/v1";
  }
  if (trimmed.endsWith("/api/v1")) {
    return trimmed;
  }
  if (trimmed.endsWith("/api")) {
    return `${trimmed}/v1`;
  }
  return `${trimmed}/api/v1`;
}

export const API_BASE_URL = resolveApiBaseUrl(RAW_ENV_URL);

export class ApiError extends Error {
  public readonly status: number;
  public readonly detail: unknown;

  constructor(message: string, status: number, detail?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

interface ValidationErrorItem {
  loc?: Array<string | number>;
  msg?: string;
}

function parseErrorMessage(body: unknown, fallbackStatus: number): string {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const formatted = detail
        .map((item) => {
          const entry = item as ValidationErrorItem;
          const field = Array.isArray(entry.loc)
            ? entry.loc.filter((part) => part !== "body").join(".")
            : "";
          return field
            ? `${field}: ${entry.msg ?? "некорректное значение"}`
            : entry.msg ?? "Ошибка валидации";
        })
        .join("; ");
      return `Ошибка проверки данных: ${formatted}`;
    }
  }
  if (fallbackStatus === 404) return "Запрашиваемый объект не найден (404)";
  if (fallbackStatus === 409) return "Конфликт данных: запись уже существует";
  if (fallbackStatus === 422) return "Ошибка валидации переданных данных (422)";
  if (fallbackStatus >= 500) return `Внутренняя ошибка сервера (${fallbackStatus})`;
  return `Ошибка запроса к серверу (${fallbackStatus})`;
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let parsedBody: unknown = null;
    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = null;
    }
    throw new ApiError(
      parseErrorMessage(parsedBody, response.status),
      response.status,
      parsedBody
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function buildQuery(
  params?: Record<string, string | number | boolean | number[] | null | undefined>
): string {
  if (!params) return "";
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        search.append(key, String(item));
      }
    } else {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export async function apiGet<T>(
  path: string,
  params?: Record<string, string | number | boolean | number[] | null | undefined>,
  signal?: AbortSignal
): Promise<T> {
  const url = `${API_BASE_URL}${path}${buildQuery(params)}`;
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });
    return await handleResponse<T>(response);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(
      "Не удалось подключиться к серверу «ПочтаЭнерго». Проверьте доступность API.",
      0
    );
  }
}

export async function apiPost<T>(
  path: string,
  body?: unknown,
  params?: Record<string, string | number | boolean | null | undefined>
): Promise<T> {
  const url = `${API_BASE_URL}${path}${buildQuery(params)}`;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return await handleResponse<T>(response);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError("Ошибка сети при отправке данных на сервер.", 0);
  }
}

export async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  try {
    const response = await fetch(url, {
      method: "PATCH",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    return await handleResponse<T>(response);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError("Ошибка сети при сохранении изменений.", 0);
  }
}

export async function apiDelete(path: string): Promise<void> {
  const url = `${API_BASE_URL}${path}`;
  try {
    const response = await fetch(url, {
      method: "DELETE",
      headers: { Accept: "application/json" },
    });
    await handleResponse<void>(response);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError("Ошибка сети при удалении записи.", 0);
  }
}

export async function apiUpload<T>(
  path: string,
  formData: FormData
): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { Accept: "application/json" },
      body: formData,
    });
    return await handleResponse<T>(response);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError("Ошибка сети при загрузке файла на сервер.", 0);
  }
}

export async function apiDownloadBlob(
  path: string,
  defaultFilename: string
): Promise<void> {
  const url = `${API_BASE_URL}${path}`;
  let response: Response;
  try {
    response = await fetch(url, { method: "GET" });
  } catch {
    throw new ApiError("Ошибка сети при скачивании файла.", 0);
  }

  if (!response.ok) {
    throw new ApiError(`Не удалось скачать файл (${response.status})`, response.status);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition");
  let filename = defaultFilename;
  if (disposition) {
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    if (match?.[1]) {
      filename = match[1];
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}
