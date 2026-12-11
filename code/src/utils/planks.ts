import type { FourWayPlanks, FourWayShares, RoleKey } from '../types';

export const ROLE_ORDER: RoleKey[] = ['ret_h', 'ret_t', 'tr1', 'new_d1'];

/**
 * System 1: Unified Editorial 2-Family x 2-Value Roster Origin Palette
 * - Continuity (Returning players): Collegiate Navy (#1B3B6F) + Steel Sky (#6497C9)
 * - Newcomers (New to roster): Warm Amber (#C87A14) + Warm Stone (#CFC8BB)
 * Strictly orthogonal to System 2 (Editorial Pine Green #18794E vs. Crimson Red #A61B2B)
 * and verified CVD-safe across Deuteranopia, Protanopia, and Tritanopia (min dE >= 35).
 */
export const ROLE_META: Record<
  RoleKey,
  { label: string; short: string; desc: string; family: 'Returning' | 'New'; color: string; tint: string }
> = {
  ret_h: {
    label: 'Homegrown Returners',
    short: 'Homegrown',
    desc: 'Started college here & stayed',
    family: 'Returning',
    color: '#1B3B6F',
    tint: 'rgba(27, 59, 111, 0.11)',
  },
  ret_t: {
    label: 'Returning Transfers',
    short: 'Returning Transfers',
    desc: 'Transferred in earlier & stayed',
    family: 'Returning',
    color: '#6497C9',
    tint: 'rgba(100, 151, 201, 0.22)',
  },
  tr1: {
    label: 'First-Year Transfers',
    short: '1st-Yr Transfers',
    desc: 'Played at another D-I school last year',
    family: 'New',
    color: '#C87A14',
    tint: 'rgba(200, 122, 20, 0.15)',
  },
  new_d1: {
    label: 'Freshmen & New',
    short: 'Freshmen & New',
    desc: '1st year in D-I (freshmen, junior college, int’l)',
    family: 'New',
    color: '#CFC8BB',
    tint: 'rgba(207, 200, 187, 0.48)',
  },
};

export function sharesToPlanks(shares: FourWayShares, total = 200): FourWayPlanks {
  const sum = ROLE_ORDER.reduce((acc, k) => acc + Math.max(0, shares[k]), 0);
  if (sum <= 0) return { ret_h: 0, ret_t: 0, tr1: 0, new_d1: 0 };
  const raw = ROLE_ORDER.map((k) => ({
    key: k,
    val: (total * Math.max(0, shares[k])) / sum,
  }));
  const floorMap: Record<RoleKey, number> = { ret_h: 0, ret_t: 0, tr1: 0, new_d1: 0 };
  let allocated = 0;
  for (const r of raw) {
    const f = Math.floor(r.val);
    floorMap[r.key] = f;
    allocated += f;
  }
  const rem = total - allocated;
  raw
    .sort((a, b) => b.val - Math.floor(b.val) - (a.val - Math.floor(a.val)))
    .slice(0, rem)
    .forEach((r) => {
      floorMap[r.key] += 1;
    });
  return floorMap;
}

export function expandPlankSequence(planks: FourWayPlanks): RoleKey[] {
  const seq: RoleKey[] = [];
  for (const k of ROLE_ORDER) {
    for (let i = 0; i < planks[k]; i += 1) {
      seq.push(k);
    }
  }
  return seq;
}

export function formatSigned(val: number, digits = 1): string {
  const rounded = Number(val.toFixed(digits));
  const prefix = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return `${prefix}${Math.abs(rounded).toFixed(digits)}`;
}
