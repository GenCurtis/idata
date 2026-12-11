export type RoleKey = 'ret_h' | 'ret_t' | 'tr1' | 'new_d1';

export interface FourWayShares {
  ret_h: number;
  ret_t: number;
  tr1: number;
  new_d1: number;
}

export interface FourWayPlanks {
  ret_h: number;
  ret_t: number;
  tr1: number;
  new_d1: number;
}

export interface SeasonTrendRow {
  season: number;
  label: string;
  n_teams: number;
  n_power_teams: number;
  n_mid_teams: number;
  n_power_confs: number;
  n_mid_confs: number;
  n_players: number;
  n_new_transfers: number;
  n_sitout_transfers: number;
  pct_players_returning: number;
  teams_under_half_returning: number;
  teams_under_half_homegrown: number;
  teams_zero_transfers: number;
  pct_5th_plus_yr_all: number;
  pct_5th_plus_yr_returning: number;
  all: FourWayShares;
  all_planks: FourWayPlanks;
  power: FourWayShares;
  power_planks: FourWayPlanks;
  mid: FourWayShares;
  mid_planks: FourWayPlanks;
  robustness: {
    all_3yr: FourWayShares | null;
    all_5yr: FourWayShares | null;
    power_3yr: FourWayShares | null;
    power_5yr: FourWayShares | null;
  };
}

export interface TierFlowRow {
  key: 'mid_to_power' | 'power_to_mid' | 'power_to_power' | 'mid_to_mid';
  label: string;
  players: number;
  consecutive_from_2025: number;
  prev_mpg: number;
  next_mpg: number;
  stayer_benchmark_next_mpg: number | null;
  share_of_origin_2025_gspg_pct: number;
  share_of_dest_2026_gspg_pct: number;
}

export interface SankeyStage1Node {
  id: string;
  label: string;
  short: string;
  is_power: boolean;
  players: number;
  avg_prev_mpg: number;
  pac12_sitouts: number;
}

export interface SankeyStage2Node {
  id: string;
  label: string;
  short: string;
  is_power: boolean;
  players: number;
  out_players: number;
  net_players: number;
  avg_next_mpg: number;
}

export interface SankeyStage3Node {
  id: 'starter' | 'rotation' | 'bench';
  label: string;
  players: number;
  power_players: number;
  mid_players: number;
  avg_mpg: number;
}

export interface SankeyLink12 {
  source: string;
  target: string;
  players: number;
  flow_type: 'm2p' | 'p2m' | 'p2p' | 'm2m';
  prev_mpg: number;
  next_mpg: number;
}

export interface SankeyLink23 {
  source: string;
  target: 'starter' | 'rotation' | 'bench';
  players: number;
  is_power: boolean;
  avg_mpg: number;
}

export interface Sankey3StageData {
  total_players: number;
  pac12_sitouts: number;
  upper_mid_confs: string[];
  stage1: SankeyStage1Node[];
  stage2: SankeyStage2Node[];
  stage3: SankeyStage3Node[];
  links_12: SankeyLink12[];
  links_23: SankeyLink23[];
}

export interface ExchangeNamedExample {
  name: string;
  from: string;
  to: string;
  team_id: number;
  flow_idx: 0 | 1 | 2 | 3;
  prev_pts40: number;
  next_pts40: number;
  prev_mpg: number;
  next_mpg: number;
}

export interface TopDecileSeason {
  origin_season: number;
  n_top_decile: number;
  n_returned_d1: number;
  n_changed_school: number;
  n_moved_to_power: number;
  pct_of_all: number;
  pct_of_returned: number;
  pct_of_movers: number;
}

export interface TopDecileEra {
  n_top_decile: number;
  n_returned_d1: number;
  n_changed_school: number;
  n_moved_to_power: number;
  pct_of_all: number;
  pct_of_returned: number;
  pct_of_movers: number;
}

export interface ExchangeRateFlow {
  key: 'mid_to_power' | 'power_to_mid' | 'power_to_power' | 'mid_to_mid';
  label: string;
  n_qualified: number;
  n_all_consecutive: number;
  coverage_pct: number;
  prev_pts40: number;
  next_pts40: number;
  ratio: number;
  matched_n: number;
  gap_vs_stayers: number;
  gap_se: number;
  gap_ci95: [number, number];
}

export interface OlsParam {
  coef: number;
  se: number;
  ci95: [number, number];
  t: number;
}

export interface OlsWaldContrast {
  diff_per10: number;
  se_per10: number;
  ci95_per10: [number, number];
  z: number;
  p: number;
}

export interface OlsModel {
  n: number;
  r2: number;
  params: Record<string, OlsParam>;
  wald_tests?: Record<'dep_vs_arr' | 'dep_vs_grad' | 'grad_vs_arr', OlsWaldContrast>;
}

export interface TierPortrait {
  n_teams: number;
  shares: FourWayShares;
  shares_5yr: FourWayShares;
  planks: FourWayPlanks;
  continuity_pct: number;
  ever_transfer_pct: number;
}

export interface ConferenceBalanceRow {
  conf_id: number;
  conf: string;
  is_power: boolean;
  n_teams: number;
  net_gspg: number;
  arr_gspg: number;
  dep_gspg: number;
}

export interface ClutchRoleRow {
  role: RoleKey;
  all_fga: number;
  all_pct: number;
  all_fg_pct: number;
  all_efg_pct: number;
  clutch5_fga: number;
  clutch5_pct: number;
  clutch5_fg_pct: number;
  clutch5_efg_pct: number;
  diff5_pp: number;
  z5: number;
  p5: number;
  clutch2_fga: number;
  clutch2_pct: number;
  clutch2_fg_pct: number;
  clutch2_efg_pct: number;
  diff2_pp: number;
  z2: number;
  p2: number;
}

export interface ClutchTierData {
  total_all_fga: number;
  total_clutch5_fga: number;
  total_clutch2_fga: number;
  roles: ClutchRoleRow[];
}

export interface DefunctDeparture {
  name: string;
  from_team_id: number;
  from: string;
  to: string;
  prev_s: number | null;
  prev_gspg: number;
}

export interface LedgerCore {
  meta: {
    dataset_version: string;
    source: string;
    seasons_history: string;
    seasons_headline: string;
    n_teams_2026: number;
    d1_games_2017_2026: number;
    d1_games_2026: number;
    player_seasons_2017_2026: number;
    pbp_rows_total: number;
    defunct_departures_2026: DefunctDeparture[];
    lookback_note: string;
    traps_resolved: number;
  };
  season_trend: SeasonTrendRow[];
  tier_flows_2026: TierFlowRow[];
  sankey_3stage_2026: Sankey3StageData;
  top_decile_mid_major: {
    by_origin_season: TopDecileSeason[];
    era_2017_2019: TopDecileEra;
    era_2024_2025: TopDecileEra;
  };
  exchange_rate_2022_2026: {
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
  asymmetric_ledger_ols: {
    n_team_seasons: number;
    exchange_multipliers: {
      mid_to_power: number;
      power_to_mid: number;
    };
    accounting_audit: {
      exact_partition_max_err: number;
      clamped_rows: number;
      sitout_transfers_2022_2026: number;
    };
    corr_arr_vs_all_lost: number;
    naive_bivariate: {
      r_arrivals_only: number;
      r_departures_only: number;
      r_portal_balance_only: number;
      r2_portal_balance_only: number;
    };
    pooled_balance_sheet: OlsModel;
    pooled_with_prev_margin: OlsModel;
    power_with_prev_margin: OlsModel;
    mid_major_with_prev_margin: OlsModel;
    non_portal_exit_audit: {
      pct_under_10_mpg_bench: number;
      pct_reappeared_in_t_plus_1: number;
    };
  };
  tier_portraits_2026: Record<'AP_Top_25' | 'Other_Power' | 'Mid_Major', TierPortrait>;
  conference_balance_2026: ConferenceBalanceRow[];
  pbp_clutch_2026: {
    t27_excluded_games: number;
    total_clean_fga: number;
    total_clutch5_fga: number;
    total_clutch2_fga: number;
    tiers: Record<'AP_Top_25' | 'Other_Power' | 'Mid_Major', ClutchTierData>;
  };
}

export interface TeamRecord {
  id: number;
  name: string;
  short: string;
  conf_id: number;
  conf: string;
  is_power: boolean;
  is_b10: boolean;
  ap_rank: number | null;
  wins: number;
  losses: number;
  margin: number;
  d_margin: number | null;
  portal_balance: number | null;
  arr_gspg: number;
  dep_gspg: number;
  non_portal_exit_gspg: number;
  shares: FourWayShares;
  planks: FourWayPlanks;
  color: string;
  history: Record<string, [number, number, number, number]>;
}

export interface RosterArrival {
  name: string;
  from: string;
  prev_s: number | null;
  prev_mpg: number | null;
  prev_gspg: number | null;
  mpg: number;
  mins: number;
}

export interface RosterRetainedTransfer {
  name: string;
  origin: string;
  mpg: number;
  mins: number;
}

export interface RosterDeparture {
  name: string;
  to: string;
  prev_s: number | null;
  prev_mpg: number | null;
  prev_gspg: number | null;
}

export interface TeamRoster {
  arrivals: RosterArrival[];
  retained_transfers: RosterRetainedTransfer[];
  departures: RosterDeparture[];
}
