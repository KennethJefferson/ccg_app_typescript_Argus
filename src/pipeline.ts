import type { ArgusDb } from "./db";
import type { Writer } from "./writer";
import { EnvelopeSchema } from "./types";
import { scrub } from "./scrub";
import { capPayload } from "./caps";

export interface IngestResult {
  accepted: number;
  rejected: number;
  backpressure: boolean;
  errors: string[];
}

export interface PipelineCfg {
  redactContent: boolean;
}

export function makePipeline(
  db: ArgusDb,
  writer: Writer,
  cfg: PipelineCfg
): { ingest(raw: unknown[]): IngestResult } {
  return {
    ingest(raw: unknown[]): IngestResult {
      const result: IngestResult = { accepted: 0, rejected: 0, backpressure: false, errors: [] };

      for (let i = 0; i < raw.length; i++) {
        // Step 1: schema validation
        const parsed = EnvelopeSchema.safeParse(raw[i]);
        if (!parsed.success) {
          result.rejected++;
          const firstIssue = parsed.error.issues[0];
          result.errors.push(`[${i}] ${firstIssue?.message ?? "invalid"}`);
          continue;
        }

        const e = parsed.data;

        // Step 2: ts normalization
        const t = Date.parse(e.ts);
        if (!Number.isFinite(t)) {
          result.rejected++;
          result.errors.push(`[${i}] ts unparseable`);
          continue;
        }
        e.ts = new Date(t).toISOString();

        // Step 3: content policy
        if (cfg.redactContent) {
          const keyCount = Object.keys(e.payload).length;
          e.payload = { __redacted: true, keys: keyCount };
        } else {
          // scrub BEFORE cap (security-load-bearing order)
          const scrubResult = scrub(e.payload);
          if (scrubResult.count > 0) {
            db.bumpCounter("scrubbed_values", scrubResult.count);
          }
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
          const remaining = raw.length - i - 1;
          if (remaining > 0) {
            result.errors.push(`backpressure: ${remaining} items dropped`);
          }
          break;
        }

        result.accepted++;
      }

      return result;
    },
  };
}
