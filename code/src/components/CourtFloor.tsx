import React from 'react';
import type { FourWayPlanks, FourWayShares } from '../types';
import { expandPlankSequence, ROLE_META, ROLE_ORDER } from '../utils/planks';

interface CourtFloorProps {
  planks: FourWayPlanks;
  shares?: FourWayShares;
  size: 'hero' | 'mini';
  usePatterns: boolean;
  ariaLabel: string;
  idPrefix: string;
}

/**
 * Handcrafted SVG 20 x 10 = 200-minute regulation NCAA Women's Basketball court unit chart.
 * Filled column-major from left baseline so column 10 = exact 50% half-court line.
 * Hero overlay uses exact NCAA WBB 94ft x 50ft geometry (19ft x 12ft key, 6ft FT & center circles,
 * 22'1.75" circular 3-point arc with 3.33ft corner wings, 4ft restricted arc, backboard & rim).
 */
export const CourtFloor: React.FC<CourtFloorProps> = ({
  planks,
  size,
  usePatterns,
  ariaLabel,
  idPrefix,
}) => {
  const isHero = size === 'hero';
  const cell = isHero ? 26 : 6.8;
  const gap = isHero ? 2.2 : 0.9;
  const padX = isHero ? 6 : 2;
  const padTop = isHero ? 24 : 5;
  const padBottom = isHero ? 12 : 5;
  const cols = 20;
  const rows = 10;

  const floorW = cols * cell - gap;
  const floorH = rows * cell - gap;
  const vbW = floorW + padX * 2;
  const vbH = floorH + padTop + padBottom;

  const xL = padX;
  const xR = padX + floorW;
  const yT = padTop;
  const yB = padTop + floorH;
  const midX = padX + 10 * cell - gap / 2;
  const midY = padTop + floorH / 2;

  // Exact NCAA Women's Basketball court proportions (94 ft x 50 ft)
  const ftX = floorW / 94;
  const ftY = floorH / 50;

  const paintLen = 19 * ftX; // 19 ft baseline to free-throw line
  const paintHalfW = 6 * ftY; // 12 ft lane width (±6 ft)
  const paintTop = midY - paintHalfW;
  const paintBot = midY + paintHalfW;
  const ftLineL = xL + paintLen;
  const ftLineR = xR - paintLen;
  const circleR = 6 * ftY; // 6 ft radius FT & center jump circles
  const tipR = 2 * ftY; // 2 ft inner tip-off circle

  // Backboard (4 ft from baseline, 6 ft wide), rim (5.25 ft from baseline), 4 ft restricted arc
  const boardL = xL + 4 * ftX;
  const boardR = xR - 4 * ftX;
  const boardHalf = 3 * ftY;
  const hoopL = xL + 5.25 * ftX;
  const hoopR = xR - 5.25 * ftX;
  const rimR = 0.85 * ftY;
  const restrictR = 4 * ftY;

  // NCAA WBB 3-point arc: 22.146 ft radius around basket center, meeting straight corner lines 3.33 ft from sidelines
  const r3 = 22.146 * ftY;
  const y3Top = yT + 3.33 * ftY;
  const y3Bot = yB - 3.33 * ftY;
  const dy3 = midY - y3Top;
  const dx3 = Math.sqrt(Math.max(1, r3 * r3 - dy3 * dy3));
  const x3CornerL = hoopL + dx3;
  const x3CornerR = hoopR - dx3;

  const left3PtPath = `M ${xL.toFixed(1)} ${y3Top.toFixed(1)} L ${x3CornerL.toFixed(1)} ${y3Top.toFixed(1)} A ${r3.toFixed(1)} ${r3.toFixed(1)} 0 0 1 ${x3CornerL.toFixed(1)} ${y3Bot.toFixed(1)} L ${xL.toFixed(1)} ${y3Bot.toFixed(1)}`;
  const right3PtPath = `M ${xR.toFixed(1)} ${y3Top.toFixed(1)} L ${x3CornerR.toFixed(1)} ${y3Top.toFixed(1)} A ${r3.toFixed(1)} ${r3.toFixed(1)} 0 0 0 ${x3CornerR.toFixed(1)} ${y3Bot.toFixed(1)} L ${xR.toFixed(1)} ${y3Bot.toFixed(1)}`;

  const renderRegulationLines = (stroke: string, strokeWidth: number, strokeOpacity: number) => (
    <g
      fill="none"
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeOpacity={strokeOpacity}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* Outer court boundary */}
      <rect x={xL.toFixed(1)} y={yT.toFixed(1)} width={floorW.toFixed(1)} height={floorH.toFixed(1)} />

      {/* Center jump circle + inner tip-off circle */}
      <circle cx={midX.toFixed(1)} cy={midY.toFixed(1)} r={circleR.toFixed(1)} />
      <circle cx={midX.toFixed(1)} cy={midY.toFixed(1)} r={tipR.toFixed(1)} />

      {/* Left key / paint + free-throw semicircle (solid outer, dashed inner) */}
      <rect
        x={xL.toFixed(1)}
        y={paintTop.toFixed(1)}
        width={paintLen.toFixed(1)}
        height={(paintHalfW * 2).toFixed(1)}
      />
      <path
        d={`M ${ftLineL.toFixed(1)} ${paintTop.toFixed(1)} A ${circleR.toFixed(1)} ${circleR.toFixed(1)} 0 0 1 ${ftLineL.toFixed(1)} ${paintBot.toFixed(1)}`}
      />
      <path
        d={`M ${ftLineL.toFixed(1)} ${paintTop.toFixed(1)} A ${circleR.toFixed(1)} ${circleR.toFixed(1)} 0 0 0 ${ftLineL.toFixed(1)} ${paintBot.toFixed(1)}`}
        strokeDasharray="4 4"
      />
      {/* Left backboard, rim & restricted area arc */}
      <line
        x1={boardL.toFixed(1)}
        y1={(midY - boardHalf).toFixed(1)}
        x2={boardL.toFixed(1)}
        y2={(midY + boardHalf).toFixed(1)}
        strokeWidth={strokeWidth * 1.25}
      />
      <line x1={boardL.toFixed(1)} y1={midY.toFixed(1)} x2={(hoopL - rimR).toFixed(1)} y2={midY.toFixed(1)} />
      <circle cx={hoopL.toFixed(1)} cy={midY.toFixed(1)} r={rimR.toFixed(1)} />
      <path
        d={`M ${hoopL.toFixed(1)} ${(midY - restrictR).toFixed(1)} A ${restrictR.toFixed(1)} ${restrictR.toFixed(1)} 0 0 1 ${hoopL.toFixed(1)} ${(midY + restrictR).toFixed(1)}`}
      />
      {/* Left regulation 3-point arc */}
      <path d={left3PtPath} />

      {/* Right key / paint + free-throw semicircle */}
      <rect
        x={ftLineR.toFixed(1)}
        y={paintTop.toFixed(1)}
        width={paintLen.toFixed(1)}
        height={(paintHalfW * 2).toFixed(1)}
      />
      <path
        d={`M ${ftLineR.toFixed(1)} ${paintTop.toFixed(1)} A ${circleR.toFixed(1)} ${circleR.toFixed(1)} 0 0 0 ${ftLineR.toFixed(1)} ${paintBot.toFixed(1)}`}
      />
      <path
        d={`M ${ftLineR.toFixed(1)} ${paintTop.toFixed(1)} A ${circleR.toFixed(1)} ${circleR.toFixed(1)} 0 0 1 ${ftLineR.toFixed(1)} ${paintBot.toFixed(1)}`}
        strokeDasharray="4 4"
      />
      {/* Right backboard, rim & restricted area arc */}
      <line
        x1={boardR.toFixed(1)}
        y1={(midY - boardHalf).toFixed(1)}
        x2={boardR.toFixed(1)}
        y2={(midY + boardHalf).toFixed(1)}
        strokeWidth={strokeWidth * 1.25}
      />
      <line x1={boardR.toFixed(1)} y1={midY.toFixed(1)} x2={(hoopR + rimR).toFixed(1)} y2={midY.toFixed(1)} />
      <circle cx={hoopR.toFixed(1)} cy={midY.toFixed(1)} r={rimR.toFixed(1)} />
      <path
        d={`M ${hoopR.toFixed(1)} ${(midY - restrictR).toFixed(1)} A ${restrictR.toFixed(1)} ${restrictR.toFixed(1)} 0 0 0 ${hoopR.toFixed(1)} ${(midY + restrictR).toFixed(1)}`}
      />
      {/* Right regulation 3-point arc */}
      <path d={right3PtPath} />
    </g>
  );

  const seq = expandPlankSequence(planks);
  const patRetId = `${idPrefix}-pat-ret`;
  const patNewId = `${idPrefix}-pat-new`;

  return (
    <svg
      className="court-svg"
      data-chart-type={isHero ? 'court-unit' : 'small-multiples'}
      viewBox={`0 0 ${vbW.toFixed(1)} ${vbH.toFixed(1)}`}
      role="img"
      aria-label={ariaLabel}
    >
      <defs>
        {usePatterns && (
          <>
            <pattern id={patRetId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill={ROLE_META.ret_t.color} />
              <line x1="0" y1="0" x2="0" y2="6" stroke="#191919" strokeOpacity="0.3" strokeWidth="1.8" />
            </pattern>
            <pattern id={patNewId} width="5" height="5" patternUnits="userSpaceOnUse">
              <rect width="5" height="5" fill={ROLE_META.new_d1.color} />
              <circle cx="2.5" cy="2.5" r="0.95" fill="#191919" fillOpacity="0.34" />
            </pattern>
          </>
        )}
      </defs>

      {/* Clean hardwood apron frame */}
      <rect
        x={padX - (isHero ? 3 : 1)}
        y={padTop - (isHero ? 3 : 1)}
        width={floorW + (isHero ? 6 : 2)}
        height={floorH + (isHero ? 6 : 2)}
        rx={isHero ? 2 : 1}
        fill="#F8F6F1"
        stroke="#D0C9BC"
        strokeWidth={isHero ? 1 : 0.6}
      />

      {/* 200 equal minute squares, filled column-major from left baseline */}
      {seq.map((role, idx) => {
        const c = Math.floor(idx / rows);
        const r = idx % rows;
        const x = padX + c * cell;
        const y = padTop + r * cell;
        let fill = ROLE_META[role].color;
        if (usePatterns && role === 'ret_t') fill = `url(#${patRetId})`;
        if (usePatterns && role === 'new_d1') fill = `url(#${patNewId})`;
        return (
          <rect
            key={idx}
            className="plank-rect"
            x={x.toFixed(1)}
            y={y.toFixed(1)}
            width={(cell - gap).toFixed(1)}
            height={(cell - gap).toFixed(1)}
            rx={isHero ? 1.5 : 0.5}
            fill={fill}
            style={isHero ? { transitionDelay: `${c * 6}ms` } : undefined}
          />
        );
      })}

      {/* Dual-stroke regulation NCAA Women's Basketball court markings on Hero */}
      {isHero && (
        <g pointerEvents="none">
          {/* Crisp dark casing guarantees sharp 3-pt arc & paint visibility across light Freshmen & New tiles */}
          {renderRegulationLines('#191919', 3.0, 0.42)}
          {renderRegulationLines('#FFFFFF', 1.6, 0.96)}

          {/* High-contrast 50% half-court divider with bright white casing over dark navy squares */}
          <line
            x1={midX.toFixed(1)}
            y1={(padTop - 8).toFixed(1)}
            x2={midX.toFixed(1)}
            y2={(padTop + floorH + 8).toFixed(1)}
            stroke="#FFFFFF"
            strokeOpacity="0.92"
            strokeWidth="5.2"
          />
          <line
            x1={midX.toFixed(1)}
            y1={(padTop - 8).toFixed(1)}
            x2={midX.toFixed(1)}
            y2={(padTop + floorH + 8).toFixed(1)}
            stroke="#191919"
            strokeWidth="2.6"
          />
          <text
            x={midX.toFixed(1)}
            y="12"
            textAnchor="middle"
            fontSize="11"
            fontFamily="var(--font-sans)"
            fontWeight="700"
            letterSpacing="0.04em"
            fill="#191919"
          >
            50% HALF-COURT
          </text>
        </g>
      )}

      {/* Subtle mini-court geometry (center circle + 50% divider) */}
      {!isHero && (
        <g pointerEvents="none">
          <circle
            cx={midX.toFixed(1)}
            cy={midY.toFixed(1)}
            r={(6 * ftY).toFixed(1)}
            fill="none"
            stroke="#FFFFFF"
            strokeOpacity="0.7"
            strokeWidth="0.9"
          />
          <line
            x1={midX.toFixed(1)}
            y1={(padTop - 3).toFixed(1)}
            x2={midX.toFixed(1)}
            y2={(padTop + floorH + 3).toFixed(1)}
            stroke="#191919"
            strokeWidth="1.4"
          />
        </g>
      )}
    </svg>
  );
};

interface FloorReadoutProps {
  shares: FourWayShares;
  planks: FourWayPlanks;
  compareShares?: FourWayShares;
  usePatterns?: boolean;
}

export const FloorReadout: React.FC<FloorReadoutProps> = ({ shares, planks, compareShares, usePatterns = false }) => (
  <div className="floor-readout-row">
    {ROLE_ORDER.map((k) => {
      const diff = compareShares ? shares[k] - compareShares[k] : null;
      const showDiff = diff !== null && Math.abs(diff) >= 0.05;
      const diffStr = showDiff ? `${diff > 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)} pp` : null;
      const isMajorShift = diff !== null && Math.abs(diff) >= 10;
      return (
        <div className="readout-item" key={k}>
          <span className="readout-head">
            <span
              className={`readout-dot ${usePatterns && k === 'ret_t' ? 'swatch-pat-ret' : ''} ${usePatterns && k === 'new_d1' ? 'swatch-pat-new' : ''}`}
              style={{ backgroundColor: ROLE_META[k].color }}
            />
            {ROLE_META[k].short}
          </span>
          <span className="readout-val-line">
            <span className="readout-val">{shares[k].toFixed(1)}%</span>
            {diffStr && (
              <span
                className={`readout-delta ${isMajorShift ? 'readout-delta-strong' : ''}`}
                title="Percentage-point change vs. left benchmark court"
              >
                {diffStr}
              </span>
            )}
          </span>
          <span className="readout-planks">{planks[k]} of 200 min</span>
        </div>
      );
    })}
  </div>
);
