/**
 * Demo fleet seeder: posts a scripted set of sessions via the REAL ingest routes.
 * Run standalone: ARGUS_URL=http://127.0.0.1:27487 bun scripts/seed-demo.ts
 * (ARGUS_URL env var optional; defaults to http://127.0.0.1:27487)
 *
 * Exports seedDemo(baseUrl) → { posted, sessions, perSession } for use in e2e tests.
 *
 * Sessions and their expected statuses:
 *   demo-cc-1  (CC, web-shop)    → needs_you  (unresolved permission_request)
 *   demo-cc-2  (CC, argus-dev)   → working    (subagent tree, recent activity)
 *   demo-pi-1  (PI, data-pipeline) → idle     (heartbeat 10s ago, activity 3min ago)
 *
 * Note on demo gap event: /api/snapshot gaps come from the GAPS TABLE (openGaps),
 * not from gap kind events. Posting a kind="gap" envelope here adds it to the
 * timeline only (not the gaps table). That's intentional for demo purposes.
 */

const DEFAULT_BASE_URL = "http://127.0.0.1:27487";

// ─────────────────────────── helpers ─────────────────────────────────

/** ISO string offset from now by deltaMs (negative = past). */
function ago(deltaMs: number): string {
  return new Date(Date.now() - deltaMs).toISOString();
}

const SEC = 1000;
const MIN = 60 * SEC;

/** POST a single event to /api/ingest/cc (raw hook or envelope shape). */
async function postCc(baseUrl: string, body: Record<string, unknown>): Promise<void> {
  const r = await fetch(`${baseUrl}/api/ingest/cc`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok && r.status !== 202) throw new Error(`/api/ingest/cc ${r.status}: ${await r.text()}`);
}

/** POST a batch to /api/ingest/pi (envelope batch: { events: [...] }). */
async function postPi(
  baseUrl: string,
  events: Record<string, unknown>[]
): Promise<void> {
  const r = await fetch(`${baseUrl}/api/ingest/pi`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ events }),
  });
  if (!r.ok && r.status !== 202) throw new Error(`/api/ingest/pi ${r.status}: ${await r.text()}`);
}

// ─────────────────────────── session builders ─────────────────────────

/**
 * demo-cc-1: CC session "web-shop" — realistic ~30-event flow.
 * Ends with an unresolved PermissionRequest → status: needs_you (confirmed).
 * All events use raw CC hook shape (no `kind` property) so wrapRawCcHook fires.
 */
async function seedCc1(baseUrl: string): Promise<number> {
  const sid = "demo-cc-1";
  const cwd = "C:/p/web-shop";
  let posted = 0;

  const hook = async (hookBody: Record<string, unknown>): Promise<void> => {
    await postCc(baseUrl, { session_id: sid, cwd, ...hookBody });
    posted++;
  };

  // session_start ~10 min ago
  await hook({ hook_event_name: "SessionStart", ts: ago(10 * MIN) });

  // user_prompt + assistant_message pair 1 — envelope shape WITH kind (goes through pipeline directly)
  await postCc(baseUrl, {
    source: "cc",
    session_id: sid,
    kind: "user_prompt",
    ts: ago(9 * MIN + 30 * SEC),
    name: "",
    cwd,
    source_app: "web-shop",
    payload: { text: "Let's add a checkout page" },
    usage: {},
    ingest_path: "hook",
  });
  posted++;

  // assistant_message with usage + model + message.id (for election keying)
  await postCc(baseUrl, {
    source: "cc",
    session_id: sid,
    kind: "assistant_message",
    ts: ago(9 * MIN),
    model: "claude-fable-5",
    name: "",
    cwd,
    source_app: "web-shop",
    payload: {
      message: { id: "msg-cc1-001", role: "assistant" },
      id: "msg-cc1-001",
    },
    usage: { input: 1200, output: 450, cache_read: 800, cache_write: 0 },
    ingest_path: "hook",
  });
  posted++;

  // PreToolUse / PostToolUse pairs
  const toolPairs: Array<{ name: string; id: string; tsStart: number; tsEnd: number }> = [
    { name: "Bash",     id: "tool-cc1-001", tsStart: 8 * MIN + 30 * SEC, tsEnd: 8 * MIN },
    { name: "Read",     id: "tool-cc1-002", tsStart: 7 * MIN + 30 * SEC, tsEnd: 7 * MIN },
    { name: "Edit",     id: "tool-cc1-003", tsStart: 6 * MIN + 30 * SEC, tsEnd: 6 * MIN },
    { name: "Bash",     id: "tool-cc1-004", tsStart: 5 * MIN + 30 * SEC, tsEnd: 5 * MIN },
    { name: "Write",    id: "tool-cc1-005", tsStart: 4 * MIN + 30 * SEC, tsEnd: 4 * MIN },
    { name: "Glob",     id: "tool-cc1-006", tsStart: 3 * MIN + 30 * SEC, tsEnd: 3 * MIN },
  ];

  for (const t of toolPairs) {
    // PreToolUse → raw hook shape
    await hook({
      hook_event_name: "PreToolUse",
      tool_name: t.name,
      tool_use_id: t.id,
      ts: ago(t.tsStart),
    });
    // PostToolUse → raw hook shape
    await hook({
      hook_event_name: "PostToolUse",
      tool_name: t.name,
      tool_use_id: t.id,
      ts: ago(t.tsEnd),
    });
  }

  // Second assistant_message with usage
  await postCc(baseUrl, {
    source: "cc",
    session_id: sid,
    kind: "assistant_message",
    ts: ago(2 * MIN + 30 * SEC),
    model: "claude-fable-5",
    name: "",
    cwd,
    source_app: "web-shop",
    payload: {
      message: { id: "msg-cc1-002", role: "assistant" },
      id: "msg-cc1-002",
    },
    usage: { input: 2100, output: 720, cache_read: 1400, cache_write: 200 },
    ingest_path: "hook",
  });
  posted++;

  // Another tool pair
  await hook({
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_use_id: "tool-cc1-007",
    ts: ago(2 * MIN),
  });
  await hook({
    hook_event_name: "PostToolUse",
    tool_name: "Bash",
    tool_use_id: "tool-cc1-007",
    ts: ago(1 * MIN + 45 * SEC),
  });

  // PermissionRequest ~30s ago, NO decision after it → needs_you (confirmed)
  // The permission_request must have a tool_use_id with NO matching tool_end or
  // permission_decision following it.
  await hook({
    hook_event_name: "PermissionRequest",
    tool_name: "Bash",
    tool_use_id: "tool-cc1-perm",
    notification_type: "permission_prompt",
    ts: ago(30 * SEC),
  });

  return posted;
}

/**
 * demo-cc-2: CC session "argus-dev" — subagent tree.
 * SessionStart → SubagentStart → tool flow → SubagentStop → assistant_messages.
 * Last event ~5s ago → status: working.
 */
async function seedCc2(baseUrl: string): Promise<number> {
  const sid = "demo-cc-2";
  const cwd = "C:/p/argus-dev";
  let posted = 0;

  const hook = async (hookBody: Record<string, unknown>): Promise<void> => {
    await postCc(baseUrl, { session_id: sid, cwd, ...hookBody });
    posted++;
  };

  const env = async (envBody: Record<string, unknown>): Promise<void> => {
    await postCc(baseUrl, {
      source: "cc",
      session_id: sid,
      cwd,
      source_app: "argus-dev",
      name: "",
      payload: {},
      usage: {},
      ingest_path: "hook",
      ...envBody,
    });
    posted++;
  };

  await hook({ hook_event_name: "SessionStart", ts: ago(8 * MIN) });

  // SubagentStart (envelope shape with agent_id)
  await env({
    kind: "subagent_start",
    agent_id: "agent-A",
    ts: ago(7 * MIN + 30 * SEC),
    payload: { agent_id: "agent-A", type: "subagent" },
  });

  // Tool flow inside the subagent
  await hook({
    hook_event_name: "PreToolUse",
    tool_name: "Glob",
    tool_use_id: "tool-cc2-001",
    ts: ago(7 * MIN),
  });
  await hook({
    hook_event_name: "PostToolUse",
    tool_name: "Glob",
    tool_use_id: "tool-cc2-001",
    ts: ago(6 * MIN + 45 * SEC),
  });
  await hook({
    hook_event_name: "PreToolUse",
    tool_name: "Read",
    tool_use_id: "tool-cc2-002",
    ts: ago(6 * MIN + 30 * SEC),
  });
  await hook({
    hook_event_name: "PostToolUse",
    tool_name: "Read",
    tool_use_id: "tool-cc2-002",
    ts: ago(6 * MIN),
  });

  // assistant_message with usage + message.id (elected money)
  await env({
    kind: "assistant_message",
    agent_id: "agent-A",
    model: "claude-fable-5",
    ts: ago(5 * MIN + 30 * SEC),
    payload: {
      message: { id: "msg-cc2-001", role: "assistant" },
      id: "msg-cc2-001",
    },
    usage: { input: 3200, output: 580, cache_read: 2100, cache_write: 400 },
  });

  // More tool use
  await hook({
    hook_event_name: "PreToolUse",
    tool_name: "Edit",
    tool_use_id: "tool-cc2-003",
    ts: ago(5 * MIN),
  });
  await hook({
    hook_event_name: "PostToolUse",
    tool_name: "Edit",
    tool_use_id: "tool-cc2-003",
    ts: ago(4 * MIN + 30 * SEC),
  });

  // SubagentStop
  await env({
    kind: "subagent_stop",
    agent_id: "agent-A",
    ts: ago(4 * MIN),
    payload: { agent_id: "agent-A" },
  });

  // Continued activity from main session
  await env({
    kind: "user_prompt",
    ts: ago(3 * MIN),
    payload: { text: "Continue with the API implementation" },
  });

  // Second assistant_message (main session, elected money)
  await env({
    kind: "assistant_message",
    model: "claude-fable-5",
    ts: ago(2 * MIN),
    payload: {
      message: { id: "msg-cc2-002", role: "assistant" },
      id: "msg-cc2-002",
    },
    usage: { input: 4100, output: 890, cache_read: 3200, cache_write: 600 },
  });

  // Tool use with last event ~5s ago → working
  await hook({
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_use_id: "tool-cc2-004",
    ts: ago(1 * MIN),
  });
  await hook({
    hook_event_name: "PostToolUse",
    tool_name: "Bash",
    tool_use_id: "tool-cc2-004",
    ts: ago(5 * SEC),
  });

  return posted;
}

/**
 * demo-pi-1: PI session "data-pipeline" — full envelope batch via /api/ingest/pi.
 * Includes heartbeat 10s ago, last real activity 3min ago → status: idle.
 *
 * Also posts one gap event (kind="gap") on the timeline — shows in events only,
 * NOT in /api/snapshot gaps (those come from the GAPS TABLE via openGaps).
 */
async function seedPi1(baseUrl: string): Promise<number> {
  const sid = "demo-pi-1";
  let seq = 1;
  let posted = 0;

  const ev = (body: Record<string, unknown>): Record<string, unknown> => ({
    source: "pi",
    session_id: sid,
    source_app: "data-pipeline",
    name: "",
    payload: {},
    usage: {},
    seq: seq++,
    ...body,
  });

  // Batch 1: main session flow
  const batch1: Record<string, unknown>[] = [
    ev({ kind: "session_start", ts: ago(15 * MIN), payload: { version: "1.0" } }),
    ev({ kind: "turn_start", ts: ago(14 * MIN + 30 * SEC) }),
    // assistant_message with full usage + cost_usd reported + responseId for election
    ev({
      kind: "assistant_message",
      model: "claude-sonnet-4-6",
      ts: ago(14 * MIN),
      payload: {
        responseId: "resp-pi1-001",
        role: "assistant",
      },
      usage: {
        input: 1500,
        output: 320,
        cache_read: 900,
        cache_write: 0,
        cost_usd: 0.0075,   // reported: cost_usd pre-computed by PI collector
        cost_source: "reported",
      },
    }),
    // tool_start (mapped kind from tool_call)
    ev({
      kind: "tool_start",
      ts: ago(13 * MIN + 30 * SEC),
      name: "fetch_data",
      payload: { call_id: "call-pi1-001", tool: "fetch_data", args: { url: "https://api.example.com/data" } },
    }),
    // tool_end (mapped kind from tool_result)
    ev({
      kind: "tool_end",
      ts: ago(13 * MIN),
      name: "fetch_data",
      payload: { call_id: "call-pi1-001", status: "ok", result: { rows: 1024 } },
    }),
    // Second tool pair
    ev({
      kind: "tool_start",
      ts: ago(12 * MIN + 30 * SEC),
      name: "write_output",
      payload: { call_id: "call-pi1-002", tool: "write_output" },
    }),
    ev({
      kind: "tool_end",
      ts: ago(12 * MIN),
      name: "write_output",
      payload: { call_id: "call-pi1-002", status: "ok" },
    }),
    // Second assistant_message with usage + reported cost
    ev({
      kind: "assistant_message",
      model: "claude-sonnet-4-6",
      ts: ago(11 * MIN),
      payload: {
        responseId: "resp-pi1-002",
        role: "assistant",
      },
      usage: {
        input: 2800,
        output: 610,
        cache_read: 1800,
        cache_write: 300,
        cost_usd: 0.0145,
        cost_source: "reported",
      },
    }),
    ev({ kind: "turn_end", ts: ago(10 * MIN + 30 * SEC) }),
  ];

  await postPi(baseUrl, batch1);
  posted += batch1.length;

  // Batch 2: last real activity ~3min ago + heartbeat ~10s ago → idle
  const batch2: Record<string, unknown>[] = [
    ev({ kind: "turn_start", ts: ago(4 * MIN) }),
    ev({
      kind: "assistant_message",
      model: "claude-sonnet-4-6",
      ts: ago(3 * MIN + 30 * SEC),
      payload: {
        responseId: "resp-pi1-003",
        role: "assistant",
      },
      usage: {
        input: 800,
        output: 140,
        cache_read: 600,
        cache_write: 0,
        cost_usd: 0.0039,
        cost_source: "reported",
      },
    }),
    ev({ kind: "turn_end", ts: ago(3 * MIN) }),  // last real activity ~3min ago
    // heartbeat ~10s ago → heartbeatFreshMs ~10s < 60s threshold → liveness alive
    ev({ kind: "heartbeat", ts: ago(10 * SEC), name: "alive" }),
  ];

  await postPi(baseUrl, batch2);
  posted += batch2.length;

  // Gap event: posted as kind="gap" envelope — appears in timeline only (not GAPS TABLE).
  // /api/snapshot gaps come from openGaps(db) which reads the GAPS TABLE; this demo gap
  // event only shows up in /api/sessions/demo-pi-1/events timeline.
  const gapFromTs = ago(6 * MIN);
  const gapToTs = ago(5 * MIN);
  const gapEvent: Record<string, unknown> = ev({
    kind: "gap",
    ts: gapToTs,
    name: "demo_blind_window",
    payload: {
      reason: "demo_blind_window",
      from_ts: gapFromTs,
      to_ts: gapToTs,
    },
  });
  await postPi(baseUrl, [gapEvent]);
  posted++;

  return posted;
}

// ─────────────────────────── main export ─────────────────────────────

export async function seedDemo(
  baseUrl: string
): Promise<{ posted: number; sessions: string[]; perSession: Record<string, number> }> {
  const perSession: Record<string, number> = {
    "demo-cc-1": await seedCc1(baseUrl),
    "demo-cc-2": await seedCc2(baseUrl),
    "demo-pi-1": await seedPi1(baseUrl),
  };
  const posted = Object.values(perSession).reduce((a, b) => a + b, 0);

  return {
    posted,
    sessions: Object.keys(perSession),
    perSession,
  };
}

// ─────────────────────────── main block ──────────────────────────────

if (import.meta.main) {
  const baseUrl = process.env.ARGUS_URL ?? DEFAULT_BASE_URL;
  console.log(`\nSeed-Demo → ${baseUrl}\n`);

  try {
    const result = await seedDemo(baseUrl);

    const expected: Record<string, string> = {
      "demo-cc-1": "needs_you",
      "demo-cc-2": "working",
      "demo-pi-1": "idle",
    };

    console.log("Sessions seeded:");
    console.log("─────────────────────────────────────────────────");
    console.log("  Session        Expected Status  Events Posted");
    console.log("─────────────────────────────────────────────────");
    for (const sid of result.sessions) {
      const status = expected[sid] ?? "?";
      const n = result.perSession[sid] ?? 0;
      console.log(`  ${sid.padEnd(14)} ${status.padEnd(16)} ${String(n).padStart(4)}`);
    }
    console.log("─────────────────────────────────────────────────");
    console.log(`  Total events posted: ${result.posted}`);
    console.log();
    console.log("Notes:");
    console.log("  demo-cc-1  → needs_you (unresolved PermissionRequest ~30s ago)");
    console.log("  demo-cc-2  → working   (last tool_end ~5s ago; valid ~55s after seeding,");
    console.log("               then decays to idle/done as the activity window lapses)");
    console.log("  demo-pi-1  → idle      (heartbeat 10s ago, last activity 3min ago;");
    console.log("               heartbeat decays ~50s after seeding → status drifts to done)");
    console.log("  gap event  → timeline only (not in /api/snapshot gaps table)");
    console.log();
  } catch (err) {
    console.error("Seed failed:", err);
    process.exit(1);
  }
}
