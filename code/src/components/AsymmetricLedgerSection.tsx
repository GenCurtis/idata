import React, { useMemo, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import { getOfficialSchoolColor } from '../data/officialSchoolColors';
import type { ConferenceBalanceRow, DefunctDeparture, LedgerCore, TeamRecord, TeamRoster } from '../types';
import { getSystem2Palette, PURDUE_AGED_GOLD } from '../utils/palette';
import { formatSigned, ROLE_META, ROLE_ORDER } from '../utils/planks';
import { SegmentedControl } from './SegmentedControl';
import { SmoothCollapse } from './SmoothCollapse';
import { TeamRosterDrawer } from './TeamRosterDrawer';

interface AsymmetricLedgerSectionProps {
  ols: LedgerCore['asymmetric_ledger_ols'];
  tierPortraits: LedgerCore['tier_portraits_2026'];
  conferences: ConferenceBalanceRow[];
  defunctDepartures?: DefunctDeparture[];
  teams: TeamRecord[];
  rosters: Record<string, TeamRoster> | null;
  rosterError?: string | null;
  usePatterns: boolean;
  selectedHeroTeamId?: number | null;
  onOpenMethodology?: () => void;
  onEnsureRosters: () => void;
  onCompareAtTop: (teamId: number) => void;
}

type ShiftViewMode = 'b10_shift' | 'ap25_shift' | 'movers_shift' | 'all_dots';

/** Build a horizontal bar rounded ONLY on its outer tip so its baseline edge sits flush against the zero axis. */
function outerRoundedBar(x0: number, y: number, w: number, h: number, side: 'left' | 'right', r = 2.5): string {
  const absW = Math.abs(w);
  if (absW < 0.2) return '';
  const rad = Math.min(r, absW, h / 2);
  if (side === 'right') {
    const x1 = x0 + absW;
    return `M ${x0} ${y} H ${x1 - rad} Q ${x1} ${y} ${x1} ${y + rad} V ${y + h - rad} Q ${x1} ${y + h} ${x1 - rad} ${y + h} H ${x0} Z`;
  }
  const x1 = x0 - absW;
  return `M ${x0} ${y} H ${x1 + rad} Q ${x1} ${y} ${x1} ${y + rad} V ${y + h - rad} Q ${x1} ${y + h} ${x1 + rad} ${y + h} H ${x0} Z`;
}

/** Build a sleek quadratic-Bezier comet tail stopping at destination marker perimeter + subtle tangent-aligned chevron. */
function buildCometVector(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  archUp: boolean,
  endOffset = 5.5,
  wingLen = 5.2,
  wingSpread = 3.0,
): { shaftPath: string; chevronPath: string | null } | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < endOffset + 3) return null;

  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  // Subtle perpendicular bow separates overlapping horizontal trajectories cleanly
  const bend = Math.min(10, len * 0.08);
  let nx = -dy / len;
  let ny = dx / len;
  if ((archUp && ny > 0) || (!archUp && ny < 0)) {
    nx = -nx;
    ny = -ny;
  }
  const cx = mx + nx * bend;
  const cy = my + ny * bend;

  // Tangent at P1 is (P1 - C); pull shaft end slightly back to kiss destination marker edge cleanly
  const tdx = x1 - cx;
  const tdy = y1 - cy;
  const tLen = Math.hypot(tdx, tdy) || 1;
  const tx = tdx / tLen;
  const ty = tdy / tLen;
  const px = -ty;
  const py = tx;

  const ex = x1 - tx * endOffset;
  const ey = y1 - ty * endOffset;

  let chevronPath: string | null = null;
  if (len >= 18) {
    const effWing = Math.min(wingLen, (len - endOffset) * 0.36);
    const effSpread = Math.min(wingSpread, (len - endOffset) * 0.22);
    const w1x = ex - tx * effWing + px * effSpread;
    const w1y = ey - ty * effWing + py * effSpread;
    const w2x = ex - tx * effWing - px * effSpread;
    const w2y = ey - ty * effWing - py * effSpread;
    chevronPath = `M ${w1x.toFixed(1)} ${w1y.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)} L ${w2x.toFixed(1)} ${w2y.toFixed(1)}`;
  }

  return {
    shaftPath: `M ${x0.toFixed(1)} ${y0.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    chevronPath,
  };
}

function getTeamShiftCoords(t: TeamRecord): {
  ret25: number;
  ret26: number;
  m25: number;
  m26: number;
  dm: number;
} | null {
  const h25 = t.history['2025'];
  if (!h25 || t.d_margin === null) return null;
  const ret25 = h25[0] + h25[1];
  const ret26 = t.shares.ret_h + t.shares.ret_t;
  const m26 = t.margin;
  const m25 = m26 - t.d_margin;
  return { ret25, ret26, m25, m26, dm: t.d_margin };
}

export const AsymmetricLedgerSection: React.FC<AsymmetricLedgerSectionProps> = ({
  ols,
  tierPortraits,
  conferences,
  defunctDepartures = [],
  teams,
  rosters,
  rosterError,
  usePatterns,
  selectedHeroTeamId = null,
  onOpenMethodology,
  onEnsureRosters,
  onCompareAtTop,
}) => {
  const sys2 = getSystem2Palette(usePatterns);
  const posCol = sys2.pos;
  const negCol = sys2.neg;
  const gradBarCol = sys2.gradBar;
  const gradTxtCol = sys2.gradTxt;
  const inFillCol = sys2.inFill;
  const outFillCol = sys2.outFill;
  const [confMode, setConfMode] = useState<'extremes' | 'all'>('extremes');
  const [shiftMode, setShiftMode] = useState<ShiftViewMode>('b10_shift');
  const [hoveredTeamId, setHoveredTeamId] = useState<number | null>(null);
  const [shiftSelectedId, setShiftSelectedId] = useState<number | null>(null);
  const [snapSelectedId, setSnapSelectedId] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const handleShiftSelect = (tid: number) => {
    setShiftSelectedId((cur) => (cur === tid ? null : tid));
    onEnsureRosters();
  };

  const handleSnapSelect = (tid: number) => {
    setSnapSelectedId((cur) => (cur === tid ? null : tid));
    onEnsureRosters();
  };

  const topConfs = useMemo(() => conferences.slice(0, 7), [conferences]);
  const midConfs = useMemo(() => conferences.slice(7, -7), [conferences]);
  const botConfs = useMemo(() => conferences.slice(-7), [conferences]);
  const omittedCount = midConfs.length;

  // Translate audited per-unit slopes & 95% ranges into 1 All-Conference starter (10 GameScore/team-game)
  const STARTER_UNIT = 10;
  const midAddP = ols.mid_major_with_prev_margin.params.arr_adj;
  const midDepP = ols.mid_major_with_prev_margin.params.dep_raw;
  const midGradP = ols.mid_major_with_prev_margin.params.non_portal_exit;
  const powAddP = ols.power_with_prev_margin.params.arr_adj;
  const powDepP = ols.power_with_prev_margin.params.dep_raw;
  const powGradP = ols.power_with_prev_margin.params.non_portal_exit;

  const midAdd = midAddP.coef * STARTER_UNIT;
  const midAddCi: [number, number] = [midAddP.ci95[0] * STARTER_UNIT, midAddP.ci95[1] * STARTER_UNIT];
  const midLoss = Math.abs(midDepP.coef) * STARTER_UNIT;
  const midLossCi: [number, number] = [midDepP.ci95[0] * STARTER_UNIT, midDepP.ci95[1] * STARTER_UNIT];
  const midGrad = Math.abs(midGradP.coef) * STARTER_UNIT;
  const midGradCi: [number, number] = [midGradP.ci95[0] * STARTER_UNIT, midGradP.ci95[1] * STARTER_UNIT];

  const powAdd = powAddP.coef * STARTER_UNIT;
  const powAddCi: [number, number] = [powAddP.ci95[0] * STARTER_UNIT, powAddP.ci95[1] * STARTER_UNIT];
  const powLoss = Math.abs(powDepP.coef) * STARTER_UNIT;
  const powLossCi: [number, number] = [powDepP.ci95[0] * STARTER_UNIT, powDepP.ci95[1] * STARTER_UNIT];
  const powGrad = Math.abs(powGradP.coef) * STARTER_UNIT;
  const powGradCi: [number, number] = [powGradP.ci95[0] * STARTER_UNIT, powGradP.ci95[1] * STARTER_UNIT];
  const powRatio = powLoss / powAdd;
  const powVsGrad = powLoss / powGrad;
  const powVsGradPct = Math.round((powVsGrad - 1) * 100);
  const powDepArrWald = ols.power_with_prev_margin.wald_tests?.dep_vs_arr;
  const powDepGradWald = ols.power_with_prev_margin.wald_tests?.dep_vs_grad;
  const midDepArrWald = ols.mid_major_with_prev_margin.wald_tests?.dep_vs_arr;
  const r2MinPct = Math.round(Math.min(ols.power_with_prev_margin.r2, ols.mid_major_with_prev_margin.r2) * 100);
  const r2MaxPct = Math.round(Math.max(ols.power_with_prev_margin.r2, ols.mid_major_with_prev_margin.r2) * 100);

  const b10Conf = conferences.find((c) => c.conf_id === 7);
  const accConf = conferences.find((c) => c.conf === 'ACC');
  const patriotConf = conferences.find((c) => c.conf_id === 22);
  const b10LessPct =
    b10Conf && accConf && accConf.dep_gspg > 0 ? Math.round((1 - b10Conf.dep_gspg / accConf.dep_gspg) * 100) : 34;

  const apTp = tierPortraits.AP_Top_25;
  const opTp = tierPortraits.Other_Power;
  const mmTp = tierPortraits.Mid_Major;

  // ===== 1. Full 3-Factor Zero-Centered Roster Balance Sheet Mirror (860 x 270) =====
  const xMirror = scaleLinear().domain([-4.6, 4.6]).range([268, 804]);
  const zeroMirror = xMirror(0);

  // ===== 2. NYT/Comet Shift Vector Map & 363-Team Landscape (860 x 416) =====
  const xScat = scaleLinear().domain([0, 100]).range([54, 834]);
  const yScat = scaleLinear().domain([-36, 42]).range([364, 30]);

  const activeFocusId = hoveredTeamId ?? shiftSelectedId;
  const focusedTeam = useMemo(
    () => (activeFocusId !== null ? teams.find((t) => t.id === activeFocusId) ?? null : null),
    [teams, activeFocusId],
  );
  const shiftSelectedTeam = useMemo(
    () => (shiftSelectedId !== null ? teams.find((t) => t.id === shiftSelectedId) ?? null : null),
    [teams, shiftSelectedId],
  );
  const snapSelectedTeam = useMemo(
    () => (snapSelectedId !== null ? teams.find((t) => t.id === snapSelectedId) ?? null : null),
    [teams, snapSelectedId],
  );

  // Top 10 Risers & Bottom 10 Fallers across all 363 D-I schools (split into two non-overlapping facets!)
  const { topRisers, botFallers, riserMin, riserMax, fallerMin, fallerMax, fallersLostCoreCount } = useMemo(() => {
    const withShift = teams.filter((t) => getTeamShiftCoords(t) !== null);
    const byDm = [...withShift].sort((a, b) => (b.d_margin ?? 0) - (a.d_margin ?? 0));
    const risers = byDm.slice(0, 10);
    const fallers = byDm.slice(-10).reverse();
    const rVals = risers.map((t) => t.d_margin ?? 0);
    const fVals = fallers.map((t) => t.d_margin ?? 0);
    return {
      topRisers: risers,
      botFallers: fallers,
      riserMin: Math.min(...rVals),
      riserMax: Math.max(...rVals),
      fallerMin: Math.max(...fVals),
      fallerMax: Math.min(...fVals),
      fallersLostCoreCount: fallers.filter((t) => t.shares.ret_h + t.shares.ret_t < 50).length,
    };
  }, [teams]);

  const marqueeB10Ids = useMemo(() => new Set([26, 120, 130, 30, 2509, 77]), []);
  const marqueeAp25Ids = useMemo(() => new Set([41, 99, 26, 2628, 120, 130, 87]), []);
  const marqueeRiserIds = useMemo(() => new Set([2377, 99, 195, 2449]), []);
  const marqueeFallerIds = useMemo(() => new Set([2306, 2142, 2545, 91]), []);

  const activeShiftTeams = useMemo(() => {
    if (shiftMode === 'all_dots' || shiftMode === 'movers_shift') return [];
    const base = teams.filter((t) => {
      if (!getTeamShiftCoords(t)) return false;
      if (shiftMode === 'b10_shift') return t.is_b10;
      return t.ap_rank !== null;
    });
    const marqueeSet = shiftMode === 'b10_shift' ? marqueeB10Ids : marqueeAp25Ids;
    return [...base].sort((a, b) => {
      if (shiftMode === 'b10_shift') {
        if (a.id === 2509) return 1;
        if (b.id === 2509) return -1;
      }
      const am = marqueeSet.has(a.id) ? 1 : 0;
      const bm = marqueeSet.has(b.id) ? 1 : 0;
      if (am !== bm) return am - bm;
      return Math.abs(a.d_margin ?? 0) - Math.abs(b.d_margin ?? 0);
    });
  }, [teams, shiftMode, marqueeB10Ids, marqueeAp25Ids]);

  const yScatZoomAp = scaleLinear().domain([0, 40]).range([364, 30]);
  const xSplitLeft = scaleLinear().domain([0, 100]).range([54, 412]);
  const xSplitRight = scaleLinear().domain([0, 100]).range([476, 834]);
  const ySplit = scaleLinear().domain([-36, 42]).range([364, 48]);
  const yScatActive = shiftMode === 'ap25_shift' ? yScatZoomAp : yScat;

  const sortedStaticTeams = useMemo(() => {
    const rank = (t: TeamRecord) => {
      if (t.id === 2509 || t.id === 26 || t.id === 2628 || t.id === 77 || t.id === 41) return 3;
      if (t.ap_rank !== null || t.is_b10) return 2;
      return t.is_power ? 1 : 0;
    };
    return [...teams].sort((a, b) => rank(a) - rank(b));
  }, [teams]);

  const findTeam = (id: number) => teams.find((t) => t.id === id);
  const uclaTeam = findTeam(26);
  const uconnTeam = findTeam(41);
  const lsuTeam = findTeam(99);
  const ndTeam = findTeam(87);
  const mdTeam = findTeam(120);
  const michTeam = findTeam(130);
  const uscTeam = findTeam(30);
  const purdueTeam = findTeam(2509);
  const nwTeam = findTeam(77);
  const tcuTeam = findTeam(2628);

  const fmtShiftTag = (t: TeamRecord | undefined, suffix = ''): string => {
    if (!t) return '';
    const dStr = t.d_margin !== null ? `${formatSigned(t.d_margin, 1)} vs. '25` : '';
    const parts = [dStr, suffix].filter(Boolean).join(' · ');
    return parts ? `${t.short} (${parts})` : t.short;
  };

  const fmtCompactDelta = (t: TeamRecord | undefined, shortOverride?: string): string => {
    if (!t) return '';
    const name = shortOverride ?? t.short;
    return t.d_margin !== null ? `${name} (${formatSigned(t.d_margin, 1)})` : name;
  };

  // Curated collision-free landmarks per view mode (values bound directly to teams_2026.json!)
  const activeLandmarks = useMemo(() => {
    if (shiftMode === 'b10_shift') {
      return [
        { id: 26, label: fmtShiftTag(uclaTeam, uclaTeam?.ap_rank ? `AP #${uclaTeam.ap_rank}` : ''), lx: 523, ly: 66, anchor: 'middle' as const, leader: true },
        { id: 120, label: fmtShiftTag(mdTeam), lx: 222, ly: 122, anchor: 'end' as const, leader: true },
        { id: 130, label: fmtShiftTag(michTeam), lx: 676, ly: 112, anchor: 'start' as const, leader: true },
        { id: 30, label: fmtShiftTag(uscTeam), lx: 288, ly: 186, anchor: 'end' as const, leader: true },
        { id: 2509, label: fmtShiftTag(purdueTeam, '#1 Big Ten jump'), lx: 318, ly: 312, anchor: 'middle' as const, leader: true },
        { id: 77, label: fmtShiftTag(nwTeam), lx: 708, ly: 264, anchor: 'start' as const, leader: true },
      ];
    }
    if (shiftMode === 'ap25_shift') {
      const fmtApTag = (t: TeamRecord | undefined): string => {
        if (!t) return '';
        const parts = [
          t.d_margin !== null ? formatSigned(t.d_margin, 1) : '',
          t.ap_rank ? `AP #${t.ap_rank}` : '',
        ].filter(Boolean);
        return `${t.short} (${parts.join(' · ')})`;
      };
      return [
        { id: 41, label: fmtApTag(uconnTeam), lx: 642, ly: 68, anchor: 'start' as const, leader: true },
        { id: 99, label: fmtApTag(lsuTeam), lx: 344, ly: 76, anchor: 'end' as const, leader: true },
        { id: 26, label: fmtApTag(uclaTeam), lx: 642, ly: 108, anchor: 'start' as const, leader: true },
        { id: 2628, label: fmtApTag(tcuTeam), lx: 294, ly: 162, anchor: 'middle' as const, leader: true },
        { id: 120, label: fmtApTag(mdTeam), lx: 204, ly: 206, anchor: 'end' as const, leader: true },
        { id: 130, label: fmtApTag(michTeam), lx: 688, ly: 196, anchor: 'start' as const, leader: true },
        { id: 87, label: fmtApTag(ndTeam), lx: 356, ly: 326, anchor: 'end' as const, leader: true },
      ];
    }
    if (shiftMode === 'movers_shift') {
      return [];
    }
    return [
      { id: 41, label: uconnTeam?.ap_rank ? `${uconnTeam.short} (AP #${uconnTeam.ap_rank})` : 'UConn', lx: 622, ly: 48, anchor: 'end' as const, leader: false },
      { id: 26, label: uclaTeam?.ap_rank ? `${uclaTeam.short} (AP #${uclaTeam.ap_rank})` : 'UCLA', lx: 540, ly: 108, anchor: 'start' as const, leader: true },
      { id: 2628, label: tcuTeam?.ap_rank ? `${tcuTeam.short} (AP #${tcuTeam.ap_rank})` : 'TCU', lx: 306, ly: 104, anchor: 'start' as const, leader: false },
      { id: 2509, label: fmtShiftTag(purdueTeam), lx: 326, ly: 268, anchor: 'end' as const, leader: true },
      { id: 77, label: nwTeam?.short ?? 'Northwestern', lx: 708, ly: 260, anchor: 'start' as const, leader: false },
    ];
  }, [shiftMode, uclaTeam, uconnTeam, lsuTeam, ndTeam, mdTeam, michTeam, uscTeam, purdueTeam, nwTeam, tcuTeam]);

  const splitMoverLandmarks = useMemo(
    () => ({
      risers: [
        { id: 2377, label: fmtCompactDelta(findTeam(2377)), lx: 74, ly: 124, anchor: 'start' as const },
        { id: 99, label: fmtCompactDelta(lsuTeam), lx: 230, ly: 78, anchor: 'start' as const },
        { id: 2449, label: fmtCompactDelta(findTeam(2449)), lx: 394, ly: 124, anchor: 'end' as const },
        { id: 195, label: fmtCompactDelta(findTeam(195)), lx: 394, ly: 244, anchor: 'end' as const },
      ],
      fallers: [
        { id: 2306, label: fmtCompactDelta(findTeam(2306)), lx: 486, ly: 152, anchor: 'start' as const },
        { id: 2142, label: fmtCompactDelta(findTeam(2142)), lx: 828, ly: 294, anchor: 'end' as const },
        { id: 2545, label: fmtCompactDelta(findTeam(2545), 'SE La.'), lx: 492, ly: 340, anchor: 'start' as const },
        { id: 91, label: fmtCompactDelta(findTeam(91)), lx: 628, ly: 356, anchor: 'start' as const },
      ],
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [teams, lsuTeam],
  );

  // ===== 3. 3-Metric Gross Inflow + Gross Outflow + Net Balance Conference Chart (Seamless 3-Band Accordion!) =====
  const xConf = scaleLinear().domain([-28, 44]).range([156, 668]);
  const zeroConf = xConf(0);
  const rowStep = 26;
  const topSvgH = 34 + (topConfs.length - 1) * rowStep + 13; // 203 — flush 13px below row 7
  const midSvgH = midConfs.length * rowStep; // 442 — exact 26px pitch across seams!
  const botAxisY = 13 + (botConfs.length - 1) * rowStep + 16; // 185
  const botSvgH = botAxisY + 46; // 231

  const renderConfBand = (rows: ConferenceBalanceRow[], firstRowY: number, yLineStart: number, yLineEnd: number) => (
    <>
      {/* Vertical reference gridlines */}
      {[-20, -10, 10, 20, 30, 40].map((tk) => (
        <line key={tk} x1={xConf(tk)} y1={yLineStart} x2={xConf(tk)} y2={yLineEnd} stroke="#EFEFEB" strokeWidth="1" />
      ))}

      {/* Layer 1: Warm Purdue-gold Big Ten highlight + SC 1.4.11 bordered Gross Outflow & Inflow bars */}
      {rows.map((c, idx) => {
        const cy = firstRowY + idx * rowStep;
        const isB10 = c.conf_id === 7;
        const dep = c.dep_gspg / 10;
        const arr = c.arr_gspg / 10;
        const wOut = zeroConf - xConf(-dep);
        const wIn = xConf(arr) - zeroConf;
        const outPath = outerRoundedBar(zeroConf, cy - 6, wOut, 12, 'left', 2);
        const inPath = outerRoundedBar(zeroConf, cy - 6, wIn, 12, 'right', 2);
        return (
          <g key={`bars-${c.conf_id}`}>
            {isB10 && <rect x="16" y={cy - 12} width="842" height="24" rx="2" fill="#FBF6EC" />}
            <line x1="148" y1={cy} x2="676" y2={cy} stroke="#F5F5F1" strokeWidth="1" />
            {outPath && (
              <path d={outPath} fill={outFillCol} fillOpacity="0.92" stroke={negCol} strokeOpacity="0.72" strokeWidth="0.95" />
            )}
            {inPath && (
              <path d={inPath} fill={inFillCol} fillOpacity="0.92" stroke={posCol} strokeOpacity="0.72" strokeWidth="0.95" />
            )}
          </g>
        );
      })}

      {/* Layer 2: Zero baseline strictly ABOVE all gross bars & BELOW Net diamond markers */}
      <line data-axis="zero" x1={zeroConf} y1={yLineStart} x2={zeroConf} y2={yLineEnd} stroke="#191919" strokeWidth="1.5" />

      {/* Layer 3: Conference names, strictly legend-consistent Net Diamonds, and left-to-right OUT / IN ledger */}
      {rows.map((c, idx) => {
        const cy = firstRowY + idx * rowStep;
        const isB10 = c.conf_id === 7;
        const net = c.net_gspg / 10;
        const arr = c.arr_gspg / 10;
        const dep = c.dep_gspg / 10;
        const xNet = xConf(net);
        const d = isB10 ? 6.4 : 5.0;
        const diamondPts = `${xNet.toFixed(1)},${(cy - d).toFixed(1)} ${(xNet + d).toFixed(1)},${cy.toFixed(1)} ${xNet.toFixed(1)},${(cy + d).toFixed(1)} ${(xNet - d).toFixed(1)},${cy.toFixed(1)}`;
        const markerFill = isB10 ? PURDUE_AGED_GOLD : '#1E293B';
        return (
          <g key={`row-${c.conf_id}`}>
            <text
              x="142"
              y={cy + 4}
              textAnchor="end"
              fontSize="12.5"
              fontWeight={isB10 || c.is_power ? '700' : '500'}
              fill={isB10 ? PURDUE_AGED_GOLD : '#191919'}
            >
              {c.conf}
            </text>
            <polygon points={diamondPts} fill={markerFill} stroke="#FFFFFF" strokeWidth="1.6">
              <title>{`${c.conf}: ${formatSigned(net, 1)} net (−${dep.toFixed(1)} out / +${arr.toFixed(1)} in starter equivalents)`}</title>
            </polygon>
            <text
              x="734"
              y={cy + 4}
              textAnchor="end"
              fontSize="12.5"
              fontWeight={isB10 || c.is_power ? '700' : '600'}
              fill={net >= 0 ? posCol : negCol}
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {formatSigned(net, 1)}
            </text>
            <text
              x="854"
              y={cy + 4}
              textAnchor="end"
              fontSize="11.2"
              fill="#555555"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              (−{dep.toFixed(1)} / +{arr.toFixed(1)})
            </text>
          </g>
        );
      })}
    </>
  );

  // Four archetypes matching the exact 2x2 corner positions of the Shift Map above (TL, TR, BL, BR!)
  const cases = [
    {
      team: tcuTeam,
      quadrant: 'Portal-Heavy Winner',
      tag: `Top-Left · Portal-Heavy Winner · AP #${tcuTeam?.ap_rank ?? 6} (Big 12)`,
      note: `Switch the map above to "AP Top 25 Shifts" to spot TCU: led by Notre Dame transfer Olivia Miles, the Horned Frogs won ${tcuTeam?.wins ?? 32} games with zero homegrown returners.`,
    },
    {
      team: uclaTeam,
      quadrant: 'Continuity Contender',
      tag: `Top-Right · Continuity Contender · AP #${uclaTeam?.ap_rank ?? 1} (Big Ten)`,
      note: 'National champs built a "Buy & Keep" roster by pairing returning transfers Lauren Betts (Stanford) and Angela Dugalic (Oregon) with first-year transfer Gianna Kneepkens (Utah).',
    },
    {
      team: purdueTeam,
      quadrant: 'Portal Rebuild',
      tag: 'Bottom-Left · Portal Rebuild · Big Ten Spotlight',
      note: `Added five transfers (including Tara Daye, Kiki Smith, and Nya Smith) to post a ${purdueTeam?.d_margin !== null && purdueTeam?.d_margin !== undefined ? formatSigned(purdueTeam.d_margin, 1) : '+9.8'} pts/g turnaround. With 0% returning transfers yet, Purdue is in Year 1 of the "Buy & Keep" cycle.`,
    },
    {
      team: nwTeam,
      quadrant: 'Continuity Without Wins',
      tag: 'Bottom-Right · Continuity Without Wins · Big Ten',
      note: `Brought back the highest share of minutes in the Big Ten (${nwTeam ? (nwTeam.shares.ret_h + nwTeam.shares.ret_t).toFixed(1) : '82.5'}%) yet went ${nwTeam ? `${nwTeam.wins}–${nwTeam.losses}` : '8–21'}. Continuity wins games only when the returning core is already strong.`,
    },
  ].filter((c): c is { team: TeamRecord; quadrant: string; tag: string; note: string } => Boolean(c.team));

  const focusedShift = focusedTeam ? getTeamShiftCoords(focusedTeam) : null;

  return (
    <section className="story-section" id="portal-market" aria-labelledby="sec-market">
      <div className="prose-block">
        <h2 className="section-heading" id="sec-market">
          Power teams and mid-majors operate in two different transfer markets
        </h2>
        <p className="prose-p">
          Signing a large transfer class rarely lifts a team&apos;s win-loss record on its own, because raw transfer
          counts mix teams upgrading their rosters with teams replacing stars who graduated or transferred out. Weighing
          incoming talent against outgoing losses exposes a split between Power programs and mid-majors.
        </p>
        <p className="prose-p">
          Across 2022–2026, mid-majors replaced a lost starter almost one-for-one. In Power conferences,{' '}
          <strong>losing a proven starter to the portal hurt nearly twice as much as signing a transfer helped</strong>,
          and {powVsGradPct}% more than losing a starter to graduation or other exits. That gap explains why AP Top 25
          contenders rarely treat transfers as one-year rentals: they keep them for a second year and play the fewest
          freshmen and newcomers in the country.
        </p>
      </div>

      <div className="story-stack">
        {/* Beat 1: Full 3-Factor Roster Balance Sheet Mirror */}
        <div className="chart-block">
          <div className="chart-title-row">
            <h3 className="chart-h3">Full roster balance sheet: margin swing per starter lost vs. added</h3>
            <button
              type="button"
              className="ghost-btn"
              aria-pressed={showTable}
              onClick={() => setShowTable((v) => !v)}
            >
              {showTable ? 'Hide Table' : 'View Table'}
            </button>
          </div>
          <p className="chart-sub" style={{ marginBottom: 10 }}>
            Estimated next-season scoring margin swing (controlling for prior team strength across 2022–2026) for{' '}
            <strong>one All-Conference starter equivalent</strong> (~15 pts, 6 reb, 3 ast per game). Portal departures
            are separated from graduations and other exits; whiskers mark 95% ranges.
          </p>

          <div className="inline-mini-legend" aria-hidden="true">
            <span>
              <span className="readout-dot" style={{ background: negCol }} /> Lost to portal
            </span>
            <span>
              <span className="readout-dot" style={{ background: gradBarCol }} /> Graduations &amp; other exits
            </span>
            <span>
              <span className="readout-dot" style={{ background: posCol }} /> Added from portal
            </span>
          </div>

          <div className="svg-scroll-x desktop-chart-only" data-scroll-hint="1">
          <svg
            data-chart-type="mirror-tug"
            viewBox="0 0 860 274"
            width="100%"
            role="img"
            aria-label="Three-factor balance sheet mirror chart comparing the scoring margin swing of portal departures, graduations and other exits, and portal arrivals in Mid-Major and Power conferences"
          >
            <text x={zeroMirror - 12} y="16" textAnchor="end" fontSize="11.5" fontWeight="700" fill={negCol}>
              ← LOSE 1 STARTER (PTS/G)
            </text>
            <text x={zeroMirror + 12} y="16" textAnchor="start" fontSize="11.5" fontWeight="700" fill={posCol}>
              ADD 1 TRANSFER STARTER (PTS/G) →
            </text>

            {[-4, -2, 2, 4].map((tk) => (
              <g key={tk}>
                <line x1={xMirror(tk)} y1="26" x2={xMirror(tk)} y2="238" stroke="#ECECE8" strokeWidth="1" />
                <text x={xMirror(tk)} y="256" textAnchor="middle" fontSize="11.5" fill="#555555" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {tk > 0 ? `+${tk}` : `−${Math.abs(tk)}`} pts/g
                </text>
              </g>
            ))}
            <text x={zeroMirror} y="256" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#191919">
              0
            </text>

            {/* Row Group 1: Mid-Major */}
            <g transform="translate(0, 42)">
              <text x="0" y="13" fontSize="14.5" fontWeight="700" fill="#191919">
                Mid-Major Conferences
              </text>
              <text x="0" y="31" fontSize="12" fontWeight="600" fill="#555555">
                Nearly 1-for-1 portal replacement
              </text>
              <text x="0" y="48" fontSize="11.2" fill="#636363" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {ols.mid_major_with_prev_margin.n.toLocaleString()} seasons · {(ols.mid_major_with_prev_margin.r2 * 100).toFixed(0)}% of swings explained
              </text>

              <path d={outerRoundedBar(zeroMirror, 2, zeroMirror - xMirror(-midLoss), 20, 'left')} fill={negCol} />
              <path d={outerRoundedBar(zeroMirror, 2, xMirror(midAdd) - zeroMirror, 20, 'right')} fill={posCol} />
              <line x1={xMirror(midLossCi[0])} y1="12" x2={xMirror(midLossCi[1])} y2="12" stroke="#FFFFFF" strokeWidth="3.2" strokeOpacity="0.88" />
              <line x1={xMirror(midLossCi[0])} y1="12" x2={xMirror(midLossCi[1])} y2="12" stroke="#191919" strokeWidth="1.4" />
              <line x1={xMirror(midLossCi[0])} y1="8" x2={xMirror(midLossCi[0])} y2="16" stroke="#191919" strokeWidth="1.4" />
              <line x1={xMirror(midLossCi[1])} y1="8" x2={xMirror(midLossCi[1])} y2="16" stroke="#191919" strokeWidth="1.4" />
              <line x1={xMirror(midAddCi[0])} y1="12" x2={xMirror(midAddCi[1])} y2="12" stroke="#FFFFFF" strokeWidth="3.2" strokeOpacity="0.88" />
              <line x1={xMirror(midAddCi[0])} y1="12" x2={xMirror(midAddCi[1])} y2="12" stroke="#191919" strokeWidth="1.4" />
              <line x1={xMirror(midAddCi[0])} y1="8" x2={xMirror(midAddCi[0])} y2="16" stroke="#191919" strokeWidth="1.4" />
              <line x1={xMirror(midAddCi[1])} y1="8" x2={xMirror(midAddCi[1])} y2="16" stroke="#191919" strokeWidth="1.4" />
              <text x={xMirror(midLossCi[0]) - 8} y="16" textAnchor="end" fontSize="12.5" fontWeight="700" fill={negCol} style={{ fontVariantNumeric: 'tabular-nums' }}>
                −{midLoss.toFixed(1)} pts/g
              </text>
              <text x={xMirror(midAddCi[1]) + 8} y="16" textAnchor="start" fontSize="12.5" fontWeight="700" fill={posCol} style={{ fontVariantNumeric: 'tabular-nums' }}>
                +{midAdd.toFixed(1)} pts/g
              </text>

              <path d={outerRoundedBar(zeroMirror, 28, zeroMirror - xMirror(-midGrad), 18, 'left')} fill={gradBarCol} />
              <line x1={xMirror(midGradCi[0])} y1="37" x2={xMirror(midGradCi[1])} y2="37" stroke="#FFFFFF" strokeWidth="3" strokeOpacity="0.88" />
              <line x1={xMirror(midGradCi[0])} y1="37" x2={xMirror(midGradCi[1])} y2="37" stroke="#191919" strokeWidth="1.3" />
              <line x1={xMirror(midGradCi[0])} y1="33" x2={xMirror(midGradCi[0])} y2="41" stroke="#191919" strokeWidth="1.3" />
              <line x1={xMirror(midGradCi[1])} y1="33" x2={xMirror(midGradCi[1])} y2="41" stroke="#191919" strokeWidth="1.3" />
              <text x={xMirror(midGradCi[0]) - 8} y="41" textAnchor="end" fontSize="12" fontWeight="600" fill={gradTxtCol} style={{ fontVariantNumeric: 'tabular-nums' }}>
                −{midGrad.toFixed(1)} grad/other
              </text>
            </g>

            <line x1="0" y1="126" x2="846" y2="126" stroke="#E8E8E4" strokeWidth="1" />

            {/* Row Group 2: Power Conferences */}
            <g transform="translate(0, 144)">
              <text x="0" y="13" fontSize="14.5" fontWeight="700" fill="#191919">
                Power Conferences
              </text>
              <text x="0" y="31" fontSize="12" fontWeight="700" fill={negCol}>
                Portal loss {powRatio.toFixed(2)}× as large as gain
              </text>
              <text x="0" y="48" fontSize="11.2" fill="#636363" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {ols.power_with_prev_margin.n.toLocaleString()} seasons · {(ols.power_with_prev_margin.r2 * 100).toFixed(0)}% of swings explained
              </text>

              <path d={outerRoundedBar(zeroMirror, 2, zeroMirror - xMirror(-powLoss), 20, 'left')} fill={negCol} />
              <path d={outerRoundedBar(zeroMirror, 2, xMirror(powAdd) - zeroMirror, 20, 'right')} fill={posCol} />
              <line x1={xMirror(powLossCi[0])} y1="12" x2={xMirror(powLossCi[1])} y2="12" stroke="#FFFFFF" strokeWidth="3.2" strokeOpacity="0.88" />
              <line x1={xMirror(powLossCi[0])} y1="12" x2={xMirror(powLossCi[1])} y2="12" stroke="#191919" strokeWidth="1.4" />
              <line x1={xMirror(powLossCi[0])} y1="8" x2={xMirror(powLossCi[0])} y2="16" stroke="#191919" strokeWidth="1.4" />
              <line x1={xMirror(powLossCi[1])} y1="8" x2={xMirror(powLossCi[1])} y2="16" stroke="#191919" strokeWidth="1.4" />
              <line x1={xMirror(powAddCi[0])} y1="12" x2={xMirror(powAddCi[1])} y2="12" stroke="#FFFFFF" strokeWidth="3.2" strokeOpacity="0.88" />
              <line x1={xMirror(powAddCi[0])} y1="12" x2={xMirror(powAddCi[1])} y2="12" stroke="#191919" strokeWidth="1.4" />
              <line x1={xMirror(powAddCi[0])} y1="8" x2={xMirror(powAddCi[0])} y2="16" stroke="#191919" strokeWidth="1.4" />
              <line x1={xMirror(powAddCi[1])} y1="8" x2={xMirror(powAddCi[1])} y2="16" stroke="#191919" strokeWidth="1.4" />
              <text x={xMirror(powLossCi[0]) - 8} y="16" textAnchor="end" fontSize="12.5" fontWeight="700" fill={negCol} style={{ fontVariantNumeric: 'tabular-nums' }}>
                −{powLoss.toFixed(1)} pts/g
              </text>
              <text x={xMirror(powAddCi[1]) + 8} y="16" textAnchor="start" fontSize="12.5" fontWeight="700" fill={posCol} style={{ fontVariantNumeric: 'tabular-nums' }}>
                +{powAdd.toFixed(1)} pts/g
              </text>

              <path d={outerRoundedBar(zeroMirror, 28, zeroMirror - xMirror(-powGrad), 18, 'left')} fill={gradBarCol} />
              <line x1={xMirror(powGradCi[0])} y1="37" x2={xMirror(powGradCi[1])} y2="37" stroke="#FFFFFF" strokeWidth="3" strokeOpacity="0.88" />
              <line x1={xMirror(powGradCi[0])} y1="37" x2={xMirror(powGradCi[1])} y2="37" stroke="#191919" strokeWidth="1.3" />
              <line x1={xMirror(powGradCi[0])} y1="33" x2={xMirror(powGradCi[0])} y2="41" stroke="#191919" strokeWidth="1.3" />
              <line x1={xMirror(powGradCi[1])} y1="33" x2={xMirror(powGradCi[1])} y2="41" stroke="#191919" strokeWidth="1.3" />
              <text x={xMirror(powGradCi[0]) - 8} y="41" textAnchor="end" fontSize="12" fontWeight="600" fill={gradTxtCol} style={{ fontVariantNumeric: 'tabular-nums' }}>
                −{powGrad.toFixed(1)} grad/other
              </text>
              <text x={zeroMirror + 12} y="41" textAnchor="start" fontSize="11.2" fill="#555555" style={{ fontVariantNumeric: 'tabular-nums' }}>
                <title>
                  {powDepGradWald
                    ? `Difference |Portal dep.| − |Grad/other|: +${powDepGradWald.diff_per10.toFixed(2)} pts/g (95% range +${powDepGradWald.ci95_per10[0].toFixed(2)} to +${powDepGradWald.ci95_per10[1].toFixed(2)}, p = ${powDepGradWald.p.toFixed(3)})`
                    : undefined}
                </title>
                +{powVsGradPct}% steeper than grad/other{powDepGradWald ? ` (diff. +${powDepGradWald.diff_per10.toFixed(1)}, p = ${powDepGradWald.p.toFixed(3)})` : ''}
              </text>
            </g>

            {/* Zero spine rendered LAST on top */}
            <line data-axis="zero" x1={zeroMirror} y1="24" x2={zeroMirror} y2="240" stroke="#191919" strokeWidth="1.6" />
          </svg>
          </div>

          {/* Mobile-only zero-scroll Balance Sheet Mirror (shows BOTH red loss & green gain side-by-side at 390px!) */}
          <div className="mobile-mirror-wrap" aria-hidden="true">
            {[
              {
                title: 'Mid-Major Conferences',
                sub: `Nearly 1-for-1 replacement · ${ols.mid_major_with_prev_margin.n.toLocaleString()} seasons`,
                loss: midLoss,
                add: midAdd,
                grad: midGrad,
                note: midDepArrWald ? `No reliable gap between portal loss & gain (p = ${midDepArrWald.p.toFixed(2)})` : '',
                accentSub: false,
              },
              {
                title: 'Power Conferences',
                sub: `Portal loss ${powRatio.toFixed(2)}× as large as gain · ${ols.power_with_prev_margin.n.toLocaleString()} seasons`,
                loss: powLoss,
                add: powAdd,
                grad: powGrad,
                note: powDepGradWald
                  ? `+${powVsGradPct}% steeper than grad/other (diff. +${powDepGradWald.diff_per10.toFixed(1)}, p = ${powDepGradWald.p.toFixed(3)})`
                  : '',
                accentSub: true,
              },
            ].map((grp) => {
              // Strictly unclamped proportional scale (max 3.8 > 3.3 max bar) so every bar width encodes exact data!
              const maxScale = 3.8;
              return (
                <div className="mobile-mirror-card" key={grp.title}>
                  <div className="mobile-mirror-title">{grp.title}</div>
                  <div className="mobile-mirror-sub" style={grp.accentSub ? { color: negCol, fontWeight: 700 } : undefined}>
                    {grp.sub}
                  </div>
                  <div className="mobile-mirror-axis-heads">
                    <span style={{ color: negCol }}>← Lose 1 starter (pts/g)</span>
                    <span style={{ color: posCol }}>Add 1 transfer (pts/g) →</span>
                  </div>
                  <div className="mobile-mirror-row">
                    <span className="mobile-mirror-val left" style={{ color: negCol }}>−{grp.loss.toFixed(1)}</span>
                    <div className="mobile-mirror-track left">
                      <div
                        className="mobile-mirror-bar"
                        data-bar-val={grp.loss.toFixed(2)}
                        style={{ width: `${((grp.loss / maxScale) * 100).toFixed(2)}%`, background: negCol }}
                      />
                    </div>
                    <div className="mobile-mirror-spine" />
                    <div className="mobile-mirror-track right">
                      <div
                        className="mobile-mirror-bar"
                        data-bar-val={grp.add.toFixed(2)}
                        style={{ width: `${((grp.add / maxScale) * 100).toFixed(2)}%`, background: posCol }}
                      />
                    </div>
                    <span className="mobile-mirror-val right" style={{ color: posCol }}>+{grp.add.toFixed(1)}</span>
                  </div>
                  <div className="mobile-mirror-row mobile-mirror-row-grad">
                    <span className="mobile-mirror-val left" style={{ color: gradTxtCol }}>−{grp.grad.toFixed(1)} grad</span>
                    <div className="mobile-mirror-track left">
                      <div
                        className="mobile-mirror-bar"
                        data-bar-val={grp.grad.toFixed(2)}
                        style={{ width: `${((grp.grad / maxScale) * 100).toFixed(2)}%`, background: gradBarCol }}
                      />
                    </div>
                    <div className="mobile-mirror-spine" />
                    <div className="mobile-mirror-track right" />
                    <span className="mobile-mirror-val right" />
                  </div>
                  {grp.note && <div className="mobile-mirror-note">{grp.note}</div>}
                </div>
              );
            })}
          </div>

          <p className="chart-caption">
            Transfer flows account for {r2MinPct}%–{r2MaxPct}% of year-to-year margin swings; coaching changes,
            injuries, recruiting, and NIL (Name, Image &amp; Likeness) player budgets drive the rest. These figures
            reflect league-wide model estimates rather than guarantees for any single team.
            {onOpenMethodology && (
              <>
                {' '}
                <button type="button" className="inline-school-link" onClick={onOpenMethodology}>
                  See exact regression formula &amp; cleaning log ↓
                </button>
              </>
            )}
          </p>

          <SmoothCollapse open={showTable}>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Conference Tier (2022–2026)</th>
                    <th className="num">Seasons</th>
                    <th className="num">Portal Departure [95% range]</th>
                    <th className="num">Grad / Other Exit [95% range]</th>
                    <th className="num">Portal Arrival [95% range]</th>
                    <th className="num">Swings Explained</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Mid-Major Conferences</td>
                    <td className="num">{ols.mid_major_with_prev_margin.n.toLocaleString()}</td>
                    <td className="num">
                      −{midLoss.toFixed(1)} [{midLossCi[0].toFixed(1)}, {midLossCi[1].toFixed(1)}]
                    </td>
                    <td className="num">
                      −{midGrad.toFixed(1)} [{midGradCi[0].toFixed(1)}, {midGradCi[1].toFixed(1)}]
                    </td>
                    <td className="num">
                      +{midAdd.toFixed(1)} [+{midAddCi[0].toFixed(1)}, +{midAddCi[1].toFixed(1)}]
                    </td>
                    <td className="num">{(ols.mid_major_with_prev_margin.r2 * 100).toFixed(1)}%</td>
                  </tr>
                  <tr>
                    <td>Power Conferences</td>
                    <td className="num">{ols.power_with_prev_margin.n.toLocaleString()}</td>
                    <td className="num">
                      −{powLoss.toFixed(1)} [{powLossCi[0].toFixed(1)}, {powLossCi[1].toFixed(1)}]
                    </td>
                    <td className="num">
                      −{powGrad.toFixed(1)} [{powGradCi[0].toFixed(1)}, {powGradCi[1].toFixed(1)}]
                    </td>
                    <td className="num">
                      +{powAdd.toFixed(1)} [+{powAddCi[0].toFixed(1)}, +{powAddCi[1].toFixed(1)}]
                    </td>
                    <td className="num">{(ols.power_with_prev_margin.r2 * 100).toFixed(1)}%</td>
                  </tr>
                </tbody>
              </table>
              {powDepArrWald && powDepGradWald && midDepArrWald && (
                <p className="chart-caption" style={{ padding: '8px 10px', margin: 0 }}>
                  Formal difference tests (per starter equivalent): Power portal departure vs. arrival ={' '}
                  <strong>+{powDepArrWald.diff_per10.toFixed(2)} pts/g</strong> [+{powDepArrWald.ci95_per10[0].toFixed(2)}, +
                  {powDepArrWald.ci95_per10[1].toFixed(2)}] (p = {powDepArrWald.p.toFixed(3)}); Power portal departure vs.
                  graduation/other = <strong>+{powDepGradWald.diff_per10.toFixed(2)} pts/g</strong> [+
                  {powDepGradWald.ci95_per10[0].toFixed(2)}, +{powDepGradWald.ci95_per10[1].toFixed(2)}] (p ={' '}
                  {powDepGradWald.p.toFixed(3)}); Mid-Major departure vs. arrival = +{midDepArrWald.diff_per10.toFixed(2)}{' '}
                  pts/g (p = {midDepArrWald.p.toFixed(3)}, no asymmetry).
                </p>
              )}
            </div>
          </SmoothCollapse>
        </div>

        {/* Beat 2: Conference Talent Trade Balance */}
        <div className="chart-block">
          <div className="chart-title-row">
            <h3 className="chart-h3">Conference talent balance: gross churn vs. net gain (2025–26)</h3>
            <SegmentedControl
              ariaLabel="Conference display filter"
              value={confMode}
              onChange={setConfMode}
              options={[
                { value: 'extremes' as const, label: 'Top & Bottom 7' },
                { value: 'all' as const, label: `All ${conferences.length}` },
              ]}
            />
          </div>
          <p className="chart-sub" style={{ marginBottom: 10 }}>
            In the same <strong>All-Conference starter equivalent</strong> unit, each row sums total league talent
            departing (left bar), arriving (right bar), and net balance (diamond).
            {b10Conf && accConf && (
              <>
                {' '}
                The Big Ten ({formatSigned(b10Conf.net_gspg / 10, 1)} net) matched the ACC (
                {formatSigned(accConf.net_gspg / 10, 1)}) with <strong>{b10LessPct}% less outgoing talent</strong> (−
                {(b10Conf.dep_gspg / 10).toFixed(1)} vs. −{(accConf.dep_gspg / 10).toFixed(1)}).
                {patriotConf
                  ? ` The Patriot League added ${patriotConf.arr_gspg === 0 ? 'zero' : (patriotConf.arr_gspg / 10).toFixed(1)} transfer production.`
                  : ''}
              </>
            )}
          </p>

          <div className="inline-mini-legend" aria-hidden="true">
            <span>
              <span className="readout-dot" style={{ background: outFillCol, border: `1px solid ${negCol}` }} /> Gross outflow (departed)
            </span>
            <span>
              <span className="readout-dot" style={{ background: inFillCol, border: `1px solid ${posCol}` }} /> Gross inflow (arrived)
            </span>
            <span>
              <span className="readout-dot" style={{ background: PURDUE_AGED_GOLD, transform: 'rotate(45deg)' }} /> Net balance (Big Ten spotlight)
            </span>
            <span>
              <span className="readout-dot" style={{ background: '#1E293B', transform: 'rotate(45deg)' }} /> Net balance (other leagues)
            </span>
          </div>

          {/* Seamless 3-band conference balance chart: Top 7 + Interactive Inline Tear Expander / Smooth Middle 17 + Bottom 7 */}
          <div className="svg-scroll-x" data-scroll-hint="1">
          <div className="conf-balance-stack">
            <svg
              data-chart-type="gross-net-balance"
              viewBox={`0 0 860 ${topSvgH}`}
              width="100%"
              className="conf-band-svg"
              role="img"
              aria-label="Top 7 Division I conferences by 2025-26 net transfer starter equivalents"
            >
              {/* Column Headers (aligned left-to-right with OUTFLOW | INFLOW bars) */}
              <text x={zeroConf - 10} y="15" textAnchor="end" fontSize="10.5" fontWeight="700" fill={negCol} letterSpacing="0.04em">
                ← GROSS OUTFLOW
              </text>
              <text x={zeroConf + 10} y="15" textAnchor="start" fontSize="10.5" fontWeight="700" fill={posCol} letterSpacing="0.04em">
                GROSS INFLOW →
              </text>
              <text x="734" y="15" textAnchor="end" fontSize="10.5" fontWeight="700" fill="#191919" letterSpacing="0.04em">
                NET
              </text>
              <text x="854" y="15" textAnchor="end" fontSize="10.5" fontWeight="700" fill="#555555" letterSpacing="0.04em">
                (OUT / IN)
              </text>
              {renderConfBand(topConfs, 34, 22, topSvgH)}
            </svg>

            {/* GitHub-diff / NYT-style Direct-Manipulation Inline Tear Button (full-width hitbox!) */}
            <SmoothCollapse open={confMode === 'extremes'}>
              <button
                type="button"
                className="conf-tear-btn"
                aria-expanded={false}
                onClick={() => setConfMode('all')}
              >
                <span className="conf-tear-rule" aria-hidden="true" />
                <span className="conf-tear-pill">
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    role="img"
                    aria-label="Expand middle conferences"
                  >
                    <path d="M4.5 6L8 2.5L11.5 6" />
                    <path d="M4.5 10L8 13.5L11.5 10" />
                  </svg>
                  Show {omittedCount} middle conferences
                </span>
                <span className="conf-tear-rule" aria-hidden="true" />
              </button>
            </SmoothCollapse>

            {/* Smoothly unfolding Middle 17 Conferences band (exact 26px row pitch & 0px zero-line seam!) */}
            <SmoothCollapse open={confMode === 'all'}>
              <svg
                data-chart-type="gross-net-balance"
                viewBox={`0 0 860 ${midSvgH}`}
                width="100%"
                className="conf-band-svg"
                role="img"
                aria-label="Middle 17 Division I conferences by 2025-26 net transfer starter equivalents"
              >
                {renderConfBand(midConfs, 13, 0, midSvgH)}
              </svg>
            </SmoothCollapse>

            <svg
              data-chart-type="gross-net-balance"
              viewBox={`0 0 860 ${botSvgH}`}
              width="100%"
              className="conf-band-svg"
              role="img"
              aria-label="Bottom 7 Division I conferences by 2025-26 net transfer starter equivalents"
            >
              {renderConfBand(botConfs, 13, 0, botAxisY)}
              {[-20, -10, 10, 20, 30, 40].map((tk) => (
                <text
                  key={`xt-${tk}`}
                  x={xConf(tk)}
                  y={botAxisY + 19}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#555555"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {tk > 0 ? `+${tk}` : `−${Math.abs(tk)}`}
                </text>
              ))}
              <text x={zeroConf} y={botAxisY + 19} textAnchor="middle" fontSize="11" fontWeight="700" fill="#191919">
                0
              </text>
              <text x="412" y={botAxisY + 37} textAnchor="middle" fontSize="11.2" fontWeight="600" fill="#555555">
                All-Conference Starter Equivalents Lost (−) vs. Added (+)
              </text>
            </svg>

            {/* In-place Collapse Bar directly underneath when all 31 conferences are expanded */}
            <SmoothCollapse open={confMode === 'all'}>
              <button
                type="button"
                className="conf-collapse-bar"
                aria-expanded={true}
                onClick={() => setConfMode('extremes')}
              >
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  role="img"
                  aria-label="Collapse middle conferences"
                >
                  <path d="M4.5 3.5L8 7L11.5 3.5" />
                  <path d="M4.5 12.5L8 9L11.5 12.5" />
                </svg>
                Collapse {omittedCount} middle conferences
              </button>
            </SmoothCollapse>
          </div>
          </div>
          <p className="chart-caption">
            Outflow, inflow, and net figures are rounded independently to one decimal place (0.1 differences reflect
            rounding). All five Power conferences finished net positive; smaller mid-major leagues absorbed the losses.
            {defunctDepartures.length > 0 && (
              <>
                {' '}
                Excludes {defunctDepartures.length} transfer from a disbanded former Division I program (
                {defunctDepartures[0].from}: {defunctDepartures[0].name} → {defunctDepartures[0].to}) without a 2025–26
                conference row.
              </>
            )}
          </p>
        </div>

        {/* Beat 3: 2026 Tier Anatomy (System 1 Roster Origin — strictly matches Hero Courts!) */}
        <div className="chart-block">
          <h3 className="chart-h3">How the best teams build their 200 minutes</h3>
          <p className="chart-sub" style={{ marginBottom: 10 }}>
            AP Top 25 contenders get {apTp.ever_transfer_pct.toFixed(1)}% of their minutes from transfers (nearly
            matching unranked Power teams at {opTp.ever_transfer_pct.toFixed(1)}%) but lead every tier in{' '}
            <strong>returning transfers ({apTp.shares.ret_t.toFixed(1)}%)</strong> while playing the fewest{' '}
            <strong>freshmen and newcomers ({apTp.shares.new_d1.toFixed(1)}%)</strong>.
          </p>
          <div className="inline-mini-legend" aria-hidden="true">
            {ROLE_ORDER.map((rk) => (
              <span key={rk}>
                <span
                  className={`readout-dot ${usePatterns && rk === 'ret_t' ? 'swatch-pat-ret' : ''} ${usePatterns && rk === 'new_d1' ? 'swatch-pat-new' : ''}`}
                  style={{ backgroundColor: ROLE_META[rk].color }}
                />
                {ROLE_META[rk].short}
              </span>
            ))}
          </div>
          <div className="svg-scroll-x desktop-chart-only" data-scroll-hint="1">
          <svg
            data-chart-type="stacked-composition"
            viewBox="0 0 860 158"
            width="100%"
            role="img"
            aria-label="2025-26 minute composition by program tier"
          >
            <defs>
              {usePatterns && (
                <>
                  <pattern id="tier-pat-ret" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="6" height="6" fill="#6497C9" />
                    <line x1="0" y1="0" x2="0" y2="6" stroke="#191919" strokeOpacity="0.3" strokeWidth="1.8" />
                  </pattern>
                  <pattern id="tier-pat-new" width="5" height="5" patternUnits="userSpaceOnUse">
                    <rect width="5" height="5" fill="#CFC8BB" />
                    <circle cx="2.5" cy="2.5" r="0.95" fill="#191919" fillOpacity="0.34" />
                  </pattern>
                </>
              )}
            </defs>
            <text
              x={168 + 682 / 2}
              y="13"
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="700"
              fill="#555555"
              letterSpacing="0.04em"
            >
              50% HALF-COURT
            </text>
            {(
              [
                ['AP_Top_25', `AP Top 25 (${apTp.n_teams})`],
                ['Other_Power', `Other Power (${opTp.n_teams})`],
                ['Mid_Major', `Mid-Major (${mmTp.n_teams})`],
              ] as const
            ).map(([key, label], idx) => {
              const tp = tierPortraits[key];
              const y = 26 + idx * 44;
              const barX = 168;
              const barW = 682;
              const segs = [
                { k: 'ret_h', v: tp.shares.ret_h, c: '#1B3B6F', tc: '#FFFFFF' },
                { k: 'ret_t', v: tp.shares.ret_t, c: usePatterns ? 'url(#tier-pat-ret)' : '#6497C9', tc: '#191919' },
                { k: 'tr1', v: tp.shares.tr1, c: '#C87A14', tc: '#191919' },
                { k: 'new_d1', v: tp.shares.new_d1, c: usePatterns ? 'url(#tier-pat-new)' : '#CFC8BB', tc: '#191919' },
              ];
              let cursor = barX;
              return (
                <g key={key}>
                  <text x="0" y={y + 19} fontSize="14" fontWeight="600" fill="#191919">
                    {label}
                  </text>
                  {segs.map((s) => {
                    const w = (s.v / 100) * barW;
                    const x0 = cursor;
                    cursor += w;
                    return (
                      <g key={s.k}>
                        <rect x={x0} y={y} width={w} height="28" fill={s.c} stroke="#FFFFFF" strokeWidth="1" />
                        {w >= 42 && (
                          <text
                            x={x0 + w / 2}
                            y={y + 18.5}
                            textAnchor="middle"
                            fontSize="12.5"
                            fontWeight="700"
                            fill={s.tc}
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                          >
                            {s.v.toFixed(1)}%
                          </text>
                        )}
                      </g>
                    );
                  })}
                  <line
                    x1={barX + barW / 2}
                    y1={y - 5}
                    x2={barX + barW / 2}
                    y2={y}
                    stroke="#191919"
                    strokeWidth="1.8"
                  />
                  <line
                    x1={barX + barW / 2}
                    y1={y + 28}
                    x2={barX + barW / 2}
                    y2={y + 33}
                    stroke="#191919"
                    strokeWidth="1.8"
                  />
                </g>
              );
            })}
          </svg>
          </div>

          {/* Mobile-only zero-scroll 100%-stacked composition bars (all 4 segments + 50% line visible at 390px!) */}
          <div className="mobile-tier-bars" aria-hidden="true">
            {(
              [
                ['AP_Top_25', `AP Top 25 (${apTp.n_teams})`],
                ['Other_Power', `Other Power (${opTp.n_teams})`],
                ['Mid_Major', `Mid-Major (${mmTp.n_teams})`],
              ] as const
            ).map(([key, label]) => {
              const tp = tierPortraits[key];
              const segs = [
                { k: 'ret_h', v: tp.shares.ret_h, bg: '#1B3B6F', tc: '#FFFFFF', pat: '' },
                { k: 'ret_t', v: tp.shares.ret_t, bg: '#6497C9', tc: '#191919', pat: usePatterns ? 'swatch-pat-ret' : '' },
                { k: 'tr1', v: tp.shares.tr1, bg: '#C87A14', tc: '#191919', pat: '' },
                { k: 'new_d1', v: tp.shares.new_d1, bg: '#CFC8BB', tc: '#191919', pat: usePatterns ? 'swatch-pat-new' : '' },
              ];
              return (
                <div className="mobile-tier-item" key={key}>
                  <div className="mobile-tier-head">
                    <strong>{label}</strong>
                    <span>{tp.continuity_pct.toFixed(1)}% returning</span>
                  </div>
                  <div className="mobile-tier-track">
                    {segs.map((s) => (
                      <span
                        key={s.k}
                        className={`mobile-tier-seg ${s.pat}`}
                        style={{ width: `${s.v}%`, backgroundColor: s.bg, color: s.tc }}
                      >
                        {s.v >= 12 ? `${s.v.toFixed(0)}%` : ''}
                      </span>
                    ))}
                    <span className="mobile-tier-halfline" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Beat 4: Comet Shift Vector Map */}
        <div className="chart-block">
          <div className="chart-title-row">
            <h3 className="chart-h3">How teams shifted from 2024–25 to 2025–26</h3>
            <SegmentedControl
              ariaLabel="Team shift map view"
              value={shiftMode}
              onChange={setShiftMode}
              options={[
                { value: 'b10_shift' as ShiftViewMode, label: 'Big Ten Shifts (18)' },
                { value: 'ap25_shift' as ShiftViewMode, label: 'AP Top 25 Shifts' },
                { value: 'movers_shift' as ShiftViewMode, label: `Biggest Swings (${topRisers.length + botFallers.length})` },
                { value: 'all_dots' as ShiftViewMode, label: 'All 363 Positions' },
              ]}
            />
          </div>
          <p className="chart-sub" style={{ marginBottom: 10 }}>
            {shiftMode === 'all_dots' ? (
              <>
                Static 2025–26 position of all {teams.length} Division I programs by returning minute share (horizontal)
                and average scoring margin (vertical). <strong>Black</strong> = AP Top 25, <strong>navy</strong> =
                unranked Big Ten, <strong>gold</strong> = Purdue, gray = other D-I. <strong>Click any dot</strong> to
                open that school&apos;s roster below.
              </>
            ) : (
              <>
                Each curved comet connects a team&apos;s 2024–25 starting spot (hollow circle) to its 2025–26 finish (
                {usePatterns ? 'teal circle if margin improved; violet diamond if it dropped' : 'green circle if margin improved; red diamond if it dropped'}).{' '}
                <strong>Hover any curve</strong> to isolate it, or <strong>click any dot</strong> to open that
                school&apos;s roster below.
              </>
            )}
          </p>

          <div className="scatter-readout-bar" aria-live="polite">
            {focusedTeam ? (
              <span className="readout-bar-flex">
                <span className="readout-text-clip">
                  <strong style={{ color: '#191919' }}>{focusedTeam.name}</strong> ({focusedTeam.conf}) ·{' '}
                  {focusedShift ? (
                    <>
                      Ret:{' '}
                      <strong>
                        {focusedShift.ret25.toFixed(1)}% → {focusedShift.ret26.toFixed(1)}%
                      </strong>{' '}
                      · Margin:{' '}
                      <strong>
                        {formatSigned(focusedShift.m25, 1)} → {formatSigned(focusedShift.m26, 1)} (
                        {formatSigned(focusedShift.dm, 1)} YoY)
                      </strong>
                    </>
                  ) : (
                    <>
                      {focusedTeam.wins}–{focusedTeam.losses} ({formatSigned(focusedTeam.margin, 1)} margin) ·{' '}
                      <strong>{(focusedTeam.shares.ret_h + focusedTeam.shares.ret_t).toFixed(1)}% returning</strong>
                    </>
                  )}{' '}
                  {hoveredTeamId === null && shiftSelectedId === focusedTeam.id
                    ? '· Roster open below ↓'
                    : '· click for roster below'}
                </span>
                {hoveredTeamId === null && shiftSelectedId === focusedTeam.id && (
                  <button
                    type="button"
                    className="readout-clear-btn"
                    onClick={() => setShiftSelectedId(null)}
                  >
                    Close ×
                  </button>
                )}
              </span>
            ) : shiftMode === 'b10_shift' ? (
              <span className="readout-text-clip">
                <strong style={{ color: posCol }}>○→●</strong> Improved margin (2025–26) &nbsp;·&nbsp;
                <strong style={{ color: negCol }}>○→◆</strong> Dropped margin (2025–26) &nbsp;·&nbsp;
                <span className="scatter-key-dot" style={{ background: '#CFB991', border: `1.6px solid ${posCol}` }} />{' '}
                Purdue ({purdueTeam?.d_margin !== null && purdueTeam?.d_margin !== undefined ? formatSigned(purdueTeam.d_margin, 1) : '+9.8'}, #1 Big Ten jump) &nbsp;·&nbsp;
                <span className="scatter-key-dot" style={{ background: '#C5CDD5' }} /> Other D-I (&apos;25–26)
              </span>
            ) : shiftMode === 'ap25_shift' ? (
              <span className="readout-text-clip">
                <strong style={{ color: '#191919' }}>Zoomed to winning half (0 to +40 pts/g)</strong> &nbsp;·&nbsp;
                7 marquee AP Top 25 trajectories bold; 18 others dimmed &nbsp;·&nbsp; Hover any curve to isolate
              </span>
            ) : shiftMode === 'movers_shift' ? (
              <span className="readout-text-clip">
                <strong style={{ color: posCol }}>
                  Left: Top {topRisers.length} Risers ({formatSigned(riserMin, 1)} to {formatSigned(riserMax, 1)})
                </strong>{' '}
                &nbsp;·&nbsp;
                <strong style={{ color: negCol }}>
                  Right: Bottom {botFallers.length} Fallers ({formatSigned(fallerMin, 1)} to {formatSigned(fallerMax, 1)})
                </strong>{' '}
                &nbsp;·&nbsp; Hover any curve to isolate
              </span>
            ) : (
              <span className="readout-text-clip">
                <span className="scatter-key-dot" style={{ background: '#191919' }} /> AP Top 25 &nbsp;·&nbsp;
                <span className="scatter-key-dot" style={{ background: '#1B3B6F' }} /> Big Ten (unranked) &nbsp;·&nbsp;
                <span className="scatter-key-dot" style={{ background: '#CFB991', border: '1.4px solid #191919' }} />{' '}
                Purdue &nbsp;·&nbsp;
                <span className="scatter-key-dot" style={{ background: '#C5CDD5' }} /> Other D-I (click any dot)
              </span>
            )}
          </div>

          <div className="svg-scroll-x" data-scroll-hint="1">
          <svg
            data-chart-type="shift-vector-map"
            data-shift-mode={shiftMode}
            viewBox="0 0 860 416"
            width="100%"
            role="group"
            aria-label="Interactive directional shift vector map showing 2024-25 to 2025-26 changes in returning minutes share and average scoring margin across Division I women's basketball teams"
          >
            {shiftMode === 'movers_shift' ? (
              /* ===== SPLIT-FACET SMALL MULTIPLES: TOP 10 RISERS (LEFT) | BOTTOM 10 FALLERS (RIGHT) ===== */
              <>
                <defs>
                  {[...topRisers, ...botFallers].map((t) => {
                    const sc = getTeamShiftCoords(t);
                    if (!sc) return null;
                    const isRiser = sc.dm >= 0;
                    const xFn = isRiser ? xSplitLeft : xSplitRight;
                    const x0 = xFn(sc.ret25);
                    const y0 = ySplit(sc.m25);
                    const x1 = xFn(sc.ret26);
                    const y1 = ySplit(sc.m26);
                    const col = isRiser ? posCol : negCol;
                    const isMarq = isRiser ? marqueeRiserIds.has(t.id) : marqueeFallerIds.has(t.id);
                    const isHov = activeFocusId === t.id;
                    const tailOp = isHov ? 0.36 : isMarq ? 0.24 : 0.10;
                    const headOp = isHov ? 1.0 : isMarq ? 0.94 : 0.45;
                    return (
                      <linearGradient
                        key={`split-grad-${t.id}`}
                        id={`shift-split-grad-${t.id}`}
                        gradientUnits="userSpaceOnUse"
                        x1={x0.toFixed(1)}
                        y1={y0.toFixed(1)}
                        x2={x1.toFixed(1)}
                        y2={y1.toFixed(1)}
                      >
                        <stop offset="0%" stopColor={col} stopOpacity={tailOp} />
                        <stop offset="100%" stopColor={col} stopOpacity={headOp} />
                      </linearGradient>
                    );
                  })}
                </defs>

                {/* Shared Y-axis ticks & gridlines across both facets */}
                {[-30, -15, 15, 30].map((m) => (
                  <g key={`sy-${m}`}>
                    <line x1="54" y1={ySplit(m)} x2="412" y2={ySplit(m)} stroke="#EFEFEB" strokeWidth="1" />
                    <line x1="476" y1={ySplit(m)} x2="834" y2={ySplit(m)} stroke="#EFEFEB" strokeWidth="1" />
                    <text x="46" y={ySplit(m) + 4} textAnchor="end" fontSize="11.5" fill="#555555" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {m > 0 ? `+${m}` : `−${Math.abs(m)}`}
                    </text>
                  </g>
                ))}
                <text x="46" y={ySplit(0) + 4} textAnchor="end" fontSize="11.5" fontWeight="700" fill="#191919">
                  0
                </text>

                {/* Center divider between Risers & Fallers facets + shared open-gutter zero cues */}
                <line x1="444" y1="26" x2="444" y2="386" stroke="#E4E4E0" strokeWidth="1" />
                <text
                  x="444"
                  y={ySplit(0) - 6}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="700"
                  fill="#636363"
                  letterSpacing="0.03em"
                  style={{ paintOrder: 'stroke', stroke: '#FFFFFF', strokeWidth: '4px', strokeLinejoin: 'round' }}
                >
                  ↑ WIN
                </text>
                <text
                  x="444"
                  y={ySplit(0) + 12}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="700"
                  fill="#636363"
                  letterSpacing="0.03em"
                  style={{ paintOrder: 'stroke', stroke: '#FFFFFF', strokeWidth: '4px', strokeLinejoin: 'round' }}
                >
                  ↓ LOSS
                </text>

                {/* Facet Headers */}
                <text x="54" y="34" fontSize="11.5" fontWeight="700" fill={posCol} letterSpacing="0.03em">
                  TOP {topRisers.length} RISERS · PORTAL REBUILDS &amp; CONTINUITY JUMPS
                </text>
                <text x="476" y="34" fontSize="11.5" fontWeight="700" fill={negCol} letterSpacing="0.03em">
                  BOTTOM {botFallers.length} FALLERS · {fallersLostCoreCount} OF {botFallers.length} LOST THEIR CORE
                </text>

                {/* Render Left Facet (Risers) and Right Facet (Fallers) */}
                {(
                  [
                    { key: 'risers' as const, xFn: xSplitLeft, xMin: 54, xMax: 412, list: topRisers, marqSet: marqueeRiserIds, labels: splitMoverLandmarks.risers, isUp: true },
                    { key: 'fallers' as const, xFn: xSplitRight, xMin: 476, xMax: 834, list: botFallers, marqSet: marqueeFallerIds, labels: splitMoverLandmarks.fallers, isUp: false },
                  ] as const
                ).map((facet) => {
                  const facetIds = new Set(facet.list.map((t) => t.id));
                  const ordered = [...facet.list].sort((a, b) => (facet.marqSet.has(a.id) ? 1 : 0) - (facet.marqSet.has(b.id) ? 1 : 0));
                  return (
                    <g key={facet.key}>
                      {[0, 50, 100].map((p) => (
                        <g key={`${facet.key}-x-${p}`}>
                          {p !== 50 && <line x1={facet.xFn(p)} y1="48" x2={facet.xFn(p)} y2="364" stroke="#EFEFEB" strokeWidth="1" />}
                          <text
                            x={facet.xFn(p)}
                            y="383"
                            textAnchor="middle"
                            fontSize="11.5"
                            fontWeight={p === 50 ? '700' : '400'}
                            fill={p === 50 ? '#191919' : '#555555'}
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                          >
                            {p}%
                          </text>
                        </g>
                      ))}
                      <line data-axis="zero" x1={facet.xMin} y1={ySplit(0)} x2={facet.xMax} y2={ySplit(0)} stroke="#191919" strokeWidth="1.2" />
                      <line x1={facet.xFn(50)} y1="48" x2={facet.xFn(50)} y2="364" stroke="#191919" strokeWidth="1.1" strokeDasharray="4 4" />

                      {/* Subtle 363-team spatial ghost context */}
                      {teams.map((t) => {
                        if (facetIds.has(t.id)) return null;
                        return (
                          <circle
                            key={`${facet.key}-bg-${t.id}`}
                            cx={facet.xFn(t.shares.ret_h + t.shares.ret_t).toFixed(1)}
                            cy={ySplit(t.margin).toFixed(1)}
                            r="1.8"
                            fill="#CBD3DB"
                            fillOpacity="0.34"
                            style={{ pointerEvents: 'none' }}
                          />
                        );
                      })}

                      {/* Facet Comet Vectors */}
                      {ordered.map((t) => {
                        const sc = getTeamShiftCoords(t);
                        if (!sc) return null;
                        const x0 = facet.xFn(sc.ret25);
                        const y0 = ySplit(sc.m25);
                        const x1 = facet.xFn(sc.ret26);
                        const y1 = ySplit(sc.m26);
                        const isMarq = facet.marqSet.has(t.id);
                        const isHov = activeFocusId === t.id;
                        const isDim = activeFocusId !== null && !isHov;
                        const col = facet.isUp ? posCol : negCol;
                        const markerR = isHov ? 6.0 : isMarq ? 4.8 : 3.2;
                        const strokeW = isHov ? 2.3 : isMarq ? 1.8 : 1.05;
                        const headOp = isHov ? 1.0 : isMarq ? 0.96 : 0.44;
                        const groupOp = isDim ? 0.12 : isHov || isMarq ? 1 : 0.36;
                        const geom = buildCometVector(x0, y0, x1, y1, facet.isUp, markerR + 1.3, isHov || isMarq ? 5.0 : 3.8, isHov || isMarq ? 2.9 : 2.1);
                        const dDia = markerR * 1.16;
                        const diaPts = `${x1.toFixed(1)},${(y1 - dDia).toFixed(1)} ${(x1 + dDia).toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${(y1 + dDia).toFixed(1)} ${(x1 - dDia).toFixed(1)},${y1.toFixed(1)}`;
                        return (
                          <g
                            key={`${facet.key}-arr-${t.id}`}
                            className="svg-interactive-node"
                            role="button"
                            tabIndex={0}
                            aria-label={`${t.short}: ${sc.ret25.toFixed(1)}% to ${sc.ret26.toFixed(1)}% returning, ${formatSigned(sc.m25, 1)} to ${formatSigned(sc.m26, 1)} margin (${formatSigned(sc.dm, 1)} YoY)`}
                            opacity={groupOp}
                            style={{ transition: 'opacity 210ms cubic-bezier(0.22, 1, 0.36, 1)', cursor: 'pointer' }}
                            onMouseEnter={() => setHoveredTeamId(t.id)}
                            onMouseLeave={() => setHoveredTeamId(null)}
                            onClick={() => handleShiftSelect(t.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleShiftSelect(t.id);
                              }
                            }}
                          >
                            <circle cx={x0.toFixed(1)} cy={y0.toFixed(1)} r={isHov || isMarq ? 2.7 : 2.0} fill="#FFFFFF" stroke={col} strokeWidth={isHov || isMarq ? 1.5 : 1.0} strokeOpacity={isHov || isMarq ? 0.88 : 0.45} />
                            {geom && (
                              <>
                                <path d={geom.shaftPath} fill="none" stroke={`url(#shift-split-grad-${t.id})`} strokeWidth={strokeW} strokeLinecap="round" />
                                {geom.chevronPath && (
                                  <path d={geom.chevronPath} fill="none" stroke={col} strokeWidth={strokeW} strokeOpacity={isMarq || isHov ? 0.92 : 0.50} strokeLinecap="round" strokeLinejoin="round" />
                                )}
                                <path d={geom.shaftPath} fill="none" stroke="transparent" strokeWidth="12">
                                  <title>{`${t.short}: ${sc.ret25.toFixed(1)}%→${sc.ret26.toFixed(1)}% returning, ${formatSigned(sc.m25, 1)}→${formatSigned(sc.m26, 1)} margin (${formatSigned(sc.dm, 1)} YoY)`}</title>
                                </path>
                              </>
                            )}
                            {facet.isUp ? (
                              <circle data-team-id={t.id} data-hi="1" cx={x1.toFixed(1)} cy={y1.toFixed(1)} r={markerR} fill={col} fillOpacity={headOp} stroke="#FFFFFF" strokeWidth="1.3">
                                <title>{`${t.short} (2025–26): ${sc.ret26.toFixed(1)}% returning, ${formatSigned(sc.m26, 1)} margin (${formatSigned(sc.dm, 1)} YoY)`}</title>
                              </circle>
                            ) : (
                              <>
                                <polygon points={diaPts} fill={col} fillOpacity={headOp} stroke="#FFFFFF" strokeWidth="1.3">
                                  <title>{`${t.short} (2025–26): ${sc.ret26.toFixed(1)}% returning, ${formatSigned(sc.m26, 1)} margin (${formatSigned(sc.dm, 1)} YoY)`}</title>
                                </polygon>
                                <circle data-team-id={t.id} data-hi="1" cx={x1.toFixed(1)} cy={y1.toFixed(1)} r={markerR * 0.7} fill="transparent" style={{ pointerEvents: 'none' }} />
                              </>
                            )}
                          </g>
                        );
                      })}

                      {/* Facet Landmarks */}
                      {facet.labels.map((lm) => {
                        const t = findTeam(lm.id);
                        if (!t) return null;
                        const cx = facet.xFn(t.shares.ret_h + t.shares.ret_t);
                        const cy = ySplit(t.margin);
                        const tx = lm.lx + (lm.anchor === 'end' ? 4 : -4);
                        const ty = lm.ly - 4;
                        const len = Math.hypot(tx - cx, ty - cy) || 1;
                        const x1 = cx + ((tx - cx) / len) * 7.5;
                        const y1 = cy + ((ty - cy) / len) * 7.5;
                        return (
                          <g key={`${facet.key}-lm-${lm.id}`} style={{ pointerEvents: 'none' }}>
                            <line x1={x1.toFixed(1)} y1={y1.toFixed(1)} x2={tx.toFixed(1)} y2={ty.toFixed(1)} stroke="#636363" strokeWidth="1" />
                            <text
                              data-landmark-for={lm.id}
                              x={lm.lx.toFixed(1)}
                              y={lm.ly.toFixed(1)}
                              textAnchor={lm.anchor}
                              fontSize="11.2"
                              fontWeight="700"
                              fill="#262626"
                              style={{ paintOrder: 'stroke', stroke: '#FFFFFF', strokeWidth: '3.5px', strokeLinejoin: 'round' }}
                            >
                              {lm.label}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  );
                })}

                <text x="444" y="406" textAnchor="middle" fontSize="12" fontWeight="600" fill="#555555">
                  Returning Minutes Share (2024–25 → 2025–26)
                </text>
                <text x="54" y="16" fontSize="11.5" fontWeight="600" fill="#555555">
                  Avg Scoring Margin (pts/game)
                </text>
              </>
            ) : (
              /* ===== SINGLE-CANVAS MODES: Big Ten Shifts | Zoomed AP Top 25 Shifts | All 363 Positions ===== */
              <>
                <defs>
                  {shiftMode !== 'all_dots' &&
                    activeShiftTeams.map((t) => {
                      const sc = getTeamShiftCoords(t);
                      if (!sc) return null;
                      const x0 = xScat(sc.ret25);
                      const y0 = yScatActive(sc.m25);
                      const x1 = xScat(sc.ret26);
                      const y1 = yScatActive(sc.m26);
                      const col = sc.dm >= 0 ? posCol : negCol;
                      const isMarquee = shiftMode === 'b10_shift' ? marqueeB10Ids.has(t.id) : marqueeAp25Ids.has(t.id);
                      const isHov = activeFocusId === t.id;
                      const isPurdue = shiftMode === 'b10_shift' && t.id === 2509;
                      const tailOp = isHov ? 0.36 : isPurdue ? 0.34 : isMarquee ? 0.24 : shiftMode === 'b10_shift' ? 0.18 : 0.09;
                      const headOp = isHov ? 1.0 : isPurdue ? 0.96 : isMarquee ? 0.92 : shiftMode === 'b10_shift' ? 0.68 : 0.40;
                      return (
                        <linearGradient
                          key={`grad-${shiftMode}-${t.id}`}
                          id={`shift-grad-${t.id}`}
                          gradientUnits="userSpaceOnUse"
                          x1={x0.toFixed(1)}
                          y1={y0.toFixed(1)}
                          x2={x1.toFixed(1)}
                          y2={y1.toFixed(1)}
                        >
                          <stop offset="0%" stopColor={col} stopOpacity={tailOp} />
                          <stop offset="100%" stopColor={col} stopOpacity={headOp} />
                        </linearGradient>
                      );
                    })}
                </defs>

                {(shiftMode === 'ap25_shift' ? [10, 20, 30, 40] : [-30, -15, 15, 30]).map((m) => (
                  <g key={m}>
                    <line x1="54" y1={yScatActive(m)} x2="834" y2={yScatActive(m)} stroke="#EFEFEB" strokeWidth="1" />
                    <text x="46" y={yScatActive(m) + 4} textAnchor="end" fontSize="11.5" fill="#555555" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {m > 0 ? `+${m}` : `−${Math.abs(m)}`}
                    </text>
                  </g>
                ))}
                <text x="46" y={yScatActive(0) + 4} textAnchor="end" fontSize="11.5" fontWeight="700" fill="#191919">
                  0
                </text>

                {[0, 25, 50, 75, 100].map((p) => (
                  <g key={p}>
                    {p !== 50 && <line x1={xScat(p)} y1="30" x2={xScat(p)} y2="364" stroke="#EFEFEB" strokeWidth="1" />}
                    <text
                      x={xScat(p)}
                      y="383"
                      textAnchor="middle"
                      fontSize="11.5"
                      fontWeight={p === 50 ? '700' : '400'}
                      fill={p === 50 ? '#191919' : '#555555'}
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {p}%
                    </text>
                  </g>
                ))}

                {/* Quadrant corner tags */}
                <text x="64" y="45" fontSize="11" fontWeight="700" fill="#636363" letterSpacing="0.04em">
                  PORTAL-HEAVY WINNERS
                </text>
                <text x="824" y="45" textAnchor="end" fontSize="11" fontWeight="700" fill="#636363" letterSpacing="0.04em">
                  CONTINUITY CONTENDERS
                </text>
                {shiftMode !== 'ap25_shift' && (
                  <>
                    <text x="64" y="355" fontSize="11" fontWeight="700" fill="#636363" letterSpacing="0.04em">
                      PORTAL REBUILDS
                    </text>
                    <text x="824" y="355" textAnchor="end" fontSize="11" fontWeight="700" fill="#636363" letterSpacing="0.04em">
                      CONTINUITY WITHOUT WINS
                    </text>
                  </>
                )}

                <line data-axis="zero" x1="54" y1={yScatActive(0)} x2="834" y2={yScatActive(0)} stroke="#191919" strokeWidth="1.2" />
                <line
                  x1={xScat(50)}
                  y1="30"
                  x2={xScat(50)}
                  y2="364"
                  stroke="#191919"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                />

                {/* Background context dots */}
                {sortedStaticTeams.map((t) => {
                  if (shiftMode === 'ap25_shift' && (t.margin < 0 || t.margin > 40)) return null;
                  const cx = xScat(t.shares.ret_h + t.shares.ret_t);
                  const cy = yScatActive(t.margin);
                  const isArrowMode = shiftMode !== 'all_dots';
                  if (isArrowMode) {
                    const isInArrows = activeShiftTeams.some((a) => a.id === t.id);
                    if (isInArrows) return null;
                    const isBgFocus = activeFocusId === t.id;
                    return (
                      <circle
                        key={`bg-${t.id}`}
                        cx={cx.toFixed(1)}
                        cy={cy.toFixed(1)}
                        r={isBgFocus ? 5.6 : 2.3}
                        fill={isBgFocus ? '#191919' : '#CBD3DB'}
                        fillOpacity={isBgFocus ? 1 : shiftMode === 'ap25_shift' ? 0.34 : 0.46}
                        stroke={isBgFocus ? '#FFFFFF' : 'none'}
                        strokeWidth={isBgFocus ? 1.5 : 0}
                        style={{ cursor: 'pointer' }}
                        onMouseEnter={() => setHoveredTeamId(t.id)}
                        onMouseLeave={() => setHoveredTeamId(null)}
                        onClick={() => handleShiftSelect(t.id)}
                      >
                        <title>{`${t.short} (${t.conf}): ${(t.shares.ret_h + t.shares.ret_t).toFixed(1)}% returning, ${formatSigned(t.margin, 1)} margin`}</title>
                      </circle>
                    );
                  }
                  const hi = t.is_b10 || t.ap_rank !== null;
                  const isPurdue = t.id === 2509;
                  const isHov = activeFocusId === t.id;
                  let fill = '#C5CDD5';
                  let stroke = '#FFFFFF';
                  let r = 3.2;
                  let fillOpacity = 0.6;
                  if (hi) {
                    fillOpacity = 0.94;
                    if (isPurdue) {
                      fill = '#CFB991';
                      stroke = '#191919';
                      r = 6.2;
                    } else if (t.ap_rank !== null) {
                      fill = '#191919';
                      r = 5.2;
                    } else {
                      fill = '#1B3B6F';
                      r = 4.8;
                    }
                  }
                  if (isHov) {
                    r = 7.2;
                    stroke = '#191919';
                    fillOpacity = 1;
                  }
                  return (
                    <circle
                      key={`dot-${t.id}`}
                      data-team-id={t.id}
                      data-hi={hi ? '1' : '0'}
                      cx={cx.toFixed(1)}
                      cy={cy.toFixed(1)}
                      r={r}
                      fill={fill}
                      fillOpacity={fillOpacity}
                      stroke={stroke}
                      strokeWidth={isHov || isPurdue ? 1.8 : 1.0}
                      style={{ cursor: 'pointer' }}
                      onMouseEnter={() => setHoveredTeamId(t.id)}
                      onMouseLeave={() => setHoveredTeamId(null)}
                      onClick={() => handleShiftSelect(t.id)}
                    >
                      <title>{`${t.short} (${t.conf}): ${(t.shares.ret_h + t.shares.ret_t).toFixed(1)}% returning, ${formatSigned(t.margin, 1)} avg margin`}</title>
                    </circle>
                  );
                })}

                {/* Comet Vectors (Focus + Context hierarchy in BOTH Big Ten and AP Top 25 modes!) */}
                {shiftMode !== 'all_dots' &&
                  activeShiftTeams.map((t) => {
                    const sc = getTeamShiftCoords(t);
                    if (!sc) return null;
                    const x0 = xScat(sc.ret25);
                    const y0 = yScatActive(sc.m25);
                    const x1 = xScat(sc.ret26);
                    const y1 = yScatActive(sc.m26);
                    const isUp = sc.dm >= 0;
                    const isPurdue = shiftMode === 'b10_shift' && t.id === 2509;
                    const isMarquee = shiftMode === 'b10_shift' ? marqueeB10Ids.has(t.id) : marqueeAp25Ids.has(t.id);
                    const isHov = activeFocusId === t.id;
                    const isDim = activeFocusId !== null && !isHov;
                    const col = isUp ? posCol : negCol;

                    const markerR = isHov ? 6.4 : isPurdue ? 5.8 : isMarquee ? 5.2 : shiftMode === 'b10_shift' ? 3.8 : 3.2;
                    const strokeW = isHov ? 2.4 : isPurdue ? 2.2 : isMarquee ? 1.85 : shiftMode === 'b10_shift' ? 1.3 : 1.0;
                    const headOp = isHov ? 1.0 : isPurdue ? 0.98 : isMarquee ? 0.96 : shiftMode === 'b10_shift' ? 0.72 : 0.42;
                    const groupOp = isDim ? 0.10 : isHov || isPurdue || isMarquee ? 1 : shiftMode === 'ap25_shift' ? 0.28 : 0.68;
                    const geom = buildCometVector(
                      x0,
                      y0,
                      x1,
                      y1,
                      isUp,
                      markerR + 1.4,
                      isPurdue || isHov ? 6.0 : isMarquee ? 5.2 : 3.8,
                      isPurdue || isHov ? 3.5 : isMarquee ? 3.0 : 2.2,
                    );
                    const dDia = markerR * 1.16;
                    const diaPts = `${x1.toFixed(1)},${(y1 - dDia).toFixed(1)} ${(x1 + dDia).toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${(y1 + dDia).toFixed(1)} ${(x1 - dDia).toFixed(1)},${y1.toFixed(1)}`;

                    return (
                      <g
                        key={`arr-${t.id}`}
                        className="svg-interactive-node"
                        role="button"
                        tabIndex={0}
                        aria-label={`${t.short}: ${sc.ret25.toFixed(1)}% to ${sc.ret26.toFixed(1)}% returning, ${formatSigned(sc.m25, 1)} to ${formatSigned(sc.m26, 1)} margin (${formatSigned(sc.dm, 1)} YoY)`}
                        opacity={groupOp}
                        style={{ transition: 'opacity 210ms cubic-bezier(0.22, 1, 0.36, 1)', cursor: 'pointer' }}
                        onMouseEnter={() => setHoveredTeamId(t.id)}
                        onMouseLeave={() => setHoveredTeamId(null)}
                        onClick={() => handleShiftSelect(t.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleShiftSelect(t.id);
                          }
                        }}
                      >
                        {isPurdue && geom && (
                          <path
                            d={geom.shaftPath}
                            fill="none"
                            stroke="#CFB991"
                            strokeWidth="5.4"
                            strokeLinecap="round"
                            strokeOpacity="0.68"
                          />
                        )}

                        <circle
                          cx={x0.toFixed(1)}
                          cy={y0.toFixed(1)}
                          r={isPurdue || isHov ? 3.1 : isMarquee ? 2.9 : 2.0}
                          fill="#FFFFFF"
                          stroke={col}
                          strokeWidth={isPurdue || isHov || isMarquee ? 1.6 : 1.0}
                          strokeOpacity={isPurdue || isHov ? 0.95 : isMarquee ? 0.86 : 0.42}
                        />

                        {geom && (
                          <>
                            <path
                              d={geom.shaftPath}
                              fill="none"
                              stroke={`url(#shift-grad-${t.id})`}
                              strokeWidth={strokeW}
                              strokeLinecap="round"
                            />
                            {geom.chevronPath && (
                              <path
                                d={geom.chevronPath}
                                fill="none"
                                stroke={col}
                                strokeWidth={strokeW}
                                strokeOpacity={isMarquee || isHov ? 0.92 : 0.48}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            )}
                            <path d={geom.shaftPath} fill="none" stroke="transparent" strokeWidth="12">
                              <title>{`${t.short}: ${sc.ret25.toFixed(1)}%→${sc.ret26.toFixed(1)}% returning, ${formatSigned(sc.m25, 1)}→${formatSigned(sc.m26, 1)} margin (${formatSigned(sc.dm, 1)} YoY)`}</title>
                            </path>
                          </>
                        )}

                        {isUp ? (
                          <circle
                            data-team-id={t.id}
                            data-hi={isMarquee || isPurdue ? '1' : '0'}
                            cx={x1.toFixed(1)}
                            cy={y1.toFixed(1)}
                            r={markerR}
                            fill={isPurdue ? '#CFB991' : col}
                            fillOpacity={headOp}
                            stroke={isPurdue ? posCol : '#FFFFFF'}
                            strokeWidth={isPurdue ? 2.1 : 1.3}
                          >
                            <title>{`${t.short} (2025–26): ${sc.ret26.toFixed(1)}% returning, ${formatSigned(sc.m26, 1)} margin (${formatSigned(sc.dm, 1)} YoY)`}</title>
                          </circle>
                        ) : (
                          <>
                            <polygon
                              points={diaPts}
                              fill={col}
                              fillOpacity={headOp}
                              stroke="#FFFFFF"
                              strokeWidth="1.3"
                            >
                              <title>{`${t.short} (2025–26): ${sc.ret26.toFixed(1)}% returning, ${formatSigned(sc.m26, 1)} margin (${formatSigned(sc.dm, 1)} YoY)`}</title>
                            </polygon>
                            <circle
                              data-team-id={t.id}
                              data-hi={isMarquee ? '1' : '0'}
                              cx={x1.toFixed(1)}
                              cy={y1.toFixed(1)}
                              r={markerR * 0.7}
                              fill="transparent"
                              style={{ pointerEvents: 'none' }}
                            />
                          </>
                        )}
                      </g>
                    );
                  })}

                {/* Cross-highlight ring when user selected a school at the top of the page */}
                {selectedHeroTeamId !== null && (() => {
                  const ht = findTeam(selectedHeroTeamId);
                  if (!ht) return null;
                  if (shiftMode === 'ap25_shift' && (ht.margin < 0 || ht.margin > 40)) return null;
                  const hx = xScat(ht.shares.ret_h + ht.shares.ret_t);
                  const hy = yScatActive(ht.margin);
                  const accent = getOfficialSchoolColor(ht.id, ht.color);
                  return (
                    <g style={{ pointerEvents: 'none' }}>
                      <circle cx={hx.toFixed(1)} cy={hy.toFixed(1)} r="10.5" fill="none" stroke="#FFFFFF" strokeWidth="3.5" />
                      <circle cx={hx.toFixed(1)} cy={hy.toFixed(1)} r="10.5" fill="none" stroke={accent} strokeWidth="2.2" strokeDasharray="3 2" />
                    </g>
                  );
                })()}

                {/* Collision-free Static Landmark Labels */}
                {activeLandmarks.map((lm) => {
                  const t = findTeam(lm.id);
                  if (!t) return null;
                  const cx = xScat(t.shares.ret_h + t.shares.ret_t);
                  const cy = yScatActive(t.margin);
                  const tx = lm.lx + (lm.anchor === 'end' ? 4 : lm.anchor === 'start' ? -4 : 0);
                  const ty =
                    lm.anchor === 'middle'
                      ? lm.ly < cy
                        ? lm.ly + 6
                        : lm.ly - 14
                      : lm.ly - 4;
                  const len = Math.hypot(tx - cx, ty - cy) || 1;
                  const padR = lm.id === 2509 ? 9.5 : 8.0;
                  const x1 = cx + ((tx - cx) / len) * padR;
                  const y1 = cy + ((ty - cy) / len) * padR;
                  const isPurdue = shiftMode === 'b10_shift' && lm.id === 2509;
                  return (
                    <g key={lm.id} style={{ pointerEvents: 'none' }}>
                      {lm.leader && (
                        <line
                          x1={x1.toFixed(1)}
                          y1={y1.toFixed(1)}
                          x2={tx.toFixed(1)}
                          y2={ty.toFixed(1)}
                          stroke={isPurdue ? '#191919' : '#636363'}
                          strokeWidth={isPurdue ? 1.2 : 1}
                        />
                      )}
                      <text
                        data-landmark-for={lm.id}
                        x={lm.lx.toFixed(1)}
                        y={lm.ly.toFixed(1)}
                        textAnchor={lm.anchor}
                        fontSize="11.5"
                        fontWeight="700"
                        fill={isPurdue ? '#191919' : '#262626'}
                        style={{
                          paintOrder: 'stroke',
                          stroke: '#FFFFFF',
                          strokeWidth: '3.5px',
                          strokeLinejoin: 'round',
                        }}
                      >
                        {lm.label}
                      </text>
                    </g>
                  );
                })}

                <text x="444" y="406" textAnchor="middle" fontSize="12" fontWeight="600" fill="#555555">
                  Returning Minutes Share (2024–25 → 2025–26)
                </text>
                <text x="54" y="16" fontSize="11.5" fontWeight="600" fill="#555555">
                  {shiftMode === 'ap25_shift'
                    ? 'Avg Scoring Margin (zoomed: 0 to +40 pts/g)'
                    : 'Avg Scoring Margin (pts/game)'}
                </text>
              </>
            )}
          </svg>
          </div>

          {/* In-place roster + 200-min court drawer directly below Shift Vector Map (0px page jump!) */}
          <SmoothCollapse open={Boolean(shiftSelectedTeam)}>
            {shiftSelectedTeam && (
              <TeamRosterDrawer
                team={shiftSelectedTeam}
                allTeams={teams}
                roster={rosters ? rosters[String(shiftSelectedTeam.id)] ?? null : null}
                rosterError={rosterError}
                onRetryRosters={onEnsureRosters}
                usePatterns={usePatterns}
                id="shift-roster-drawer"
                idPrefix="drawer-shift"
                showCourt={true}
                onClose={() => setShiftSelectedId(null)}
                onCompareAtTop={() => onCompareAtTop(shiftSelectedTeam.id)}
              />
            )}
          </SmoothCollapse>
        </div>

        {/* Beat 5: Four Quadrant Blueprints directly anchored to the 4 corners of the Shift Map above */}
        <div className="chart-block blueprints-block">
          <h3 className="chart-h3">Four roster blueprints from the shift map above</h3>
          <p className="chart-sub" style={{ marginBottom: 10 }}>
            One 2025–26 team from each corner of the map above shows why returning minutes alone do not guarantee wins
            and how championship teams blend transfers with retention.
          </p>
          <div className="inline-mini-legend" aria-hidden="true">
            {ROLE_ORDER.map((rk) => (
              <span key={rk}>
                <span
                  className={`readout-dot ${usePatterns && rk === 'ret_t' ? 'swatch-pat-ret' : ''} ${usePatterns && rk === 'new_d1' ? 'swatch-pat-new' : ''}`}
                  style={{ backgroundColor: ROLE_META[rk].color }}
                />
                {ROLE_META[rk].short}
              </span>
            ))}
          </div>

          <div className="team-cards-strip">
            {cases.map(({ team, tag, note }) => {
              const isSel = snapSelectedId === team.id;
              const officialHex = getOfficialSchoolColor(team.id, team.color);
              return (
                <button
                  key={team.id}
                  type="button"
                  className={`team-snap ${isSel ? 'selected' : ''}`}
                  style={{ '--school-border': officialHex } as React.CSSProperties}
                  aria-expanded={isSel}
                  onClick={() => handleSnapSelect(team.id)}
                >
                  <span className="team-snap-tag">{tag}</span>
                  <div className="team-snap-title-row">
                    <span className="team-snap-name">{team.short}</span>
                    <span className="team-snap-chev" aria-hidden="true">
                      {isSel ? 'Hide roster ▴' : 'Inspect roster ▾'}
                    </span>
                  </div>
                  <span className="team-snap-rec">
                    {team.wins}–{team.losses} · {formatSigned(team.margin, 1)} pts/g margin
                  </span>
                  <div className="mini-100-bar" aria-hidden="true">
                    {ROLE_ORDER.map((rk) => (
                      <span
                        key={rk}
                        className={`${usePatterns && rk === 'ret_t' ? 'swatch-pat-ret' : ''} ${usePatterns && rk === 'new_d1' ? 'swatch-pat-new' : ''}`}
                        style={{ width: `${team.shares[rk]}%`, backgroundColor: ROLE_META[rk].color }}
                      />
                    ))}
                  </div>
                  <div className="team-snap-breakdown">
                    <span className="nowrap-token">{team.shares.ret_h.toFixed(1)}% homegrown</span> ·{' '}
                    <span className="nowrap-token">{team.shares.ret_t.toFixed(1)}% ret. transfers</span> ·{' '}
                    <span className="nowrap-token">{team.shares.tr1.toFixed(1)}% 1st-yr transfers</span> ·{' '}
                    <span className="nowrap-token">{team.shares.new_d1.toFixed(1)}% freshmen/new</span>
                  </div>
                  <p className="team-snap-note">{note}</p>
                </button>
              );
            })}
          </div>

          <SmoothCollapse open={Boolean(snapSelectedTeam)}>
            {snapSelectedTeam && (
              <TeamRosterDrawer
                team={snapSelectedTeam}
                allTeams={teams}
                roster={rosters ? rosters[String(snapSelectedTeam.id)] ?? null : null}
                rosterError={rosterError}
                onRetryRosters={onEnsureRosters}
                usePatterns={usePatterns}
                id="snap-roster-drawer"
                idPrefix="drawer-snap"
                showCourt={true}
                onClose={() => setSnapSelectedId(null)}
                onCompareAtTop={() => onCompareAtTop(snapSelectedTeam.id)}
              />
            )}
          </SmoothCollapse>
        </div>
      </div>
    </section>
  );
};
