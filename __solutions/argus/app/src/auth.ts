/**
 * Authority matrix (§8.1) — pure decision module. No Hono, no I/O: api.ts
 * maps route → AuthClass and Request → AuthRequest, then calls authorize().
 *
 * Decision order (THE contract — do not reorder):
 *   0. Unknown cls → 403 unknown_class (fail closed: an api.ts route with a
 *      missing/typo'd class mapping must never default into an open class).
 *   1. health      → always ok.
 *   1b. static     → always ok (§9 SPA assets: loopback-only surface, carries
 *      no secrets, takes no token — behaves like health/read, NOT host-gated).
 *   2. Host guard  → ingest/mutate/generic require a loopback Host
 *      (127.0.0.1 | localhost | [::1] | ::1; any port; host part
 *      case-insensitive; null Host fails) REGARDLESS of token state —
 *      DNS-rebinding defense. Reads are not host-gated (in-harness agent API).
 *   3. generic     → demo=false → 403 demo_disabled; demo=true falls through
 *      to the steps below: token OFF → ok at step 4; token ON → the ingest
 *      token rules at step 5.
 *   4. Token OFF   → adminToken is THE on/off switch: ingestToken set without
 *      adminToken is a config smell and is ignored (state stays OFF).
 *      read/ingest/generic → ok; mutate → 403 mutation_disabled_no_token
 *      (v2 key change: with no token, mutation REFUSES instead of opening).
 *   5. Token ON    → presented credential = header, or query ONLY when
 *      sse=true AND cls=read (EventSource cannot set headers; the exception
 *      is self-defending here — a stray sse flag on a non-read route never
 *      elevates a query token. api.ts sets sse:true on the SSE route alone
 *      and never logs query strings — §11.5).
 *        read    admin token            → else 401 token_required
 *        mutate  admin token            → else 401 admin_token_required
 *        ingest  ingest OR admin token  → else 401 ingest_token_required
 *                (admin ⊇ ingest; ingestToken unset = single-secret mode,
 *                 ingest then requires the admin token)
 *
 * api.ts integration: pass an ABSENT header as null, never "" — "" is not
 * nullish, so it would shadow a valid SSE query token via ?? (fails closed,
 * i.e. spurious 401s rather than a bypass, but still a wiring bug).
 */
import { timingSafeEqual } from "node:crypto";

export type AuthClass = "read" | "ingest" | "mutate" | "generic" | "health" | "static";

export interface AuthRequest {
  cls: AuthClass;
  host: string | null;
  header: string | null;
  query: string | null;
  sse?: boolean;
}

export interface AuthCfg {
  adminToken: string | null;
  ingestToken: string | null;
  demo: boolean;
}

export type AuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 403; why: string };

const OK: AuthResult = { ok: true };
const refuse = (status: 401 | 403, why: string): AuthResult => ({
  ok: false,
  status,
  why,
});

const CLASSES: ReadonlySet<string> = new Set(["read", "ingest", "mutate", "generic", "health", "static"]);
const HOST_GATED: ReadonlySet<AuthClass> = new Set(["ingest", "mutate", "generic"]);
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "localhost"]);

function isLoopback(host: string | null): boolean {
  if (host === null) return false; // defensive: absent Host fails the guard
  const h = host.trim().toLowerCase();
  const bracketed = /^\[([^\]]*)\](?::\d{1,5})?$/.exec(h); // [::1] / [::1]:port
  if (bracketed) return bracketed[1] === "::1";
  if (h === "::1") return true; // bare IPv6 loopback (defensive parse)
  const m = /^([^:]+)(?::\d{1,5})?$/.exec(h); // host / host:port
  const part = m?.[1];
  // Exact host-part match: "127.0.0.1.evil.com" is NOT loopback.
  return part !== undefined && LOOPBACK_HOSTS.has(part);
}

// Constant-time token equality. timingSafeEqual requires equal lengths, so
// the length pre-check leaks only token LENGTH via timing — an accepted
// tradeoff for a loopback-bound tool with high-entropy tokens (the rigorous
// alternative is hash/HMAC both sides first). Empty or absent values never
// match: fail closed.
function tokenEq(presented: string | null, expected: string | null): boolean {
  if (!presented || !expected) return false;
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function authorize(r: AuthRequest, cfg: AuthCfg): AuthResult {
  if (!CLASSES.has(r.cls)) return refuse(403, "unknown_class");

  if (r.cls === "health") return OK;
  if (r.cls === "static") return OK; // §9 SPA assets: loopback-only, no secrets, no token

  if (HOST_GATED.has(r.cls) && !isLoopback(r.host)) {
    return refuse(403, "host_not_loopback");
  }

  if (r.cls === "generic" && !cfg.demo) return refuse(403, "demo_disabled");

  if (cfg.adminToken == null) {
    return r.cls === "mutate" ? refuse(403, "mutation_disabled_no_token") : OK;
  }

  // Query token is honored ONLY for the read class (SSE) — self-defending
  // even if api.ts ever sets sse:true on the wrong route.
  const allowQuery = r.sse === true && r.cls === "read";
  const cred = r.header ?? (allowQuery ? r.query : null);
  const isAdmin = tokenEq(cred, cfg.adminToken);

  switch (r.cls) {
    case "read":
      return isAdmin ? OK : refuse(401, "token_required");
    case "mutate":
      return isAdmin ? OK : refuse(401, "admin_token_required");
    default: // "ingest" | "generic" (post-demo-gate) — guaranteed by the
      // up-front class validation; no other value can reach this switch.
      return isAdmin || tokenEq(cred, cfg.ingestToken)
        ? OK
        : refuse(401, "ingest_token_required");
  }
}
