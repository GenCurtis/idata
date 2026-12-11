import React, { useEffect, useRef, useState } from 'react';

const CLOSE_MS = 220;
const OPEN_SETTLE_MS = 280;

function useSmoothCollapse(open: boolean, children: React.ReactNode) {
  const [rendered, setRendered] = useState(open);
  const [expanded, setExpanded] = useState(open);
  const [settled, setSettled] = useState(open);
  const cachedRef = useRef<React.ReactNode>(children);

  if (open && children) {
    cachedRef.current = children;
  }

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (open) {
      setRendered(true);
      if (reduced) {
        setExpanded(true);
        setSettled(true);
        return;
      }
      setSettled(false);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setExpanded(true));
      });
      const settleTimer = window.setTimeout(() => setSettled(true), OPEN_SETTLE_MS);
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
        window.clearTimeout(settleTimer);
      };
    }

    setSettled(false);
    setExpanded(false);
    if (reduced) {
      setRendered(false);
      cachedRef.current = null;
      return;
    }
    const unmountTimer = window.setTimeout(() => {
      setRendered(false);
      cachedRef.current = null;
    }, CLOSE_MS);
    return () => window.clearTimeout(unmountTimer);
  }, [open]);

  const content = open ? children : cachedRef.current;
  return { rendered, expanded, settled, content };
}

interface SmoothCollapseProps {
  open: boolean;
  children: React.ReactNode;
  className?: string;
}

/**
 * Symmetric smooth accordion using CSS grid-template-rows (0fr <-> 1fr).
 * Caches its last non-null children during the 200ms exit transition so
 * closing feels just as smooth and deliberate as opening (zero instant pop).
 */
export const SmoothCollapse: React.FC<SmoothCollapseProps> = ({ open, children, className }) => {
  const { rendered, expanded, settled, content } = useSmoothCollapse(open, children);
  if (!rendered) return null;

  return (
    <div
      className={`collapse-shell ${className ?? ''}`.trim()}
      data-open={expanded ? 'true' : 'false'}
      data-settled={settled ? 'true' : 'false'}
    >
      <div className="collapse-inner">{content}</div>
    </div>
  );
};

interface SmoothTableRowProps {
  open: boolean;
  colSpan: number;
  children: React.ReactNode;
}

/** Smoothly expanding & collapsing table detail row without column-width jitter. */
export const SmoothTableRow: React.FC<SmoothTableRowProps> = ({ open, colSpan, children }) => {
  const { rendered, expanded, settled, content } = useSmoothCollapse(open, children);
  if (!rendered) return null;

  return (
    <tr className="conf-drill-detail-row" data-open={expanded ? 'true' : 'false'}>
      <td colSpan={colSpan}>
        <div
          className="collapse-shell"
          data-open={expanded ? 'true' : 'false'}
          data-settled={settled ? 'true' : 'false'}
        >
          <div className="collapse-inner">{content}</div>
        </div>
      </td>
    </tr>
  );
};
