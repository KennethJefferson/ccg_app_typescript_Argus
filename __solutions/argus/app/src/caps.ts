export const CAPS = {
  text: 32_000,
  args: 16_000,
  results: 32_000,
  batch: 4 * 1024 * 1024,
} as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Byte-aware truncation. The returned string is content (≤ maxBytes bytes)
 * PLUS a ~25-byte "…[truncated N bytes]" suffix — the cap is approximate by design.
 */
export function truncateToBytes(s: string, maxBytes: number): string {
  if (maxBytes <= 0) throw new RangeError("maxBytes must be > 0");
  const encoded = encoder.encode(s);
  if (encoded.length <= maxBytes) return s;

  // Back off from maxBytes to avoid splitting a multibyte char.
  // A continuation byte is (b & 0xC0) === 0x80 — walk back max 3 steps.
  let cut = maxBytes;
  for (let i = 0; i < 3; i++) {
    if (cut === 0) break;
    if (((encoded[cut] ?? 0) & 0xc0) !== 0x80) break;
    cut--;
  }

  const kept = encoded.subarray(0, cut);
  const trimmed = decoder.decode(kept);
  const dropped = encoded.length - cut;
  return `${trimmed}…[truncated ${dropped} bytes]`;
}

const TEXT_KEYS = new Set(["prompt", "content", "text", "message"]);
const ARGS_KEYS = new Set(["tool_input", "args", "input"]);
const RESULTS_KEYS = new Set(["tool_response", "result", "output"]);

export function capPayload(
  payload: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const key of Object.keys(payload)) {
    const val = payload[key];

    if (TEXT_KEYS.has(key)) {
      out[key] = typeof val === "string" ? truncateToBytes(val, CAPS.text) : val;
    } else if (ARGS_KEYS.has(key)) {
      if (typeof val === "string") {
        out[key] = truncateToBytes(val, CAPS.args);
      } else if (val !== null && typeof val === "object") {
        let json: string;
        try {
          json = JSON.stringify(val)!;
        } catch {
          out[key] = { __truncated: true, head: "[unserializable]" };
          continue;
        }
        if (encoder.encode(json).length > CAPS.args) {
          out[key] = { __truncated: true, head: truncateToBytes(json, CAPS.args) };
        } else {
          out[key] = val;
        }
      } else {
        out[key] = val;
      }
    } else if (RESULTS_KEYS.has(key)) {
      out[key] = typeof val === "string" ? truncateToBytes(val, CAPS.results) : val;
    } else {
      out[key] = val;
    }
  }

  return out;
}
