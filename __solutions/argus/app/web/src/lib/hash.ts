/** Deterministic FNV-1a hash → an OKLCH hue, fixed L/C in the legible band so
 *  every identity color is readable on the charcoal ladder. §9.2 dual stripes. */
export function hashKey(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function colorForKey(key: string): string {
  const hue = hashKey(key) % 360;
  return `oklch(0.72 0.13 ${hue})`;
}
