import { z } from "zod";

export const KINDS = [
  "session_start","session_end","agent_start","agent_end","turn_start","turn_end",
  "user_prompt","assistant_message","thinking","tool_start","tool_end",
  "permission_request","permission_decision","notification","stop",
  "subagent_start","subagent_stop","task_update","compaction","model_change",
  "branch_nav","error","heartbeat","custom","gap",
] as const;
export type Kind = (typeof KINDS)[number];

// §6.1: activity = everything except liveness/markers/attention-prompts
export const ACTIVITY_KINDS: ReadonlySet<Kind> = Object.freeze(
  new Set(KINDS.filter((k): k is Kind => !["heartbeat","gap","notification"].includes(k)))
);

export const UsageSchema = z.object({
  input: z.number().int().nonnegative().default(0),
  output: z.number().int().nonnegative().default(0),
  cache_read: z.number().int().nonnegative().default(0),
  cache_write: z.number().int().nonnegative().default(0),
  cost_usd: z.number().nullable().default(null),
  cost_source: z.enum(["reported","computed","unpriced"]).nullable().default(null),
}).default({});

export const EnvelopeSchema = z.object({
  event_id: z.string().uuid().default(() => crypto.randomUUID()),
  schema_version: z.literal(1).default(1),
  source: z.enum(["cc","pi"]),
  source_app: z.string().default(""),
  session_id: z.string().min(1),
  agent_id: z.string().nullable().default(null),
  parent_agent_id: z.string().nullable().default(null),
  seq: z.number().int().positive().nullable().default(null),
  ts: z.string().min(1),                       // ISO-8601; normalize/validate in pipeline
  kind: z.enum(KINDS),
  name: z.string().default(""),
  payload: z.record(z.unknown()).default({}),
  model: z.string().nullable().default(null),
  provider: z.string().nullable().default(null),
  cwd: z.string().default(""),
  usage: UsageSchema,
  ingest_path: z.enum(["hook","ext","tail"]).default("hook"),
});
export type Envelope = z.infer<typeof EnvelopeSchema>;

// NOTE: a batch-level IngestBatchSchema used to live here; removed as
// production-dead. The ingest routes (api.ts) hand-roll the {events:[...]}
// unwrap ON PURPOSE: z.array(EnvelopeSchema) is all-or-nothing, which would
// reject a whole batch over one bad item — the §8 contract is per-item
// accounting ({accepted, rejected}), enforced by the pipeline's per-item parse.

export type SessionStatus = "needs_you"|"working"|"idle"|"done"|"error"|"unknown";
