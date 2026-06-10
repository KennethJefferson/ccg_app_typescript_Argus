const SECRET_KEY = /token|secret|password|api[-_]?key|authorization/i;

export function scrub(
  value: unknown
): { value: unknown; count: number } {
  let count = 0;
  const seen = new WeakSet<object>();

  function walk(v: unknown): unknown {
    if (v === null || typeof v !== "object") return v;

    if (seen.has(v as object)) return "[circular]";
    seen.add(v as object);

    if (Array.isArray(v)) {
      return v.map((item) => walk(item));
    }

    const obj = v as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(obj)) {
      if (SECRET_KEY.test(key)) {
        result[key] = "***";
        count++;
      } else {
        result[key] = walk(obj[key]);
      }
    }
    return result;
  }

  const walked = walk(value);
  return { value: walked, count };
}
