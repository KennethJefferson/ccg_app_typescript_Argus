/**
 * §9 static serving: resolve a request path to a file inside the built SPA
 * (web/dist), with SPA fallback to index.html for client-routed deep links.
 *
 * Security: the resolved absolute path MUST stay inside the root dir — a
 * traversal attempt (../, encoded or not) resolves outside and is refused.
 * This is loopback-only and the Host guard already ran, but defense-in-depth.
 *
 * Note on encoded separators: Hono's c.req.path does NOT decode %2f/%5c (verified
 * against hono@4.12 — they arrive as literal text, so a single segment like
 * "..%2f..%2fetc" never reaches the filesystem with real separators). We still
 * reject any encoded separator up front so a future decoding change can't widen
 * the surface — the traversal is then a deterministic 403, not a happens-to-miss
 * 404. Containment via normalize() is the backstop for literal "../" segments.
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
};

export interface StaticHit {
  bytes: Uint8Array;
  contentType: string;
  fallback: boolean;
}

export function resolveStatic(root: string, urlPath: string): StaticHit | null | "escape" {
  // Defense-in-depth: reject encoded path separators outright (see header note).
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
