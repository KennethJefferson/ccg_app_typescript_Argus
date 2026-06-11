import type { ArgusDb } from "./db";
import type { Writer } from "./writer";
import { EnvelopeSchema } from "./types";
import { scrub } from "./scrub";
import { capPayload } from "./caps";

export interface IngestResult {
  accepted: number;
  rejected: number;
  dropped: number;
  backpressure: boolean;
  errors: string[];
}

export interface PipelineCfg {
  redactContent: boolean;
}

const MAX_ERRORS = 20;

export function makePipeline(
  db: ArgusDb,
  writer: Writer,
  cfg: PipelineCfg
): { ingest(raw: unknown[]): IngestResult } {
  return {
    // NOTE(Plan 2): large tailer replays should chunk their ingest() calls — one call holds
    // the whole batch in memory and a single backpressure hit drops the remainder.
    ingest(raw: unknown[]): IngestResult {
      const result: IngestResult = { accepted: 0, rejected: 0, dropped: 0, backpressure: false, errors: [] };
      let errorOverflow = 0;
      const pushErr = (msg: string) => {
        if (result.errors.length < MAX_ERRORS) result.errors.push(msg);
        else errorOverflow++;
      };
      let scrubTotal = 0;

      for (let i = 0; i < raw.length; i++) {
        // Step 1: schema validation
        const parsed = EnvelopeSchema.safeParse(raw[i]);
        if (!parsed.success) {
          result.rejected++;
          const firstIssue = parsed.error.issues[0];
          pushErr(`[${i}] ${firstIssue?.message ?? "invalid"}`);
          continue;
        }

        const e = parsed.data;

        // Step 2: ts normalization to fixed-form ISO-8601 UTC (src/order.ts precondition).
        // In-place mutation is safe: `e` is zod's parsed output object; the caller's raw
        // array is never touched (documented contract).
        const t = Date.parse(e.ts);
        if (!Number.isFinite(t)) {
          result.rejected++;
          pushErr(`[${i}] ts unparseable`);
          continue;
        }
        e.ts = new Date(t).toISOString();

        // Step 3: content policy
        if (cfg.redactContent) {
          // §11.3: drop BODIES, never IDENTITY — natKeyOf (election) reads message.id /
          // responseId / id; wiping them quarantines every usage row and zeroes spend.
          const p = e.payload as any;
          // string|number only — an object-valued "id" would smuggle a body through redaction
          const idOk = (v: unknown) => typeof v === "string" || typeof v === "number";
          const redacted: Record<string, unknown> = { __redacted: true, keys: Object.keys(e.payload).length };
          if (idOk(p?.message?.id)) redacted.message = { id: p.message.id };
          if (idOk(p?.responseId)) redacted.responseId = p.responseId;
          if (idOk(p?.id)) redacted.id = p.id;
          if (idOk(p?.call_id)) redacted.call_id = p.call_id;   // tool pairing survives too (§4.3 pairing rule)
          e.payload = redacted;
        } else {
          // scrub BEFORE cap (security-load-bearing order)
          const scrubResult = scrub(e.payload);
          scrubTotal += scrubResult.count;
          const scrubbed = scrubResult.value;
          const payloadObj =
            scrubbed !== null && typeof scrubbed === "object" && !Array.isArray(scrubbed)
              ? (scrubbed as Record<string, unknown>)
              : { value: scrubbed };
          e.payload = capPayload(payloadObj);
        }

        // Step 4: enqueue
        const ok = writer.enqueue(e);
        if (!ok) {
          result.backpressure = true;
          result.dropped = raw.length - i;                       // triggering item counts too
          pushErr(`backpressure: ${result.dropped} item${result.dropped === 1 ? "" : "s"} dropped`);
          break;
        }

        result.accepted++;
      }

      if (errorOverflow > 0) result.errors.push(`... and ${errorOverflow} more`);
      if (scrubTotal > 0) db.bumpCounter("scrubbed_values", scrubTotal);
      return result;
    },
  };
}
