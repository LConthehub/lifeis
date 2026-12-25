/** In a file of its own, as both upkeep.ts and household.ts read it: household.ts must not load upkeep.ts, which loads household.ts. */

/** The people a chore takes turns between, from what is kept ("m3", "u5"); anything else in it is left out. */
export function turnKeys(kept: string | null | undefined): string[] {
  if (!kept) return [];
  try {
    const list: unknown = JSON.parse(kept);
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string' && /^[mu]\d+$/.test(k)) : [];
  } catch { return []; }
}
