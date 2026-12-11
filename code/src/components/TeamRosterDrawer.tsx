import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getOfficialSchoolColor, getOfficialSchoolLogo } from '../data/officialSchoolColors';
import type { TeamRecord, TeamRoster } from '../types';
import { formatSigned, ROLE_META, ROLE_ORDER } from '../utils/planks';
import { computeSchoolVerdict } from '../utils/scoutingVerdict';
import { CourtFloor } from './CourtFloor';

interface TeamRosterDrawerProps {
  team: TeamRecord;
  allTeams?: TeamRecord[];
  roster: TeamRoster | null;
  rosterError?: string | null;
  onRetryRosters?: () => void;
  usePatterns: boolean;
  id?: string;
  idPrefix: string;
  showCourt?: boolean;
  viewingSeasonLabel?: string;
  onClose: () => void;
  closeLabel?: string;
  onCompareAtTop?: () => void;
}

export const TeamRosterDrawer: React.FC<TeamRosterDrawerProps> = ({
  team,
  allTeams,
  roster,
  rosterError = null,
  onRetryRosters,
  usePatterns,
  id,
  idPrefix,
  showCourt = true,
  viewingSeasonLabel,
  onClose,
  closeLabel = 'Close',
  onCompareAtTop,
}) => {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [logoFailed, setLogoFailed] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setLogoFailed(false);
  }, [team.id]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Scope Escape to the drawer containing focus, or the last mounted drawer on screen
      const active = document.activeElement;
      const drawers = [...document.querySelectorAll('section.team-drawer')];
      const isFocusedHere = Boolean(active && drawerRef.current?.contains(active));
      const isLastDrawer = drawers.length > 0 && drawers[drawers.length - 1] === drawerRef.current;
      if (isFocusedHere || isLastDrawer) {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const officialHex = getOfficialSchoolColor(team.id, team.color);
  const logoUrl = getOfficialSchoolLogo(team.id);
  const returningPct = team.shares.ret_h + team.shares.ret_t;
  const returningPlanks = team.planks.ret_h + team.planks.ret_t;
  const verdict = useMemo(
    () => (allTeams && allTeams.length > 0 ? computeSchoolVerdict(team, allTeams) : null),
    [team, allTeams],
  );

  const handleCopyLink = () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?team=${team.id}`;
    const finish = (status: 'copied' | 'failed') => {
      setCopyStatus(status);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopyStatus('idle'), 2000);
    };
    if (!navigator.clipboard?.writeText) {
      finish('failed');
      return;
    }
    navigator.clipboard
      .writeText(shareUrl)
      .then(() => finish('copied'))
      .catch(() => finish('failed'));
  };

  return (
    <section
      ref={drawerRef}
      className="team-drawer team-drawer-branded"
      id={id}
      style={{ '--school-accent': officialHex, borderTopColor: officialHex } as React.CSSProperties}
      aria-label={`${team.name} 2025-26 roster ledger`}
    >
      {!logoFailed && (
        <img
          src={logoUrl}
          alt=""
          aria-hidden="true"
          className="team-drawer-watermark"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setLogoFailed(true)}
        />
      )}

      <div className="team-drawer-content">
        <div className="team-drawer-head">
          <div className="team-drawer-top">
            <h3 className="team-drawer-title">
              {!logoFailed ? (
                <img
                  src={logoUrl}
                  alt=""
                  aria-hidden="true"
                  className="team-drawer-crest"
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                />
              ) : (
                <span className="team-color-dot" style={{ background: officialHex }} />
              )}
              {team.name}
              {team.ap_rank && <span className="floor-badge">AP #{team.ap_rank}</span>}
            </h3>
          <div className="team-drawer-actions">
            {onCompareAtTop && (
              <button type="button" className="ghost-btn" onClick={onCompareAtTop}>
                Compare at top ↑
              </button>
            )}
            <button type="button" className="ghost-btn" onClick={handleCopyLink}>
              {copyStatus === 'copied' ? 'Link Copied' : copyStatus === 'failed' ? 'Copy Unavailable' : 'Copy School Link'}
            </button>
            <button type="button" className="ghost-btn" onClick={onClose}>
              {closeLabel}
            </button>
          </div>
        </div>
        <div className="team-drawer-stats">
          <span>
            Conference: <strong>{team.conf}</strong>
          </span>
          <span>
            2025–26 Record:{' '}
            <strong>
              {team.wins}–{team.losses}
            </strong>{' '}
            ({formatSigned(team.margin, 1)} pts/g margin)
          </span>
          {team.d_margin !== null && (
            <span>
              vs. 2024–25: <strong>{formatSigned(team.d_margin, 1)} pts/g</strong>
            </span>
          )}
          <span>
            2025–26 Returning: <strong>{returningPct.toFixed(1)}%</strong>
          </span>
          <span>
            2025–26 Transfers: <strong>{(team.shares.ret_t + team.shares.tr1).toFixed(1)}%</strong>
          </span>
        </div>
        {viewingSeasonLabel && viewingSeasonLabel !== '2025–26' && (
          <div className="drawer-season-notice" role="status">
            Court above shows <strong>{viewingSeasonLabel}</strong> minute shares; the transfer roster below is for the{' '}
            <strong>2025–26</strong> season.
          </div>
        )}
        {verdict && (
          <div className="team-drawer-verdict">
            <span className="verdict-archetype">{verdict.archetype}</span>
            <span>{verdict.summary}</span>
          </div>
        )}
      </div>

      {showCourt && (
        <div className="drawer-court-row">
          <div className="drawer-court-frame" style={{ borderColor: officialHex }}>
            <CourtFloor
              planks={team.planks}
              shares={team.shares}
              size="mini"
              usePatterns={usePatterns}
              idPrefix={`${idPrefix}-${team.id}`}
              ariaLabel={`${team.short} 2025-26 200-minute floor: ${team.shares.ret_h.toFixed(1)}% homegrown returners, ${team.shares.ret_t.toFixed(1)}% returning transfers, ${team.shares.tr1.toFixed(1)}% first-year transfers, ${team.shares.new_d1.toFixed(1)}% freshmen and Division I newcomers`}
            />
          </div>
          <div className="drawer-court-meta">
            <div className="drawer-court-kicker">
              2025–26 200-Minute Floor · <strong>{returningPct.toFixed(1)}% returning</strong> ({returningPlanks} of 200 min)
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
      )}

      {rosterError && !roster ? (
        <p className="chart-sub" style={{ marginTop: 12, marginBottom: 0 }}>
          Unable to load 2025–26 player transactions ({rosterError}).{' '}
          {onRetryRosters && (
            <button type="button" className="inline-school-link" onClick={onRetryRosters}>
              Retry
            </button>
          )}
        </p>
      ) : !roster ? (
        <p className="chart-sub" style={{ marginTop: 12, marginBottom: 0 }}>
          Loading 2025–26 player transactions…
        </p>
      ) : (
        <div className="roster-cols">
          <div className="roster-col">
            <h4>2025–26 new transfers ({roster.arrivals.length})</h4>
            {roster.arrivals.length === 0 ? (
              <p className="chart-sub">No first-year Division I transfers on this roster.</p>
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
            <h4>2025–26 returning transfers ({roster.retained_transfers.length})</h4>
            {roster.retained_transfers.length === 0 ? (
              <p className="chart-sub">No returning transfers from prior seasons.</p>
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
            <h4>2025–26 transferred out ({roster.departures.length})</h4>
            {roster.departures.length === 0 ? (
              <p className="chart-sub">No known Division I departures in 2025–26.</p>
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
      )}
      </div>
    </section>
  );
};
