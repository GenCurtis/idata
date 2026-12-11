import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SLIDE_SPRING, stepSpring, type SpringState } from '../utils/spring';

export interface SegOption<T extends string | number> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string | number> {
  options: readonly SegOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  ariaLabel: string;
  compact?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Tactile sliding segmented control combining:
 * - bilalgursen/liquid-glass analytical damped spring (interruptible mid-flight) + Arrow-key navigation
 * - deeplethe/solid-glass recessed groove tray & resting-surface handoff (zero subpixel drift at rest)
 */
export function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  compact = false,
  className = '',
  style,
}: SegmentedControlProps<T>) {
  const groupRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const prevIdxRef = useRef<number>(-1);
  const rafRef = useRef<number>(0);

  const springX = useRef<SpringState>({ x: 0, v: 0 });
  const springY = useRef<SpringState>({ x: 0, v: 0 });
  const springW = useRef<SpringState>({ x: 0, v: 0 });
  const springH = useRef<SpringState>({ x: 0, v: 0 });
  const [sliding, setSliding] = useState(false);

  const activeIdx = value === null ? -1 : options.findIndex((o) => o.value === value);

  useLayoutEffect(() => {
    const prevIdx = prevIdxRef.current;
    prevIdxRef.current = activeIdx;

    if (activeIdx < 0) {
      cancelAnimationFrame(rafRef.current);
      setSliding(false);
      return;
    }

    const group = groupRef.current;
    const btn = btnRefs.current[activeIdx];
    const pill = pillRef.current;
    if (!group || !btn || !pill) return;

    const targetX = btn.offsetLeft;
    const targetY = btn.offsetTop;
    const targetW = btn.offsetWidth;
    const targetH = btn.offsetHeight;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // First mount, same index, or reduced-motion: settle immediately with zero entrance flash
    if (prevIdx < 0 || prevIdx === activeIdx || reducedMotion) {
      springX.current = { x: targetX, v: 0 };
      springY.current = { x: targetY, v: 0 };
      springW.current = { x: targetW, v: 0 };
      springH.current = { x: targetH, v: 0 };
      setSliding(false);
      return;
    }

    // If not already mid-flight, start cleanly from the previously active button's exact box
    if (!rafRef.current) {
      const prevBtn = btnRefs.current[prevIdx];
      if (prevBtn) {
        springX.current = { x: prevBtn.offsetLeft, v: 0 };
        springY.current = { x: prevBtn.offsetTop, v: 0 };
        springW.current = { x: prevBtn.offsetWidth, v: 0 };
        springH.current = { x: prevBtn.offsetHeight, v: 0 };
      }
    } else {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }

    const applyPill = () => {
      pill.style.transform = `translate3d(${springX.current.x.toFixed(2)}px, ${springY.current.x.toFixed(2)}px, 0)`;
      pill.style.width = `${Math.max(0, springW.current.x).toFixed(2)}px`;
      pill.style.height = `${Math.max(0, springH.current.x).toFixed(2)}px`;
    };

    applyPill();
    setSliding(true);

    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const mx = stepSpring(springX.current, targetX, SLIDE_SPRING, dt);
      const my = stepSpring(springY.current, targetY, SLIDE_SPRING, dt);
      const mw = stepSpring(springW.current, targetW, SLIDE_SPRING, dt);
      const mh = stepSpring(springH.current, targetH, SLIDE_SPRING, dt);
      applyPill();
      if (mx || my || mw || mh) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = 0;
        setSliding(false);
      }
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [activeIdx]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (options.length < 2) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (activeIdx + 1 + options.length) % options.length;
    else if (e.key === 'ArrowLeft') nextIdx = (activeIdx - 1 + options.length) % options.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = options.length - 1;
    if (nextIdx >= 0 && nextIdx !== activeIdx) {
      e.preventDefault();
      onChange(options[nextIdx].value);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      ref={groupRef}
      className={`seg-group ${compact ? 'seg-compact' : ''} ${className}`}
      data-sliding={sliding ? 'true' : 'false'}
      role="group"
      aria-label={ariaLabel}
      style={style}
      onKeyDown={handleKeyDown}
    >
      <span ref={pillRef} className="seg-pill" aria-hidden="true" />
      {options.map((opt, idx) => {
        const isActive = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            className={`seg-btn ${isActive ? 'active' : ''}`}
            aria-pressed={isActive}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
