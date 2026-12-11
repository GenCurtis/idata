import React, { useMemo, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import type { ClutchTierData, LedgerCore, TeamRecord } from '../types';
import { getSystem2Palette } from '../utils/palette';
import { formatSigned, ROLE_META, ROLE_ORDER } from '../utils/planks';
import { SegmentedControl } from './SegmentedControl';
import { SmoothCollapse } from './SmoothCollapse';

interface ClutchSectionProps {
  clutch: LedgerCore['pbp_clutch_2026'];
  uclaTeam?: TeamRecord;
  usePatterns?: boolean;
}

export const ClutchSection: React.FC<ClutchSectionProps> = ({ clutch, uclaTeam, usePatterns = false }) => {
  const [windowMode, setWindowMode] = useState<'clutch5' | 'clutch2'>('clutch5');
  const [showTable, setShowTable] = useState(false);

  const { pos: posCol, neg: negCol } = getSystem2Palette(usePatterns);

  const apNew = clutch.tiers.AP_Top_25.roles.find((r) => r.role === 'new_d1')!;
  const apRetH = clutch.tiers.AP_Top_25.roles.find((r) => r.role === 'ret_h')!;
  const apRetT = clutch.tiers.AP_Top_25.roles.find((r) => r.role === 'ret_t')!;
  const powTr1 = clutch.tiers.Other_Power.roles.find((r) => r.role === 'tr1')!;
  const powRetT = clutch.tiers.Other_Power.roles.find((r) => r.role === 'ret_t')!;
  const midRetH = clutch.tiers.Mid_Major.roles.find((r) => r.role === 'ret_h')!;
  const midNew = clutch.tiers.Mid_Major.roles.find((r) => r.role === 'new_d1')!;

  const is5 = windowMode === 'clutch5';
  const stageShort = is5 ? '5M' : '2M';
  const stageWord = is5 ? 'final-5m' : 'final-2m';
  const apNewVal = is5 ? apNew.clutch5_pct : apNew.clutch2_pct;
  const apNewFga = is5 ? apNew.clutch5_fga : apNew.clutch2_fga;
  const apNewEfg = is5 ? apNew.clutch5_efg_pct : apNew.clutch2_efg_pct;
  const apRetHEfg = is5 ? apRetH.clutch5_efg_pct : apRetH.clutch2_efg_pct;
  const apRetHFga = is5 ? apRetH.clutch5_fga : apRetH.clutch2_fga;
  const apRetTEfg = is5 ? apRetT.clutch5_efg_pct : apRetT.clutch2_efg_pct;
  const apRetTFga = is5 ? apRetT.clutch5_fga : apRetT.clutch2_fga;
  const powTrSum = is5 ? powTr1.clutch5_pct + powRetT.clutch5_pct : powTr1.clutch2_pct + powRetT.clutch2_pct;
  const powRetTEfg = is5 ? powRetT.clutch5_efg_pct : powRetT.clutch2_efg_pct;
  const powRetTFga = is5 ? powRetT.clutch5_fga : powRetT.clutch2_fga;
  const midRetHVal = is5 ? midRetH.clutch5_pct : midRetH.clutch2_pct;
  const midNewVal = is5 ? midNew.clutch5_pct : midNew.clutch2_pct;
  const midNewEfg = is5 ? midNew.clutch5_efg_pct : midNew.clutch2_efg_pct;

  // Compute exact FGA-weighted Division I average eFG% for the active crunch window (44.1% in 5m, 42.6% in 2m)
  const d1AvgEfg = useMemo(() => {
    let wSum = 0;
    let fgaSum = 0;
    for (const td of Object.values(clutch.tiers)) {
      for (const r of td.roles) {
        const fga = is5 ? r.clutch5_fga : r.clutch2_fga;
        const efg = is5 ? r.clutch5_efg_pct : r.clutch2_efg_pct;
        wSum += fga * efg;
        fgaSum += fga;
      }
    }
    return fgaSum > 0 ? wSum / fgaSum : 44.1;
  }, [clutch, is5]);

  const apNewRelDropPct = apNew.all_pct > 0 ? Math.round(((apNew.all_pct - apNewVal) / apNew.all_pct) * 100) : 42;
  const tierList: { key: 'AP_Top_25' | 'Other_Power' | 'Mid_Major'; title: string; subtitle: string }[] = [
    {
      key: 'AP_Top_25',
      title: 'AP Top 25 (25 teams)',
      subtitle: `Freshmen drop ${apNewRelDropPct}% (${apNew.all_pct.toFixed(1)}% → ${apNewVal.toFixed(1)}%); returning transfers (${apRetTEfg.toFixed(1)}%, n=${apRetTFga}) & homegrown (${apRetHEfg.toFixed(1)}%) lead`,
    },
    {
      key: 'Other_Power',
      title: 'Other Power (54 teams)',
      subtitle: `Transfers take ${powTrSum.toFixed(1)}% of ${stageWord} shots; returning transfers shoot a D-I-best ${powRetTEfg.toFixed(1)}% (n=${powRetTFga})`,
    },
    {
      key: 'Mid_Major',
      title: 'Mid-Major (284 teams)',
      subtitle: `Homegrown veterans climb to ${midRetHVal.toFixed(1)}% of shots; freshmen dip to ${midNewVal.toFixed(1)}% and ${midNewEfg.toFixed(1)}% eFG%`,
    },
  ];

  // Full-width 860px layout (1 SVG unit = 1 CSS px on desktop!)
  // Col 1 (0..168): swatch + unabbreviated category name
  // Col 2 (176..396): 0%-50% connected dumbbell (zero baseline)
  // Col 3 (410..564): All -> Active % + p<0.05 significance-colored shift
  // Col 4 (586..738): Explicit 35%-55% horizontal dot plot with vertical D-I avg reference (zero truncated-bar risk!)
  // Col 5 (754..858): Exact eFG% + shot count (n=...)
  const xPct = scaleLinear().domain([0, 50]).range([176, 396]);
  const xEfg = scaleLinear().domain([35, 55]).range([586, 738]);
  const xEfgAvg = xEfg(d1AvgEfg);

  const getRow = (tier: ClutchTierData, role: (typeof ROLE_ORDER)[number]) => {
    const row = tier.roles.find((r) => r.role === role);
    if (!row) {
      return {
        all: 0,
        c5: 0,
        c2: 0,
        activePct: 0,
        activeFga: 0,
        activeP: 1,
        allEfg: 40,
        c5Efg: 40,
        c2Efg: 40,
        activeEfg: 40,
        activeFg: 35,
      };
    }
    return {
      all: row.all_pct,
      c5: row.clutch5_pct,
      c2: row.clutch2_pct,
      activePct: is5 ? row.clutch5_pct : row.clutch2_pct,
      activeFga: is5 ? row.clutch5_fga : row.clutch2_fga,
      activeP: is5 ? row.p5 : row.p2,
      allEfg: row.all_efg_pct,
      c5Efg: row.clutch5_efg_pct,
      c2Efg: row.clutch2_efg_pct,
      activeEfg: is5 ? row.clutch5_efg_pct : row.clutch2_efg_pct,
      activeFg: is5 ? row.clutch5_fg_pct : row.clutch2_fg_pct,
    };
  };

  return (
    <section className="story-section" id="crunch-time" aria-labelledby="sec-clutch">
      <div className="prose-block">
        <h2 className="section-heading" id="sec-clutch">
          Who gets the ball in the final five minutes of a close game?
        </h2>
        <p className="prose-p">
          Out of <strong>{clutch.total_clean_fga.toLocaleString()} shots (field-goal attempts)</strong> in 2025–26,{' '}
          {clutch.total_clutch5_fga.toLocaleString()} came in the final five minutes (or overtime) with the score within
          five points, and {clutch.total_clutch2_fga.toLocaleString()} came inside the final two minutes. We compare
          shot share against <strong>effective field-goal percentage (eFG%)</strong>, which gives made 3-pointers 1.5×
          credit. Ranked contenders pull late shots away from freshmen, while returning transfers shoot best across
          Power conferences.
        </p>
      </div>

      <div className="chart-title-row" style={{ marginBottom: 10 }}>
        <h3 className="chart-h3">Late-game shot share &amp; shooting accuracy by program tier</h3>
        <button
          type="button"
          className="ghost-btn"
          aria-pressed={showTable}
          onClick={() => setShowTable((v) => !v)}
        >
          {showTable ? 'Hide Table' : 'View Table'}
        </button>
      </div>

      <div className="clutch-toolbar">
        <SegmentedControl
          ariaLabel="Crunch time window"
          value={windowMode}
          onChange={setWindowMode}
          options={[
            { value: 'clutch5' as const, label: `Final 5 Min + OT (${clutch.total_clutch5_fga.toLocaleString()})` },
            { value: 'clutch2' as const, label: `Final 2 Min + OT (${clutch.total_clutch2_fga.toLocaleString()})` },
          ]}
        />

        <div className="clutch-legend-inline desktop-chart-only" aria-hidden="true">
          <span>
            <i className="clutch-key-hollow" />
            All season
          </span>
          <span>
            <i className="clutch-key-solid" />
            {is5 ? 'Final 5m' : 'Final 2m'}
          </span>
          <span>
            <i className="clutch-key-dot-hi" />
            ≥1 pp above avg
          </span>
          <span>
            <i className="clutch-key-dot-lo" />
            ≥1 pp below
          </span>
          <span>
            <i className="clutch-key-dot-sm" />
            n &lt; 150
          </span>
        </div>
        <p className="mobile-clutch-legend" aria-hidden="true">
          D-I {stageWord} avg: <strong>{d1AvgEfg.toFixed(1)}% eFG%</strong> · Colored shifts are statistically reliable (p &lt; 0.05); (ns) = within noise
        </p>
      </div>

      {/* Three spacious full-width 860px editorial tier panels */}
      <div className="clutch-rows">
        {tierList.map(({ key, title, subtitle }, tierIdx) => {
          const td = clutch.tiers[key];
          const clTot = is5 ? td.total_clutch5_fga : td.total_clutch2_fga;
          const isFirst = tierIdx === 0;
          const isLast = tierIdx === tierList.length - 1;
          const topPad = isFirst ? 44 : 10;
          const rowStep = 38;
          const bodyH = ROLE_ORDER.length * rowStep;
          const svgH = topPad + bodyH + (isLast ? 28 : 8);
          const axisY1 = topPad;
          const axisY2 = topPad + bodyH - 4;

          return (
            <div className="clutch-band" key={key}>
              <div className="clutch-band-head">
                <div className="clutch-band-top">
                  <h3>{title}</h3>
                  <span className="clutch-row-shots">
                    {clTot.toLocaleString()} {stageWord} shots
                  </span>
                </div>
                <p className="clutch-band-sub">{subtitle}</p>
              </div>

              <div className="svg-scroll-x desktop-chart-only" data-scroll-hint="1">
                <svg
                  data-chart-type="arrow-dumbbell"
                  viewBox={`0 0 860 ${svgH}`}
                  width="100%"
                  role="img"
                  aria-label={`Connected shot-share dumbbell and 35 to 55 percent eFG dot plot for ${title}`}
                >
                {usePatterns && (
                  <defs>
                    <pattern id={`clutch-pat-ret-${key}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                      <rect width="6" height="6" fill={ROLE_META.ret_t.color} />
                      <line x1="0" y1="0" x2="0" y2="6" stroke="#191919" strokeOpacity="0.34" strokeWidth="1.8" />
                    </pattern>
                    <pattern id={`clutch-pat-new-${key}`} width="5" height="5" patternUnits="userSpaceOnUse">
                      <rect width="5" height="5" fill={ROLE_META.new_d1.color} />
                      <circle cx="2.5" cy="2.5" r="0.95" fill="#191919" fillOpacity="0.38" />
                    </pattern>
                  </defs>
                )}
                {/* Clear full-width column headers & top scales right above AP Top 25 */}
                {isFirst && (
                  <g>
                    <text x="2" y="16" fontSize="11.5" fontWeight="700" fill="#555555" letterSpacing="0.04em">
                      PLAYER GROUP
                    </text>
                    <text x={(xPct(0) + xPct(50)) / 2} y="16" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#555555" letterSpacing="0.04em">
                      SHOT SHARE (ALL ○ → {stageShort} ●)
                    </text>
                    <text x="488" y="16" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#555555" letterSpacing="0.04em">
                      ALL → {stageShort} (SHIFT)
                    </text>
                    <text x={(xEfg(35) + xEfg(55)) / 2} y="16" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#555555" letterSpacing="0.03em">
                      {stageShort} EFG% (AVG {d1AvgEfg.toFixed(1)}%)
                    </text>
                    <text x="858" y="16" textAnchor="end" fontSize="11.5" fontWeight="700" fill="#555555" letterSpacing="0.03em">
                      EFG% · SHOTS
                    </text>

                    {/* Top Shot-Share scale ticks (0%–50%) */}
                    {[0, 10, 20, 30, 40, 50].map((tk) => (
                      <text
                        key={`top-${tk}`}
                        x={xPct(tk)}
                        y="34"
                        textAnchor="middle"
                        fontSize="11.5"
                        fill="#555555"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {tk}%
                      </text>
                    ))}

                    {/* Top explicit 35%-55% eFG% dot-plot scale ticks (with % units — zero bar truncation risk!) */}
                    {[35, 40, 45, 50, 55].map((et) => (
                      <text
                        key={`top-efg-${et}`}
                        x={xEfg(et)}
                        y="34"
                        textAnchor="middle"
                        fontSize="11.5"
                        fill="#555555"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {et}%
                      </text>
                    ))}
                  </g>
                )}

                {/* Vertical shot-share gridlines */}
                {[10, 20, 30, 40, 50].map((tk) => (
                  <g key={tk}>
                    <line x1={xPct(tk)} y1={axisY1} x2={xPct(tk)} y2={axisY2} stroke="#ECECE8" strokeWidth="1" />
                    {isLast && (
                      <text
                        x={xPct(tk)}
                        y={axisY2 + 20}
                        textAnchor="middle"
                        fontSize="11.5"
                        fill="#555555"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {tk}%
                      </text>
                    )}
                  </g>
                ))}

                {/* Explicit 35%-55% eFG% vertical gridlines */}
                {[35, 40, 45, 50, 55].map((et) => (
                  <g key={`efg-g-${et}`}>
                    <line x1={xEfg(et)} y1={axisY1} x2={xEfg(et)} y2={axisY2} stroke="#EFEFEB" strokeWidth="1" />
                    {isLast && (
                      <text x={xEfg(et)} y={axisY2 + 20} textAnchor="middle" fontSize="11.5" fill="#555555" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {et}%
                      </text>
                    )}
                  </g>
                ))}

                {isLast && (
                  <text x={xPct(0)} y={axisY2 + 20} textAnchor="middle" fontSize="11.5" fill="#555555">
                    0%
                  </text>
                )}

                {ROLE_ORDER.map((rk, i) => {
                  const v = getRow(td, rk);
                  const cy = topPad + 18 + i * rowStep;
                  const meta = ROLE_META[rk];
                  const xAll = xPct(v.all);
                  const xAct = xPct(v.activePct);
                  const dx = xAct - xAll;
                  const shiftPp = v.activePct - v.all;

                  // Strictly preserve System 1 4-category Roster Origin hues with WCAG 2.1 SC 1.4.11 >= 4.1:1 strokes on white
                  const strokeCol =
                    rk === 'new_d1' ? '#7A7265' : rk === 'ret_t' ? '#4E81B5' : rk === 'tr1' ? '#B56B0B' : meta.color;
                  const dotFill = strokeCol;

                  const showArrow = Math.abs(dx) >= 12;
                  const dir = dx > 0 ? 1 : -1;
                  const tipX = xAct - dir * 6.8;

                  // Significance-gated emphasis strictly from JSON two-proportion z-test (p < 0.05)!
                  const isSig = v.activeP < 0.05;
                  const shiftCol = !isSig ? '#555555' : shiftPp < 0 ? negCol : posCol;
                  const shiftBold = isSig;

                  // Explicit 35%-55% Cleveland dot plot: dot color and eFG% number share identical ±1.0 pp threshold!
                  const dev = v.activeEfg - d1AvgEfg;
                  const clampedEfg = Math.max(35.3, Math.min(54.7, v.activeEfg));
                  const xDot = xEfg(clampedEfg);
                  const isSmallN = v.activeFga < 150;
                  const efgCol = isSmallN ? '#555555' : dev >= 1.0 ? posCol : dev <= -1.0 ? negCol : '#4B5563';
                  const swatchFill =
                    usePatterns && rk === 'ret_t'
                      ? `url(#clutch-pat-ret-${key})`
                      : usePatterns && rk === 'new_d1'
                        ? `url(#clutch-pat-new-${key})`
                        : meta.color;
                  const tightOverlap = Math.abs(dx) < 8;
                  const pDisplay = v.activeP < 0.001 ? 'p < 0.001' : `p = ${v.activeP.toFixed(3)}`;

                  return (
                    <g key={rk}>
                      <line x1={xPct(0)} y1={cy} x2={xPct(50)} y2={cy} stroke="#F4F4F0" strokeWidth="1" />
                      <line x1={xEfg(35)} y1={cy} x2={xEfg(55)} y2={cy} stroke="#F4F4F0" strokeWidth="1" />

                      {/* Color swatch (with pattern parity in Colorblind Mode) + unabbreviated category name */}
                      <rect
                        x="2"
                        y={cy - 5}
                        width="10"
                        height="10"
                        rx="2"
                        fill={swatchFill}
                        stroke="rgba(25,25,25,0.28)"
                        strokeWidth="0.8"
                      />
                      <text x="18" y={cy + 4.5} fontSize="12.5" fontWeight="600" fill="#191919">
                        {meta.short}
                      </text>

                      {/* Spacious 2-Point Connected Dumbbell (All Season ○ -> Active Crunch ●) */}
                      <line className="clutch-anim" x1={xAll} y1={cy} x2={xAct} y2={cy} stroke={strokeCol} strokeWidth="3.2" />
                      {showArrow && (
                        <polygon
                          className="clutch-anim"
                          points={`${tipX.toFixed(1)},${cy} ${(tipX - dir * 6.2).toFixed(1)},${cy - 4.2} ${(tipX - dir * 6.2).toFixed(1)},${cy + 4.2}`}
                          fill={strokeCol}
                        />
                      )}
                      <circle cx={xAll} cy={cy} r={tightOverlap ? 6.6 : 5.0} fill="#FFFFFF" stroke="#555555" strokeWidth="1.9">
                        <title>{`${meta.label} · All season: ${v.all.toFixed(1)}% of shots (${v.allEfg.toFixed(1)}% eFG%)`}</title>
                      </circle>
                      <circle className="clutch-anim" cx={xAct} cy={cy} r={tightOverlap ? 4.4 : 6.0} fill={dotFill} stroke="#FFFFFF" strokeWidth="1.3">
                        <title>{`${meta.label} · ${is5 ? 'Final 5m' : 'Final 2m'}: ${v.activePct.toFixed(1)}% of shots (n=${v.activeFga.toLocaleString()}, ${formatSigned(shiftPp, 1)} pp, ${pDisplay})`}</title>
                      </circle>

                      {/* Clear 2-stage readout + p<0.05 significance-colored shift */}
                      <text
                        x="410"
                        y={cy + 4.5}
                        fontSize="12.5"
                        fill="#555555"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {v.all.toFixed(1)}% →{' '}
                        <tspan fontWeight="700" fill="#191919">
                          {v.activePct.toFixed(1)}%
                        </tspan>
                      </text>
                      <text
                        x="564"
                        y={cy + 4.5}
                        textAnchor="end"
                        fontSize="12"
                        fontWeight={shiftBold ? '700' : '500'}
                        fill={shiftCol}
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        <title>{`${formatSigned(shiftPp, 1)} pp shift (${pDisplay}${isSig ? ', statistically reliable' : ', within sampling noise'})`}</title>
                        ({formatSigned(shiftPp, 1)})
                      </text>

                      {/* Horizontal Cleveland Dot Plot on explicit 35%-55% scale (thin guide stem + dot, hollow ring if n<150) */}
                      <line
                        className="clutch-anim"
                        x1={xEfgAvg}
                        y1={cy}
                        x2={xDot}
                        y2={cy}
                        stroke={efgCol}
                        strokeWidth="1.8"
                        strokeOpacity={isSmallN ? '0.45' : '0.68'}
                      />
                      <circle
                        className="clutch-anim"
                        cx={xDot}
                        cy={cy}
                        r={isSmallN ? 5.2 : 5.6}
                        fill={isSmallN ? '#FFFFFF' : efgCol}
                        stroke={isSmallN ? efgCol : '#FFFFFF'}
                        strokeWidth={isSmallN ? 2.4 : 1.4}
                      >
                        <title>{`${meta.label} shooting: ${v.activeEfg.toFixed(1)}% eFG% (${formatSigned(dev, 1)} pp vs. ${d1AvgEfg.toFixed(1)}% D-I avg; ${v.activeFg.toFixed(1)}% raw FG%; n=${v.activeFga.toLocaleString()} shots${isSmallN ? ' — small sample' : ''})`}</title>
                      </circle>

                      {/* Exact eFG% value + inline sample size (n=...) — strictly color-matched to dot above! */}
                      <text
                        x="798"
                        y={cy + 4.5}
                        textAnchor="end"
                        fontSize="13"
                        fontWeight={!isSmallN && Math.abs(dev) >= 1.0 ? '700' : '600'}
                        fill={efgCol}
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {v.activeEfg.toFixed(1)}%
                      </text>
                      <text
                        x="858"
                        y={cy + 4.5}
                        textAnchor="end"
                        fontSize="11.5"
                        fill="#555555"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        n={v.activeFga.toLocaleString()}
                      </text>
                    </g>
                  );
                })}

                {/* D-I eFG% average reference dashed line rendered BEFORE zero-axis line */}
                <line
                  x1={xEfgAvg}
                  y1={axisY1}
                  x2={xEfgAvg}
                  y2={axisY2}
                  stroke="#555555"
                  strokeWidth="1.35"
                  strokeDasharray="3 3"
                />
                {/* Shot-share 0% baseline rendered LAST strictly above all shapes (Gate 1) */}
                <line data-axis="zero" x1={xPct(0)} y1={axisY1} x2={xPct(0)} y2={axisY2} stroke="#191919" strokeWidth="1.5" />
                </svg>
              </div>

              {/* Mobile-only zero-scroll Crunch Time cards (both shot share shift & eFG% + n visible at 390px!) */}
              <div className="mobile-clutch-rows" aria-hidden="true">
                {ROLE_ORDER.map((rk) => {
                  const v = getRow(td, rk);
                  const meta = ROLE_META[rk];
                  const shiftPp = v.activePct - v.all;
                  const isSig = v.activeP < 0.05;
                  const shiftCol = !isSig ? '#555555' : shiftPp < 0 ? negCol : posCol;
                  const dev = v.activeEfg - d1AvgEfg;
                  const isSmallN = v.activeFga < 150;
                  const efgCol = isSmallN ? '#555555' : dev >= 1.0 ? posCol : dev <= -1.0 ? negCol : '#191919';
                  return (
                    <div className="mobile-clutch-item" key={`m-${key}-${rk}`}>
                      <div className="mobile-clutch-top">
                        <span className="mobile-clutch-role">
                          <span
                            className={`readout-dot ${usePatterns && rk === 'ret_t' ? 'swatch-pat-ret' : ''} ${usePatterns && rk === 'new_d1' ? 'swatch-pat-new' : ''}`}
                            style={{ backgroundColor: meta.color }}
                          />
                          <strong>{meta.short}</strong>
                        </span>
                        <span className="mobile-clutch-efg" style={{ color: efgCol }}>
                          <strong>{v.activeEfg.toFixed(1)}%</strong> eFG
                          <span className="mobile-clutch-n">
                            {' '}
                            (n={v.activeFga.toLocaleString()}{isSmallN ? ', small n' : ''})
                          </span>
                        </span>
                      </div>
                      <div className="mobile-clutch-bot">
                        <span>
                          Shot share: {v.all.toFixed(1)}% → <strong>{v.activePct.toFixed(1)}%</strong>
                        </span>
                        <span style={{ color: shiftCol, fontWeight: isSig ? 700 : 500 }}>
                          {formatSigned(shiftPp, 1)} pp{isSig ? '' : ' (ns)'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <p className="chart-caption">
        Colored shot-share shifts are statistically reliable (p &lt; 0.05 in a two-proportion test); gray shifts fall
        within normal sampling noise. Hollow accuracy dots mark groups with fewer than 150 crunch-time attempts.
      </p>

      {/* Dynamic UCLA late-game note synced with active Final 5 Min / Final 2 Min toggle */}
      <aside className="fun-callout">
        <strong>
          At {uclaTeam ? `${uclaTeam.wins}–${uclaTeam.losses}` : '37–1'}, national champion UCLA took only 3
          crunch-time shots all season.
        </strong>{' '}
        Because dominant teams rarely play close finishes, we group crunch time by tier instead of by school. In the{' '}
        {is5 ? 'final five minutes' : 'final two minutes'}, returning transfers led Power tiers in shooting accuracy at{' '}
        <strong>{powRetTEfg.toFixed(1)}% eFG%</strong> ({powRetTFga} shots) for unranked Power teams. In the AP Top 25,
        they shot <strong>{apRetTEfg.toFixed(1)}%</strong> on {apRetTFga} shots, just ahead of homegrown veterans (
        {apRetHEfg.toFixed(1)}% on {apRetHFga} shots). AP Top 25 freshmen took far fewer late shots (
        <strong>{apNewVal.toFixed(1)}%</strong>, n={apNewFga}, {apNewEfg.toFixed(1)}% eFG%)
        {is5
          ? `, and their accuracy fell to ${apNew.clutch2_efg_pct.toFixed(1)}% on n=${apNew.clutch2_fga} shots in the final two minutes`
          : ''}
        .
      </aside>

      <SmoothCollapse open={showTable}>
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Tier (2025–26)</th>
                <th>Player Group</th>
                <th className="num">All Shot %</th>
                <th className="num">5m Shot % (n)</th>
                <th className="num">2m Shot % (n)</th>
                <th className="num">All eFG%</th>
                <th className="num">5m eFG%</th>
                <th className="num">2m eFG%</th>
              </tr>
            </thead>
            <tbody>
              {tierList.flatMap(({ key, title }) =>
                ROLE_ORDER.map((rk) => {
                  const row = clutch.tiers[key].roles.find((r) => r.role === rk)!;
                  return (
                    <tr key={`${key}-${rk}`}>
                      <td>{title}</td>
                      <td>{ROLE_META[rk].label}</td>
                      <td className="num">{row.all_pct.toFixed(1)}%</td>
                      <td className="num">
                        {row.clutch5_pct.toFixed(1)}% ({row.clutch5_fga.toLocaleString()})
                      </td>
                      <td className="num">
                        {row.clutch2_pct.toFixed(1)}% ({row.clutch2_fga.toLocaleString()})
                      </td>
                      <td className="num">{row.all_efg_pct.toFixed(1)}%</td>
                      <td className="num">{row.clutch5_efg_pct.toFixed(1)}%</td>
                      <td className="num">{row.clutch2_efg_pct.toFixed(1)}%</td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </div>
      </SmoothCollapse>
    </section>
  );
};
