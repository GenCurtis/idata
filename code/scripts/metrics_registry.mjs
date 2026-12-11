/**
 * Single Source of Truth Metric Registry for The Roster Ledger.
 *
 * Every headline statistic rendered in static HTML, llms.txt, audit docs, and parity lints is
 * derived programmatically from `public/data/ledger_core.json` + `teams_2026.json` via named
 * functions and anchored to symbolic producer/consumer identifiers (`file::symbol`), NEVER
 * hardcoded numbers or fragile line numbers.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CODE_DIR = path.resolve(__dirname, '..');
export const REPO_DIR = path.resolve(CODE_DIR, '..');
export const PUB_DATA_DIR = path.join(CODE_DIR, 'public', 'data');

export const AUTHOR_DISPLAY = 'Yu-Chao (Curtis) Wang';
export const AUTHOR_URL = 'https://yuchao-wang.netlify.app/';
export const REPO_URL = 'https://github.com/GenCurtis/idata';
export const LIVE_URL = 'https://gencurtis.github.io/idata/';

export function loadDataSources(dataDir = PUB_DATA_DIR) {
  const readSafe = (fname) => {
    const full = path.join(dataDir, fname);
    const raw = fs.readFileSync(full, 'utf8');
    if (/\b(NaN|Infinity|-Infinity)\b/.test(raw)) {
      throw new Error(`Non-finite numeric token found in ${full}`);
    }
    return JSON.parse(raw);
  };
  return {
    core: readSafe('ledger_core.json'),
    teams: readSafe('teams_2026.json'),
    rosters: readSafe('rosters_2026.json'),
  };
}

/** Resolve a dot-separated JSON pointer (supports simple array index or key lookup). */
export function resolveJsonPointer(obj, pointer) {
  let cur = obj;
  for (const part of pointer.split('.')) {
    if (cur === null || cur === undefined) return undefined;
    cur = Array.isArray(cur) ? cur[Number(part)] : cur[part];
  }
  return cur;
}

const fmtInt = (n) => Number(n).toLocaleString('en-US');

/**
 * Declarative registry binding each template variable to:
 *  - jsonPath: exact field path inside `ledger_core.json` (verified to exist)
 *  - producer: `relative/file::symbolName` (verified to exist — no brittle line numbers!)
 *  - consumers: array of `relative/file::symbolName` identifiers
 *  - compute(core, teams): pure deterministic formatter
 */
export const METRIC_BINDINGS = [
  {
    key: 'author_display',
    jsonPath: 'meta.source',
    producer: 'code/scripts/metrics_registry.mjs::AUTHOR_DISPLAY',
    consumers: ['code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: () => AUTHOR_DISPLAY,
  },
  {
    key: 'author_url',
    jsonPath: 'meta.source',
    producer: 'code/scripts/metrics_registry.mjs::AUTHOR_URL',
    consumers: ['code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: () => AUTHOR_URL,
  },
  {
    key: 'n_teams_2026',
    jsonPath: 'meta.n_teams_2026',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/App.tsx::App', 'code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: (c) => fmtInt(c.meta.n_teams_2026),
  },
  {
    key: 'd1_games_2017_2026',
    jsonPath: 'meta.d1_games_2017_2026',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: (c) => fmtInt(c.meta.d1_games_2017_2026),
  },
  {
    key: 'player_seasons_2017_2026',
    jsonPath: 'meta.player_seasons_2017_2026',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: (c) => fmtInt(c.meta.player_seasons_2017_2026),
  },
  {
    key: 'pbp_rows_total',
    jsonPath: 'meta.pbp_rows_total',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: (c) => fmtInt(c.meta.pbp_rows_total),
  },
  {
    key: 'total_clean_fga',
    jsonPath: 'pbp_clutch_2026.total_clean_fga',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/ClutchSection.tsx::ClutchSection'],
    compute: (c) => fmtInt(c.pbp_clutch_2026.total_clean_fga),
  },
  {
    key: 'total_clutch5_fga',
    jsonPath: 'pbp_clutch_2026.total_clutch5_fga',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/ClutchSection.tsx::ClutchSection'],
    compute: (c) => fmtInt(c.pbp_clutch_2026.total_clutch5_fga),
  },
  {
    key: 'total_clutch2_fga',
    jsonPath: 'pbp_clutch_2026.total_clutch2_fga',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/ClutchSection.tsx::ClutchSection'],
    compute: (c) => fmtInt(c.pbp_clutch_2026.total_clutch2_fga),
  },
  {
    key: 't27_excluded_games',
    jsonPath: 'pbp_clutch_2026.t27_excluded_games',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: (c) => String(c.pbp_clutch_2026.t27_excluded_games),
  },
  {
    key: 'ret_2020_pct',
    jsonPath: 'season_trend',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/App.tsx::App'],
    compute: (c) => {
      const r = c.season_trend.find((x) => x.season === 2020);
      return `${(r.all.ret_h + r.all.ret_t).toFixed(1)}%`;
    },
  },
  {
    key: 'ret_2026_pct',
    jsonPath: 'season_trend',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/App.tsx::App'],
    compute: (c) => {
      const r = c.season_trend.find((x) => x.season === 2026);
      return `${(r.all.ret_h + r.all.ret_t).toFixed(1)}%`;
    },
  },
  {
    key: 'planks_2020',
    jsonPath: 'season_trend',
    producer: 'experiments/rq1-roster-ledger/build_data.py::largest_remainder_planks',
    consumers: ['code/src/App.tsx::App'],
    compute: (c) => {
      const r = c.season_trend.find((x) => x.season === 2020);
      return String(r.all_planks.ret_h + r.all_planks.ret_t);
    },
  },
  {
    key: 'planks_2026',
    jsonPath: 'season_trend',
    producer: 'experiments/rq1-roster-ledger/build_data.py::largest_remainder_planks',
    consumers: ['code/src/App.tsx::App'],
    compute: (c) => {
      const r = c.season_trend.find((x) => x.season === 2026);
      return String(r.all_planks.ret_h + r.all_planks.ret_t);
    },
  },
  {
    key: 'under_half_2026',
    jsonPath: 'season_trend',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/App.tsx::App'],
    compute: (c) => String(c.season_trend.find((x) => x.season === 2026).teams_under_half_returning),
  },
  {
    key: 'super_2025_pct',
    jsonPath: 'season_trend',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/App.tsx::App', 'code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: (c) => `${c.season_trend.find((x) => x.season === 2025).pct_5th_plus_yr_all.toFixed(1)}%`,
  },
  {
    key: 'super_2026_pct',
    jsonPath: 'season_trend',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/App.tsx::App', 'code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: (c) => `${c.season_trend.find((x) => x.season === 2026).pct_5th_plus_yr_all.toFixed(1)}%`,
  },
  {
    key: 'pre2021_stayed_pct',
    jsonPath: 'top_decile_mid_major.era_2017_2019',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => {
      const e = c.top_decile_mid_major.era_2017_2019;
      return `${(((e.n_returned_d1 - e.n_changed_school) / e.n_returned_d1) * 100).toFixed(1)}%`;
    },
  },
  {
    key: 'last_fate_stayed_pct',
    jsonPath: 'top_decile_mid_major.by_origin_season',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => {
      const r = c.top_decile_mid_major.by_origin_season.at(-1);
      return `${(((r.n_returned_d1 - r.n_changed_school) / r.n_returned_d1) * 100).toFixed(1)}%`;
    },
  },
  {
    key: 'last_fate_up_pct',
    jsonPath: 'top_decile_mid_major.by_origin_season',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => {
      const r = c.top_decile_mid_major.by_origin_season.at(-1);
      return `${((r.n_moved_to_power / r.n_returned_d1) * 100).toFixed(1)}%`;
    },
  },
  {
    key: 'last_fate_lat_pct',
    jsonPath: 'top_decile_mid_major.by_origin_season',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => {
      const r = c.top_decile_mid_major.by_origin_season.at(-1);
      return `${(((r.n_changed_school - r.n_moved_to_power) / r.n_returned_d1) * 100).toFixed(1)}%`;
    },
  },
  {
    key: 'sankey_total_players',
    jsonPath: 'sankey_3stage_2026.total_players',
    producer: 'experiments/rq1-roster-ledger/build_data.py::conf_to_sankey_bucket',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => fmtInt(c.sankey_3stage_2026.total_players),
  },
  {
    key: 'flow_m2m_players',
    jsonPath: 'tier_flows_2026',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => fmtInt(c.tier_flows_2026.find((f) => f.key === 'mid_to_mid').players),
  },
  {
    key: 'flow_p2p_players',
    jsonPath: 'tier_flows_2026',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => fmtInt(c.tier_flows_2026.find((f) => f.key === 'power_to_power').players),
  },
  {
    key: 'flow_m2p_players',
    jsonPath: 'tier_flows_2026',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => fmtInt(c.tier_flows_2026.find((f) => f.key === 'mid_to_power').players),
  },
  {
    key: 'flow_p2m_players',
    jsonPath: 'tier_flows_2026',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => fmtInt(c.tier_flows_2026.find((f) => f.key === 'power_to_mid').players),
  },
  {
    key: 'scatter_n',
    jsonPath: 'exchange_rate_2022_2026.scatter_points',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => fmtInt(c.exchange_rate_2022_2026.scatter_points.length),
  },
  {
    key: 'mid_to_power_ratio',
    jsonPath: 'exchange_rate_2022_2026.flows',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => c.exchange_rate_2022_2026.flows.find((f) => f.key === 'mid_to_power').ratio.toFixed(2),
  },
  {
    key: 'power_to_mid_ratio',
    jsonPath: 'exchange_rate_2022_2026.flows',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => c.exchange_rate_2022_2026.flows.find((f) => f.key === 'power_to_mid').ratio.toFixed(2),
  },
  {
    key: 'scoring_tax_pct',
    jsonPath: 'exchange_rate_2022_2026.flows',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection', 'code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: (c) => `${Math.round((1 - c.exchange_rate_2022_2026.flows.find((f) => f.key === 'mid_to_power').ratio) * 100)}%`,
  },
  {
    key: 'down_boost_pct',
    jsonPath: 'exchange_rate_2022_2026.flows',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/PipelineSection.tsx::PipelineSection'],
    compute: (c) => `${Math.round((c.exchange_rate_2022_2026.flows.find((f) => f.key === 'power_to_mid').ratio - 1) * 100)}%`,
  },
  {
    key: 'ols_n_team_seasons',
    jsonPath: 'asymmetric_ledger_ols.n_team_seasons',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => fmtInt(c.asymmetric_ledger_ols.n_team_seasons),
  },
  {
    key: 'ols_clamped_rows',
    jsonPath: 'asymmetric_ledger_ols.accounting_audit.clamped_rows',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: (c) => String(c.asymmetric_ledger_ols.accounting_audit.clamped_rows),
  },
  {
    key: 'pow_ols_n',
    jsonPath: 'asymmetric_ledger_ols.power_with_prev_margin.n',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => fmtInt(c.asymmetric_ledger_ols.power_with_prev_margin.n),
  },
  {
    key: 'pow_ols_r2_pct',
    jsonPath: 'asymmetric_ledger_ols.power_with_prev_margin.r2',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => `${(c.asymmetric_ledger_ols.power_with_prev_margin.r2 * 100).toFixed(1)}%`,
  },
  {
    key: 'pow_dep_pts',
    jsonPath: 'asymmetric_ledger_ols.power_with_prev_margin.params.dep_raw.coef',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => (Math.abs(c.asymmetric_ledger_ols.power_with_prev_margin.params.dep_raw.coef) * 10).toFixed(1),
  },
  {
    key: 'pow_grad_pts',
    jsonPath: 'asymmetric_ledger_ols.power_with_prev_margin.params.non_portal_exit.coef',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => (Math.abs(c.asymmetric_ledger_ols.power_with_prev_margin.params.non_portal_exit.coef) * 10).toFixed(1),
  },
  {
    key: 'pow_arr_pts',
    jsonPath: 'asymmetric_ledger_ols.power_with_prev_margin.params.arr_adj.coef',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => (c.asymmetric_ledger_ols.power_with_prev_margin.params.arr_adj.coef * 10).toFixed(1),
  },
  {
    key: 'pow_dep_arr_ratio',
    jsonPath: 'asymmetric_ledger_ols.power_with_prev_margin.params',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => {
      const p = c.asymmetric_ledger_ols.power_with_prev_margin.params;
      return (Math.abs(p.dep_raw.coef) / p.arr_adj.coef).toFixed(2);
    },
  },
  {
    key: 'pow_dep_grad_ratio',
    jsonPath: 'asymmetric_ledger_ols.power_with_prev_margin.params',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => {
      const p = c.asymmetric_ledger_ols.power_with_prev_margin.params;
      return (Math.abs(p.dep_raw.coef) / Math.abs(p.non_portal_exit.coef)).toFixed(2);
    },
  },
  {
    key: 'pow_dep_grad_pct',
    jsonPath: 'asymmetric_ledger_ols.power_with_prev_margin.params',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => {
      const p = c.asymmetric_ledger_ols.power_with_prev_margin.params;
      return `${Math.round((Math.abs(p.dep_raw.coef) / Math.abs(p.non_portal_exit.coef) - 1) * 100)}%`;
    },
  },
  {
    key: 'pow_dep_arr_wald_p',
    jsonPath: 'asymmetric_ledger_ols.power_with_prev_margin.wald_tests.dep_vs_arr.p',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection', 'code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: (c) => c.asymmetric_ledger_ols.power_with_prev_margin.wald_tests.dep_vs_arr.p.toFixed(3),
  },
  {
    key: 'pow_dep_grad_wald_p',
    jsonPath: 'asymmetric_ledger_ols.power_with_prev_margin.wald_tests.dep_vs_grad.p',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection', 'code/src/components/FormulaAuditSection.tsx::FormulaAuditSection'],
    compute: (c) => c.asymmetric_ledger_ols.power_with_prev_margin.wald_tests.dep_vs_grad.p.toFixed(3),
  },
  {
    key: 'mid_ols_n',
    jsonPath: 'asymmetric_ledger_ols.mid_major_with_prev_margin.n',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => fmtInt(c.asymmetric_ledger_ols.mid_major_with_prev_margin.n),
  },
  {
    key: 'mid_ols_r2_pct',
    jsonPath: 'asymmetric_ledger_ols.mid_major_with_prev_margin.r2',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => `${(c.asymmetric_ledger_ols.mid_major_with_prev_margin.r2 * 100).toFixed(1)}%`,
  },
  {
    key: 'mid_dep_pts',
    jsonPath: 'asymmetric_ledger_ols.mid_major_with_prev_margin.params.dep_raw.coef',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => (Math.abs(c.asymmetric_ledger_ols.mid_major_with_prev_margin.params.dep_raw.coef) * 10).toFixed(1),
  },
  {
    key: 'mid_grad_pts',
    jsonPath: 'asymmetric_ledger_ols.mid_major_with_prev_margin.params.non_portal_exit.coef',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => (Math.abs(c.asymmetric_ledger_ols.mid_major_with_prev_margin.params.non_portal_exit.coef) * 10).toFixed(1),
  },
  {
    key: 'mid_arr_pts',
    jsonPath: 'asymmetric_ledger_ols.mid_major_with_prev_margin.params.arr_adj.coef',
    producer: 'experiments/rq1-roster-ledger/build_data.py::ols_hc1',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => (c.asymmetric_ledger_ols.mid_major_with_prev_margin.params.arr_adj.coef * 10).toFixed(1),
  },
  {
    key: 'ap25_ever_tr_pct',
    jsonPath: 'tier_portraits_2026.AP_Top_25.ever_transfer_pct',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => `${c.tier_portraits_2026.AP_Top_25.ever_transfer_pct.toFixed(1)}%`,
  },
  {
    key: 'other_pow_ever_tr_pct',
    jsonPath: 'tier_portraits_2026.Other_Power.ever_transfer_pct',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => `${c.tier_portraits_2026.Other_Power.ever_transfer_pct.toFixed(1)}%`,
  },
  {
    key: 'ap25_ret_t_pct',
    jsonPath: 'tier_portraits_2026.AP_Top_25.shares.ret_t',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => `${c.tier_portraits_2026.AP_Top_25.shares.ret_t.toFixed(1)}%`,
  },
  {
    key: 'ap25_new_d1_pct',
    jsonPath: 'tier_portraits_2026.AP_Top_25.shares.new_d1',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/AsymmetricLedgerSection.tsx::AsymmetricLedgerSection'],
    compute: (c) => `${c.tier_portraits_2026.AP_Top_25.shares.new_d1.toFixed(1)}%`,
  },
  {
    key: 'ap25_new_clutch5_pct',
    jsonPath: 'pbp_clutch_2026.tiers.AP_Top_25.roles',
    producer: 'experiments/rq1-roster-ledger/build_data.py::norm_cdf_2sided_p',
    consumers: ['code/src/components/ClutchSection.tsx::ClutchSection'],
    compute: (c) => `${c.pbp_clutch_2026.tiers.AP_Top_25.roles.find((r) => r.role === 'new_d1').clutch5_pct.toFixed(1)}%`,
  },
  {
    key: 'other_pow_tr_clutch5_pct',
    jsonPath: 'pbp_clutch_2026.tiers.Other_Power.roles',
    producer: 'experiments/rq1-roster-ledger/build_data.py::main',
    consumers: ['code/src/components/ClutchSection.tsx::ClutchSection'],
    compute: (c) => {
      const roles = c.pbp_clutch_2026.tiers.Other_Power.roles;
      const sum = roles.find((r) => r.role === 'tr1').clutch5_pct + roles.find((r) => r.role === 'ret_t').clutch5_pct;
      return `${sum.toFixed(1)}%`;
    },
  },
];

export function computeMetricValues(core, teams) {
  const out = {};
  for (const b of METRIC_BINDINGS) {
    if (resolveJsonPointer(core, b.jsonPath) === undefined) {
      throw new Error(`Broken JSON pointer in metrics_registry::${b.key} -> ledger_core.json#${b.jsonPath}`);
    }
    out[b.key] = b.compute(core, teams);
  }
  return out;
}

export function resolveTemplate(template, values, sourceLabel = 'template') {
  const missing = [];
  const rendered = template.replace(/\{\{([a-z0-9_]+)\}\}/gi, (_, key) => {
    if (!(key in values)) {
      missing.push(key);
      return `{{${key}}}`;
    }
    return String(values[key]);
  });
  if (missing.length > 0) {
    throw new Error(`Unresolved metric variable(s) in ${sourceLabel}: ${missing.join(', ')}`);
  }
  return rendered;
}

/**
 * Symbol-anchored verification (no brittle line numbers!):
 * Checks that every `relativePath::symbolName` referenced in METRIC_BINDINGS exists as an actual
 * declared function/const/class/export in that source file.
 */
export function verifySymbolicLinks(repoRoot = REPO_DIR) {
  const seen = new Set();
  const issues = [];
  let checked = 0;

  const checkSymbol = (ref, viaKey) => {
    if (seen.has(ref)) return;
    seen.add(ref);
    checked += 1;
    const [relPath, symbol] = ref.split('::');
    if (!relPath || !symbol) {
      issues.push(`${viaKey}: malformed symbol ref "${ref}" (expected path::symbol)`);
      return;
    }
    const full = path.join(repoRoot, relPath);
    if (!fs.existsSync(full)) {
      issues.push(`${viaKey}: missing file for symbol ref "${ref}"`);
      return;
    }
    const src = fs.readFileSync(full, 'utf8');
    const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const declRe = new RegExp(
      `(?:\\b(?:def|class|function|const|let|var)\\s+${escaped}\\b|export\\s+(?:default\\s+)?(?:const|function|class)\\s+${escaped}\\b)`,
    );
    if (!declRe.test(src)) {
      issues.push(`${viaKey}: symbol "${symbol}" not declared in ${relPath} (ref: ${ref})`);
    }
  };

  for (const b of METRIC_BINDINGS) {
    checkSymbol(b.producer, b.key);
    for (const c of b.consumers) checkSymbol(c, b.key);
  }
  return { checked, issues };
}
