import { closeSync, openSync, readSync, fstatSync } from "node:fs";
import { createHash } from "node:crypto";

export interface ReadCursor { offset: number; headSha: string | null; size: number }
export interface ReadOut {
  lines: { text: string; byteOffset: number }[];
  newOffset: number; newSize: number; headSha: string | null;
  reread: boolean; oversize: number;
}

const sha256 = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

/** §3.3 incremental read. Never throws on fs races (file vanished → empty result).
 *  Identity check: size shrink OR first-1k sha mismatch → reread:true and NOTHING read —
 *  the caller invalidates (tail/state.invalidateFileRows) and calls again from offset 0.
 *  A line whose byte length exceeds maxLineBytes is skipped + counted (the offset still
 *  advances past it) — it is never accumulated in memory (we stream in 64k chunks and
 *  discard while in skip-mode). Partial trailing line (no \n) is NOT consumed. */
export function readIncremental(path: string, cur: ReadCursor, maxLineBytes: number): ReadOut {
  let fd: number;
  try { fd = openSync(path, "r"); } catch {
    return { lines: [], newOffset: cur.offset, newSize: cur.size, headSha: cur.headSha, reread: false, oversize: 0 };
  }
  try {
    const st = fstatSync(fd);
    // head SHA for the NEXT cursor: first min(1024, size) bytes of the current file.
    const head = new Uint8Array(Math.min(1024, st.size));
    if (head.length > 0) readSync(fd, head, 0, head.length, 0);
    const headSha = head.length > 0 ? sha256(head) : null;
    // Rewrite check: compare against the PREVIOUSLY-hashed prefix length (min(1024, cur.size)),
    // not the current length — an append-only file that grows while still < 1024 bytes must NOT
    // trip a false reread (its stored head was hashed over fewer bytes). For an append-only file
    // the first min(1024, cur.size) bytes are byte-identical to what cur.headSha covered.
    if (cur.offset > 0 && cur.headSha !== null) {
      const cmpLen = Math.min(1024, cur.size, st.size);
      const cmpBuf = new Uint8Array(cmpLen);
      if (cmpLen > 0) readSync(fd, cmpBuf, 0, cmpLen, 0);
      const cmpSha = cmpLen > 0 ? sha256(cmpBuf) : null;
      if (st.size < cur.size || cmpSha !== cur.headSha) {
        return { lines: [], newOffset: cur.offset, newSize: cur.size, headSha: cur.headSha, reread: true, oversize: 0 };
      }
    }
    const lines: { text: string; byteOffset: number }[] = [];
    let oversize = 0;
    let pos = cur.offset;
    let lineStart = pos;
    let acc: Buffer[] = [];
    let accBytes = 0;
    let skipping = false;
    const chunk = Buffer.alloc(64 * 1024);
    while (pos < st.size) {
      const n = readSync(fd, chunk, 0, chunk.length, pos);
      if (n <= 0) break;
      let from = 0;
      for (let i = 0; i < n; i++) {
        if (chunk[i] !== 0x0a) continue;
        const segment = chunk.subarray(from, i);
        if (!skipping && accBytes + segment.length <= maxLineBytes) {
          acc.push(Buffer.from(segment));
          const text = Buffer.concat(acc).toString("utf8").replace(/\r$/, "");
          if (text.length > 0) lines.push({ text, byteOffset: lineStart });
        } else {
          oversize++;
        }
        acc = []; accBytes = 0; skipping = false;
        from = i + 1;
        lineStart = pos + i + 1;
      }
      const rest = chunk.subarray(from, n);
      if (accBytes + rest.length > maxLineBytes) { skipping = true; acc = []; accBytes = maxLineBytes + 1; }
      else if (!skipping && rest.length > 0) { acc.push(Buffer.from(rest)); accBytes += rest.length; }
      pos += n;
    }
    const consumed = lineStart; // up to (and incl.) the last \n
    return { lines, newOffset: consumed, newSize: st.size, headSha, reread: false, oversize };
  } finally { closeSync(fd); }
}
