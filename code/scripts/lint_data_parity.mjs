/**
 * Automated Data, Token, Symbol-Linked Provenance, Copy Anti-Drift, SSR & Bundle Parity Lint
 * for The Roster Ledger.
 *
 * Diagnostics anchor to symbolic function/component identifiers (`file::symbol`) and JSON
 * pointers (`ledger_core.json#path`), NEVER fragile line numbers.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  AUTHOR_DISPLAY,
  CODE_DIR,
  METRIC_BINDINGS,
  REPO_DIR,
  computeMetricValues,
  loadDataSources,
  verifySymbolicLinks,
} from './metrics_registry.mjs';
import { renderLlmsTxt } from './sync_generated_surfaces.mjs';

const SRC_DIR = path.join(CODE_DIR, 'src');
const PUB_DIR = path.join(CODE_DIR, 'public');
const DIST_DIR = path.join(CODE_DIR, 'dist');

const errors = [];
const checks = [];

function assertOk(cond, msg, symbolRef = '') {
  const fullMsg = symbolRef ? `[${symbolRef}] ${msg}` : msg;
  if (!cond) errors.push(fullMsg);
  else checks.push(fullMsg);
}

function readJson(p) {
  const raw = fs.readFileSync(p, 'utf8');
  if (/\b(NaN|Infinity|-Infinity)\b/.test(raw)) {
    throw new Error(`Non-finite numeric token found in ${p}`);
  }
  return JSON.parse(raw);
}

function walkFiles(dir, exts) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

// ===== 1. Statistical & Conservation Invariants on public/data/*.json =====
const { core, teams, rosters } = loadDataSources();
const metricValues = computeMetricValues(core, teams);

// Verify every symbolic `file::symbol` producer/consumer link in metrics_registry.mjs actually exists
const symAudit = verifySymbolicLinks(REPO_DIR);
assertOk(
  symAudit.issues.length === 0,
  `All ${symAudit.checked} symbolic producer/consumer links resolve cleanly (${symAudit.issues.join('; ') || 'ok'})`,
  'code/scripts/metrics_registry.mjs::verifySymbolicLinks',
);

assertOk(teams.length === 363, `teams_2026 has exact 363 D-I programs (got ${teams.length})`, 'teams_2026.json');
assertOk(Object.keys(rosters).length === 363, `rosters_2026 has exact 363 programs`, 'rosters_2026.json');
assertOk(core.season_trend.length === 8, `season_trend has exact 8 seasons (2019-2026)`, 'ledger_core.json#season_trend');
for (const row of core.season_trend) {
  assertOk(
    row.n_power_teams + row.n_mid_teams === row.n_teams,
    `season ${row.season} power (${row.n_power_teams}) + mid (${row.n_mid_teams}) === n_teams (${row.n_teams})`,
    'ledger_core.json#season_trend',
  );
}
assertOk(core.conference_balance_2026.length === 31, `conference_balance_2026 has 31 conferences`, 'ledger_core.json#conference_balance_2026');

const ols = core.asymmetric_ledger_ols;
const powWald = ols.power_with_prev_margin.wald_tests || {};
assertOk(
  powWald.dep_vs_arr && powWald.dep_vs_arr.p < 0.01 && powWald.dep_vs_grad && powWald.dep_vs_grad.p < 0.05,
  `Power HC1 Wald contrasts significant (dep_vs_arr p=${powWald.dep_vs_arr?.p}, dep_vs_grad p=${powWald.dep_vs_grad?.p})`,
  'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
);
assertOk(
  ols.accounting_audit.exact_partition_max_err <= 1e-6,
  `disjoint OLS partition max err === 0 (${ols.accounting_audit.exact_partition_max_err})`,
  'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
);
assertOk(
  ols.accounting_audit.clamped_rows === 0,
  `disjoint OLS has 0 clamped rows (got ${ols.accounting_audit.clamped_rows})`,
  'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
);

const upFlow = core.exchange_rate_2022_2026.flows.find((f) => f.key === 'mid_to_power');
const downFlow = core.exchange_rate_2022_2026.flows.find((f) => f.key === 'power_to_mid');
assertOk(
  Math.abs(ols.exchange_multipliers.mid_to_power - upFlow.ratio) <= 0.002,
  `OLS mid_to_power multiplier (${ols.exchange_multipliers.mid_to_power}) matches exchange rate (${upFlow.ratio})`,
  'ledger_core.json#asymmetric_ledger_ols.exchange_multipliers',
);
assertOk(
  Math.abs(ols.exchange_multipliers.power_to_mid - downFlow.ratio) <= 0.002,
  `OLS power_to_mid multiplier (${ols.exchange_multipliers.power_to_mid}) matches exchange rate (${downFlow.ratio})`,
  'ledger_core.json#asymmetric_ledger_ols.exchange_multipliers',
);

// Sankey & Roster conservation
const s = core.sankey_3stage_2026;
const sumArr = (arr, fn) => arr.reduce((a, x) => a + fn(x), 0);
const s1Tot = sumArr(s.stage1, (n) => n.players);
const s2Tot = sumArr(s.stage2, (n) => n.players);
const s3Tot = sumArr(s.stage3, (n) => n.players);
const l12Tot = sumArr(s.links_12, (l) => l.players);
const l23Tot = sumArr(s.links_23, (l) => l.players);
const tfTot = sumArr(core.tier_flows_2026, (f) => f.players);
const rArrTot = sumArr(Object.values(rosters), (r) => r.arrivals.length);
const rDepTot = sumArr(Object.values(rosters), (r) => r.departures.length);
const defN = (core.meta.defunct_departures_2026 || []).length;
assertOk(
  s1Tot === s.total_players &&
    s2Tot === s.total_players &&
    s3Tot === s.total_players &&
    l12Tot === s.total_players &&
    l23Tot === s.total_players &&
    tfTot === s.total_players &&
    rArrTot === s.total_players,
  `Sankey/TierFlows/Rosters arrivals conserve exactly ${s.total_players} players`,
  'ledger_core.json#sankey_3stage_2026',
);
assertOk(
  rDepTot + defN === s.total_players,
  `Roster departures (${rDepTot}) + defunct departures (${defN}) === ${s.total_players}`,
  'rosters_2026.json',
);

const confArrG = sumArr(core.conference_balance_2026, (c) => c.arr_gspg);
const confDepG = sumArr(core.conference_balance_2026, (c) => c.dep_gspg);
const defG = sumArr(core.meta.defunct_departures_2026 || [], (d) => d.prev_gspg);
assertOk(
  Math.abs(confArrG - confDepG - defG) < 0.25,
  `Conference balance arr−dep (${(confArrG - confDepG).toFixed(2)}) reconciles with defunct GSpG (${defG.toFixed(2)})`,
  'ledger_core.json#conference_balance_2026',
);

// Clutch conservation & p-value presence
const cl = core.pbp_clutch_2026;
const tierAllSum = sumArr(Object.values(cl.tiers), (t) => t.total_all_fga);
const tierC5Sum = sumArr(Object.values(cl.tiers), (t) => t.total_clutch5_fga);
assertOk(tierAllSum === cl.total_clean_fga, `Clutch all-FGA sum (${tierAllSum}) === total_clean_fga (${cl.total_clean_fga})`, 'ledger_core.json#pbp_clutch_2026.total_clean_fga');
assertOk(tierC5Sum === cl.total_clutch5_fga, `Clutch5 FGA sum (${tierC5Sum}) === total_clutch5_fga (${cl.total_clutch5_fga})`, 'ledger_core.json#pbp_clutch_2026.total_clutch5_fga');
for (const [tierKey, td] of Object.entries(cl.tiers)) {
  for (const r of td.roles) {
    assertOk(
      typeof r.p5 === 'number' && typeof r.p2 === 'number' && r.p5 >= 0 && r.p5 <= 1 && r.p2 >= 0 && r.p2 <= 1,
      `Clutch ${tierKey}/${r.role} exports valid p5 (${r.p5}) and p2 (${r.p2})`,
      'ledger_core.json#pbp_clutch_2026',
    );
  }
}

// ===== 2. Design Token Single-Source-of-Truth Parity =====
const tokens = readJson(path.join(CODE_DIR, 'design-tokens.json'));
const css = fs.readFileSync(path.join(SRC_DIR, 'styles', 'ledger.css'), 'utf8');
const planksTs = fs.readFileSync(path.join(SRC_DIR, 'utils', 'planks.ts'), 'utf8');
const paletteTs = fs.readFileSync(path.join(SRC_DIR, 'utils', 'palette.ts'), 'utf8');

const cssVar = (name, scopeRe = /:root\s*\{([\s\S]*?)\}/) => {
  const mBlock = css.match(scopeRe);
  if (!mBlock) return null;
  const m = mBlock[1].match(new RegExp(`${name}:\\s*([^;]+);`, 'i'));
  return m ? m[1].trim().toLowerCase() : null;
};

const tokenChecks = [
  ['--c-ret-h', tokens.dataPalette.homegrown.hex],
  ['--c-ret-t', tokens.dataPalette.retained.hex],
  ['--c-tr1', tokens.dataPalette.firstYr.hex],
  ['--c-new', tokens.dataPalette.newD1.hex],
  ['--c-pos', tokens.dataPalette.system2Default.positive],
  ['--c-neg', tokens.dataPalette.system2Default.negative],
  ['--c-accent', tokens.dataPalette.purdueAgedGold],
];
for (const [varName, hex] of tokenChecks) {
  const actual = cssVar(varName);
  assertOk(actual === hex.toLowerCase(), `CSS ${varName} (${actual}) === design-tokens.json (${hex})`, `ledger.css::${varName}`);
}
const cbScope = /\.page\[data-cb-mode='true'\]\s*\{([\s\S]*?)\}/;
assertOk(
  cssVar('--c-pos', cbScope) === tokens.dataPalette.system2Colorblind.positive.toLowerCase(),
  `Colorblind CSS --c-pos matches design-tokens.json`,
  'ledger.css::data-cb-mode',
);
assertOk(
  cssVar('--c-neg', cbScope) === tokens.dataPalette.system2Colorblind.negative.toLowerCase(),
  `Colorblind CSS --c-neg matches design-tokens.json`,
  'ledger.css::data-cb-mode',
);
for (const hex of [
  tokens.dataPalette.homegrown.hex,
  tokens.dataPalette.retained.hex,
  tokens.dataPalette.firstYr.hex,
  tokens.dataPalette.newD1.hex,
]) {
  assertOk(planksTs.toUpperCase().includes(hex.toUpperCase()), `planks.ts contains System 1 hex ${hex}`, 'code/src/utils/planks.ts::ROLE_META');
}
for (const hex of [
  ...Object.values(tokens.dataPalette.system2Default),
  ...Object.values(tokens.dataPalette.system2Colorblind),
  tokens.dataPalette.purdueAgedGold,
]) {
  assertOk(paletteTs.toUpperCase().includes(hex.toUpperCase()), `palette.ts contains System 2/accent hex ${hex}`, 'code/src/utils/palette.ts::getSystem2Palette');
}
const prosePx = Number((cssVar('--w-prose') || '').replace('px', ''));
const storyPx = Number((cssVar('--w-story') || '').replace('px', ''));
assertOk(
  prosePx === tokens.layout.proseMaxPx && storyPx === tokens.layout.storyMaxPx && storyPx / prosePx <= 1.2,
  `Layout widths synced (--w-prose=${prosePx}px, --w-story=${storyPx}px, ratio=${(storyPx / prosePx).toFixed(3)} <= 1.20)`,
  'code/design-tokens.json#layout',
);

// ===== 2b. Static Layout & Small-Multiple Scale Invariance Lint (forbids state-dependent column jumps) =====
const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const cssRuleRe = /([^{}@]+)\{([^{}]+)\}/g;
const DYNAMIC_GRID_SEL_RE = /\[data-(count|conf|scope|mode|tab|filter|sort|league|tier)|\.selected|\[aria-(pressed|expanded)/i;
let checkedGridRules = 0;
let mRule;
while ((mRule = cssRuleRe.exec(cssNoComments)) !== null) {
  const selector = mRule[1].trim().replace(/\s+/g, ' ');
  const body = mRule[2];
  if (/(grid-template-columns|column-count)\s*:/i.test(body)) {
    checkedGridRules += 1;
    assertOk(
      !DYNAMIC_GRID_SEL_RE.test(selector),
      `CSS grid selector "${selector}" does not vary columns by count/selection state`,
      'code/src/styles/ledger.css',
    );
    const colDecl = body.match(/grid-template-columns\s*:\s*([^;]+);/i);
    if (colDecl) {
      const val = colDecl[1].trim();
      const isSingleCol = /^(1fr|minmax\(\s*0\s*,\s*1fr\s*\))$/.test(val);
      if (!isSingleCol) {
        const stripped = val.replace(/minmax\(\s*0\s*,[^)]+\)/g, '');
        assertOk(
          !/\b\d*\.?\d+fr\b/i.test(stripped),
          `CSS multi-column grid "${selector}" wraps every fr track in minmax(0, ...) (${val})`,
          'code/src/styles/ledger.css',
        );
      }
    }
  }
}
assertOk(checkedGridRules >= 15, `Scanned ${checkedGridRules} CSS grid-template-columns rules for scale invariance`, 'code/src/styles/ledger.css');
assertOk(
  /\.conf-drill-table\s*\{[^}]*table-layout\s*:\s*fixed/i.test(cssNoComments),
  `.conf-drill-table locks table-layout: fixed against expand-row column shifts`,
  'code/src/styles/ledger.css::conf-drill-table',
);
assertOk(
  /\.collapse-shell\s*\{[^}]*grid-template-columns\s*:\s*minmax\(\s*0\s*,\s*1fr\s*\)/i.test(cssNoComments),
  `.collapse-shell locks grid-template-columns: minmax(0, 1fr) against narrow-viewport table blowout`,
  'code/src/styles/ledger.css::collapse-shell',
);
for (const f of walkFiles(SRC_DIR, ['.ts', '.tsx'])) {
  const txt = fs.readFileSync(f, 'utf8');
  const rel = path.relative(CODE_DIR, f).replace(/\\/g, '/');
  assertOk(!/gridTemplateColumns\s*:/.test(txt), `${rel} has no dynamic inline gridTemplateColumns overrides`, rel);
  assertOk(!txt.includes('chapter-kicker'), `${rel} has no decorative uppercase chapter-kicker eyebrow`, rel);
  const scrollMatches = [...txt.matchAll(/<div[^>]*className="[^"]*\bsvg-scroll-x\b[^"]*"[^>]*>/g)];
  for (const sm of scrollMatches) {
    assertOk(
      sm[0].includes('data-scroll-hint="1"'),
      `${rel} every .svg-scroll-x wrapper declares data-scroll-hint="1"`,
      rel,
    );
  }
}
assertOk(!cssNoComments.includes('.chapter-kicker'), `ledger.css has no decorative .chapter-kicker rule`, 'code/src/styles/ledger.css');
const heroDeckBlock = cssNoComments.match(/\.hero-deck\s*\{([^}]+)\}/);
assertOk(
  Boolean(heroDeckBlock && !/text-transform\s*:\s*uppercase/i.test(heroDeckBlock[1])),
  `.hero-deck uses natural sentence/title case (no uppercase eyebrow)`,
  'code/src/styles/ledger.css::hero-deck',
);

// ===== 3. Source Code, Variable-Bound Templates & Anti-Drift Parity =====
// Verify code/index.html uses {{var}} variable bindings rather than hardcoded headline figures
const rawIndexHtml = fs.readFileSync(path.join(CODE_DIR, 'index.html'), 'utf8');
const requiredIndexVars = [
  '{{author_display}}',
  '{{n_teams_2026}}',
  '{{d1_games_2017_2026}}',
  '{{player_seasons_2017_2026}}',
  '{{total_clean_fga}}',
  '{{total_clutch5_fga}}',
  '{{ret_2020_pct}}',
  '{{ret_2026_pct}}',
  '{{sankey_total_players}}',
  '{{pow_dep_arr_ratio}}',
  '{{pow_dep_grad_pct}}',
];
for (const tok of requiredIndexVars) {
  assertOk(
    rawIndexHtml.includes(tok),
    `code/index.html binds ${tok} dynamically instead of hardcoding static numbers`,
    'code/vite.config.ts::injectLedgerMetricsHtml',
  );
}
assertOk(!rawIndexHtml.includes('text-transform:uppercase'), `code/index.html SSR deck uses natural case`, 'code/index.html');

// Verify public/llms.txt is byte-for-byte identical to rendering templates/llms.txt.tmpl from ledger_core.json
const expectedLlms = renderLlmsTxt(metricValues);
const actualLlms = fs.readFileSync(path.join(PUB_DIR, 'llms.txt'), 'utf8');
assertOk(
  actualLlms === expectedLlms,
  `public/llms.txt is byte-for-byte synced with templates/llms.txt.tmpl + ledger_core.json (${METRIC_BINDINGS.length} bindings)`,
  'code/scripts/sync_generated_surfaces.mjs::renderLlmsTxt',
);

// ===== 4. Built dist/ SSR, Resolved Templates, SEO, Font Subset & Gzip Bundle Budget =====
if (fs.existsSync(DIST_DIR)) {
  const distHtml = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
  assertOk(!/\{\{[a-z0-9_]+\}\}/i.test(distHtml), `dist/index.html has 0 unresolved {{var}} template placeholders`, 'code/vite.config.ts::injectLedgerMetricsHtml');
  assertOk(distHtml.includes(AUTHOR_DISPLAY), `dist/index.html JSON-LD author === "${AUTHOR_DISPLAY}"`, 'code/scripts/metrics_registry.mjs::AUTHOR_DISPLAY');
  assertOk(distHtml.includes('Returners fell below half the minutes'), `dist/index.html SSR <h1> matches App.tsx <h1>`, 'code/src/App.tsx::App');

  for (const key of [
    'd1_games_2017_2026',
    'player_seasons_2017_2026',
    'total_clean_fga',
    'total_clutch5_fga',
    'ret_2020_pct',
    'ret_2026_pct',
    'planks_2020',
    'planks_2026',
    'under_half_2026',
    'sankey_total_players',
    'pow_dep_arr_ratio',
    'pow_dep_grad_pct',
    'scoring_tax_pct',
  ]) {
    assertOk(
      distHtml.includes(metricValues[key]),
      `dist/index.html resolves ${key}="${metricValues[key]}"`,
      `ledger_core.json#${METRIC_BINDINGS.find((b) => b.key === key).jsonPath}`,
    );
  }
  const titleMatch = distHtml.match(/<title>([^<]+)<\/title>/i);
  const titleLen = titleMatch ? titleMatch[1].trim().length : 0;
  assertOk(titleLen > 0 && titleLen <= 60, `dist/index.html <title> length ${titleLen} <= 60 chars`, 'dist/index.html');
  assertOk(/<h1[\s>]/i.test(distHtml), `dist/index.html ships pre-rendered semantic <h1> SSR fallback`, 'dist/index.html');
  for (const metaTok of ['og:title', 'og:description', 'og:image', 'twitter:card', 'rel="canonical"', 'favicon.svg', 'application/ld+json']) {
    assertOk(distHtml.includes(metaTok), `dist/index.html contains ${metaTok}`, 'dist/index.html');
  }
  for (const reqFile of ['favicon.svg', 'og-image.png', 'robots.txt', 'sitemap.xml', 'llms.txt']) {
    assertOk(fs.existsSync(path.join(DIST_DIR, reqFile)), `dist/${reqFile} exists`, `dist/${reqFile}`);
  }

  const assetsDir = path.join(DIST_DIR, 'assets');
  const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
  const badFonts = assetFiles.filter((f) => /(cyrillic|greek|vietnamese)/i.test(f));
  assertOk(badFonts.length === 0, `dist/assets has 0 Cyrillic/Greek/Vietnamese font subsets (found: ${badFonts.length})`, 'dist/assets');

  let initGzipBytes = 0;
  for (const f of assetFiles) {
    if (f.endsWith('.js') || f.endsWith('.css')) {
      initGzipBytes += zlib.gzipSync(fs.readFileSync(path.join(assetsDir, f))).length;
    }
  }
  for (const jf of ['ledger_core.json', 'teams_2026.json']) {
    initGzipBytes += zlib.gzipSync(fs.readFileSync(path.join(DIST_DIR, 'data', jf))).length;
  }
  const initGzipKb = Number((initGzipBytes / 1024).toFixed(1));
  assertOk(initGzipKb <= 220, `Initial load gzip budget (JS+CSS+core+teams) = ${initGzipKb} KB <= 220 KB`, 'dist/assets');
} else {
  errors.push(`dist/ directory missing at ${DIST_DIR} — run "npm run build" before lint:parity`);
}

if (errors.length > 0) {
  console.error(`\nPARITY LINT FAILED (${errors.length} error(s), ${checks.length} passed):`);
  for (const e of errors) console.error(`  FAIL  ${e}`);
  process.exit(1);
}

console.log(`PASS: All ${checks.length} symbol-linked data, token, template, anti-drift, SSR, font & bundle parity checks verified!`);
