/**
 * Typed fetch client for the Caspiy-MES web UI.
 *
 * - Base path `/api`, always `credentials: 'include'` (httpOnly cookie auth).
 * - Parses the unified envelope { ok, data, error } from lib/http.ts.
 * - Throws ApiError with code+message when ok:false or on transport failure.
 * - List endpoints return { data, total }; apiList() unwraps both.
 */

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

interface Envelope<T> {
  ok: boolean;
  data?: T;
  total?: number;
  error?: { code: string; message: string };
}

const BASE = "/api";

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<Envelope<T>> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      credentials: "include",
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("NETWORK", "Нет соединения с сервером", 0);
  }

  let json: Envelope<T> | null = null;
  try {
    json = (await res.json()) as Envelope<T>;
  } catch {
    json = null;
  }

  if (!res.ok || !json || json.ok === false) {
    const code = json?.error?.code ?? "ERROR";
    const message = json?.error?.message ?? `Ошибка запроса (${res.status})`;
    throw new ApiError(code, message, res.status);
  }
  return json;
}

/** GET a single object. Returns the unwrapped `data`. */
export async function apiGet<T>(path: string): Promise<T> {
  const env = await request<T>("GET", path);
  return env.data as T;
}

/** GET a list endpoint. Returns `{ items, total }`. */
export async function apiList<T>(
  path: string,
): Promise<{ items: T[]; total: number }> {
  const env = await request<T[]>("GET", path);
  const items = (env.data ?? []) as T[];
  return { items, total: env.total ?? items.length };
}

/** POST and return the unwrapped `data`. */
export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const env = await request<T>("POST", path, body ?? {});
  return env.data as T;
}

/** PATCH and return the unwrapped `data`. */
export async function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  const env = await request<T>("PATCH", path, body ?? {});
  return env.data as T;
}

/** DELETE and return the unwrapped `data`. */
export async function apiDelete<T>(path: string, body?: unknown): Promise<T> {
  const env = await request<T>("DELETE", path, body);
  return env.data as T;
}

// ---------------------------- formatting utils -------------------------------

const KZT = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "KZT",
  maximumFractionDigits: 0,
});

const KZT_PRECISE = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "KZT",
  maximumFractionDigits: 2,
});

/** Money in KZT with thousands separators, e.g. "1 250 000 ₸". */
export function formatMoney(value: number | null | undefined, precise = false): string {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return (precise ? KZT_PRECISE : KZT).format(n);
}

/** Plain number with thousands separators (ru locale). */
export function formatNumber(value: number | null | undefined): string {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat("ru-RU").format(n);
}

function toDate(input: string | number | Date | null | undefined): Date | null {
  if (input == null) return null;
  const d = input instanceof Date ? input : new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Date+time as DD.MM.YYYY HH:mm (Asia/Almaty, KZ UTC+5). */
export function formatDateTime(input: string | number | Date | null | undefined): string {
  const d = toDate(input);
  if (!d) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Almaty",
  }).format(d);
}

/** Date only as DD.MM.YYYY (Asia/Almaty). */
export function formatDate(input: string | number | Date | null | undefined): string {
  const d = toDate(input);
  if (!d) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Almaty",
  }).format(d);
}

/** Percentage with up to one decimal, e.g. "12.5%". */
export function formatPercent(value: number | null | undefined): string {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(n)}%`;
}

export interface RelativeDeadline {
  label: string;
  overdue: boolean;
  /** whole days until deadline; negative when overdue */
  days: number;
}

/**
 * Relative deadline label vs now, e.g. "через 3 дн.", "сегодня",
 * "просрочен на 2 дн.". Null-safe.
 */
export function relativeDeadline(
  input: string | number | Date | null | undefined,
): RelativeDeadline {
  const d = toDate(input);
  if (!d) return { label: "—", overdue: false, days: 0 };
  const now = Date.now();
  const diffMs = d.getTime() - now;
  const days = Math.round(diffMs / (24 * 60 * 60 * 1000));
  if (days === 0) {
    return { label: "сегодня", overdue: diffMs < 0, days: 0 };
  }
  if (days > 0) {
    return { label: `через ${days} ${pl6(days)}`, overdue: false, days };
  }
  const abs = Math.abs(days);
  return { label: `просрочен на ${abs} ${pl6(abs)}`, overdue: true, days };
}

// Russian plural for "день/дня/дней" (short "дн." suffix kept simple).
function pl6(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "день";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return "дня";
  return "дней";
}
