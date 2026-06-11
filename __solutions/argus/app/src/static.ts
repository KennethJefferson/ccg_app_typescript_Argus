/**
 * §9 static serving: resolve a request path to a file inside the built SPA
 * (web/dist), with SPA fallback to index.html for client-routed deep links.
 *
 * Security: the resolved absolute path MUST stay inside the root dir — a
 * traversal attempt (../, encoded or not) resolves outside and is refused.
 * This is loopback-only and the Host guard already ran, but defense-in-depth.
 *
 * Note on encoded separators (verified empirically against hono@4.12.25):
 *   - %2f is NOT decoded — it reaches c.req.path as the literal text "%2f", so
 *     "..%2f..%2fetc" stays a SINGLE path segment. The up-front regex catches it
 *     and returns "escape" before it can ever be reinterpreted.
 *   - %5c IS decoded to "\" — so "..%5c..%5cwin.ini" arrives as "..\..\win.ini".
 *     The literal "%5c" therefore never reaches this function, and the %5c half
 *     of the regex is effectively dead today (kept only to stay robust IF a
 *     future Hono stops decoding it). The REAL defense against the decoded
 *     backslash is the normalize() + containment check below: on Windows "\" is a
 *     path separator so the traversal resolves outside root and is refused; on
 *     POSIX "\" is a harmless literal filename char (no escape, just a 404 miss).
 * The normalize()/startsWith containment check is the load-bearing guard — do
 * NOT remove it; the regex is an early-exit convenience, not the security border.
 */
import { statSync, readFileSync } from "node:fs";
import { join, normalize, sep, extname } from "node:path";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

export interface StaticHit {
  bytes: Uint8Array;
  contentType: string;
  fallback: boolean;
}

export function resolveStatic(root: string, urlPath: string): StaticHit | null | "escape" {
  // Early exit on encoded separators (see header note). %2f is the live case
  // (Hono leaves it literal); %5c is already decoded by Hono so this half is a
  // future-proofing no-op. The containment check below is the real border.
  if (/%2f|%5c/i.test(urlPath)) return "escape";

  const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const abs = normalize(join(root, rel));
  const rootNorm = normalize(root);
  if (abs !== rootNorm && !abs.startsWith(rootNorm + sep)) return "escape";

  const ext = extname(abs).toLowerCase();
  const looksLikeAsset = ext !== "" && ext !== ".html";

  try {
    const st = statSync(abs);
    if (st.isFile()) {
      return {
        bytes: new Uint8Array(readFileSync(abs)),
        contentType: MIME[ext] ?? "application/octet-stream",
        fallback: false,
      };
    }
  } catch { /* fall through */ }

  if (looksLikeAsset) return null;

  try {
    const idx = join(rootNorm, "index.html");
    return { bytes: new Uint8Array(readFileSync(idx)), contentType: MIME[".html"]!, fallback: true };
  } catch {
    return null;
  }
}
