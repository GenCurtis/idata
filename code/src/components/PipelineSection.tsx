import React, { useMemo, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import type {
  ExchangeNamedExample,
  ExchangeRateFlow,
  Sankey3StageData,
  TeamRecord,
  TeamRoster,
  TierFlowRow,
  TopDecileEra,
  TopDecileSeason,
} from '../types';
import { formatSigned } from '../utils/planks';
import { getSystem2Palette } from '../utils/palette';
import { SankeyConfExplorer } from './SankeyConfExplorer';
import { SegmentedControl } from './SegmentedControl';
import { SmoothCollapse } from './SmoothCollapse';
import { TeamRosterDrawer } from './TeamRosterDrawer';

interface PipelineSectionProps {
  tierFlows: TierFlowRow[];
  sankey: Sankey3StageData;
  topDecile: {
    by_origin_season: TopDecileSeason[];
    era_2017_2019: TopDecileEra;
    era_2024_2025: TopDecileEra;
  };
  exchangeRate: {
    flows: ExchangeRateFlow[];
    survivorship: {
      up_movers_prev300_n: number;
      up_movers_pct_under_300_after: number;
      mid_stayers_prev300_n: number;
      mid_stayers_pct_under_300_after: number;
    };
    scatter_points: [number, number, 0 | 1 | 2 | 3][];
    named_2026_examples: ExchangeNamedExample[];
  };
  teams: TeamRecord[];
  rosters: Record<string, TeamRoster> | null;
  rosterError?: string | null;
  usePatterns: boolean;
  onEnsureRosters: () => void;
  onCompareAtTop: (teamId: number) => void;
}

type SankeyPreset = 'all' | 'm2p' | 'p2m' | 'p2p' | 'm2m';
type ScatterFlowFilter = 'all' | 0 | 1 | 2 | 3;

interface SankeySelection {
  bucketId: string;
  direction: 'from' | 'to';
}

interface HoverTarget {
  kind: 's1' | 's2' | 's3' | 'l12' | 'l23';
  id: string;
  label: string;
}

/** Build a smooth cubic-Bezier Sankey ribbon path between two vertical segments. */
function sankeyRibbon(x0: number, y0Top: number, y0Bot: number, x1: number, y1Top: number, y1Bot: number): string {
  const mx = (x0 + x1) / 2;
  return [
    `M ${x0.toFixed(1)} ${y0Top.toFixed(1)}`,
    `C ${mx.toFixed(1)} ${y0Top.toFixed(1)}, ${mx.toFixed(1)} ${y1Top.toFixed(1)}, ${x1.toFixed(1)} ${y1Top.toFixed(1)}`,
    `L ${x1.toFixed(1)} ${y1Bot.toFixed(1)}`,
    `C ${mx.toFixed(1)} ${y1Bot.toFixed(1)}, ${mx.toFixed(1)} ${y0Bot.toFixed(1)}, ${x0.toFixed(1)} ${y0Bot.toFixed(1)}`,
    'Z',
  ].join(' ');
}

// Strictly neutral tonal hierarchy for Stage 2->3 playing-time roles (zero hue collision with Stage 1->2!)
const ROLE_TONAL: Record<'starter' | 'rotation' | 'bench', string> = {
  starter: '#262626',
  rotation: '#6E7781',
  bench: '#BFC6CE',
};

export const PipelineSection: React.FC<PipelineSectionProps> = ({
  tierFlows,
  sankey,
  topDecile,
  exchangeRate,
  teams,
  rosters,
  rosterError,
  usePatterns,
  onEnsureRosters,
  onCompareAtTop,
}) => {
  const sys2 = getSystem2Palette(usePatterns);
  const posCol = sys2.pos;
  const negCol = sys2.neg;
  const negStrokeCol = sys2.negStroke;
  const flowColors: Record<'m2p' | 'p2m' | 'p2p' | 'm2m', string> = {
    m2p: negCol,
    p2m: posCol,
    p2p: '#475569',
    m2m: '#B8C2CC',
  };
  const scatterMeta: Record<0 | 1 | 2 | 3, { label: string; short: string; color: string }> = {
    0: { label: 'Mid-Major → Power', short: 'Mid → Power', color: negCol },
    1: { label: 'Power → Mid-Major', short: 'Power → Mid', color: posCol },
    2: { label: 'Power → Power', short: 'Power → Power', color: '#475569' },
    3: { label: 'Mid-Major → Mid-Major', short: 'Mid → Mid', color: '#8592A2' },
  };
  const [showFlowTable, setShowFlowTable] = useState(false);
  const [hoveredFateIdx, setHoveredFateIdx] = useState<number | null>(null);
  const [pinnedFateIdx, setPinnedFateIdx] = useState<number | null>(null);
  const [sankeyPreset, setSankeyPreset] = useState<SankeyPreset>('all');
  const [sankeySel, setSankeySel] = useState<SankeySelection | null>(null);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null);
  const [scatterFilter, setScatterFilter] = useState<ScatterFlowFilter>('all');
  const [hoveredExName, setHoveredExName] = useState<string | null>(null);
  const [pinnedExName, setPinnedExName] = useState<string | null>(null);
  const [exchangeTeamId, setExchangeTeamId] = useState<number | null>(null);

  const handleSelectSankeyNode = (bucketId: string, direction: 'from' | 'to') => {
    setSankeyPreset('all');
    setSankeySel((cur) =>
      cur && cur.bucketId === bucketId && cur.direction === direction ? null : { bucketId, direction },
    );
    onEnsureRosters();
  };

  const flowM2P = tierFlows.find((f) => f.key === 'mid_to_power')!;
  const flowP2M = tierFlows.find((f) => f.key === 'power_to_mid')!;
  const flowP2P = tierFlows.find((f) => f.key === 'power_to_power')!;
  const flowM2M = tierFlows.find((f) => f.key === 'mid_to_mid')!;

  const upFlow = exchangeRate.flows.find((f) => f.key === 'mid_to_power')!;
  const downFlow = exchangeRate.flows.find((f) => f.key === 'power_to_mid')!;
  const p2pFlow = exchangeRate.flows.find((f) => f.key === 'power_to_power')!;
  const m2mFlow = exchangeRate.flows.find((f) => f.key === 'mid_to_mid')!;

  // ===== 1. 3-Stage Multi-Conference Sankey Layout (860 x 436 — fits cleanly inside 1 desktop fold!) =====
  const sankeyGeom = useMemo(() => {
    const pxPerPlayer = 0.27;
    const topY = 30;
    const gap12 = 13;
    const gap3 = 39;
    const barW = 14;
    const x1 = 142;
    const x2 = 414;
    const x3 = 684;

    const s1Pos: Record<string, { y0: number; y1: number; node: Sankey3StageData['stage1'][number] }> = {};
    let cur = topY;
    for (const n of sankey.stage1) {
      const h = n.players * pxPerPlayer;
      s1Pos[n.id] = { y0: cur, y1: cur + h, node: n };
      cur += h + gap12;
    }

    const s2Pos: Record<string, { y0: number; y1: number; node: Sankey3StageData['stage2'][number] }> = {};
    cur = topY;
    for (const n of sankey.stage2) {
      const h = n.players * pxPerPlayer;
      s2Pos[n.id] = { y0: cur, y1: cur + h, node: n };
      cur += h + gap12;
    }

    const s3Pos: Record<string, { y0: number; y1: number; node: Sankey3StageData['stage3'][number] }> = {};
    cur = topY;
    for (const n of sankey.stage3) {
      const h = n.players * pxPerPlayer;
      s3Pos[n.id] = { y0: cur, y1: cur + h, node: n };
      cur += h + gap3;
    }

    const s1OutCursor: Record<string, number> = Object.fromEntries(
      Object.entries(s1Pos).map(([k, v]) => [k, v.y0]),
    );
    const s2InCursor: Record<string, number> = Object.fromEntries(
      Object.entries(s2Pos).map(([k, v]) => [k, v.y0]),
    );
    const s2OutCursor: Record<string, number> = Object.fromEntries(
      Object.entries(s2Pos).map(([k, v]) => [k, v.y0]),
    );
    const s3InCursor: Record<string, number> = Object.fromEntries(
      Object.entries(s3Pos).map(([k, v]) => [k, v.y0]),
    );

    const ribbons12 = sankey.links_12.map((lk) => {
      const h = lk.players * pxPerPlayer;
      const y0a = s1OutCursor[lk.source];
      const y0b = y0a + h;
      s1OutCursor[lk.source] = y0b;

      const y1a = s2InCursor[lk.target];
      const y1b = y1a + h;
      s2InCursor[lk.target] = y1b;

      return {
        lk,
        key: `${lk.source}->${lk.target}`,
        path: sankeyRibbon(x1 + barW, y0a, y0b, x2, y1a, y1b),
      };
    });

    const ribbons23 = sankey.links_23.map((lk) => {
      const h = lk.players * pxPerPlayer;
      const y0a = s2OutCursor[lk.source];
      const y0b = y0a + h;
      s2OutCursor[lk.source] = y0b;

      const y1a = s3InCursor[lk.target];
      const y1b = y1a + h;
      s3InCursor[lk.target] = y1b;

      return {
        lk,
        key: `${lk.source}=>${lk.target}`,
        path: sankeyRibbon(x2 + barW, y0a, y0b, x3, y1a, y1b),
      };
    });

    const drawOrder = { m2m: 0, p2p: 1, p2m: 2, m2p: 3 };
    const sortedRibbons12 = [...ribbons12].sort((a, b) => drawOrder[a.lk.flow_type] - drawOrder[b.lk.flow_type]);

    return { x1, x2, x3, barW, s1Pos, s2Pos, s3Pos, ribbons12: sortedRibbons12, ribbons23 };
  }, [sankey]);

  const isLink12Active = (lk: Sankey3StageData['links_12'][number]): boolean => {
    if (hoverTarget) {
      if (hoverTarget.kind === 'l12') return `${lk.source}->${lk.target}` === hoverTarget.id;
      if (hoverTarget.kind === 's1') return lk.source === hoverTarget.id;
      if (hoverTarget.kind === 's2') return lk.target === hoverTarget.id;
      if (hoverTarget.kind === 'l23') return lk.target === hoverTarget.id.split('=>')[0];
      if (hoverTarget.kind === 's3') return false;
    }
    if (sankeySel) {
      return sankeySel.direction === 'from' ? lk.source === sankeySel.bucketId : lk.target === sankeySel.bucketId;
    }
    if (sankeyPreset === 'm2p') return lk.flow_type === 'm2p';
    if (sankeyPreset === 'p2m') return lk.flow_type === 'p2m';
    if (sankeyPreset === 'p2p') return lk.flow_type === 'p2p';
    if (sankeyPreset === 'm2m') return lk.flow_type === 'm2m';
    return true;
  };

  const isLink23Active = (lk: Sankey3StageData['links_23'][number]): boolean => {
    if (hoverTarget) {
      if (hoverTarget.kind === 'l23') return `${lk.source}=>${lk.target}` === hoverTarget.id;
      if (hoverTarget.kind === 's3') return lk.target === hoverTarget.id;
      if (hoverTarget.kind === 's2') return lk.source === hoverTarget.id;
      if (hoverTarget.kind === 'l12') return lk.source === hoverTarget.id.split('->')[1];
      if (hoverTarget.kind === 's1') return false;
    }
    if (sankeySel) {
      return sankeySel.direction === 'to' && lk.source === sankeySel.bucketId;
    }
    if (sankeyPreset === 'm2p' || sankeyPreset === 'p2p') return lk.is_power;
    if (sankeyPreset === 'p2m' || sankeyPreset === 'm2m') return !lk.is_power;
    return true;
  };

  const hasFilter = hoverTarget !== null || sankeySel !== null || sankeyPreset !== 'all';

  const selectedStage1Node = useMemo(
    () => (sankeySel ? sankey.stage1.find((n) => n.id === sankeySel.bucketId) ?? null : null),
    [sankeySel, sankey.stage1],
  );
  const selectedStage2Node = useMemo(
    () => (sankeySel ? sankey.stage2.find((n) => n.id === sankeySel.bucketId) ?? null : null),
    [sankeySel, sankey.stage2],
  );

  const sankeyReadout = useMemo(() => {
    if (hoverTarget) return hoverTarget.label;
    if (sankeySel && selectedStage1Node && selectedStage2Node) {
      if (sankeySel.direction === 'from') {
        return `Departed ${selectedStage1Node.label} (prior conference): ${selectedStage1Node.players} transfers out (avg ${selectedStage1Node.avg_prev_mpg.toFixed(1)} min/g prior) · Departures ledger open below ↓`;
      }
      const starters =
        sankey.links_23.find((l) => l.source === selectedStage2Node.id && l.target === 'starter')?.players ?? 0;
      return `2025–26 ${selectedStage2Node.label} (arrivals): ${selectedStage2Node.players} incoming (${formatSigned(selectedStage2Node.net_players, 0)} net · ${starters} starters 25+ min/g) · Arrivals ledger open below ↓`;
    }
    if (sankeyPreset === 'm2p') {
      return `Mid-Major → Power (${flowM2P.players} players): playing time fell ${flowM2P.prev_mpg.toFixed(1)} → ${flowM2P.next_mpg.toFixed(1)} min/g (matched stayers: ${flowM2P.stayer_benchmark_next_mpg?.toFixed(1)} min/g).`;
    }
    if (sankeyPreset === 'p2m') {
      return `Power → Mid-Major (${flowP2M.players} players): playing time more than doubled, from ${flowP2M.prev_mpg.toFixed(1)} to ${flowP2M.next_mpg.toFixed(1)} min/g.`;
    }
    if (sankeyPreset === 'p2p') {
      return `Power ↔ Power (${flowP2P.players} players): averaged ${flowP2P.prev_mpg.toFixed(1)} → ${flowP2P.next_mpg.toFixed(1)} min/g across the five Power leagues.`;
    }
    if (sankeyPreset === 'm2m') {
      const m2mPct = Math.round((flowM2M.players / sankey.total_players) * 100);
      return `Mid ↔ Mid (${flowM2M.players} players, ${m2mPct}% of all transfers): averaged ${flowM2M.prev_mpg.toFixed(1)} → ${flowM2M.next_mpg.toFixed(1)} min/g across mid-major leagues.`;
    }
    return 'Hover any ribbon or league · Click a left bar for departing players, or a middle bar for 2025–26 arrivals.';
  }, [hoverTarget, sankeySel, selectedStage1Node, selectedStage2Node, sankeyPreset, sankey.links_23, sankey.total_players, flowM2P, flowP2M, flowP2P, flowM2M]);

  // ===== 2. Scoring Exchange Rate: EXACT 1:1 SQUARE Scatterplot (360px x 360px = 10.00 px/unit, true 45.0° y=x!) =====
  const xEx = scaleLinear().domain([0, 36]).range([48, 408]);
  const yEx = scaleLinear().domain([0, 36]).range([382, 22]);

  // 5 labeled 2025-26 callouts with explicit non-crossing leader targets placed strictly adjacent to their own dots
  const scatterAnnotations: {
    name: string;
    short: string;
    lx: number;
    ly: number;
    tx: number;
    ty: number;
    anchor: 'start' | 'middle' | 'end';
  }[] = [
    { name: 'Lexus Bargesser', short: 'L. Bargesser (Indiana→Colo. St)', lx: 56, ly: 112, tx: 106, ty: 118, anchor: 'start' },
    { name: 'Olivia Miles', short: 'O. Miles (Notre Dame→TCU)', lx: 214, ly: 72, tx: 216, ty: 75, anchor: 'end' },
    { name: 'Nya Smith', short: 'Nya Smith (UNCG→Purdue)', lx: 162, ly: 356, tx: 186, ty: 343, anchor: 'middle' },
    { name: 'Ashley Sofilkanich', short: 'A. Sofilkanich (Bucknell→Mich.)', lx: 400, ly: 296, tx: 288, ty: 282, anchor: 'end' },
    { name: "Ta'Niya Latson", short: 'T. Latson|(FSU→SC)', lx: 378, ly: 212, tx: 380, ty: 200, anchor: 'middle' },
  ];
  const labeledNames = useMemo(() => new Set(scatterAnnotations.map((a) => a.name)), []);

  const defaultPurdueEx = useMemo(
    () => exchangeRate.named_2026_examples.find((e) => e.name === 'Nya Smith') ?? null,
    [exchangeRate.named_2026_examples],
  );
  const activeExName = hoveredExName ?? pinnedExName;
  const focusedExample = useMemo(
    () =>
      activeExName
        ? exchangeRate.named_2026_examples.find((e) => e.name === activeExName) ?? null
        : null,
    [activeExName, exchangeRate.named_2026_examples],
  );
  const activeCardEx = focusedExample ?? defaultPurdueEx;
  const exchangeTeam = useMemo(
    () => (exchangeTeamId !== null ? teams.find((t) => t.id === exchangeTeamId) ?? null : null),
    [teams, exchangeTeamId],
  );
  const handleInspectExchangeDot = (ex: ExchangeNamedExample) => {
    setPinnedExName(ex.name);
    setExchangeTeamId((cur) => (cur === ex.team_id ? null : ex.team_id));
    onEnsureRosters();
  };

  // ===== 3. 100%-Stacked 3-Fate Mid-Major Standouts Area Chart (860 x 278) =====
  const seasons = topDecile.by_origin_season;
  const xLine = scaleLinear().domain([0, seasons.length - 1]).range([58, 728]);
  const yStack = scaleLinear().domain([0, 100]).range([218, 26]);

  const fateSeries = seasons.map((r) => {
    const ret = r.n_returned_d1;
    const upPct = (r.n_moved_to_power / ret) * 100;
    const latCount = r.n_changed_school - r.n_moved_to_power;
    const latPct = (latCount / ret) * 100;
    const stayedCount = ret - r.n_changed_school;
    const stayedPct = (stayedCount / ret) * 100;
    return {
      ...r,
      upPct,
      latCount,
      latPct,
      stayedCount,
      stayedPct,
      cumMovePct: upPct + latPct,
    };
  });

  const buildBandPath = (yTopFn: (i: number) => number, yBotFn: (i: number) => number) => {
    const topPts = fateSeries.map((_, i) => `${i === 0 ? 'M' : 'L'} ${xLine(i).toFixed(1)} ${yTopFn(i).toFixed(1)}`);
    const botPts = [...fateSeries]
      .reverse()
      .map((_, revIdx) => {
        const i = fateSeries.length - 1 - revIdx;
        return `L ${xLine(i).toFixed(1)} ${yBotFn(i).toFixed(1)}`;
      });
    return `${topPts.join(' ')} ${botPts.join(' ')} Z`;
  };

  const areaPowerPath = buildBandPath((i) => yStack(fateSeries[i].upPct), () => yStack(0));
  const areaLatPath = buildBandPath(
    (i) => yStack(fateSeries[i].cumMovePct),
    (i) => yStack(fateSeries[i].upPct),
  );
  const areaStayPath = buildBandPath(
    () => yStack(100),
    (i) => yStack(fateSeries[i].cumMovePct),
  );
  const linePowerTop = fateSeries
    .map((f, i) => `${i === 0 ? 'M' : 'L'} ${xLine(i).toFixed(1)} ${yStack(f.upPct).toFixed(1)}`)
    .join(' ');
  const lineMoveTop = fateSeries
    .map((f, i) => `${i === 0 ? 'M' : 'L'} ${xLine(i).toFixed(1)} ${yStack(f.cumMovePct).toFixed(1)}`)
    .join(' ');

  const ruleIdx = seasons.findIndex((s) => s.origin_season === 2021);
  const xRule = ruleIdx > 0 ? (xLine(ruleIdx - 1) + xLine(ruleIdx)) / 2 : xLine(3.5);
  const lastFate = fateSeries[fateSeries.length - 1];
  const prevFate = fateSeries.length >= 2 ? fateSeries[fateSeries.length - 2] : lastFate;
  const activeFateIdx = hoveredFateIdx ?? pinnedFateIdx;
  const activeFate = activeFateIdx !== null ? fateSeries[activeFateIdx] : null;
  const activeFateX = activeFateIdx !== null ? xLine(activeFateIdx) : null;

  const mapPointerToFateIdx = (e: React.MouseEvent<SVGSVGElement>): number | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const svgX = ((e.clientX - rect.left) / rect.width) * 860;
    if (svgX < 36 || svgX > 756) return null;
    const clampedX = Math.max(58, Math.min(728, svgX));
    const idx = Math.round(xLine.invert(clampedX));
    return Math.max(0, Math.min(fateSeries.length - 1, idx));
  };

  const handleFateKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setPinnedFateIdx((cur) => (cur === null ? 0 : Math.min(fateSeries.length - 1, cur + 1)));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setPinnedFateIdx((cur) => (cur === null ? fateSeries.length - 1 : Math.max(0, cur - 1)));
    } else if (e.key === 'Escape') {
      setPinnedFateIdx(null);
      setHoveredFateIdx(null);
    }
  };

  const pre2021StayedPct =
    ((topDecile.era_2017_2019.n_returned_d1 - topDecile.era_2017_2019.n_changed_school) /
      topDecile.era_2017_2019.n_returned_d1) *
    100;
  const scoringTaxPct = Math.round((1 - upFlow.ratio) * 100);
  const downBoostPct = Math.round((downFlow.ratio - 1) * 100);
  const totalScatterN = exchangeRate.scatter_points.length;

  return (
    <section className="story-section" id="pipeline" aria-labelledby="sec-pipeline">
      <div className="prose-block">
        <h2 className="section-heading" id="sec-pipeline">
          After 2021, mid-major stars moved up and paid a {scoringTaxPct}% scoring tax
        </h2>
        <p className="prose-p">
          Before April 2021, transferring meant sitting out a full season, and{' '}
          <strong>{pre2021StayedPct.toFixed(1)}% of top-10% mid-major regulars</strong> who stayed in college
          basketball returned to the same school. Once the NCAA allowed immediate eligibility, retention fell to{' '}
          <strong>{lastFate.stayedPct.toFixed(1)}%</strong> by 2025–26: {lastFate.upPct.toFixed(1)}% moved up to
          Power conferences and another {lastFate.latPct.toFixed(1)}% moved to rival mid-majors.
        </p>
      </div>

      <div className="story-stack">
        {/* Beat 1: 9-Year Stacked Area Chart with TradingView-style interactive crosshair scrubber */}
        <div className="chart-block">
          <h3 className="chart-h3">Where top-10% mid-major regulars went the next season</h3>
          <p className="chart-sub" style={{ marginBottom: 10 }}>
            100% breakdown of top-10% mid-major regulars (players averaging ~13+ min/game in the top 10% of all-around
            per-minute production) who played Division I the following year.
          </p>

          <div className="inline-mini-legend" aria-hidden="true">
            <span>
              <span className="readout-dot" style={{ background: negCol }} /> Moved up to Power
            </span>
            <span>
              <span className="readout-dot" style={{ background: '#5A6570' }} /> Other Mid-Major
            </span>
            <span>
              <span className="readout-dot" style={{ background: '#EAE8E0', border: '1px solid #888882' }} /> Stayed at same school
            </span>
          </div>

          <div className="scatter-readout-bar" aria-live="polite" data-fate-readout="1">
            <span className="readout-bar-flex">
              <span className="readout-text-clip">
                {activeFate ? (
                  <>
                    <strong style={{ color: '#191919' }}>
                      {activeFate.origin_season - 1}–{String(activeFate.origin_season).slice(-2)} →{' '}
                      {activeFate.origin_season}–{String(activeFate.origin_season + 1).slice(-2)}
                    </strong>{' '}
                    ({activeFate.n_returned_d1} returned to D-I) ·{' '}
                    <strong style={{ color: negCol }}>
                      {activeFate.n_moved_to_power} to Power ({activeFate.upPct.toFixed(1)}%)
                    </strong>{' '}
                    · <strong>{activeFate.latCount} other Mid ({activeFate.latPct.toFixed(1)}%)</strong> ·{' '}
                    {activeFate.stayedCount} stayed ({activeFate.stayedPct.toFixed(1)}%)
                  </>
                ) : (
                  'Move cursor across chart to scrub any season (2017–26) · Click a season to pin · Arrow keys supported'
                )}
              </span>
              {pinnedFateIdx !== null && hoveredFateIdx === null && (
                <button
                  type="button"
                  className="readout-clear-btn"
                  onClick={() => setPinnedFateIdx(null)}
                >
                  Unpin ×
                </button>
              )}
            </span>
          </div>

          <div className="svg-scroll-x" data-scroll-hint="1">
          <svg
            data-chart-type="stacked-area-fates"
            className="focusable-chart"
            viewBox="0 0 860 302"
            width="100%"
            tabIndex={0}
            style={{ cursor: 'crosshair' }}
            role="img"
            aria-label="Interactive stacked area chart showing the next-season outcomes of top-10% mid-major players from 2017-18 to 2025-26: stayed at same school, transferred to another mid-major, or moved up to a Power conference"
            onMouseMove={(e) => setHoveredFateIdx(mapPointerToFateIdx(e))}
            onPointerMove={(e) => setHoveredFateIdx(mapPointerToFateIdx(e))}
            onMouseLeave={() => setHoveredFateIdx(null)}
            onClick={(e) => {
              const idx = mapPointerToFateIdx(e);
              if (idx !== null) setPinnedFateIdx((cur) => (cur === idx ? null : idx));
            }}
            onKeyDown={handleFateKeyDown}
          >
            {[25, 50, 75, 100].map((tick) => {
              const y = yStack(tick);
              return (
                <g key={tick}>
                  <line x1="46" y1={y} x2="732" y2={y} stroke="#E8E8E4" strokeWidth="1" />
                  <text x="38" y={y + 4} textAnchor="end" fontSize="11.5" fill="#555555" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {tick}%
                  </text>
                </g>
              );
            })}
            <text x="38" y={yStack(0) + 4} textAnchor="end" fontSize="11.5" fill="#555555">0%</text>

            {/* 3 Stacked Fate Bands — Editorial Crimson Power drain (Violet-Plum in Colorblind Mode) */}
            <path d={areaStayPath} fill="#EFECE4" />
            <path d={areaLatPath} fill="#5A6570" fillOpacity="0.80" />
            <path d={areaPowerPath} fill={negCol} fillOpacity="0.88" />
            <path d={lineMoveTop} fill="none" stroke="#475569" strokeWidth="1.6" />
            <path d={linePowerTop} fill="none" stroke={negStrokeCol} strokeWidth="1.8" />

            {/* Apr 2021 NCAA immediate eligibility milestone (softens while live crosshair is scrubbing) */}
            <line
              x1={xRule}
              y1="24"
              x2={xRule}
              y2={yStack(0)}
              stroke="#191919"
              strokeOpacity={activeFate ? 0.34 : 1}
              strokeWidth="1.4"
              strokeDasharray="4 4"
            />
            <text
              x={xRule - 8}
              y="44"
              textAnchor="end"
              fontSize="12"
              fontWeight="700"
              fill="#191919"
              fillOpacity={activeFate ? 0.52 : 1}
              style={{ paintOrder: 'stroke', stroke: '#EFECE4', strokeWidth: '4px', strokeLinejoin: 'round' }}
            >
              Apr 2021: Transfers can play immediately
            </text>
            <text
              x={xRule - 8}
              y="61"
              textAnchor="end"
              fontSize="11.2"
              fill="#555555"
              fillOpacity={activeFate ? 0.52 : 1}
              style={{ paintOrder: 'stroke', stroke: '#EFECE4', strokeWidth: '4px', strokeLinejoin: 'round' }}
            >
              Pre-2020: {Math.floor(pre2021StayedPct)}%+ stayed put
            </text>

            {/* TradingView-style Interactive Crosshair + Horizontal Reference Hairline + X-Axis Pill */}
            {activeFate && activeFateX !== null && (
              <g data-tv-crosshair="1" style={{ pointerEvents: 'none' }}>
                <line
                  x1="46"
                  y1={yStack(activeFate.upPct)}
                  x2={activeFateX}
                  y2={yStack(activeFate.upPct)}
                  stroke={negCol}
                  strokeWidth="1.15"
                  strokeOpacity="0.58"
                  strokeDasharray="3 3"
                />
                <line
                  x1={activeFateX}
                  y1="24"
                  x2={activeFateX}
                  y2={yStack(0)}
                  stroke="#191919"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                />
                <rect
                  x={activeFateX - 31}
                  y="225"
                  width="62"
                  height="20"
                  rx="3.5"
                  fill="#191919"
                />
              </g>
            )}

            {/* Direct Right-Side End Labels on '25->'26 synced exactly to legend */}
            <text x="740" y={yStack(100 - lastFate.stayedPct / 2) + 4} fontSize="12" fontWeight="700" fill="#191919" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {lastFate.stayedPct.toFixed(1)}% Stayed
            </text>
            <text x="740" y={yStack(lastFate.upPct + lastFate.latPct / 2) + 4} fontSize="12" fontWeight="700" fill="#475569" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {lastFate.latPct.toFixed(1)}% Other Mid
            </text>
            <text x="740" y={yStack(lastFate.upPct / 2) + 4} fontSize="12" fontWeight="700" fill={negCol} style={{ fontVariantNumeric: 'tabular-nums' }}>
              {lastFate.upPct.toFixed(1)}% Power
            </text>

            {/* Zero baseline rendered LAST among rect/path/line shapes */}
            <line data-axis="zero" x1="46" y1={yStack(0)} x2="732" y2={yStack(0)} stroke="#191919" strokeWidth="1.4" />

            {/* Snapped Curve Intersection Dots rendered cleanly above zero/curves */}
            {activeFate && activeFateX !== null && (
              <g style={{ pointerEvents: 'none' }}>
                <circle
                  cx={activeFateX}
                  cy={yStack(activeFate.cumMovePct)}
                  r="4.8"
                  fill="#475569"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                <circle
                  cx={activeFateX}
                  cy={yStack(activeFate.upPct)}
                  r="5.4"
                  fill={negCol}
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
              </g>
            )}

            {/* Season X-Axis + Enlarged Band-Colored Counts */}
            {fateSeries.map((r, i) => {
              const cx = xLine(i);
              const yrFrom = String(r.origin_season).slice(-2);
              const yrTo = String(r.origin_season + 1).slice(-2);
              const isAct = activeFateIdx === i;
              return (
                <g key={r.origin_season}>
                  <text
                    x={cx}
                    y="239.5"
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="700"
                    fill={isAct ? '#FFFFFF' : '#191919'}
                  >
                    &apos;{yrFrom} → &apos;{yrTo}
                  </text>
                  <text x={cx} y="257" textAnchor="middle" fontSize="11.5" fontWeight={isAct ? '700' : '600'} style={{ fontVariantNumeric: 'tabular-nums' }}>
                    <tspan fill={negCol}>{r.n_moved_to_power} up</tspan>
                    <tspan fill="#555555"> · </tspan>
                    <tspan fill="#475569">{r.latCount} mid</tspan>
                  </text>
                  <text x={cx} y="274" textAnchor="middle" fontSize="11.5" fill={isAct ? '#191919' : '#555555'} fontWeight={isAct ? '600' : '400'} style={{ fontVariantNumeric: 'tabular-nums' }}>
                    of {r.n_returned_d1}
                  </text>
                </g>
              );
            })}
            <text x="393" y="294" textAnchor="middle" fontSize="11.2" fontWeight="600" fill="#555555">
              Year-to-year move (prior season → next season)
            </text>
          </svg>
          </div>
          <p className="chart-caption">
            The &apos;25→&apos;26 rise to {lastFate.upPct.toFixed(1)}% reflects both steady Power recruiting (
            {prevFate.n_moved_to_power} → {lastFate.n_moved_to_power} players) and a smaller returning pool (
            {lastFate.n_returned_d1} vs. {prevFate.n_returned_d1} as pandemic extra-year seniors graduated). Moves to
            other mid-majors rose from {prevFate.latCount} to {lastFate.latCount}.
          </p>
        </div>

        {/* Transition into Beat 2: 2025-26 full transfer map */}
        <div className="prose-transition">
          <p className="prose-p">
            In 2025–26 alone, <strong>{sankey.total_players.toLocaleString()} Division I players</strong> took the court
            for a new school. Mid-major stars who moved up to Power conferences saw their workloads fall from{' '}
            <strong>
              {flowM2P.prev_mpg.toFixed(1)} to {flowM2P.next_mpg.toFixed(1)} minutes a game
            </strong>
            . Power reserves who moved down more than doubled their playing time, from{' '}
            <strong>
              {flowP2M.prev_mpg.toFixed(1)} to {flowP2M.next_mpg.toFixed(1)} minutes
            </strong>
            .
          </p>
        </div>

        {/* Beat 2: 3-Stage Multi-Conference Sankey */}
        <div className="chart-block">
          <div className="chart-title-row">
            <h3 className="chart-h3">
              Where the {sankey.total_players.toLocaleString()} first-year transfers went and what roles they played
            </h3>
            <button
              type="button"
              className="ghost-btn"
              aria-pressed={showFlowTable}
              onClick={() => setShowFlowTable((v) => !v)}
            >
              {showFlowTable ? 'Hide Table' : 'View Table'}
            </button>
          </div>
          <p className="chart-sub" style={{ marginBottom: 10 }}>
            Left ribbons color each league-to-league move (
            <strong>{usePatterns ? 'violet = up to Power' : 'crimson = up to Power'}</strong>,{' '}
            <strong>{usePatterns ? 'teal = down to Mid-Major' : 'green = down to Mid-Major'}</strong>); right ribbons
            shade each player&apos;s 2025–26 playing-time role (darkest = 25+ min starter).
          </p>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px 14px',
              marginBottom: 10,
            }}
          >
            <SegmentedControl
              ariaLabel="Sankey flow filter"
              compact={true}
              value={sankeySel === null ? sankeyPreset : null}
              onChange={(k) => {
                setSankeySel(null);
                setSankeyPreset(k);
              }}
              options={[
                { value: 'all' as SankeyPreset, label: `All ${sankey.total_players.toLocaleString()}` },
                { value: 'm2p' as SankeyPreset, label: `Mid → Power (${flowM2P.players})` },
                { value: 'p2m' as SankeyPreset, label: `Power → Mid (${flowP2M.players})` },
                { value: 'p2p' as SankeyPreset, label: `Power ↔ Power (${flowP2P.players})` },
                { value: 'm2m' as SankeyPreset, label: `Mid ↔ Mid (${flowM2M.players})` },
              ]}
            />
            <div className="inline-mini-legend" style={{ marginBottom: 0 }} aria-hidden="true">
              <span>
                <span className="readout-dot" style={{ background: flowColors.m2p }} /> Mid → Power
              </span>
              <span>
                <span className="readout-dot" style={{ background: flowColors.p2m }} /> Power → Mid
              </span>
              <span>
                <span className="readout-dot" style={{ background: flowColors.p2p }} /> Power ↔ Power
              </span>
              <span>
                <span className="readout-dot" style={{ background: '#D5DCE2' }} /> Mid ↔ Mid
              </span>
            </div>
          </div>

          <div className="scatter-readout-bar" aria-live="polite">
            <span className="readout-bar-flex">
              <span className="readout-text-clip">{sankeyReadout}</span>
              {sankeySel && !hoverTarget && (
                <button
                  type="button"
                  className="readout-clear-btn"
                  onClick={() => setSankeySel(null)}
                >
                  Close ×
                </button>
              )}
            </span>
          </div>

          <div className="svg-scroll-x" data-scroll-hint="1">
          <svg
            data-chart-type="sankey-flow"
            viewBox="0 0 860 416"
            width="100%"
            role="group"
            aria-label={`Three-stage Sankey flow diagram tracing all ${sankey.total_players.toLocaleString()} Division I first-year transfers in 2025-26 from prior conference to destination conference and playing-time role`}
          >
            {/* Stage Column Headers */}
            <text x={sankeyGeom.x1 + sankeyGeom.barW} y="16" textAnchor="end" fontSize="11" fontWeight="700" fill="#555555" letterSpacing="0.04em">
              1. PRIOR LEAGUE (EXITS)
            </text>
            <text x={sankeyGeom.x2} y="16" textAnchor="start" fontSize="11" fontWeight="700" fill="#555555" letterSpacing="0.04em">
              2. 2025–26 LEAGUE (ARRIVALS)
            </text>
            <text x={sankeyGeom.x3} y="16" textAnchor="start" fontSize="11" fontWeight="700" fill="#555555" letterSpacing="0.04em">
              3. PLAYING-TIME ROLE
            </text>

            {/* Stage 1 -> Stage 2 Ribbons */}
            {sankeyGeom.ribbons12.map(({ lk, key, path }) => {
              const active = isLink12Active(lk);
              const baseOp = lk.flow_type === 'm2m' ? 0.24 : lk.flow_type === 'p2p' ? 0.60 : lk.flow_type === 'p2m' ? 0.72 : 0.80;
              const opacity = hasFilter ? (active ? 0.88 : 0.05) : baseOp;
              const srcName = sankeyGeom.s1Pos[lk.source].node.short;
              const dstName = sankeyGeom.s2Pos[lk.target].node.short;
              const info = `${srcName} → ${dstName}: ${lk.players} ${lk.players === 1 ? 'player' : 'players'} (${lk.prev_mpg.toFixed(1)} → ${lk.next_mpg.toFixed(1)} min/g) · Click to open ${dstName} arrivals below`;
              return (
                <path
                  key={key}
                  data-ribbon-12={key}
                  data-active={active ? '1' : '0'}
                  d={path}
                  fill={flowColors[lk.flow_type]}
                  fillOpacity={opacity}
                  style={{ transition: 'fill-opacity 210ms cubic-bezier(0.22, 1, 0.36, 1)', cursor: 'pointer' }}
                  onMouseEnter={() => setHoverTarget({ kind: 'l12', id: key, label: info })}
                  onMouseLeave={() => setHoverTarget(null)}
                  onClick={() => handleSelectSankeyNode(lk.target, 'to')}
                >
                  <title>{info}</title>
                </path>
              );
            })}

            {/* Stage 2 -> Stage 3 Ribbons */}
            {sankeyGeom.ribbons23.map(({ lk, key, path }) => {
              const active = isLink23Active(lk);
              const baseOp = lk.target === 'starter' ? 0.44 : lk.target === 'rotation' ? 0.32 : 0.28;
              const opacity = hasFilter ? (active ? 0.72 : 0.05) : baseOp;
              const presetFill =
                active && !hoverTarget && !sankeySel && sankeyPreset === 'm2p'
                  ? negCol
                  : active && !hoverTarget && !sankeySel && sankeyPreset === 'p2m'
                    ? posCol
                    : ROLE_TONAL[lk.target];
              const srcName = sankeyGeom.s2Pos[lk.source].node.short;
              const dstName = sankeyGeom.s3Pos[lk.target].node.label;
              const info = `${srcName} arrivals → ${dstName}: ${lk.players} players (avg ${lk.avg_mpg.toFixed(1)} min/g) · Click to open ${srcName} arrivals below`;
              return (
                <path
                  key={key}
                  data-ribbon-23={key}
                  data-active={active ? '1' : '0'}
                  d={path}
                  fill={presetFill}
                  fillOpacity={opacity}
                  style={{ transition: 'fill-opacity 210ms cubic-bezier(0.22, 1, 0.36, 1), fill 210ms ease', cursor: 'pointer' }}
                  onMouseEnter={() => setHoverTarget({ kind: 'l23', id: key, label: info })}
                  onMouseLeave={() => setHoverTarget(null)}
                  onClick={() => handleSelectSankeyNode(lk.source, 'to')}
                >
                  <title>{info}</title>
                </path>
              );
            })}

            {/* Stage 1 Origin Nodes + Interactive Pill Badges (Click for PRIOR departures ledger!) */}
            {sankey.stage1.map((n) => {
              const p = sankeyGeom.s1Pos[n.id];
              const cy = (p.y0 + p.y1) / 2;
              const isB10 = n.id === 'b10';
              const isSel = sankeySel?.bucketId === n.id && sankeySel.direction === 'from';
              const shortLbl =
                n.id === 'be' ? 'Big East*' : n.id === 'umid' ? 'Upper Mid' : n.id === 'omid' ? 'Other Mid' : n.short;
              const badgeTxt = `${shortLbl} ${n.players}`;
              const pillW = Math.max(82, badgeTxt.length * 6.5 + 14);
              const pillRight = sankeyGeom.x1 - 6;
              const pillX = pillRight - pillW;
              const info = `Departed ${n.label} (prior conference): ${n.players} transfers out (avg ${n.avg_prev_mpg.toFixed(1)} min/g prior) · Click for departures ledger below`;
              return (
                <g
                  key={`s1-${n.id}`}
                  data-sankey-node={`s1-${n.id}`}
                  className="svg-interactive-node"
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSel}
                  aria-label={info}
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoverTarget({ kind: 's1', id: n.id, label: info })}
                  onMouseLeave={() => setHoverTarget(null)}
                  onClick={() => handleSelectSankeyNode(n.id, 'from')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectSankeyNode(n.id, 'from');
                    }
                  }}
                >
                  <rect
                    x={sankeyGeom.x1}
                    y={p.y0}
                    width={sankeyGeom.barW}
                    height={p.y1 - p.y0}
                    fill={isB10 ? '#826433' : n.is_power ? '#191919' : '#555555'}
                    stroke={isSel ? '#191919' : 'none'}
                    strokeWidth={isSel ? '1.8' : '0'}
                    rx="1.5"
                  />
                  <rect
                    x={pillX}
                    y={cy - 10}
                    width={pillW}
                    height={20}
                    rx="3.5"
                    fill={isSel ? (isB10 ? '#826433' : '#191919') : isB10 ? '#FBF6EC' : '#FFFFFF'}
                    fillOpacity={isSel ? '1' : '0.98'}
                    stroke={isSel ? '#191919' : isB10 ? '#826433' : '#888882'}
                    strokeWidth={isSel ? '1.5' : isB10 ? '1.5' : '0.95'}
                  />
                  <text
                    x={pillX + pillW / 2}
                    y={cy + 3.8}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="700"
                    fill={isSel ? '#FFFFFF' : isB10 ? '#826433' : '#191919'}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {badgeTxt}
                  </text>
                </g>
              );
            })}

            {/* Stage 2 Destination Nodes + Interactive Pill Badges placed flush-right so Stage 2 node bars stay 100% visible! */}
            {sankey.stage2.map((n) => {
              const p = sankeyGeom.s2Pos[n.id];
              const cy = (p.y0 + p.y1) / 2;
              const isB10 = n.id === 'b10';
              const isSel = sankeySel?.bucketId === n.id && sankeySel.direction === 'to';
              const netStr = formatSigned(n.net_players, 0);
              const info = `2025–26 ${n.label} (arrivals): ${n.players} incoming (${netStr} net vs. ${n.out_players} out · avg ${n.avg_next_mpg.toFixed(1)} min/g) · Click for arrivals ledger below`;
              const shortMid = n.id === 'umid' ? 'Upper Mid' : n.id === 'omid' ? 'Other Mid' : n.short;
              const badgeTxt = `${shortMid} ${n.players} (${netStr})`;
              const pillW = Math.max(98, badgeTxt.length * 6.5 + 14);
              const pillX = sankeyGeom.x2 + sankeyGeom.barW + 6;
              return (
                <g
                  key={`s2-${n.id}`}
                  data-sankey-node={`s2-${n.id}`}
                  className="svg-interactive-node"
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSel}
                  aria-label={info}
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoverTarget({ kind: 's2', id: n.id, label: info })}
                  onMouseLeave={() => setHoverTarget(null)}
                  onClick={() => handleSelectSankeyNode(n.id, 'to')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectSankeyNode(n.id, 'to');
                    }
                  }}
                >
                  <rect
                    x={sankeyGeom.x2}
                    y={p.y0}
                    width={sankeyGeom.barW}
                    height={p.y1 - p.y0}
                    fill={isB10 ? '#826433' : n.is_power ? '#191919' : '#555555'}
                    stroke={isSel ? '#191919' : 'none'}
                    strokeWidth={isSel ? '1.8' : '0'}
                    rx="1.5"
                  />
                  <rect
                    x={pillX - 2}
                    y={cy - 12}
                    width={pillW + 4}
                    height={24}
                    rx="5"
                    fill="#FFFFFF"
                    fillOpacity="0.92"
                    style={{ pointerEvents: 'none' }}
                  />
                  <rect
                    x={pillX}
                    y={cy - 10}
                    width={pillW}
                    height={20}
                    rx="3.5"
                    fill={isSel ? (isB10 ? '#826433' : '#191919') : isB10 ? '#FBF6EC' : '#FFFFFF'}
                    fillOpacity="1"
                    stroke={isSel ? '#191919' : isB10 ? '#826433' : '#888882'}
                    strokeWidth={isSel ? '1.5' : isB10 ? '1.5' : '0.95'}
                  />
                  <text
                    x={pillX + pillW / 2}
                    y={cy + 3.8}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="700"
                    fill={isSel ? '#FFFFFF' : isB10 ? '#826433' : '#191919'}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {badgeTxt}
                  </text>
                </g>
              );
            })}

            {/* Stage 3 Role Outcome Nodes (Hover-only filter — honest non-clickable cursor!) */}
            {sankey.stage3.map((n) => {
              const p = sankeyGeom.s3Pos[n.id];
              const cy = (p.y0 + p.y1) / 2;
              const pct = ((n.players / sankey.total_players) * 100).toFixed(1);
              const info = `${n.label}: ${n.players} transfers (${pct}% of all movers: ${n.power_players} Power, ${n.mid_players} mid-major; avg ${n.avg_mpg.toFixed(1)} min/g)`;
              return (
                <g
                  key={`s3-${n.id}`}
                  style={{ cursor: 'default' }}
                  onMouseEnter={() => setHoverTarget({ kind: 's3', id: n.id, label: info })}
                  onMouseLeave={() => setHoverTarget(null)}
                >
                  <rect
                    x={sankeyGeom.x3}
                    y={p.y0}
                    width={sankeyGeom.barW}
                    height={p.y1 - p.y0}
                    fill={ROLE_TONAL[n.id]}
                    rx="1.5"
                  />
                  <text x={sankeyGeom.x3 + sankeyGeom.barW + 10} y={cy - 10} fontSize="12.5" fontWeight="700" fill="#191919">
                    {n.label}
                  </text>
                  <text
                    x={sankeyGeom.x3 + sankeyGeom.barW + 10}
                    y={cy + 6}
                    fontSize="12"
                    fontWeight="600"
                    fill="#383838"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {n.players} players ({pct}%)
                  </text>
                  <text
                    x={sankeyGeom.x3 + sankeyGeom.barW + 10}
                    y={cy + 21}
                    fontSize="11.2"
                    fill="#555555"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {n.power_players} Power · {n.mid_players} Mid-Major
                  </text>
                </g>
              );
            })}

          </svg>
          </div>

          <p className="chart-caption">
            More than 6 in 10 movers ({flowM2M.players} of {sankey.total_players.toLocaleString()}) transferred between
            mid-major schools, while Power conferences imported {flowM2P.players} mid-major standouts and sent{' '}
            {flowP2M.players} reserves the other way. *Big East origin includes {sankey.pac12_sitouts} players who sat
            out a year (&quot;redshirted&quot;) after leaving the 2024 Pac-12; Upper Mid-Major groups 6 top non-Power
            leagues (American, Atlantic 10, Sun Belt, Mountain West, MVC, WCC).
          </p>

          {/* In-place Conference -> Team Transfer Explorer directly below Sankey (0px jump, synced to Stage 1 OUT vs Stage 2 IN!) */}
          <SmoothCollapse open={Boolean(sankeySel && selectedStage1Node && selectedStage2Node)}>
            {sankeySel && selectedStage1Node && selectedStage2Node && (
              <SankeyConfExplorer
                bucketId={sankeySel.bucketId}
                direction={sankeySel.direction}
                stage1Node={selectedStage1Node}
                stage2Node={selectedStage2Node}
                pac12Sitouts={sankey.pac12_sitouts}
                outLinks12={sankey.links_12.filter((l) => l.source === sankeySel.bucketId)}
                roleLinks={sankey.links_23.filter((l) => l.source === sankeySel.bucketId)}
                teams={teams}
                rosters={rosters}
                rosterError={rosterError}
                onRetryRosters={onEnsureRosters}
                usePatterns={usePatterns}
                posCol={posCol}
                negCol={negCol}
                onChangeDirection={(dir) => setSankeySel({ bucketId: sankeySel.bucketId, direction: dir })}
                onClose={() => setSankeySel(null)}
                onCompareAtTop={onCompareAtTop}
              />
            )}
          </SmoothCollapse>

          <SmoothCollapse open={showFlowTable}>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>2025–26 Transfer Flow</th>
                    <th className="num">Players</th>
                    <th className="num">Before (min/g)</th>
                    <th className="num">After (min/g)</th>
                    <th className="num">Matched Stayers (min/g)</th>
                  </tr>
                </thead>
                <tbody>
                  {tierFlows.map((f) => (
                    <tr key={f.key}>
                      <td>{f.label}</td>
                      <td className="num">{f.players}</td>
                      <td className="num">{f.prev_mpg.toFixed(1)}</td>
                      <td className="num">{f.next_mpg.toFixed(1)}</td>
                      <td className="num">
                        {f.stayer_benchmark_next_mpg !== null ? f.stayer_benchmark_next_mpg.toFixed(1) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SmoothCollapse>
        </div>

        {/* Beat 3: Scoring Exchange Rate — Exact 1:1 Square Scatterplot (45° y=x!) paired with 2x2 KPI Grid & Notes */}
        <aside className="exchange-panel" aria-label="Transfer scoring exchange rate">
          <p className="exchange-kicker">
            Five-season scoring exchange rate · 2022–26
          </p>
          <h3 className="exchange-headline">
            100 points at a mid-major ≈ {(upFlow.ratio * 100).toFixed(0)} points in a Power conference
          </h3>
          <p className="chart-sub" style={{ marginBottom: 16 }}>
            Each dot is one transfer who logged 300+ minutes in both seasons (2022–26), plotted by{' '}
            <strong>points scored per 40 minutes played</strong> so different workloads compare on the same scale. Dots
            above the 45° dashed line scored faster at their new school; dots below slowed down.
          </p>

          <div className="exchange-split">
            {/* Left: EXACT 1:1 SQUARE Scatterplot (360px x 360px plot box = 10.0 px/unit on both X and Y!) */}
            <div className="exchange-square-card">
              <div className="scatter-filter-header">
                <span className="scatter-filter-status">
                  {scatterFilter === 'all'
                    ? `All ${totalScatterN.toLocaleString()} transfers · Select a rate card to filter`
                    : `Filtered: ${scatterMeta[scatterFilter].label}`}
                </span>
                {scatterFilter !== 'all' && (
                  <button
                    type="button"
                    className="readout-clear-btn"
                    onClick={() => setScatterFilter('all')}
                  >
                    Show all {totalScatterN.toLocaleString()}
                  </button>
                )}
              </div>

              <svg
                data-chart-type="exchange-scatter"
                data-square-plot="1"
                viewBox="0 0 432 426"
                width="100%"
                role="group"
                aria-label={`Equal-scale 1-to-1 square scatterplot of ${totalScatterN.toLocaleString()} Division I transfers from 2022 to 2026 comparing prior-season points per 40 minutes against next-season points per 40 minutes with a 45-degree equal-scoring diagonal`}
              >
                {/* Equal-unit 1:1 Square Gridlines (360px x 360px) */}
                {[10, 20, 30].map((v) => (
                  <g key={v}>
                    <line x1="48" y1={yEx(v)} x2="408" y2={yEx(v)} stroke="#EFEFEB" strokeWidth="1" />
                    <text x="41" y={yEx(v) + 4} textAnchor="end" fontSize="11" fill="#555555" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {v}
                    </text>
                    <line x1={xEx(v)} y1="22" x2={xEx(v)} y2="382" stroke="#EFEFEB" strokeWidth="1" />
                    <text x={xEx(v)} y="398" textAnchor="middle" fontSize="11" fill="#555555" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {v}
                    </text>
                  </g>
                ))}
                <text x="41" y={yEx(0) + 4} textAnchor="end" fontSize="11" fill="#555555">0</text>
                <text x={xEx(0)} y="398" textAnchor="middle" fontSize="11" fill="#555555">0</text>

                {/* True 45.0° Equal-Scoring Diagonal + True-Slope 0.80x Crimson & 1.27x Green Rays */}
                <line
                  x1={xEx(0)}
                  y1={yEx(0)}
                  x2={xEx(36)}
                  y2={yEx(36)}
                  stroke="#191919"
                  strokeWidth="1.25"
                  strokeDasharray="4 4"
                />
                <line
                  x1={xEx(0)}
                  y1={yEx(0)}
                  x2={xEx(36)}
                  y2={yEx(36 * upFlow.ratio)}
                  stroke={negCol}
                  strokeWidth="1.75"
                  strokeOpacity={scatterFilter === 'all' || scatterFilter === 0 ? 0.9 : 0.16}
                />
                <line
                  x1={xEx(0)}
                  y1={yEx(0)}
                  x2={xEx(36 / downFlow.ratio)}
                  y2={yEx(36)}
                  stroke={posCol}
                  strokeWidth="1.75"
                  strokeOpacity={scatterFilter === 'all' || scatterFilter === 1 ? 0.9 : 0.16}
                />

                {/* Direct quadrant directional cues inside the 1:1 square frame */}
                <text x="56" y="36" fontSize="9.8" fontWeight="700" fill="#636363" letterSpacing="0.03em">
                  ↑ SCORED FASTER
                </text>
                <text x="402" y="374" textAnchor="end" fontSize="9.8" fontWeight="700" fill="#636363" letterSpacing="0.03em">
                  ↓ SCORED SLOWER
                </text>

                {/* Clean Perimeter Slope Labels (zero line touch, crisp white halo!) */}
                <text
                  x="322"
                  y="34"
                  textAnchor="end"
                  fontSize="11"
                  fontWeight="700"
                  fill={posCol}
                  style={{ paintOrder: 'stroke', stroke: '#FFFFFF', strokeWidth: '3.5px', strokeLinejoin: 'round' }}
                >
                  {downFlow.ratio.toFixed(2)}×
                </text>
                <text x="408" y="15" textAnchor="end" fontSize="10.8" fontWeight="600" fill="#555555">
                  1.00× (45°)
                </text>
                <text
                  x="404"
                  y="84"
                  textAnchor="end"
                  fontSize="11"
                  fontWeight="700"
                  fill={negCol}
                  style={{ paintOrder: 'stroke', stroke: '#FFFFFF', strokeWidth: '3.5px', strokeLinejoin: 'round' }}
                >
                  {upFlow.ratio.toFixed(2)}×
                </text>

                {/* All 1,748 Real Transfer Dots */}
                {exchangeRate.scatter_points.map(([px, py, fi], idx) => {
                  if (px > 36 || py > 36) return null;
                  const active = scatterFilter === 'all' || scatterFilter === fi;
                  const fill = scatterMeta[fi].color;
                  return (
                    <circle
                      key={idx}
                      cx={xEx(px).toFixed(1)}
                      cy={yEx(py).toFixed(1)}
                      r={active ? (fi === 0 || fi === 1 ? 2.3 : 1.9) : 1.5}
                      fill={fill}
                      fillOpacity={active ? (fi === 0 || fi === 1 ? 0.56 : 0.28) : 0.06}
                    />
                  );
                })}

                {/* 5 Labeled 2025-26 Callouts ONLY */}
                {exchangeRate.named_2026_examples
                  .filter((ex) => labeledNames.has(ex.name))
                  .map((ex) => {
                    const active = scatterFilter === 'all' || scatterFilter === ex.flow_idx;
                    const cx = xEx(ex.prev_pts40);
                    const cy = yEx(ex.next_pts40);
                    const ann = scatterAnnotations.find((a) => a.name === ex.name)!;
                    const isPurdue = ex.team_id === 2509;
                    const dotColor = scatterMeta[ex.flow_idx].color;
                    const tx = ann.tx;
                    const ty = ann.ty;
                    const dist = Math.hypot(tx - cx, ty - cy) || 1;
                    const padR = isPurdue ? 8.2 : 6.4;
                    const lx0 = cx + ((tx - cx) / dist) * padR;
                    const ly0 = cy + ((ty - cy) / dist) * padR;
                    return (
                      <g
                        key={ex.name}
                        className="svg-interactive-node"
                        role="button"
                        tabIndex={0}
                        aria-label={`${ex.name} (${ex.from} to ${ex.to}): ${ex.prev_pts40} to ${ex.next_pts40} pts per 40 minutes. Press Enter to inspect ${ex.to} roster`}
                        opacity={active ? 1 : 0.14}
                        style={{ cursor: 'pointer' }}
                        onMouseEnter={() => setHoveredExName(ex.name)}
                        onMouseLeave={() => setHoveredExName(null)}
                        onClick={() => handleInspectExchangeDot(ex)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleInspectExchangeDot(ex);
                          }
                        }}
                      >
                        <line
                          x1={lx0.toFixed(1)}
                          y1={ly0.toFixed(1)}
                          x2={tx.toFixed(1)}
                          y2={ty.toFixed(1)}
                          stroke="#555555"
                          strokeWidth="1.0"
                        />
                        {isPurdue && (
                          <circle
                            cx={cx.toFixed(1)}
                            cy={cy.toFixed(1)}
                            r="8.2"
                            fill="#CFB991"
                            fillOpacity="0.72"
                            stroke="#826433"
                            strokeWidth="1"
                          />
                        )}
                        <circle
                          cx={cx.toFixed(1)}
                          cy={cy.toFixed(1)}
                          r={isPurdue ? 5.0 : 4.6}
                          fill={dotColor}
                          stroke="#191919"
                          strokeWidth="1.4"
                        >
                          <title>{`${ex.name} (${ex.from} → ${ex.to}): ${ex.prev_pts40} → ${ex.next_pts40} pts/40`}</title>
                        </circle>
                        <text
                          x={ann.lx.toFixed(1)}
                          y={ann.ly.toFixed(1)}
                          textAnchor={ann.anchor}
                          fontSize="10.8"
                          fontWeight="700"
                          fill="#191919"
                          style={{
                            paintOrder: 'stroke',
                            stroke: '#FFFFFF',
                            strokeWidth: '3.5px',
                            strokeLinejoin: 'round',
                          }}
                        >
                          {ann.short.includes('|')
                            ? ann.short.split('|').map((line, li) => (
                                <tspan key={li} x={ann.lx.toFixed(1)} dy={li === 0 ? 0 : 12.5}>
                                  {line}
                                </tspan>
                              ))
                            : ann.short}
                        </text>
                      </g>
                    );
                  })}

                {/* Exact 360px x 360px Y & X Axes rendered LAST so zero baseline stays crisp */}
                <line data-axis="y-square" x1="48" y1="22" x2="48" y2="382" stroke="#191919" strokeWidth="1.3" />
                <line data-axis="zero" x1="48" y1="382" x2="408" y2="382" stroke="#191919" strokeWidth="1.3" />

                <text x="228" y="418" textAnchor="middle" fontSize="11.2" fontWeight="600" fill="#555555">
                  Prior-Season Scoring Rate (pts/40 min)
                </text>
                <text x="48" y="13" fontSize="11" fontWeight="600" fill="#555555">
                  Next-Season (pts/40)
                </text>
              </svg>
            </div>

            {/* Right: Interactive 2x2 KPI Filter Cards + Live Player Inspector + Concise Takeaways */}
            <div className="exchange-side">
              <div className="exchange-grid" role="group" aria-label="Filter scatter plot by transfer direction">
                {(
                  [
                    { idx: 0 as const, label: 'Mid → Power', flow: upFlow, bigCls: 'down' },
                    { idx: 1 as const, label: 'Power → Mid', flow: downFlow, bigCls: 'up' },
                    { idx: 2 as const, label: 'Power → Power', flow: p2pFlow, bigCls: 'flat' },
                    { idx: 3 as const, label: 'Mid → Mid', flow: m2mFlow, bigCls: 'flat' },
                  ] as const
                ).map(({ idx, label, flow, bigCls }) => {
                  const isActive = scatterFilter === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      className={`exchange-tile ${isActive ? 'active' : ''}`}
                      aria-pressed={isActive}
                      onClick={() => setScatterFilter((cur) => (cur === idx ? 'all' : idx))}
                    >
                      <div className="exchange-label">
                        <span className="readout-dot" style={{ background: scatterMeta[idx].color, marginRight: 5 }} />
                        {label}
                      </div>
                      <div className="exchange-big-row">
                        <div className={`exchange-big ${bigCls}`}>{flow.ratio.toFixed(2)}×</div>
                        <span className="exchange-filter-pill">{isActive ? 'Active ✓' : 'Filter'}</span>
                      </div>
                      <div className="exchange-detail">
                        {flow.prev_pts40.toFixed(1)} → {flow.next_pts40.toFixed(1)} pts/40
                        <br />
                        {flow.n_qualified} players
                      </div>
                    </button>
                  );
                })}
              </div>

              {activeCardEx && (
                <div className="exchange-player-card" aria-live="polite">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 2 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#636363' }}>
                      {focusedExample ? 'Selected 2025–26 Transfer' : '2025–26 Example'}
                    </span>
                    <button
                      type="button"
                      className="inline-school-link"
                      style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}
                      onClick={() => handleInspectExchangeDot(activeCardEx)}
                    >
                      {exchangeTeamId === activeCardEx.team_id ? 'Hide roster ↑' : `Inspect ${activeCardEx.to} roster ↓`}
                    </button>
                  </div>
                  <div className="exchange-player-name-line">
                    <strong style={{ color: '#191919' }}>{activeCardEx.name}</strong> ({activeCardEx.from} →{' '}
                    {activeCardEx.to})
                  </div>
                  <div>
                    Scoring: <strong>{activeCardEx.prev_pts40.toFixed(1)} → {activeCardEx.next_pts40.toFixed(1)} pts/40 min</strong>
                  </div>
                  <div>
                    Minutes: {activeCardEx.prev_mpg.toFixed(1)} → {activeCardEx.next_mpg.toFixed(1)} min/g
                  </div>
                </div>
              )}

              <div className="exchange-notes-stack">
                <div className="exchange-takeaway-item">
                  Moving up also carries bench risk. Of {exchangeRate.survivorship.up_movers_prev300_n} mid-major
                  regulars (300+ min) who moved to a Power league, nearly{' '}
                  <strong>1 in 4 ({exchangeRate.survivorship.up_movers_pct_under_300_after}%)</strong> dropped under
                  300 minutes (~10 min/g) the next season, compared with{' '}
                  {exchangeRate.survivorship.mid_stayers_pct_under_300_after}% of regulars who stayed put. The{' '}
                  {upFlow.n_qualified} players in the {upFlow.ratio.toFixed(2)}× rate above cleared 300+ minutes in both
                  years.
                </div>
                <div className="exchange-takeaway-item">
                  Lateral moves barely changed scoring rates, holding at {p2pFlow.ratio.toFixed(2)}× between two Power
                  schools and {m2mFlow.ratio.toFixed(2)}× between two mid-majors. Power bench players who dropped to
                  mid-majors boosted their scoring rate by <strong>{downBoostPct}%</strong> as their playing time
                  doubled.
                </div>
              </div>
            </div>
          </div>

          <SmoothCollapse open={Boolean(exchangeTeam)}>
            {exchangeTeam && (
              <TeamRosterDrawer
                team={exchangeTeam}
                allTeams={teams}
                roster={rosters ? rosters[String(exchangeTeam.id)] ?? null : null}
                rosterError={rosterError}
                onRetryRosters={onEnsureRosters}
                usePatterns={usePatterns}
                id="exchange-roster-drawer"
                idPrefix="drawer-exchange"
                showCourt={true}
                onClose={() => {
                  setExchangeTeamId(null);
                  setPinnedExName(null);
                }}
                onCompareAtTop={() => onCompareAtTop(exchangeTeam.id)}
              />
            )}
          </SmoothCollapse>
        </aside>
      </div>
    </section>
  );
};
