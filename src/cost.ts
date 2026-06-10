import type { ArgusDb } from "./db";

export interface PricingRow {
  pattern: string;
  provider: string | null;
  match_kind: "exact" | "prefix";
  in_per_mtok: number;
  out_per_mtok: number;
  cache_r_per_mtok: number;
  cache_w_per_mtok: number;
  context_window: number | null;
}

// Variant markers that require an explicit pricing row — prefix fallthrough is blocked.
// Matches: [NNNm] context variants, -thinking suffix, -YYYYMMDD date-pinned suffix.
const VARIANT_RE = /(\[\d+m\]$|-thinking$|-\d{8}$)/;

export function seedPricing(db: ArgusDb, rows: PricingRow[]): void {
  const stmt = db.raw.prepare(
    // ISO-8601 updated_at: this column is served verbatim by GET /api/pricing,
    // so it must use the API date format ("YYYY-MM-DDTHH:MM:SS.SSSZ", same
    // strftime as events.received_at) — datetime('now') is not ISO.
    `INSERT OR REPLACE INTO model_pricing
       (pattern, provider, match_kind, in_per_mtok, out_per_mtok,
        cache_r_per_mtok, cache_w_per_mtok, context_window, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`
  );
  for (const r of rows) {
    stmt.run(r.pattern, r.provider, r.match_kind, r.in_per_mtok, r.out_per_mtok,
             r.cache_r_per_mtok, r.cache_w_per_mtok, r.context_window ?? null);
  }
}

export function lookupPricing(
  db: ArgusDb,
  provider: string | null,
  modelId: string
): PricingRow | null {
  // 1. Exact match — provider scope: NULL provider row matches any, null arg matches any
  const exactRow = db.raw.query<PricingRow, [string, string | null, string | null]>(
    `SELECT pattern, provider, match_kind, in_per_mtok, out_per_mtok,
            cache_r_per_mtok, cache_w_per_mtok, context_window
     FROM model_pricing
     WHERE pattern = ? AND match_kind = 'exact'
       AND (provider IS NULL OR ? IS NULL OR provider = ?)`
  ).get(modelId, provider, provider);

  if (exactRow) return exactRow;

  // 2. Variant guard: if modelId carries a variant marker, only an exact row satisfies it.
  //    Prefix fallthrough is blocked to prevent [1m] models pricing at base rates (§7).
  if (VARIANT_RE.test(modelId)) return null;

  // 3. Prefix candidates — fetch all prefix rows in provider scope, filter via startsWith in JS
  const prefixRows = db.raw.query<PricingRow, [string | null, string | null]>(
    `SELECT pattern, provider, match_kind, in_per_mtok, out_per_mtok,
            cache_r_per_mtok, cache_w_per_mtok, context_window
     FROM model_pricing
     WHERE match_kind = 'prefix'
       AND (provider IS NULL OR ? IS NULL OR provider = ?)`
  ).all(provider, provider);

  // Filter to rows whose pattern is a prefix of modelId, then pick longest match
  let best: PricingRow | null = null;
  for (const row of prefixRows) {
    if (modelId.startsWith(row.pattern)) {
      if (!best || row.pattern.length > best.pattern.length) {
        best = row;
      }
    }
  }
  return best;
}

export interface CostResult {
  cost_usd: number;
  cost_source: "computed";
}

export interface UnpricedResult {
  cost_usd: null;
  cost_source: "unpriced";
}

export function computeCost(
  db: ArgusDb,
  provider: string | null,
  modelId: string,
  usage: { input: number; output: number; cache_read: number; cache_write: number }
): CostResult | UnpricedResult {
  const pricing = lookupPricing(db, provider, modelId);
  if (!pricing) return { cost_usd: null, cost_source: "unpriced" };

  const cost_usd =
    (usage.input       * pricing.in_per_mtok      +
     usage.output      * pricing.out_per_mtok      +
     usage.cache_read  * pricing.cache_r_per_mtok  +
     usage.cache_write * pricing.cache_w_per_mtok) / 1_000_000;

  return { cost_usd, cost_source: "computed" };
}

export function unpricedModels(db: ArgusDb): string[] {
  const rows = db.raw.query<{ model: string }, []>(
    `SELECT DISTINCT model FROM events WHERE cost_source = 'unpriced' AND model IS NOT NULL`
  ).all();
  return rows.map((r) => r.model);
}
