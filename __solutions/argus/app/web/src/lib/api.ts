import type {
  Snapshot, SessionRow, AgentRow, TaskRow, GapRow, EventRow,
  UsageResponse, StatusResponse, FiltersResponse,
} from "./types";

// Same-origin in prod (Bun serves the SPA); Vite dev proxies /api to :27487.
// An explicit override (tests / alt deployments) wins.
export const apiBase = (import.meta as any).env?.VITE_ARGUS_BASE ?? "";

class ApiError extends Error {
  constructor(public status: number, public body: unknown) {
    super(`api ${status}`);
  }
}

async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${apiBase}${path}`, { ...init, headers: { Accept: "application/json", ...init?.headers } });
  if (!res.ok) {
    let body: unknown = null;
    try { body = await res.json(); } catch { /* ignore */ }
    throw new ApiError(res.status, body);
  }
  return res.json() as Promise<T>;
}

const qs = (params: Record<string, string | number | undefined | null>): string => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v != null && v !== "") u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : "";
};

export const getSnapshot = () => getJson<Snapshot>("/api/snapshot");
export const getSession = (id: string) =>
  getJson<{ session: SessionRow; agents: AgentRow[]; tasks: TaskRow[]; gaps: GapRow[] }>(
    `/api/sessions/${encodeURIComponent(id)}`);
export const getSessionEvents = (id: string, opts: { kinds?: string[]; limit?: number; before_id?: number } = {}) =>
  getJson<{ events: EventRow[] }>(
    `/api/sessions/${encodeURIComponent(id)}/events${qs({
      kinds: opts.kinds?.join(","), limit: opts.limit, before_id: opts.before_id })}`);
export const getUsage = (opts: { from?: string; to?: string; group?: "day" | "model" | "app" | "session" } = {}) =>
  getJson<UsageResponse>(`/api/usage${qs(opts)}`);
export const getBlocks = () => getJson<unknown>("/api/blocks"); // type after reading blocks.ts (Task 12)
export const getStatus = () => getJson<StatusResponse>("/api/status");
export const getFilters = () => getJson<FiltersResponse>("/api/filters");
export const getSessions = (opts: Record<string, string | number | undefined> = {}) =>
  getJson<{ sessions: SessionRow[] }>(`/api/sessions${qs(opts)}`);

export { ApiError };
