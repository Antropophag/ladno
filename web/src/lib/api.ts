export type ApiError = {
  code: string;
  message: string;
  field_errors?: Record<string, string>;
  current_version?: number;
};
let csrf = "";
let sessionGeneration = 0;
export const setCsrf = (value?: string) => {
  if (!value || value !== csrf) sessionGeneration++;
  csrf = value ?? "";
};
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  // Clearing React Query does not cancel an awaiting mutation. A response from
  // the old session must not drive another write or expire the new login.
  const generation = sessionGeneration;
  function requireCurrentSession() {
    if (generation !== sessionGeneration) {
      throw { code: "session_changed", message: "Сессия изменилась. Повторите действие." } satisfies ApiError;
    }
  }
  const method = init.method ?? "GET";
  const headers = new Headers(init.headers);
  if (method !== "GET" && method !== "HEAD") {
    headers.set("Content-Type", "application/json");
    if (csrf) headers.set("X-CSRF-Token", csrf);
  }
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      headers,
      credentials: "include",
    });
  } catch {
    throw {
      code: "offline",
      message: "Нет связи с сервером. Проверьте интернет и повторите.",
    } satisfies ApiError;
  }
  requireCurrentSession();
  if (response.status === 401) {
    window.dispatchEvent(new Event("ladno:unauthorized"));
  }
  if (!response.ok) {
    let error: ApiError;
    try {
      error = (await response.json()) as ApiError;
    } catch {
      error = {
        code: "http_error",
        message: "Не удалось выполнить действие. Попробуйте ещё раз.",
      };
    }
    throw error;
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json();
  requireCurrentSession();
  return data as T;
}
export const getError = (e: unknown) =>
  (e as ApiError)?.message || "Что-то пошло не так. Попробуйте ещё раз.";
export const json = (body: unknown) => JSON.stringify(body);
export const uuid = () => crypto.randomUUID();
export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(
    new Date(),
  );
export const money = (minor?: number | null) =>
  minor == null
    ? ""
    : new Intl.NumberFormat("ru-RU", {
        style: "currency",
        currency: "RUB",
      }).format(minor / 100);
export const parseMoney = (value: string) => {
  const clean = value.replace(/[\s\u00a0]/g, "");
  if (!clean) return null;
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(clean)) return NaN;
  const [rub, kop = ""] = clean.split(/[,.]/);
  const minor = BigInt(rub) * 100n + BigInt(kop.padEnd(2, "0"));
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : NaN;
};
export type User = { id: number; name: string; login?: string };
export type Me = {
  user: User;
  household: { id: number; name: string; version: number; demo_mode?: boolean };
  partner: User | null;
  csrf_token: string;
  demo?: boolean;
};
export type Category = {
  id: number;
  name: string;
  kind: "chore" | "organization" | "finance";
  archived_at?: string | null;
  version: number;
};
export type Preset = {
  id: number;
  title: string;
  unit: string;
  description?: string;
  category_id: number;
  kind?: string;
  category?: Category;
  mode: "base" | "extra";
  is_saved?: boolean;
  amount_minor?: number | null;
  beneficiary?: number | "both" | null;
  default_allocations?: "recorder" | Allocation[] | Record<string, number>;
  schedule?: unknown;
  favorite?: boolean;
  ratings?: Record<string, number>;
  active_agreed_weight?: number | null;
  definition_revision?: number;
  pending_proposal?: Proposal | null;
  version: number;
  archived_at?: string | null;
};
export type Allocation = { user_id: number; share_bps: number };
export type Reaction = {
  user_id: number;
  user_name?: string;
  kind: "pleasant" | "helped" | "special";
};
export type EventItem = {
  id: number;
  preset_id?: number;
  definition_revision?: number;
  title_snapshot?: string;
  title?: string;
  unit_snapshot?: string;
  occurred_on: string;
  amount_minor?: number | null;
  beneficiary?: number | "both" | null;
  mode_snapshot?: "base" | "extra";
  agreed_weight?: number | null;
  ratings_snapshot?: Record<string, number | null>;
  allocations?: Allocation[] | Record<string, number>;
  recorded_by?: number;
  kind_snapshot?: string;
  comment?: string;
  reactions?: Reaction[];
  version: number;
  deleted_at?: string | null;
};
export type Task = {
  id: number;
  title?: string;
  preset?: Preset;
  preset_id?: number;
  due_date?: string | null;
  note?: string;
  status: "open" | "done" | "skipped";
  assignee?: number | "any";
  completion?: EventItem | null;
  version: number;
};
export type ShoppingItem = {
  id: number;
  title: string;
  quantity?: string;
  note?: string;
  purchased_at?: string | null;
  purchased_by?: number;
  created_by?: number;
  version: number;
};
export type Proposal = {
  id: number;
  value: number;
  scope: string;
  proposer?: User;
  proposer_id?: number;
  target_definition_revision?: number;
  backfill_event_ids?: number[];
  version: number;
  preset?: Preset;
};
export type List<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
};
export type Report = {
  view: string;
  from: string;
  to: string;
  members: {
    user_id: number;
    name: string;
    score_units: number;
    points: number;
    pct: number | null;
  }[];
  coverage: { included: number; total: number };
  excluded?: { id: number; reason: string }[];
  finance?: { amount_minor: number; with_amount: number; total: number };
  extra?: unknown;
};
