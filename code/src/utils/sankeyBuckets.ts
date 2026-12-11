export const UPPER_MID_CONF_IDS = new Set([62, 3, 27, 44, 18, 29]);

/** Map a Division I conference ID to its Stage-2 Sankey flow bucket ID. */
export function teamToSankeyBucket(confId: number): string {
  if (confId === 23) return 'sec';
  if (confId === 2) return 'acc';
  if (confId === 8) return 'b12';
  if (confId === 7) return 'b10';
  if (confId === 4 || confId === 21) return 'be';
  if (UPPER_MID_CONF_IDS.has(confId)) return 'umid';
  return 'omid';
}
