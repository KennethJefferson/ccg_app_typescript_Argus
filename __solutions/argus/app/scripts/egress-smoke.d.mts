// Type sidecar for egress-smoke.mjs so tsc can resolve the static-scan exports
// imported by test/egress-static.test.ts. The CLI body is import.meta.main-guarded.

/** Reduce a source line to its CODE portion for host scanning (strips comments;
 *  never strips the `//` inside `://`). */
export function codeOf(ln: string): string;

/** Scan the given directory roots for external (non-loopback) http(s) host
 *  literals in code. Returns offender strings ("file:line  host"); empty = clean. */
export function scanForExternalHosts(roots: string[], exts?: string[]): string[];
