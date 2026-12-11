import type { TeamRecord } from '../types.ts';
import { formatSigned } from './planks.ts';

export interface SchoolVerdict {
  archetype: 'Continuity Contender' | 'Portal-Heavy Winner' | 'Continuity Without Wins' | 'Portal Rebuild';
  confRetRank: number;
  confSize: number;
  confYoYRank: number | null;
  summary: string;
}

/**
 * Compute a deterministic, single-sentence Scouting Verdict for any D-I school directly
 * from `teams_2026.json` — giving every Big Ten / D-I voter an instant tailored takeaway.
 */
export function computeSchoolVerdict(team: TeamRecord, allTeams: TeamRecord[]): SchoolVerdict {
  const retPct = team.shares.ret_h + team.shares.ret_t;
  const archetype: SchoolVerdict['archetype'] =
    retPct >= 50 && team.margin >= 0
      ? 'Continuity Contender'
      : retPct < 50 && team.margin >= 0
        ? 'Portal-Heavy Winner'
        : retPct >= 50
          ? 'Continuity Without Wins'
          : 'Portal Rebuild';

  const peers = allTeams.filter((t) => t.conf === team.conf);
  const confSize = peers.length || 1;
  const byRet = [...peers].sort(
    (a, b) => b.shares.ret_h + b.shares.ret_t - (a.shares.ret_h + a.shares.ret_t) || a.id - b.id,
  );
  const confRetRank = Math.max(1, byRet.findIndex((t) => t.id === team.id) + 1);

  const peersWithDm = peers.filter((t) => t.d_margin !== null).sort((a, b) => (b.d_margin ?? -99) - (a.d_margin ?? -99));
  const yoyIdx = peersWithDm.findIndex((t) => t.id === team.id);
  const confYoYRank = yoyIdx >= 0 ? yoyIdx + 1 : null;

  const parts: string[] = [
    `#${confRetRank} of ${confSize} in ${team.conf} returning minutes (${retPct.toFixed(1)}%)`,
  ];
  if (team.d_margin !== null && confYoYRank !== null) {
    const yoyTag = confYoYRank === 1 && team.d_margin > 0 ? ` (#1 ${team.conf} jump)` : '';
    parts.push(`${formatSigned(team.d_margin, 1)} pts/g YoY${yoyTag}`);
  }
  if (team.portal_balance !== null) {
    parts.push(`${formatSigned(team.portal_balance / 10, 1)} net transfer starters`);
  }

  return {
    archetype,
    confRetRank,
    confSize,
    confYoYRank,
    summary: parts.join(' · '),
  };
}

/** Build an RFC-4180 CSV string of all 363 D-I schools directly from live `teams_2026.json`. */
export function buildTeamsCsv(teams: TeamRecord[]): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = [
    'team_id',
    'team_name',
    'short_name',
    'conference',
    'is_power',
    'is_big_ten',
    'ap_rank_2026',
    'wins_2026',
    'losses_2026',
    'avg_margin_2026',
    'yoy_margin_change',
    'returning_pct',
    'homegrown_pct',
    'returning_transfers_pct',
    'first_yr_transfers_pct',
    'freshmen_new_pct',
    'net_portal_starters',
  ];
  const lines = [header.join(',')];
  const sorted = [...teams].sort((a, b) => a.conf.localeCompare(b.conf) || a.name.localeCompare(b.name));
  for (const t of sorted) {
    const retPct = t.shares.ret_h + t.shares.ret_t;
    lines.push(
      [
        t.id,
        t.name,
        t.short,
        t.conf,
        t.is_power ? 'true' : 'false',
        t.is_b10 ? 'true' : 'false',
        t.ap_rank ?? '',
        t.wins,
        t.losses,
        t.margin.toFixed(2),
        t.d_margin !== null ? t.d_margin.toFixed(2) : '',
        retPct.toFixed(2),
        t.shares.ret_h.toFixed(2),
        t.shares.ret_t.toFixed(2),
        t.shares.tr1.toFixed(2),
        t.shares.new_d1.toFixed(2),
        t.portal_balance !== null ? (t.portal_balance / 10).toFixed(2) : '',
      ]
        .map(esc)
        .join(','),
    );
  }
  return lines.join('\n') + '\n';
}
