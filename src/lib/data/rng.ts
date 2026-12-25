export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(rng: () => number, items: T[]): T {
  return items[Math.floor(rng() * items.length)] as T;
}

export function isoDaysAgo(days: number, hour = 12): string {
  const d = new Date(Date.UTC(2026, 11, 25, hour, 0, 0));
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString();
}
