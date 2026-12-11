import React, { useEffect, useMemo, useState } from 'react';
import { getOfficialSchoolColor, getOfficialSchoolLogo } from '../data/officialSchoolColors';
import type {
  SankeyLink12,
  SankeyLink23,
  SankeyStage1Node,
  SankeyStage2Node,
  TeamRecord,
  TeamRoster,
} from '../types';
import { formatSigned, ROLE_META, ROLE_ORDER } from '../utils/planks';
import { teamToSankeyBucket } from '../utils/sankeyBuckets';
import { CourtFloor } from './CourtFloor';
import { SegmentedControl } from './SegmentedControl';
import { SmoothTableRow } from './SmoothCollapse';

export { teamToSankeyBucket };

type SortKey = 'in' | 'talent' | 'out' | 'alpha';

interface SankeyConfExplorerProps {
  bucketId: string;
  direction: 'from' | 'to';
  stage1Node: SankeyStage1Node;
  stage2Node: SankeyStage2Node;
  pac12Sitouts: number;
  outLinks12: SankeyLink12[];
  roleLinks: SankeyLink23[];
  teams: TeamRecord[];
  rosters: Record<string, TeamRoster> | null;
  rosterError?: string | null;
  onRetryRosters?: () => void;
  usePatterns: boolean;
  posCol: string;
  negCol: string;
  onChangeDirection: (dir: 'from' | 'to') => void;
  onClose: () => void;
  onCompareAtTop: (teamId: number) => void;
}

export const SankeyConfExplorer: React.FC<SankeyConfExplorerProps> = ({
  bucketId,
  direction,
  stage1Node,
  stage2Node,
  pac12Sitouts,
  outLinks12,
  roleLinks,
  teams,
  rosters,
  rosterError = null,
  onRetryRosters,
  usePatterns,
  posCol,
  negCol,
  onChangeDirection,
  onClose,
  onCompareAtTop,
}) => {
  const [sortBy, setSortBy] = useState<SortKey>(direction === 'from' ? 'out' : 'in');
  const [subConfFilter, setSubConfFilter] = useState<string>('all');
  const [expandedTeamId, setExpandedTeamId] = useState<number | null>(null);
  const [showAllRows, setShowAllRows] = useState(false);

  // Reset sub-filters & align default sort when switching clicked conference bucket or direction
  useEffect(() => {
    setSubConfFilter('all');
    setExpandedTeamId(null);
    setShowAllRows(false);
  }, [bucketId]);

  useEffect(() => {
    setSortBy(direction === 'from' ? 'out' : 'in');
  }, [bucketId, direction]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (expandedTeamId !== null) setExpandedTeamId(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expandedTeamId, onClose]);

  const bucketTeams = useMemo(
    () => teams.filter((t) => teamToSankeyBucket(t.conf_id) === bucketId),
    [teams, bucketId],
  );

  const subConfs = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of bucketTeams) {
      map.set(t.conf, (map.get(t.conf) ?? 0) + 1);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [bucketTeams]);

  const isMultiLeague = subConfs.length > 1;

  const rows = useMemo(() => {
    const filtered = subConfFilter === 'all' ? bucketTeams : bucketTeams.filter((t) => t.conf === subConfFilter);
    const enriched = filtered.map((t) => {
      const r = rosters ? rosters[String(t.id)] ?? null : null;
      const inN = r ? r.arrivals.length : 0;
      const outN = r ? r.departures.length : 0;
      const startersN = r ? r.arrivals.filter((a) => a.mpg >= 25).length : 0;
      const netTalent = (t.portal_balance ?? 0) / 10;
      return {
        team: t,
        roster: r,
        inN,
        outN,
        netN: inN - outN,
        startersN,
        netTalent,
      };
    });

    return enriched.sort((a, b) => {
      if (sortBy === 'in') {
        if (b.inN !== a.inN) return b.inN - a.inN;
        return b.netTalent - a.netTalent;
      }
      if (sortBy === 'talent') {
        if (Math.abs(b.netTalent - a.netTalent) > 0.001) return b.netTalent - a.netTalent;
        return b.inN - a.inN;
      }
      if (sortBy === 'out') {
        if (b.outN !== a.outN) return b.outN - a.outN;
        return a.netTalent - b.netTalent;
      }
      return a.team.short.localeCompare(b.team.short);
    });
  }, [bucketTeams, subConfFilter, rosters, sortBy]);

  const visibleRows = showAllRows || rows.length <= 20 ? rows : rows.slice(0, 18);
  const isFrom = direction === 'from';
  const startersTotal = roleLinks.find((l) => l.target === 'starter')?.players ?? 0;
  const outToPower = useMemo(
    () => outLinks12.filter((l) => l.flow_type === 'm2p' || l.flow_type === 'p2p').reduce((a, l) => a + l.players, 0),
    [outLinks12],
  );
  const outToMid = stage1Node.players - outToPower;
  const totalNetTalent = useMemo(
    () => bucketTeams.reduce((acc, t) => acc + (t.portal_balance ?? 0), 0) / 10,
    [bucketTeams],
  );
  const sumRosOut = useMemo(() => {
    if (!rosters) return stage2Node.out_players;
    return bucketTeams.reduce((acc, t) => acc + (rosters[String(t.id)]?.departures.length ?? 0), 0);
  }, [bucketTeams, rosters, stage2Node.out_players]);

  const borderAccent = bucketId === 'b10' ? '#826433' : '#191919';

  return (
    <section
      className="team-drawer sankey-conf-drawer"
      id="sankey-conf-drawer"
      data-direction={direction}
      style={{ borderTopColor: borderAccent }}
      aria-label={`${stage2Node.label} 2025-26 team-by-team ${isFrom ? 'departures' : 'arrivals'} transfer ledger`}
    >
      <div className="team-drawer-head">
        <div className="team-drawer-top">
          <h4 className="team-drawer-title">
            <span className="team-color-dot" style={{ background: borderAccent }} />
            {isFrom ? `Departed ${stage1Node.label}` : `2025–26 ${stage2Node.label} Arrivals`}
            <span className="floor-meta-tag">{bucketTeams.length} teams</span>
          </h4>
          <div className="team-drawer-actions">
            <SegmentedControl
              ariaLabel="Transfer direction perspective"
              compact={true}
              value={direction}
              onChange={onChangeDirection}
              options={[
                { value: 'from' as const, label: `Departed (${stage1Node.players})` },
                { value: 'to' as const, label: `Arrived (${stage2Node.players})` },
              ]}
            />
            <button type="button" className="ghost-btn" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <div className="team-drawer-stats">
          {isFrom ? (
            <>
              <span>
                Departed prior conference: <strong>{stage1Node.players}</strong>
              </span>
              <span>
                Avg prior role: <strong>{stage1Node.avg_prev_mpg.toFixed(1)} min/g</strong>
              </span>
              <span>
                Moved to Power: <strong>{outToPower}</strong> · To Mid-Major: <strong>{outToMid}</strong>
              </span>
              <span title="1.0 equals the average all-around per-game box-score impact of one All-Conference starter (~15 pts, 6 reb, 3 ast)">
                Net portal impact:{' '}
                <strong style={{ color: totalNetTalent >= 0 ? posCol : negCol }}>
                  {formatSigned(totalNetTalent, 1)} starters
                </strong>
              </span>
            </>
          ) : (
            <>
              <span>
                Incoming transfers: <strong>{stage2Node.players}</strong>
              </span>
              <span>
                Departed: <strong>{stage2Node.out_players}</strong> ({formatSigned(stage2Node.net_players, 0)} net players)
              </span>
              <span>
                Earned 25+ min/g starter roles: <strong>{startersTotal}</strong>
              </span>
              <span title="1.0 equals the average all-around per-game box-score impact of one All-Conference starter (~15 pts, 6 reb, 3 ast)">
                Net portal impact:{' '}
                <strong style={{ color: totalNetTalent >= 0 ? posCol : negCol }}>
                  {formatSigned(totalNetTalent, 1)} starters
                </strong>{' '}
                <span style={{ fontSize: 12 }}>(1.0 ≈ 15 pts, 6 reb, 3 ast/g)</span>
              </span>
            </>
          )}
        </div>
      </div>

      {/* Controls: Sort & optional sub-conference filter for Upper/Other Mid-Major */}
      <div className="sankey-conf-controls">
        <div className="bar-group">
          <span className="bar-label">Sort</span>
          <SegmentedControl
            ariaLabel="Sort conference teams"
            value={sortBy}
            onChange={setSortBy}
            options={[
              { value: 'in' as SortKey, label: 'Incoming' },
              { value: 'talent' as SortKey, label: 'Net Talent' },
              { value: 'out' as SortKey, label: 'Departing' },
              { value: 'alpha' as SortKey, label: 'A–Z' },
            ]}
          />
        </div>

        {isMultiLeague && (
          <div className="bar-group">
            <label className="bar-label" htmlFor="sankey-subconf-select">
              League
            </label>
            <select
              id="sankey-subconf-select"
              className="conf-select"
              value={subConfFilter}
              onChange={(e) => {
                setSubConfFilter(e.target.value);
                setExpandedTeamId(null);
                setShowAllRows(false);
              }}
            >
              <option value="all">
                All {subConfs.length} leagues ({bucketTeams.length} teams)
              </option>
              {subConfs.map(([cName, cnt]) => (
                <option key={cName} value={cName}>
                  {cName} ({cnt})
                </option>
              ))}
            </select>
          </div>
        )}

        <span className="sankey-conf-hint">
          Click any team row to expand its court &amp; roster
        </span>
      </div>

      {rosterError && !rosters ? (
        <p className="chart-sub" style={{ marginTop: 12, marginBottom: 0 }}>
          Unable to load 2025–26 team transfer logs ({rosterError}).{' '}
          {onRetryRosters && (
            <button type="button" className="inline-school-link" onClick={onRetryRosters}>
              Retry
            </button>
          )}
        </p>
      ) : !rosters ? (
        <p className="chart-sub" style={{ marginTop: 12, marginBottom: 0 }}>
          Loading 2025–26 team transfer logs…
        </p>
      ) : (
        <>
          <div className="table-scroll-hint" aria-hidden="true">
            ← Swipe table sideways →
          </div>
          <div className="data-table-wrap" style={{ marginTop: 6 }}>
            <table className="data-table conf-drill-table">
              <colgroup>
                <col style={{ width: '21.5%' }} />
                <col style={{ width: '7.5%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '9.5%' }} />
                <col style={{ width: '5%' }} />
                <col style={{ width: '5%' }} />
                <col style={{ width: '9.5%' }} />
                <col style={{ width: '32%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Team</th>
                  <th className="num">W–L</th>
                  <th className="num" title="Scoring margin change vs. 2024–25 (pts/game)">
                    Margin vs. &apos;25
                  </th>
                  <th className="num" title="Total incoming transfers (and how many played 25+ min/game)">
                    In (25+ min)
                  </th>
                  <th className="num">Out</th>
                  <th className="num">Net</th>
                  <th className="num" title="1.0 ≈ average per-game production of one All-Conference starter (~15 pts, 6 reb, 3 ast)">
                    Net Impact
                  </th>
                  <th>
                    {isFrom ? 'Top Departing Transfers (prior min/g → new school)' : 'Top Incoming Transfers (min/g)'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map(({ team, roster, inN, outN, netN, startersN, netTalent }) => {
                  const isOpen = expandedTeamId === team.id;
                  const officialHex = getOfficialSchoolColor(team.id, team.color);
                  const topArr = roster ? roster.arrivals.slice(0, 2) : [];
                  const extraArr = roster ? Math.max(0, roster.arrivals.length - 2) : 0;
                  const sortedDeps = roster
                    ? [...roster.departures].sort((a, b) => (b.prev_mpg ?? -1) - (a.prev_mpg ?? -1))
                    : [];
                  const topDeps = sortedDeps.slice(0, 2);
                  const extraDeps = Math.max(0, sortedDeps.length - 2);
                  return (
                    <React.Fragment key={team.id}>
                      <tr
                        className={`conf-drill-row ${isOpen ? 'expanded' : ''}`}
                        onClick={() => setExpandedTeamId((cur) => (cur === team.id ? null : team.id))}
                      >
                        <td>
                          <button
                            type="button"
                            className="conf-team-btn"
                            aria-expanded={isOpen}
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedTeamId((cur) => (cur === team.id ? null : team.id));
                            }}
                          >
                            <span className="conf-team-chev" aria-hidden="true">
                              {isOpen ? '▾' : '▸'}
                            </span>
                            <span className="conf-team-swatch" style={{ background: officialHex }} />
                            <span className="conf-team-name-wrap">
                              <span className="conf-team-name-line">
                                <span className="conf-team-name">{team.short}</span>
                                {team.ap_rank && <span className="conf-ap-tag">#{team.ap_rank}</span>}
                              </span>
                              {isMultiLeague && subConfFilter === 'all' && (
                                <span className="conf-subleague-tag">{team.conf}</span>
                              )}
                            </span>
                          </button>
                        </td>
                        <td className="num" style={{ whiteSpace: 'nowrap' }}>
                          {team.wins}–{team.losses}
                        </td>
                        <td
                          className="num"
                          style={{
                            whiteSpace: 'nowrap',
                            fontWeight: 600,
                            color: team.d_margin === null ? '#636363' : team.d_margin >= 0 ? posCol : negCol,
                          }}
                          title={
                            team.d_margin !== null
                              ? `Scoring margin changed ${formatSigned(team.d_margin, 1)} pts/g vs. 2024–25 (2025–26 margin: ${formatSigned(team.margin, 1)} pts/g)`
                              : undefined
                          }
                        >
                          {team.d_margin !== null ? formatSigned(team.d_margin, 1) : '—'}
                        </td>
                        <td
                          className="num"
                          style={{ whiteSpace: 'nowrap' }}
                          title={`${inN} incoming transfers (${startersN} played 25+ min/g)`}
                        >
                          {isFrom ? inN : <strong>{inN}</strong>}
                          {startersN > 0 && (
                            <span style={{ color: '#555555', fontSize: 11.5 }}> ({startersN})</span>
                          )}
                        </td>
                        <td className="num">{isFrom ? <strong>{outN}</strong> : outN}</td>
                        <td
                          className="num"
                          style={{
                            fontWeight: 600,
                            color: netN > 0 ? posCol : netN < 0 ? negCol : '#555555',
                          }}
                        >
                          {netN === 0 ? '0' : formatSigned(netN, 0)}
                        </td>
                        <td
                          className="num"
                          style={{
                            fontWeight: 700,
                            color: netTalent > 0.05 ? posCol : netTalent < -0.05 ? negCol : '#555555',
                          }}
                        >
                          {formatSigned(netTalent, 1)}
                        </td>
                        <td className="conf-top-transfers">
                          {isFrom ? (
                            topDeps.length === 0 ? (
                              <span style={{ color: '#636363' }}>No known D-I departures</span>
                            ) : (
                              <>
                                {topDeps.map((p, idx) => (
                                  <span key={`${p.name}-${idx}`}>
                                    {idx > 0 ? ', ' : ''}
                                    <strong>{p.name}</strong> (→ {p.to}
                                    {p.prev_mpg !== null ? `, ${p.prev_mpg.toFixed(1)}m` : ''})
                                  </span>
                                ))}
                                {extraDeps > 0 && <span style={{ color: '#636363' }}> +{extraDeps} more</span>}
                              </>
                            )
                          ) : topArr.length === 0 ? (
                            <span style={{ color: '#636363' }}>No new D-I transfers</span>
                          ) : (
                            <>
                              {topArr.map((p, idx) => (
                                <span key={`${p.name}-${idx}`}>
                                  {idx > 0 ? ', ' : ''}
                                  <strong>{p.name}</strong> ({p.from}, {p.mpg.toFixed(1)}m)
                                </span>
                              ))}
                              {extraArr > 0 && <span style={{ color: '#636363' }}> +{extraArr} more</span>}
                            </>
                          )}
                        </td>
                      </tr>

                      <SmoothTableRow open={isOpen && Boolean(roster)} colSpan={8}>
                        {roster && (
                          <div
                            className="conf-drill-detail-inner"
                            style={{ '--school-accent': officialHex, borderLeftColor: officialHex } as React.CSSProperties}
                          >
                            <img
                              src={getOfficialSchoolLogo(team.id)}
                              alt=""
                              aria-hidden="true"
                              className="team-drawer-watermark team-drawer-watermark-sm"
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                            <div className="team-drawer-content">
                              <div className="drawer-court-row" style={{ marginTop: 0 }}>
                                <div className="drawer-court-frame" style={{ borderColor: officialHex }}>
                                  <CourtFloor
                                    planks={team.planks}
                                    shares={team.shares}
                                    size="mini"
                                    usePatterns={usePatterns}
                                    idPrefix={`sankey-team-${team.id}`}
                                    ariaLabel={`${team.short} 2025-26 200-minute floor`}
                                  />
                                </div>
                                <div className="drawer-court-meta">
                                  <div
                                    style={{
                                      display: 'flex',
                                      flexWrap: 'wrap',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      gap: 8,
                                      marginBottom: 8,
                                    }}
                                  >
                                    <span
                                      className="drawer-court-kicker"
                                      style={{ marginBottom: 0, display: 'inline-flex', alignItems: 'center', gap: 7 }}
                                    >
                                      <img
                                        src={getOfficialSchoolLogo(team.id)}
                                        alt=""
                                        aria-hidden="true"
                                        className="team-drawer-crest-sm"
                                        loading="lazy"
                                        decoding="async"
                                        referrerPolicy="no-referrer"
                                        onError={(e) => {
                                          e.currentTarget.style.display = 'none';
                                        }}
                                      />
                                      <span>
                                        <strong>{team.name}</strong> ·{' '}
                                        {(team.shares.ret_h + team.shares.ret_t).toFixed(1)}% returning (
                                        {team.planks.ret_h + team.planks.ret_t} of 200 min)
                                      </span>
                                    </span>
                                    <button
                                      type="button"
                                      className="ghost-btn"
                                      onClick={() => onCompareAtTop(team.id)}
                                    >
                                      Compare at top ↑
                                    </button>
                                  </div>
                                <div className="drawer-share-grid">
                                  {ROLE_ORDER.map((rk) => (
                                    <div className="drawer-share-item" key={rk}>
                                      <span className="readout-head">
                                        <span
                                          className={`readout-dot ${usePatterns && rk === 'ret_t' ? 'swatch-pat-ret' : ''} ${usePatterns && rk === 'new_d1' ? 'swatch-pat-new' : ''}`}
                                          style={{ backgroundColor: ROLE_META[rk].color }}
                                        />
                                        {ROLE_META[rk].short}
                                      </span>
                                      <span className="drawer-share-val">{team.shares[rk].toFixed(1)}%</span>
                                      <span className="readout-planks">{team.planks[rk]} min</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>

                            <div className="roster-cols" style={{ marginTop: 12 }}>
                              <div className="roster-col">
                                <h4>New transfers ({roster.arrivals.length})</h4>
                                {roster.arrivals.length === 0 ? (
                                  <p className="chart-sub" style={{ marginBottom: 0 }}>
                                    No first-year Division I transfers.
                                  </p>
                                ) : (
                                  <ul className="roster-list">
                                    {roster.arrivals.map((p, i) => (
                                      <li key={`${p.name}-${i}`}>
                                        <span>
                                          <span className="roster-player">{p.name}</span>{' '}
                                          <span className="roster-origin">from {p.from}</span>
                                        </span>
                                        <span className="num">{p.mpg.toFixed(1)} min/g</span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>

                              <div className="roster-col">
                                <h4>Returning transfers ({roster.retained_transfers.length})</h4>
                                {roster.retained_transfers.length === 0 ? (
                                  <p className="chart-sub" style={{ marginBottom: 0 }}>
                                    No returning transfers.
                                  </p>
                                ) : (
                                  <ul className="roster-list">
                                    {roster.retained_transfers.map((p, i) => (
                                      <li key={`${p.name}-${i}`}>
                                        <span>
                                          <span className="roster-player">{p.name}</span>{' '}
                                          <span className="roster-origin">earlier from {p.origin}</span>
                                        </span>
                                        <span className="num">{p.mpg.toFixed(1)} min/g</span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>

                              <div className="roster-col">
                                <h4>Transferred out ({roster.departures.length})</h4>
                                {roster.departures.length === 0 ? (
                                  <p className="chart-sub" style={{ marginBottom: 0 }}>
                                    No known D-I departures.
                                  </p>
                                ) : (
                                  <ul className="roster-list">
                                    {roster.departures.map((p, i) => (
                                      <li key={`${p.name}-${i}`}>
                                        <span>
                                          <span className="roster-player">{p.name}</span>{' '}
                                          <span className="roster-origin">
                                            to {p.to}
                                            {p.prev_s && p.prev_s < 2025 ? ` (${p.prev_s} roster)` : ''}
                                          </span>
                                        </span>
                                        <span className="num">
                                          {p.prev_mpg !== null ? `${p.prev_mpg.toFixed(1)} min/g prev` : '—'}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            </div>
                            </div>
                          </div>
                        )}
                      </SmoothTableRow>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!showAllRows && rows.length > 20 && (
            <div style={{ marginTop: 10, display: 'flex', justifyContent: 'center' }}>
              <button type="button" className="ghost-btn" onClick={() => setShowAllRows(true)}>
                Show all {rows.length} teams in {subConfFilter === 'all' ? stage2Node.label : subConfFilter}
              </button>
            </div>
          )}

          {sumRosOut !== stage2Node.out_players && (() => {
            const bucketPac12 = stage1Node.pac12_sitouts > 0 ? Math.min(stage1Node.pac12_sitouts, pac12Sitouts) : 0;
            return (
              <p className="chart-caption" style={{ marginTop: 8 }}>
                School-level departure rows follow 2025–26 conference alignment ({sumRosOut} total); the Sankey left
                column counts each player&apos;s league when they last played ({stage2Node.out_players}
                {bucketPac12 > 0
                  ? `, including ${bucketPac12} redshirt transfers from the 2024 Pac-12`
                  : ', reflecting prior-season conference realignment for redshirt players'}
                ).
              </p>
            );
          })()}
        </>
      )}
    </section>
  );
};
