/**
 * Zero-dependency Unit & Property Tests (Node built-in `node:test`, native TS strip-types on Node 22.18+/24+).
 * Verifies:
 *   1. `sharesToPlanks` Hamilton largest-remainder conservation across 1,000 random vectors + edge cases
 *   2. `expandPlankSequence` exact count & length parity
 *   3. `formatSigned` Unicode minus sign & zero-rounding safety
 *   4. `stepSpring` underdamped & critically damped analytical convergence
 *   5. `getSystem2Palette` + `ROLE_META` hex & WCAG 2.1 contrast invariants
 *   6. `teamToSankeyBucket` 100% conservation parity against live `teams_2026.json`, `rosters_2026.json`, `ledger_core.json`
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expandPlankSequence, formatSigned, ROLE_META, ROLE_ORDER, sharesToPlanks } from '../src/utils/planks.ts';
import { getSystem2Palette, PURDUE_AGED_GOLD } from '../src/utils/palette.ts';
import { teamToSankeyBucket } from '../src/utils/sankeyBuckets.ts';
import { buildTeamsCsv, computeSchoolVerdict } from '../src/utils/scoutingVerdict.ts';
import { SLIDE_SPRING, stepSpring } from '../src/utils/spring.ts';
import { computeMetricValues, loadDataSources, resolveTemplate, verifySymbolicLinks } from './metrics_registry.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUB_DATA = path.resolve(__dirname, '..', 'public', 'data');
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexContrastOnWhite(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const l = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return 1.05 / (l + 0.05);
}

test('sharesToPlanks conserves exact 200-plank sum across 1,000 random vectors', () => {
  const rand = mulberry32(20261208);
  for (let i = 0; i < 1000; i += 1) {
    const shares = {
      ret_h: rand() * 100,
      ret_t: rand() < 0.15 ? 0 : rand() * 50,
      tr1: rand() < 0.1 ? 0 : rand() * 80,
      new_d1: rand() * 60,
    };
    const planks = sharesToPlanks(shares, 200);
    const total = ROLE_ORDER.reduce((acc, k) => acc + planks[k], 0);
    assert.equal(total, 200, `iteration ${i}: expected 200, got ${total}`);
    for (const k of ROLE_ORDER) {
      assert.equal(Number.isInteger(planks[k]), true);
      assert.ok(planks[k] >= 0);
    }
    const seq = expandPlankSequence(planks);
    assert.equal(seq.length, 200);
  }
});

test('sharesToPlanks handles all-zero, single-role, and negative edge inputs safely', () => {
  assert.deepEqual(sharesToPlanks({ ret_h: 0, ret_t: 0, tr1: 0, new_d1: 0 }), {
    ret_h: 0,
    ret_t: 0,
    tr1: 0,
    new_d1: 0,
  });
  assert.deepEqual(sharesToPlanks({ ret_h: 100, ret_t: 0, tr1: 0, new_d1: 0 }), {
    ret_h: 200,
    ret_t: 0,
    tr1: 0,
    new_d1: 0,
  });
  const clamped = sharesToPlanks({ ret_h: -10, ret_t: 50, tr1: 50, new_d1: 0 });
  assert.equal(clamped.ret_h, 0);
  assert.equal(clamped.ret_t + clamped.tr1, 200);
});

test('formatSigned uses true Unicode minus and avoids negative zero', () => {
  assert.equal(formatSigned(3.44, 1), '+3.4');
  assert.equal(formatSigned(-3.46, 1), '\u22123.5');
  assert.equal(formatSigned(-0.04, 1), '0.0');
  assert.equal(formatSigned(0, 0), '0');
  assert.equal(formatSigned(-5, 0), '\u22125');
  assert.equal(formatSigned(12, 0), '+12');
});

test('stepSpring converges cleanly under both underdamped and critically damped regimes', () => {
  const cases = [
    { start: 0, target: 420, params: SLIDE_SPRING },
    { start: 420, target: 0, params: SLIDE_SPRING },
    { start: 10, target: 10.001, params: SLIDE_SPRING },
    { start: 0, target: 300, params: { omega: 24, zeta: 1.0 } },
  ];
  for (const c of cases) {
    const state = { x: c.start, v: 0 };
    let moving = true;
    let steps = 0;
    while (moving && steps < 120) {
      moving = stepSpring(state, c.target, c.params, 1 / 60);
      assert.ok(Number.isFinite(state.x) && Number.isFinite(state.v));
      steps += 1;
    }
    assert.equal(moving, false, `spring failed to settle for ${JSON.stringify(c)}`);
    assert.equal(state.x, c.target);
    assert.equal(state.v, 0);
    assert.ok(steps <= 60, `spring took ${steps} frames (> 1s)`);
  }
});

test('ROLE_META and System 2 palettes meet strict hex format and WCAG AA contrast on white', () => {
  for (const k of ROLE_ORDER) {
    assert.match(ROLE_META[k].color, HEX_RE);
  }
  assert.match(PURDUE_AGED_GOLD, HEX_RE);
  assert.ok(hexContrastOnWhite(PURDUE_AGED_GOLD) >= 4.5);

  for (const cb of [false, true]) {
    const pal = getSystem2Palette(cb);
    for (const [key, val] of Object.entries(pal)) {
      assert.match(val, HEX_RE, `palette(${cb}).${key} invalid hex: ${val}`);
    }
    assert.ok(hexContrastOnWhite(pal.pos) >= 4.5, `palette(${cb}).pos contrast < 4.5`);
    assert.ok(hexContrastOnWhite(pal.neg) >= 4.5, `palette(${cb}).neg contrast < 4.5`);
    assert.ok(hexContrastOnWhite(pal.gradTxt) >= 4.5, `palette(${cb}).gradTxt contrast < 4.5`);
  }
});

test('teamToSankeyBucket conserves exact per-bucket 2025-26 arrival counts across all 363 teams', () => {
  const core = JSON.parse(fs.readFileSync(path.join(PUB_DATA, 'ledger_core.json'), 'utf8'));
  const teams = JSON.parse(fs.readFileSync(path.join(PUB_DATA, 'teams_2026.json'), 'utf8'));
  const rosters = JSON.parse(fs.readFileSync(path.join(PUB_DATA, 'rosters_2026.json'), 'utf8'));

  const validBuckets = new Set(core.sankey_3stage_2026.stage2.map((n) => n.id));
  const counts = Object.fromEntries([...validBuckets].map((id) => [id, 0]));

  for (const t of teams) {
    const b = teamToSankeyBucket(t.conf_id);
    assert.ok(validBuckets.has(b), `team ${t.id} mapped to unknown bucket ${b}`);
    const r = rosters[String(t.id)];
    assert.ok(r, `missing roster for team ${t.id}`);
    counts[b] += r.arrivals.length;
  }

  for (const n of core.sankey_3stage_2026.stage2) {
    assert.equal(counts[n.id], n.players, `bucket ${n.id}: rosters sum ${counts[n.id]} !== stage2 ${n.players}`);
  }
});

test('computeSchoolVerdict and buildTeamsCsv cover all 363 teams cleanly with valid archetypes and CSV rows', () => {
  const teams = JSON.parse(fs.readFileSync(path.join(PUB_DATA, 'teams_2026.json'), 'utf8'));
  const ucla = teams.find((t) => t.id === 26);
  const v = computeSchoolVerdict(ucla, teams);
  assert.equal(v.archetype, 'Continuity Contender');
  assert.equal(v.confSize, 18);
  assert.ok(v.confRetRank >= 1 && v.confRetRank <= 18);
  assert.ok(v.summary.includes('Big Ten'));

  const csv = buildTeamsCsv(teams);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 364, 'header + 363 team rows');
  assert.ok(lines[0].startsWith('team_id,team_name,short_name,conference'));
});

test('metrics_registry resolves all template variables and passes symbol-anchored link audit', () => {
  const { core, teams } = loadDataSources();
  const vals = computeMetricValues(core, teams);
  assert.equal(vals.author_display, 'Yu-Chao (Curtis) Wang');
  assert.equal(resolveTemplate('{{n_teams_2026}} teams ({{total_clean_fga}} shots)', vals), '363 teams (656,246 shots)');
  assert.throws(() => resolveTemplate('{{nonexistent_var}}', vals), /Unresolved metric variable/);
  const sym = verifySymbolicLinks();
  assert.deepEqual(sym.issues, []);
  assert.ok(sym.checked >= 10);
});
