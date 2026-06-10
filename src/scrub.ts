const SECRET_KEY = /token|secret|password|api[-_]?key|authorization/i;

export function scrub(
  value: unknown
): { value: unknown; count: number } {
  let count = 0;
  const done = new Map<object, unknown>();
  const inProgress = new WeakSet<object>();

  function walk(v: unknown): unknown {
    if (v === null || typeof v !== "object") return v;

    // Non-plain objects (Date/Map/Set/RegExp/TypedArray...) pass through
    // untouched; they carry no enumerable secret keys.
    const proto = Object.getPrototypeOf(v);
    if (!Array.isArray(v) && proto !== Object.prototype && proto !== null) {
      return v;
    }

    if (done.has(v)) return done.get(v); // diamond ref → same clone
    if (inProgress.has(v)) return "[circular]"; // true cycle
    inProgress.add(v);

    let clone: unknown;
    if (Array.isArray(v)) {
      clone = v.map((item) => walk(item));
    } else {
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
      clone = result;
    }

    inProgress.delete(v);
    done.set(v, clone);
    return clone;
  }

  const walked = walk(value);
  return { value: walked, count };
}
