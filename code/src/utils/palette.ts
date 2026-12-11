/**
 * Single source of truth for System 2 directional / flow palette (synced with design-tokens.json & ledger.css).
 * Default: Editorial Pine Green (+) vs. Dark Crimson (−) — lightness-separated Economist/Datawrapper system.
 * Colorblind Mode: High-separation Emerald-Teal (+) vs. Violet-Plum (−) (Deut dE=36, Prot dE=54).
 */
export const PURDUE_AGED_GOLD = '#826433';

export interface System2Palette {
  pos: string;
  neg: string;
  negStroke: string;
  gradBar: string;
  gradTxt: string;
  inFill: string;
  outFill: string;
}

export function getSystem2Palette(usePatterns: boolean): System2Palette {
  if (usePatterns) {
    return {
      pos: '#0A7565',
      neg: '#7A238A',
      negStroke: '#5B1869',
      gradBar: '#9B62A6',
      gradTxt: '#6E3F76',
      inFill: '#B2DFD7',
      outFill: '#D8BCE0',
    };
  }
  return {
    pos: '#18794E',
    neg: '#A61B2B',
    negStroke: '#7F1421',
    gradBar: '#B85A66',
    gradTxt: '#8A333F',
    inFill: '#BBE3CE',
    outFill: '#ECC4C9',
  };
}
