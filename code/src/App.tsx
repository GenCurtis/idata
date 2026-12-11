import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AsymmetricLedgerSection } from './components/AsymmetricLedgerSection';
import { ClutchSection } from './components/ClutchSection';
import { CourtFloor, FloorReadout } from './components/CourtFloor';
import { FormulaAuditSection } from './components/FormulaAuditSection';
import { PipelineSection } from './components/PipelineSection';
import { SegmentedControl } from './components/SegmentedControl';
import { SmoothCollapse } from './components/SmoothCollapse';
import { TeamRosterDrawer } from './components/TeamRosterDrawer';
import { getOfficialSchoolColor, OFFICIAL_SCHOOL_COLORS } from './data/officialSchoolColors';
import type { FourWayPlanks, FourWayShares, LedgerCore, TeamRecord, TeamRoster } from './types';
import { formatSigned, ROLE_META, sharesToPlanks } from './utils/planks';

type ScopeMode = 'all' | 'power' | 'mid' | 'ap25';
type ConfStripMode = 'Big Ten' | 'SEC' | 'ACC' | 'Big 12' | 'Big East';
type B10SortMode = 'continuity' | 'portal' | 'margin' | 'alpha';

const POWER_CONFS: ConfStripMode[] = ['Big Ten', 'SEC', 'ACC', 'Big 12', 'Big East'];
const fmtSeason = (s: string) => s.replace('-', '–');

function getInitialUrlState(): { teamId: number | null; season: number; scope: ScopeMode } {
  const params = new URLSearchParams(window.location.search);
  const t = params.get('team');
  const s = params.get('season');
  const sc = params.get('scope');
  const teamId = t && /^\d+$/.test(t) ? Number(t) : null;
  const seasonNum = s && /^\d{4}$/.test(s) ? Number(s) : 2026;
  const season = seasonNum >= 2020 && seasonNum <= 2026 ? seasonNum : 2026;
  const scope: ScopeMode = sc === 'power' || sc === 'mid' || sc === 'ap25' ? sc : 'all';
  return { teamId, season, scope };
}

export const App: React.FC = () => {
  const [core, setCore] = useState<LedgerCore | null>(null);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [rosters, setRosters] = useState<Record<string, TeamRoster> | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [navCopyState, setNavCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [scrollPct, setScrollPct] = useState<number>(0);
  const [activeNavSection, setActiveNavSection] = useState<string>('');
  const [isPlayingSeasons, setIsPlayingSeasons] = useState<boolean>(false);
  const [methodOpenSignal, setMethodOpenSignal] = useState<number>(0);

  const initial = useMemo(() => getInitialUrlState(), []);
  const [scope, setScope] = useState<ScopeMode>(initial.scope);
  const [season, setSeason] = useState<number>(initial.season);
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(initial.teamId);
  const [galleryTeamId, setGalleryTeamId] = useState<number | null>(null);
  const [activeConf, setActiveConf] = useState<ConfStripMode>('Big Ten');
  const [b10Sort, setB10Sort] = useState<B10SortMode>('continuity');
  const [usePatterns, setUsePatterns] = useState<boolean>(false);
  const [showTrendTable, setShowTrendTable] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [highlightIdx, setHighlightIdx] = useState<number>(0);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const rostersFetchingRef = useRef<boolean>(false);

  const ensureRosters = useCallback(() => {
    if (rosters !== null || rostersFetchingRef.current) return;
    rostersFetchingRef.current = true;
    setRosterError(null);
    fetch('./data/rosters_2026.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<Record<string, TeamRoster>>;
      })
      .then((data) => {
        setRosters(data);
        rostersFetchingRef.current = false;
      })
      .catch((err) => {
        rostersFetchingRef.current = false;
        setRosterError(err instanceof Error ? err.message : String(err));
      });
  }, [rosters]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('./data/ledger_core.json').then((r) => {
        if (!r.ok) throw new Error(`ledger_core.json HTTP ${r.status}`);
        return r.json() as Promise<LedgerCore>;
      }),
      fetch('./data/teams_2026.json').then((r) => {
        if (!r.ok) throw new Error(`teams_2026.json HTTP ${r.status}`);
        return r.json() as Promise<TeamRecord[]>;
      }),
    ])
      .then(([coreData, teamData]) => {
        if (!active) return;
        setCore(coreData);
        setTeams(teamData);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (selectedTeamId !== null || galleryTeamId !== null) {
      ensureRosters();
    }
  }, [selectedTeamId, galleryTeamId, ensureRosters]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (selectedTeamId !== null) params.set('team', String(selectedTeamId));
    else if (scope !== 'all') params.set('scope', scope);
    if (season !== 2026) params.set('season', String(season));
    const qs = params.toString();
    const nextUrl = qs
      ? `${window.location.pathname}?${qs}${window.location.hash}`
      : `${window.location.pathname}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
  }, [selectedTeamId, scope, season]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const selectedTeam = useMemo(
    () => (selectedTeamId !== null ? teams.find((t) => t.id === selectedTeamId) ?? null : null),
    [teams, selectedTeamId],
  );
  const galleryTeam = useMemo(
    () => (galleryTeamId !== null ? teams.find((t) => t.id === galleryTeamId) ?? null : null),
    [teams, galleryTeamId],
  );

  useEffect(() => {
    if (selectedTeam) {
      const retPct = (selectedTeam.shares.ret_h + selectedTeam.shares.ret_t).toFixed(1);
      document.title = `${selectedTeam.short} (${retPct}% Returning) — The Roster Ledger`;
    } else {
      document.title = "The Roster Ledger — NCAA Women's Basketball Portal Shift";
    }
  }, [selectedTeam]);

  const handleCopyPageLink = useCallback(() => {
    const finish = (st: 'copied' | 'failed') => {
      setNavCopyState(st);
      window.setTimeout(() => setNavCopyState('idle'), 1800);
    };
    if (!navigator.clipboard?.writeText) {
      finish('failed');
      return;
    }
    navigator.clipboard
      .writeText(window.location.href)
      .then(() => finish('copied'))
      .catch(() => finish('failed'));
  }, []);

  const handleOpenMethodology = useCallback(() => {
    setMethodOpenSignal((n) => n + 1);
    const el = document.getElementById('methodology');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  // Sticky reading progress hairline & active section highlight
  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      setScrollPct(max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !core) return;
    const ids = ['pipeline', 'portal-market', 'crunch-time', 'methodology'];
    const els = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => Boolean(el));
    if (els.length === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) setActiveNavSection(visible[0].target.id);
      },
      { rootMargin: '-18% 0px -65% 0px', threshold: 0 },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [core]);

  // Animated 2020 -> 2026 court progression (strictly respects prefers-reduced-motion)
  useEffect(() => {
    if (!isPlayingSeasons) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setIsPlayingSeasons(false);
      return;
    }
    const timer = window.setInterval(() => {
      setSeason((cur) => {
        if (cur >= 2026) {
          setIsPlayingSeasons(false);
          return 2026;
        }
        return cur + 1;
      });
    }, 760);
    return () => window.clearInterval(timer);
  }, [isPlayingSeasons]);

  const filteredSearch = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      const b10All = teams.filter((t) => t.is_b10).sort((a, b) => a.short.localeCompare(b.short));
      const nonB10Ap = teams
        .filter((t) => !t.is_b10 && t.ap_rank !== null && t.ap_rank <= 10)
        .sort((a, b) => (a.ap_rank ?? 99) - (b.ap_rank ?? 99));
      return [...b10All, ...nonB10Ap];
    }
    const wordStartRe = new RegExp(`(?:^|[\\s.\\-/()])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
    const matchRank = (t: TeamRecord): number => {
      const sh = t.short.toLowerCase();
      const nm = t.name.toLowerCase();
      const cf = t.conf.toLowerCase();
      if (sh.startsWith(q) || nm.startsWith(q)) return 0;
      if (wordStartRe.test(sh) || wordStartRe.test(nm)) return 1;
      if (sh.includes(q) || nm.includes(q)) return 2;
      if (cf.includes(q)) return 3;
      return 99;
    };
    return teams
      .map((t) => ({ t, r: matchRank(t) }))
      .filter((x) => x.r < 99)
      .sort((a, b) => {
        if (a.r !== b.r) return a.r - b.r;
        const aAp = a.t.ap_rank ?? 999;
        const bAp = b.t.ap_rank ?? 999;
        if (aAp !== bAp) return aAp - bAp;
        if (a.t.is_power !== b.t.is_power) return a.t.is_power ? -1 : 1;
        return a.t.short.localeCompare(b.t.short);
      })
      .slice(0, 18)
      .map((x) => x.t);
  }, [teams, searchQuery]);

  const confStripTeams = useMemo(() => {
    const list = teams.filter((t) => t.conf === activeConf);
    return [...list].sort((a, b) => {
      if (b10Sort === 'continuity') {
        return b.shares.ret_h + b.shares.ret_t - (a.shares.ret_h + a.shares.ret_t);
      }
      if (b10Sort === 'portal') {
        return b.shares.ret_t + b.shares.tr1 - (a.shares.ret_t + a.shares.tr1);
      }
      if (b10Sort === 'margin') {
        return b.margin - a.margin;
      }
      return a.short.localeCompare(b.short);
    });
  }, [teams, activeConf, b10Sort]);

  const handleCompareAtTop = useCallback(
    (tid: number) => {
      setSelectedTeamId(tid);
      setSearchOpen(false);
      setSearchQuery('');
      ensureRosters();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [ensureRosters],
  );

  if (loadError) {
    return (
      <main className="page" style={{ paddingTop: 48 }}>
        <h1 className="hero-title">Unable to load dataset</h1>
        <p className="hero-prose">{loadError}</p>
      </main>
    );
  }

  if (!core) {
    return (
      <main className="page" style={{ paddingTop: 48 }}>
        <p className="num">Loading The Roster Ledger…</p>
      </main>
    );
  }

  const trendBySeason = new Map(core.season_trend.map((r) => [r.season, r]));
  const row2020 = trendBySeason.get(2020)!;
  const row2025 = trendBySeason.get(2025)!;
  const row2026 = trendBySeason.get(2026)!;
  const activeRow = trendBySeason.get(season) ?? row2026;
  const activeLabel = fmtSeason(activeRow.label);

  // Derive strictly symmetric 2-row Left (Benchmark) & Right (Focus) court headers (0px layout jump!)
  let leftTitle = '2019–20 · All Division I';
  let leftBadge = 'Baseline';
  let leftSub = `${row2020.n_teams} teams · Before 2021 rule`;
  let leftShares: FourWayShares = row2020.all;
  let leftPlanks: FourWayPlanks = row2020.all_planks;

  let rightTitle = `${activeLabel} · All Division I`;
  let rightBadge = `${activeRow.n_teams} teams`;
  let rightSub = `${activeRow.teams_under_half_returning} of ${activeRow.n_teams} teams under 50% returning`;
  let rightShares: FourWayShares = activeRow.all;
  let rightPlanks: FourWayPlanks = activeRow.all_planks;

  let shownTeamLabel = '2025–26';
  let missingSeasonFallback = false;
  const powerConfSub = (s: number) =>
    s <= 2024 ? 'ACC · Big 12 · Big East · Big Ten · Pac-12 · SEC' : 'ACC · Big 12 · Big East · Big Ten · SEC';

  if (selectedTeam) {
    const histArr = selectedTeam.history[String(season)];
    const benchRow = histArr ? activeRow : row2026;
    missingSeasonFallback = !histArr && season !== 2026;
    shownTeamLabel = histArr ? activeLabel : '2025–26';
    const bench = selectedTeam.is_power ? benchRow.power : benchRow.mid;
    leftTitle = selectedTeam.is_power ? `Power Avg · ${shownTeamLabel}` : `Mid-Major Avg · ${shownTeamLabel}`;
    leftBadge = selectedTeam.is_power ? `${benchRow.n_power_teams} teams` : `${benchRow.n_mid_teams} teams`;
    leftSub = `${shownTeamLabel} conference-tier average`;
    leftShares = bench;
    leftPlanks = selectedTeam.is_power ? benchRow.power_planks : benchRow.mid_planks;

    if (histArr) {
      rightShares = { ret_h: histArr[0], ret_t: histArr[1], tr1: histArr[2], new_d1: histArr[3] };
      rightPlanks = sharesToPlanks(rightShares);
    } else {
      rightShares = selectedTeam.shares;
      rightPlanks = selectedTeam.planks;
    }
    rightTitle = `${selectedTeam.short} · ${shownTeamLabel}`;
    rightBadge = selectedTeam.ap_rank ? `AP #${selectedTeam.ap_rank}` : selectedTeam.conf;
    rightSub =
      shownTeamLabel === '2025–26'
        ? `${selectedTeam.wins}–${selectedTeam.losses} record (${formatSigned(selectedTeam.margin, 1)} pts/g margin)`
        : `${selectedTeam.conf} · 2025–26 record: ${selectedTeam.wins}–${selectedTeam.losses}`;
  } else if (scope === 'power') {
    leftTitle = '2019–20 · Power Conferences';
    leftBadge = `${row2020.n_power_teams} teams`;
    leftSub = `Before 2021 rule (${row2020.n_power_confs} Power leagues incl. Pac-12)`;
    leftShares = row2020.power;
    leftPlanks = row2020.power_planks;

    rightTitle = `${activeLabel} · Power Conferences`;
    rightBadge = `${activeRow.n_power_teams} teams`;
    rightSub = powerConfSub(activeRow.season);
    rightShares = activeRow.power;
    rightPlanks = activeRow.power_planks;
  } else if (scope === 'mid') {
    leftTitle = '2019–20 · Mid-Major';
    leftBadge = `${row2020.n_mid_teams} teams`;
    leftSub = `Before 2021 rule (${row2020.n_mid_confs} non-Power leagues)`;
    leftShares = row2020.mid;
    leftPlanks = row2020.mid_planks;

    rightTitle = `${activeLabel} · Mid-Major`;
    rightBadge = `${activeRow.n_mid_teams} teams`;
    rightSub = `All ${activeRow.n_mid_confs} non-Power conferences`;
    rightShares = activeRow.mid;
    rightPlanks = activeRow.mid_planks;
  } else if (scope === 'ap25') {
    leftTitle = 'Other Power Teams';
    leftBadge = '54 teams';
    leftSub = '2025–26 unranked Power average';
    leftShares = core.tier_portraits_2026.Other_Power.shares;
    leftPlanks = core.tier_portraits_2026.Other_Power.planks;

    rightTitle = 'AP Top 25';
    rightBadge = '25 teams';
    rightSub = '2025–26 Final AP Poll';
    rightShares = core.tier_portraits_2026.AP_Top_25.shares;
    rightPlanks = core.tier_portraits_2026.AP_Top_25.planks;
  }

  const formatReturningSummary = (s: FourWayShares, p: FourWayPlanks): string => {
    const pct = (s.ret_h + s.ret_t).toFixed(1);
    const cnt = p.ret_h + p.ret_t;
    return `${pct}% returning · ${cnt} of 200 min`;
  };

  const ap25Portrait = core.tier_portraits_2026.AP_Top_25;
  const otherPowPortrait = core.tier_portraits_2026.Other_Power;
  // League-neutral #1 YoY improver & top-ranked team for the active Power conference gallery
  const activeConfTopYoY = [...confStripTeams]
    .filter((t) => t.d_margin !== null && t.d_margin > 0)
    .sort((a, b) => (b.d_margin ?? -99) - (a.d_margin ?? -99))[0] ?? null;
  const activeConfTopAp = [...confStripTeams]
    .filter((t) => t.ap_rank !== null)
    .sort((a, b) => (a.ap_rank ?? 99) - (b.ap_rank ?? 99))[0] ?? null;
  const confSpotlightB =
    activeConfTopAp && activeConfTopAp.id !== activeConfTopYoY?.id
      ? activeConfTopAp
      : confStripTeams.find((t) => t.id !== activeConfTopYoY?.id) ?? null;

  const handleSelectTeam = (tid: number | null) => {
    setSelectedTeamId(tid);
    setSearchOpen(false);
    setSearchQuery('');
    setIsPlayingSeasons(false);
    if (tid !== null) ensureRosters();
  };

  const handleGallerySelect = (tid: number) => {
    setGalleryTeamId((cur) => (cur === tid ? null : tid));
    ensureRosters();
  };

  const activeRoster = selectedTeam && rosters ? rosters[String(selectedTeam.id)] : null;
  const galleryRoster = galleryTeam && rosters ? rosters[String(galleryTeam.id)] : null;
  const sliderDisabled = selectedTeam === null && scope === 'ap25';
  const displayedSeasonLabel = sliderDisabled
    ? '2025–26'
    : selectedTeam
      ? shownTeamLabel
      : activeLabel;
  const leftRetPct = leftShares.ret_h + leftShares.ret_t;
  const rightRetPct = rightShares.ret_h + rightShares.ret_t;
  const retDeltaPp = rightRetPct - leftRetPct;

  const handleTogglePlaySeasons = () => {
    if (sliderDisabled) return;
    if (isPlayingSeasons) {
      setIsPlayingSeasons(false);
    } else {
      if (season >= 2026) setSeason(2020);
      setIsPlayingSeasons(true);
    }
  };

  return (
    <div className="page" data-cb-mode={usePatterns ? 'true' : 'false'}>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      {/* Minimal sticky newsroom top navigation — neutral national framing for 18-school BTAA appeal */}
      <header className="top-nav">
        <div className="top-nav-id">
          <span className="top-nav-brand">The Roster Ledger</span>
          <span className="top-nav-subtitle" style={{ marginLeft: 10 }}>
            {core.meta.n_teams_2026} Programs · 2019–20 to 2025–26
          </span>
        </div>
        <nav className="top-nav-links" aria-label="Story sections">
          <a className={`nav-link ${activeNavSection === 'pipeline' ? 'active' : ''}`} href="#pipeline">
            1. Transfer Market
          </a>
          <a className={`nav-link ${activeNavSection === 'portal-market' ? 'active' : ''}`} href="#portal-market">
            2. Power vs. Mid-Major
          </a>
          <a className={`nav-link ${activeNavSection === 'crunch-time' ? 'active' : ''}`} href="#crunch-time">
            3. Crunch Time
          </a>
          <a className={`nav-link ${activeNavSection === 'methodology' ? 'active' : ''}`} href="#methodology">
            Methodology
          </a>
          <button type="button" className="ghost-btn" onClick={handleCopyPageLink} aria-live="polite">
            {navCopyState === 'copied' ? 'Link Copied' : navCopyState === 'failed' ? 'Copy Unavailable' : 'Share Link'}
          </button>
          <button
            type="button"
            className="ghost-btn"
            aria-pressed={usePatterns}
            onClick={() => setUsePatterns((v) => !v)}
          >
            {usePatterns ? 'Colorblind Mode: On' : 'Colorblind Mode'}
          </button>
        </nav>
        <div className="nav-progress-track" aria-hidden="true">
          <div className="nav-progress-fill" style={{ width: `${scrollPct.toFixed(1)}%` }} />
        </div>
      </header>

      <main id="main-content">
      {/* Crisp sports journalism hero — always-visible sport deck line on mobile & desktop */}
      <section className="hero-top">
        <div>
          <p className="hero-deck">NCAA Division I Women&apos;s Basketball · 2019–20 to 2025–26</p>
          <h1 className="hero-title">Returners fell below half the minutes</h1>
        </div>
        <p className="hero-prose">
          Every game divides <strong>200 player-minutes</strong> (5 players × 40 minutes). After the NCAA ended its
          one-year sit-out rule in <strong>April 2021</strong>, players switching schools via the{' '}
          <strong>transfer portal</strong> pushed returning minutes below half for the first time in 2025–26. The data
          cover all <strong>five Power conferences</strong> (Big Ten, SEC, ACC, Big 12, Big East) and 26{' '}
          <strong>Mid-Major</strong> leagues.
        </p>
      </section>

      {/* Single-row interactive toolbar */}
      <section className="explorer-bar" aria-label="Floor explorer controls">
        <div className="bar-group">
          <span className="bar-label">View</span>
          <SegmentedControl
            ariaLabel="Division scope"
            value={selectedTeam === null ? scope : null}
            onChange={(next) => {
              setSelectedTeamId(null);
              setIsPlayingSeasons(false);
              setScope(next);
            }}
            options={[
              { value: 'all' as ScopeMode, label: `All D-I (${activeRow.n_teams})` },
              { value: 'power' as ScopeMode, label: `Power (${activeRow.n_power_teams})` },
              { value: 'mid' as ScopeMode, label: `Mid-Major (${activeRow.n_mid_teams})` },
              { value: 'ap25' as ScopeMode, label: 'AP Top 25 vs. Power' },
            ]}
          />
        </div>

        <div className="bar-group season-wrap">
          <label className="bar-label" htmlFor="season-slider">
            Season
          </label>
          <button
            type="button"
            className="play-season-btn"
            disabled={sliderDisabled}
            aria-pressed={isPlayingSeasons}
            aria-label={isPlayingSeasons ? 'Pause season animation' : 'Play 2019-20 to 2025-26 progression'}
            title={isPlayingSeasons ? 'Pause season progression' : 'Watch 2019–20 → 2025–26 progression'}
            onClick={handleTogglePlaySeasons}
          >
            {isPlayingSeasons ? '❚❚' : '▶'}
          </button>
          <span className="season-tick" aria-hidden="true">&apos;20</span>
          <input
            id="season-slider"
            type="range"
            className="season-range"
            min={2020}
            max={2026}
            step={1}
            value={sliderDisabled ? 2026 : season}
            disabled={sliderDisabled}
            title={sliderDisabled ? 'AP Top 25 comparison uses the final 2025–26 poll' : 'Drag to compare seasons from 2019–20 to 2025–26'}
            onChange={(e) => {
              setIsPlayingSeasons(false);
              setSeason(Number(e.target.value));
            }}
          />
          <span
            className="season-val"
            style={sliderDisabled ? { color: 'var(--ink-subtle)' } : undefined}
            title={sliderDisabled ? 'AP Top 25 comparison uses the final 2025–26 poll' : undefined}
          >
            {displayedSeasonLabel}
          </span>
        </div>

        <div className="bar-group" ref={searchWrapRef}>
          <div className="search-wrap">
            <label htmlFor="school-search" className="sr-only">
              Find any Division I school
            </label>
            <input
              id="school-search"
              type="text"
              role="combobox"
              aria-expanded={searchOpen}
              aria-controls="school-search-listbox"
              aria-autocomplete="list"
              aria-activedescendant={searchOpen && filteredSearch[highlightIdx] ? `school-opt-${filteredSearch[highlightIdx].id}` : undefined}
              className="search-input"
              placeholder={selectedTeam ? `Selected: ${selectedTeam.short}` : 'Search 363 schools…'}
              value={searchQuery}
              onFocus={() => {
                setSearchOpen(true);
                setHighlightIdx(0);
              }}
              onClick={() => {
                setSearchOpen(true);
              }}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
                setHighlightIdx(0);
              }}
              onKeyDown={(e) => {
                if (!searchOpen) return;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setHighlightIdx((i) => Math.min(filteredSearch.length - 1, i + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setHighlightIdx((i) => Math.max(0, i - 1));
                } else if (e.key === 'Enter' && filteredSearch[highlightIdx]) {
                  e.preventDefault();
                  handleSelectTeam(filteredSearch[highlightIdx].id);
                } else if (e.key === 'Escape') {
                  setSearchOpen(false);
                }
              }}
            />
            {(searchQuery || selectedTeam) && (
              <button
                type="button"
                className="search-clear"
                aria-label="Clear school selection"
                onClick={() => handleSelectTeam(null)}
              >
                ×
              </button>
            )}
            {searchOpen && (
              <ul className="search-dropdown" id="school-search-listbox" role="listbox" aria-label="Matching schools">
                {filteredSearch.length === 0 ? (
                  <li role="option" aria-selected={false} style={{ padding: '8px 12px', fontSize: 13, color: '#767676' }}>
                    No matching school
                  </li>
                ) : (
                  filteredSearch.map((t, idx) => (
                    <li
                      key={t.id}
                      id={`school-opt-${t.id}`}
                      role="option"
                      aria-selected={idx === highlightIdx}
                    >
                      <button
                        type="button"
                        tabIndex={-1}
                        className={`search-option ${idx === highlightIdx ? 'highlighted' : ''}`}
                        onClick={() => handleSelectTeam(t.id)}
                      >
                        <span className="search-school-name">
                          <strong>{t.short}</strong> {t.ap_rank ? `(#${t.ap_rank})` : ''}
                        </span>
                        <span className="search-meta">
                          {t.conf} · {(t.shares.ret_h + t.shares.ret_t).toFixed(0)}% ret.
                        </span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
          <button
            type="button"
            className="ghost-btn"
            aria-pressed={showTrendTable}
            onClick={() => setShowTrendTable((v) => !v)}
          >
            {showTrendTable ? 'Hide Table' : 'View Table'}
          </button>
        </div>
      </section>

      {/* Visual 2-Half Role Key: Permanent "1 square = 1 min" decoding rule + Returning (left) vs. New (right) */}
      <div className="role-key-strip" aria-label="How to read the four player groups on the 200-minute court">
        <div className="role-key-half role-key-returning">
          <span className="role-key-group-label">← Returning to team (Blue) · 1 square = 1 of 200 min</span>
          <div className="role-key-items">
            <span className="role-key-entry">
              <span className="swatch" style={{ background: ROLE_META.ret_h.color }} />
              <span>
                <strong>{ROLE_META.ret_h.short}</strong>
                <span className="role-key-desc"> · {ROLE_META.ret_h.desc}</span>
              </span>
            </span>
            <span className="role-key-entry">
              <span
                className={`swatch ${usePatterns ? 'swatch-pat-ret' : ''}`}
                style={{ backgroundColor: ROLE_META.ret_t.color }}
              />
              <span>
                <strong>{ROLE_META.ret_t.short}</strong>
                <span className="role-key-desc"> · {ROLE_META.ret_t.desc}</span>
              </span>
            </span>
          </div>
        </div>

        <div className="role-key-divider" aria-hidden="true">
          <span className="half-swatch" />
          <span>50%</span>
        </div>

        <div className="role-key-half role-key-new">
          <span className="role-key-group-label">New to team (Warm) →</span>
          <div className="role-key-items">
            <span className="role-key-entry">
              <span className="swatch" style={{ backgroundColor: ROLE_META.tr1.color }} />
              <span>
                <strong>{ROLE_META.tr1.short}</strong>
                <span className="role-key-desc"> · {ROLE_META.tr1.desc}</span>
              </span>
            </span>
            <span className="role-key-entry">
              <span
                className={`swatch ${usePatterns ? 'swatch-pat-new' : ''}`}
                style={{ backgroundColor: ROLE_META.new_d1.color }}
              />
              <span>
                <strong>{ROLE_META.new_d1.short}</strong>
                <span className="role-key-desc"> · {ROLE_META.new_d1.desc}</span>
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Mobile-only compact before/after baseline comparison right above the focus court */}
      <div className="mobile-baseline-strip" aria-hidden="true">
        <span>{leftTitle.split(' · ')[0]}: <strong>{leftRetPct.toFixed(1)}%</strong></span>
        <span>→</span>
        <span>{rightTitle.split(' · ')[0]}: <strong>{rightRetPct.toFixed(1)}%</strong> ({formatSigned(retDeltaPp, 1)} pp)</span>
      </div>

      {/* HERO VISUAL CENTERPIECE: Two boxless 200-minute basketball courts with strictly locked 2-row headers */}
      <section className="hero-floors" aria-label="200-minute basketball floor comparison">
        <article className="floor-col">
          <div className="floor-col-head">
            <div className="floor-head-row1">
              <h2 className="floor-col-title" title={leftTitle}>
                {leftTitle}
              </h2>
              <span className="floor-meta-tag">{leftBadge}</span>
            </div>
            <div className="floor-head-row2">
              <span className="floor-sub-left" title={leftSub}>
                {leftSub}
              </span>
              <span className="floor-sub-right">{formatReturningSummary(leftShares, leftPlanks)}</span>
            </div>
          </div>
          <CourtFloor
            planks={leftPlanks}
            shares={leftShares}
            size="hero"
            usePatterns={usePatterns}
            idPrefix="hero-left"
            ariaLabel={`${leftTitle} 200-minute floor: ${leftShares.ret_h.toFixed(1)}% homegrown returners, ${leftShares.ret_t.toFixed(1)}% returning transfers, ${leftShares.tr1.toFixed(1)}% first-year transfers, ${leftShares.new_d1.toFixed(1)}% freshmen and Division I newcomers`}
          />
          <FloorReadout shares={leftShares} planks={leftPlanks} usePatterns={usePatterns} />
        </article>

        <article className="floor-col floor-col-focus">
          <div className="floor-col-head">
            <div className="floor-head-row1">
              <h2 className="floor-col-title" title={rightTitle}>
                {rightTitle}
              </h2>
              <span className={selectedTeam?.ap_rank ? 'floor-badge' : 'floor-meta-tag'}>{rightBadge}</span>
            </div>
            <div className="floor-head-row2">
              <span className="floor-sub-left" title={rightSub}>
                {rightSub}
              </span>
              <span className="floor-sub-right">{formatReturningSummary(rightShares, rightPlanks)}</span>
            </div>
          </div>
          <CourtFloor
            planks={rightPlanks}
            shares={rightShares}
            size="hero"
            usePatterns={usePatterns}
            idPrefix="hero-right"
            ariaLabel={`${rightTitle} 200-minute floor: ${rightShares.ret_h.toFixed(1)}% homegrown returners, ${rightShares.ret_t.toFixed(1)}% returning transfers, ${rightShares.tr1.toFixed(1)}% first-year transfers, ${rightShares.new_d1.toFixed(1)}% freshmen and Division I newcomers`}
          />
          <FloorReadout
            shares={rightShares}
            planks={rightPlanks}
            compareShares={leftShares}
            usePatterns={usePatterns}
          />
        </article>
      </section>

      {/* Context-aware dynamic footnote strictly synced to the rendered season & shares */}
      {selectedTeam ? (
        <p className="hero-footnote">
          <strong>
            {selectedTeam.short} in {shownTeamLabel}:
          </strong>{' '}
          {(rightShares.ret_h + rightShares.ret_t).toFixed(1)}% of minutes came from returning players (
          {rightShares.ret_h.toFixed(1)}% homegrown + {rightShares.ret_t.toFixed(1)}% returning transfers), while{' '}
          {(rightShares.ret_t + rightShares.tr1).toFixed(1)}% came from players who transferred in at some point.
          {missingSeasonFallback && (
            <>
              {' '}
              <em>({selectedTeam.short} has no completed D-I box-score data for {activeLabel}; showing 2025–26.)</em>
            </>
          )}{' '}
          <button type="button" className="inline-school-link" onClick={() => handleSelectTeam(null)}>
            Back to All D-I
          </button>
        </p>
      ) : scope === 'ap25' ? (
        <p className="hero-footnote">
          AP Top 25 (Associated Press nationally ranked) contenders got{' '}
          <strong>{ap25Portrait.continuity_pct.toFixed(1)}%</strong> of their minutes from returning players, including{' '}
          {ap25Portrait.shares.ret_t.toFixed(1)}% from returning transfers. They gave far fewer minutes to freshmen and
          newcomers ({ap25Portrait.shares.new_d1.toFixed(1)}%) than unranked Power teams did (
          {otherPowPortrait.shares.new_d1.toFixed(1)}%).
        </p>
      ) : (
        <p className="hero-footnote">
          Returning minutes dipped below 50% in 2025–26 as steady transfer movement coincided with the end of the
          NCAA&apos;s pandemic extra-year eligibility rule. That expiration cut fifth-year+ seniors from{' '}
          <strong>{row2025.pct_5th_plus_yr_all.toFixed(1)}%</strong> of all minutes in 2024–25 to{' '}
          <strong>{row2026.pct_5th_plus_yr_all.toFixed(1)}%</strong> in 2025–26.
        </p>
      )}

      {/* Accessible Trend Table toggle */}
      <SmoothCollapse open={showTrendTable}>
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Season</th>
                <th className="num">Homegrown</th>
                <th className="num">Returning Transfers</th>
                <th className="num">Total Returning</th>
                <th className="num">1st-Yr Transfers</th>
                <th className="num">Freshmen &amp; New</th>
                <th className="num">New Transfers</th>
                <th className="num">Teams &lt;50% Ret.</th>
              </tr>
            </thead>
            <tbody>
              {core.season_trend
                .filter((r) => r.season >= 2020)
                .map((r) => (
                  <tr key={r.season}>
                    <td className="num">{fmtSeason(r.label)}</td>
                    <td className="num">{r.all.ret_h.toFixed(1)}%</td>
                    <td className="num">{r.all.ret_t.toFixed(1)}%</td>
                    <td className="num">{(r.all.ret_h + r.all.ret_t).toFixed(1)}%</td>
                    <td className="num">{r.all.tr1.toFixed(1)}%</td>
                    <td className="num">{r.all.new_d1.toFixed(1)}%</td>
                    <td className="num">{r.n_new_transfers.toLocaleString()}</td>
                    <td className="num">
                      {r.teams_under_half_returning} / {r.n_teams}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </SmoothCollapse>

      {/* Selected Team Roster Ledger Drawer (Hero) */}
      <SmoothCollapse open={Boolean(selectedTeam)}>
        {selectedTeam && (
          <TeamRosterDrawer
            team={selectedTeam}
            allTeams={teams}
            roster={activeRoster}
            rosterError={rosterError}
            onRetryRosters={ensureRosters}
            usePatterns={usePatterns}
            id="team-roster-drawer"
            idPrefix="drawer-hero"
            showCourt={false}
            viewingSeasonLabel={shownTeamLabel}
            closeLabel="Back to All D-I"
            onClose={() => handleSelectTeam(null)}
          />
        )}
      </SmoothCollapse>

      {/* POWER CONFERENCE FLOOR GALLERY (Defaults to Big Ten 18, switchable across all 5 Power leagues) */}
      <section className="b10-section" aria-labelledby="b10-heading">
        <div className="strip-head">
          <div>
            <h2 className="strip-title" id="b10-heading">
              How all {confStripTeams.length} {activeConf} teams split their 200 minutes
            </h2>
            <p className="strip-sub">
              Every card shows one Power-conference school on the same 200-minute court.{' '}
              <strong>Click any card</strong> to open its transfer roster below.
              {activeConfTopYoY && (
                <>
                  {' '}
                  Try{' '}
                  <button
                    type="button"
                    className="inline-school-link"
                    onClick={() => {
                      setGalleryTeamId(activeConfTopYoY.id);
                      ensureRosters();
                    }}
                  >
                    {activeConfTopYoY.short}
                  </button>{' '}
                  ({formatSigned(activeConfTopYoY.d_margin ?? 0, 1)} pts/g jump)
                </>
              )}
              {confSpotlightB && (
                <>
                  {' '}
                  or {confSpotlightB.ap_rank ? `AP #${confSpotlightB.ap_rank} ` : ''}
                  <button
                    type="button"
                    className="inline-school-link"
                    onClick={() => {
                      setGalleryTeamId(confSpotlightB.id);
                      ensureRosters();
                    }}
                  >
                    {confSpotlightB.short}
                  </button>
                </>
              )}
              {activeConfTopYoY || confSpotlightB ? '.' : ''}
            </p>
          </div>
          <div className="bar-group">
            <span className="bar-label">Sort</span>
            <SegmentedControl
              ariaLabel="Sort conference schools"
              value={b10Sort}
              onChange={setB10Sort}
              options={[
                { value: 'continuity' as B10SortMode, label: 'Returning %' },
                { value: 'portal' as B10SortMode, label: 'Transfer %' },
                { value: 'margin' as B10SortMode, label: 'Pts Margin' },
                { value: 'alpha' as B10SortMode, label: 'A–Z' },
              ]}
            />
          </div>
        </div>

        <div className="conf-strip-controls">
          <div className="bar-group">
            <span className="bar-label">Power League</span>
            <SegmentedControl
              ariaLabel="Power conference selector"
              value={activeConf}
              onChange={setActiveConf}
              options={POWER_CONFS.map((c) => ({ value: c, label: c }))}
            />
          </div>
          <div className="inline-mini-legend" style={{ marginBottom: 0 }} aria-hidden="true">
            <span>
              <span className="readout-dot" style={{ background: ROLE_META.ret_h.color }} /> {ROLE_META.ret_h.short}
            </span>
            <span>
              <span
                className={`readout-dot ${usePatterns ? 'swatch-pat-ret' : ''}`}
                style={{ backgroundColor: ROLE_META.ret_t.color }}
              />{' '}
              {ROLE_META.ret_t.short}
            </span>
            <span>
              <span className="readout-dot" style={{ background: ROLE_META.tr1.color }} /> {ROLE_META.tr1.short}
            </span>
            <span>
              <span
                className={`readout-dot ${usePatterns ? 'swatch-pat-new' : ''}`}
                style={{ backgroundColor: ROLE_META.new_d1.color }}
              />{' '}
              {ROLE_META.new_d1.short}
            </span>
          </div>
        </div>

        <div className="b10-grid">
          {confStripTeams.map((t) => {
            const cont = t.shares.ret_h + t.shares.ret_t;
            const everTr = t.shares.ret_t + t.shares.tr1;
            const isSel = galleryTeamId === t.id;
            const isHeroSel = selectedTeamId === t.id;
            const isLeagueTopYoY = activeConfTopYoY !== null && t.id === activeConfTopYoY.id;
            const readoutText =
              b10Sort === 'portal' ? `${everTr.toFixed(0)}% transfer` : `${cont.toFixed(0)}% back`;
            const officialHex = getOfficialSchoolColor(t.id, t.color);
            const brandInfo = OFFICIAL_SCHOOL_COLORS[t.id];
            return (
              <button
                key={t.id}
                type="button"
                className={`mini-floor-btn ${isSel ? 'selected' : ''} ${isHeroSel && !isSel ? 'hero-linked' : ''}`}
                style={{ '--school-border': officialHex } as React.CSSProperties}
                title={brandInfo ? `${t.name} · Official color: ${brandInfo.colorName} · Click to inspect roster` : `${t.name} · Click to inspect roster`}
                aria-pressed={isSel}
                onClick={() => handleGallerySelect(t.id)}
              >
                <CourtFloor
                  planks={t.planks}
                  size="mini"
                  usePatterns={usePatterns}
                  idPrefix={`conf-${t.id}`}
                  ariaLabel={`${t.short}: ${cont.toFixed(0)}% returning, ${everTr.toFixed(0)}% transfer minutes`}
                />
                <div className="mini-floor-meta">
                  <span className="mini-floor-name">{t.short}</span>
                  <span className="mini-floor-pct">{readoutText}</span>
                </div>
                <div className="mini-floor-sub">
                  <span className="mini-floor-sub-left">
                    <span>
                      {t.wins}–{t.losses}
                    </span>
                    {t.ap_rank !== null && <span className="mini-pill-tag">AP #{t.ap_rank}</span>}
                    {isLeagueTopYoY && t.d_margin !== null && (
                      <span className="mini-pill-gold" title={`${t.short} improved by ${formatSigned(t.d_margin, 1)} pts/game vs. 2024–25 (#1 ${activeConf} jump)`}>
                        {formatSigned(t.d_margin, 1)} YoY
                      </span>
                    )}
                  </span>
                  <span>{formatSigned(t.margin, 1)} pts/g</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* In-place roster drawer directly below the conference gallery (0px page jump!) */}
        <SmoothCollapse open={Boolean(galleryTeam)}>
          {galleryTeam && (
            <TeamRosterDrawer
              team={galleryTeam}
              allTeams={teams}
              roster={galleryRoster}
              rosterError={rosterError}
              onRetryRosters={ensureRosters}
              usePatterns={usePatterns}
              id="gallery-roster-drawer"
              idPrefix="drawer-gallery"
              showCourt={true}
              onClose={() => setGalleryTeamId(null)}
              onCompareAtTop={() => handleCompareAtTop(galleryTeam.id)}
            />
          )}
        </SmoothCollapse>
      </section>

      {/* PART 1: Transfer Market & Scoring Exchange Rate */}
      <PipelineSection
        tierFlows={core.tier_flows_2026}
        sankey={core.sankey_3stage_2026}
        topDecile={core.top_decile_mid_major}
        exchangeRate={core.exchange_rate_2022_2026}
        teams={teams}
        rosters={rosters}
        rosterError={rosterError}
        usePatterns={usePatterns}
        onEnsureRosters={ensureRosters}
        onCompareAtTop={handleCompareAtTop}
      />

      {/* PART 2: Power vs. Mid-Major Transfer Markets */}
      <AsymmetricLedgerSection
        ols={core.asymmetric_ledger_ols}
        tierPortraits={core.tier_portraits_2026}
        conferences={core.conference_balance_2026}
        defunctDepartures={core.meta.defunct_departures_2026}
        teams={teams}
        rosters={rosters}
        rosterError={rosterError}
        usePatterns={usePatterns}
        selectedHeroTeamId={selectedTeamId}
        onOpenMethodology={handleOpenMethodology}
        onEnsureRosters={ensureRosters}
        onCompareAtTop={handleCompareAtTop}
      />

      {/* PART 3: Crunch Time */}
      <ClutchSection clutch={core.pbp_clutch_2026} uclaTeam={teams.find((t) => t.id === 26)} usePatterns={usePatterns} />
      </main>

      {/* Story Ending + GM Playbook + Credits + Collapsed Methodology Appendix */}
      <FormulaAuditSection
        core={core}
        teams={teams}
        openSignal={methodOpenSignal}
      />
    </div>
  );
};
