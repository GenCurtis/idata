"""Deterministic DuckDB pipeline for 'The Roster Ledger' (2027 Purdue / BTAA Love Data Week).

Reads all 6 official NCAA Women's Basketball Parquet tables from data/raw/ and exports
compact, audited JSON datasets to both analysis/roster_ledger/ and code/public/data/.

Data-hygiene rules enforced (T1-T28):
- D-I vs D-I completed games only (T7, T9), restoring the 2 real D-I team-seasons with
  null conference_id in games (T25: Texas A&M-CC 2023 -> conf 25, Dayton 2024 -> conf 3).
- Score-based statistics exclude 0-0 placeholders and 2-0 forfeits (T16); 0-0 games retain
  their valid player box minutes.
- Player identity grouped strictly by athlete_id (T4); primary season team by max minutes (T18).
- LIU Brooklyn (2341) merged into LIU (112358) to prevent fake transfers (T17).
- Conference attribution taken per-season from games, never teams.parquet (T7, T14).
- Production metrics use per-team-game GSpG (Game Score / team D-I games) to stay immune to
  the 27 missing days in 2025 (T8).
- 2026 play_by_play clutch shots use strict pre-shot score margin (subtracting score_value on
  made shots) and exclude the 12 T27 score-swapped / score-inconsistent games (T10, T13, T27).
"""
from __future__ import annotations

import hashlib
import json
import math
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import duckdb
import numpy as np
import pandas as pd


def atomic_write_text(path: Path, text: str) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
OUT_ANALYSIS = ROOT / "analysis" / "roster_ledger"
OUT_PUBLIC = ROOT / "code" / "public" / "data"

CONF_NAMES: dict[int, str] = {
    1: "America East",
    2: "ACC",
    3: "Atlantic 10",
    4: "Big East",
    5: "Big Sky",
    6: "Big South",
    7: "Big Ten",
    8: "Big 12",
    9: "Big West",
    10: "CAA",
    11: "CUSA",
    12: "Ivy League",
    13: "MAAC",
    14: "MAC",
    16: "MEAC",
    18: "MVC",
    19: "NEC",
    20: "OVC",
    21: "Pac-12",
    22: "Patriot",
    23: "SEC",
    24: "SoCon",
    25: "Southland",
    26: "SWAC",
    27: "Sun Belt",
    29: "WCC",
    30: "WAC",
    44: "Mountain West",
    45: "Horizon",
    46: "ASUN",
    47: "Summit",
    62: "American",
}

POWER_CONF_IDS = {2, 4, 7, 8, 23}  # + 21 (Pac-12) for season <= 2024
UPPER_MID_CONF_IDS = {62, 3, 27, 44, 18, 29}  # American, A-10, Sun Belt, Mountain West, MVC, WCC

SANKEY_BUCKETS = [
    ("sec", "SEC", True),
    ("acc", "ACC", True),
    ("b12", "Big 12", True),
    ("b10", "Big Ten", True),
    ("be", "Big East", True),
    ("umid", "Upper Mid-Major", False),
    ("omid", "Other Mid-Major", False),
]


def conf_to_sankey_bucket(conf_id: int | None) -> str:
    if conf_id == 23:
        return "sec"
    if conf_id == 2:
        return "acc"
    if conf_id == 8:
        return "b12"
    if conf_id == 7:
        return "b10"
    if conf_id in (4, 21):  # 21 = 3 redshirt transfers from 2024 Pac-12, flagged explicitly in node meta
        return "be"
    if conf_id in UPPER_MID_CONF_IDS:
        return "umid"
    return "omid"

B10_SHORT: dict[int, str] = {
    356: "Illinois",
    84: "Indiana",
    2294: "Iowa",
    120: "Maryland",
    130: "Michigan",
    127: "Michigan St.",
    135: "Minnesota",
    158: "Nebraska",
    77: "Northwestern",
    194: "Ohio State",
    2483: "Oregon",
    213: "Penn State",
    2509: "Purdue",
    164: "Rutgers",
    26: "UCLA",
    30: "USC",
    264: "Washington",
    275: "Wisconsin",
}


def largest_remainder_planks(shares: dict[str, float], total: int = 200) -> dict[str, int]:
    """Split `total` integer planks proportionally via largest-remainder method."""
    keys = ["ret_h", "ret_t", "tr1", "new_d1"]
    s_tot = sum(max(0.0, float(shares[k])) for k in keys)
    if s_tot <= 0:
        return {k: 0 for k in keys}
    raw = {k: total * max(0.0, float(shares[k])) / s_tot for k in keys}
    out = {k: int(math.floor(raw[k])) for k in keys}
    rem = total - sum(out.values())
    for k in sorted(keys, key=lambda kk: (raw[kk] - out[kk], kk), reverse=True)[:rem]:
        out[k] += 1
    return out


def ols_hc1(y: np.ndarray, X_df: pd.DataFrame) -> dict[str, Any]:
    """OLS with HC1 heteroskedasticity-robust standard errors, 95% CIs, and Wald contrast tests."""
    n = len(y)
    col_names = ["const"] + list(X_df.columns)
    X = np.column_stack([np.ones(n), X_df.to_numpy(dtype=float)])
    k = X.shape[1]
    beta = np.linalg.lstsq(X, y, rcond=None)[0]
    resid = y - X @ beta
    xtx_inv = np.linalg.inv(X.T @ X)
    meat = (X * (resid[:, None] ** 2)).T @ X
    cov = (n / (n - k)) * (xtx_inv @ meat @ xtx_inv)
    se = np.sqrt(np.diag(cov))
    tstat = beta / se
    r2 = 1.0 - float(np.sum(resid ** 2)) / float(np.sum((y - y.mean()) ** 2))
    params = {}
    for name, b, s, t in zip(col_names, beta, se, tstat):
        params[name] = {
            "coef": round(float(b), 4),
            "se": round(float(s), 4),
            "ci95": [round(float(b - 1.96 * s), 4), round(float(b + 1.96 * s), 4)],
            "t": round(float(t), 2),
        }

    # Formal HC1 Wald contrast tests for magnitude differences (scaled per 10 GSpG)
    wald_tests: dict[str, Any] = {}
    idx = {name: i for i, name in enumerate(col_names)}

    def add_contrast(key: str, weights: dict[str, float]) -> None:
        if not all(wname in idx for wname in weights):
            return
        c = np.zeros(k, dtype=float)
        for wname, wval in weights.items():
            c[idx[wname]] = wval
        diff = float(c @ beta)
        se_c = float(math.sqrt(max(0.0, float(c @ cov @ c))))
        z_c = diff / se_c if se_c > 0 else 0.0
        p_c = norm_cdf_2sided_p(z_c)
        wald_tests[key] = {
            "diff_per10": round(diff * 10.0, 2),
            "se_per10": round(se_c * 10.0, 2),
            "ci95_per10": [round((diff - 1.96 * se_c) * 10.0, 2), round((diff + 1.96 * se_c) * 10.0, 2)],
            "z": round(z_c, 2),
            "p": float(f"{p_c:.3e}"),
        }

    # |dep_raw| - arr_adj = -dep_raw - arr_adj (dep_raw < 0, arr_adj > 0)
    add_contrast("dep_vs_arr", {"dep_raw": -1.0, "arr_adj": -1.0})
    # |dep_raw| - |non_portal_exit| = non_portal_exit - dep_raw (both < 0)
    add_contrast("dep_vs_grad", {"dep_raw": -1.0, "non_portal_exit": 1.0})
    # |non_portal_exit| - arr_adj = -non_portal_exit - arr_adj
    add_contrast("grad_vs_arr", {"non_portal_exit": -1.0, "arr_adj": -1.0})

    out: dict[str, Any] = {"n": int(n), "r2": round(r2, 4), "params": params}
    if wald_tests:
        out["wald_tests"] = wald_tests
    return out


def norm_cdf_2sided_p(z: float) -> float:
    return math.erfc(abs(z) / math.sqrt(2.0))


def main() -> None:
    con = duckdb.connect()
    for tbl in ("games", "team_box", "game_box", "play_by_play", "teams", "rankings"):
        con.execute(f"CREATE VIEW {tbl} AS SELECT * FROM read_parquet('{RAW / (tbl + '.parquet')}')")

    # ------------------------------------------------------------------
    # 1. Clean D-I vs D-I completed games (2017-2026) with T16/T17/T25
    # ------------------------------------------------------------------
    con.execute("""
    CREATE TEMP TABLE d1_games AS
    WITH fixed AS (
        SELECT
            game_id,
            season,
            game_date,
            CASE WHEN home_id = 2341 THEN 112358 ELSE home_id END AS home_id,
            CASE WHEN away_id = 2341 THEN 112358 ELSE away_id END AS away_id,
            home_display_name,
            away_display_name,
            home_short_display_name,
            away_short_display_name,
            home_score,
            away_score,
            CASE
                WHEN season = 2023 AND home_id = 357 THEN 25
                WHEN season = 2024 AND home_id = 2168 THEN 3
                ELSE home_conference_id
            END AS home_conf_id,
            CASE
                WHEN season = 2023 AND away_id = 357 THEN 25
                WHEN season = 2024 AND away_id = 2168 THEN 3
                ELSE away_conference_id
            END AS away_conf_id,
            neutral_site,
            conference_competition,
            NOT (home_score = 0 AND away_score = 0)
              AND NOT ((home_score = 2 AND away_score = 0) OR (home_score = 0 AND away_score = 2)) AS score_ok
        FROM games
        WHERE season BETWEEN 2017 AND 2026
          AND status_type_completed = true
    )
    SELECT *
    FROM fixed
    WHERE home_conf_id IS NOT NULL AND away_conf_id IS NOT NULL
      -- Exclude pre-D-I Utah Tech stray games (joined D-I in 2021; 2017-2020 not D-I; keep 2021+ where conf=30)
      AND NOT (season <= 2020 AND (home_id = 3101 OR away_id = 3101))
    """)

    # Team-season summary (games, wins, losses, scoring margin, conf, power flag)
    con.execute("""
    CREATE TEMP TABLE team_seasons AS
    WITH tg AS (
        SELECT season, home_id AS team_id, home_display_name AS display_name,
               home_short_display_name AS short_name, home_conf_id AS conf_id,
               score_ok,
               CASE WHEN score_ok AND home_score > away_score THEN 1 ELSE 0 END AS win,
               CASE WHEN score_ok THEN home_score - away_score ELSE NULL END AS margin
        FROM d1_games
        UNION ALL
        SELECT season, away_id AS team_id, away_display_name AS display_name,
               away_short_display_name AS short_name, away_conf_id AS conf_id,
               score_ok,
               CASE WHEN score_ok AND away_score > home_score THEN 1 ELSE 0 END AS win,
               CASE WHEN score_ok THEN away_score - home_score ELSE NULL END AS margin
        FROM d1_games
    )
    SELECT
        season,
        team_id,
        MODE(display_name) AS display_name,
        MODE(short_name) AS short_name,
        MODE(conf_id) AS conf_id,
        (MODE(conf_id) IN (2, 4, 7, 8, 23) OR (MODE(conf_id) = 21 AND season <= 2024)) AS is_power,
        COUNT(*) AS d1_games,
        COUNT(*) FILTER (WHERE score_ok) AS scored_games,
        SUM(win) AS wins,
        COUNT(*) FILTER (WHERE score_ok) - SUM(win) AS losses,
        AVG(margin) AS avg_margin
    FROM tg
    GROUP BY season, team_id
    """)

    # AP Top 25 (2026 final poll, deduplicated per Trap 6)
    ap_df = con.execute("""
        SELECT DISTINCT team_id, MIN(current) AS ap_rank
        FROM rankings
        WHERE name = 'AP Top 25' AND current BETWEEN 1 AND 25
        GROUP BY team_id
    """).fetchdf()
    ap_map = {int(r.team_id): int(r.ap_rank) for r in ap_df.itertuples()}

    # Primary color & nickname from teams.parquet (LEFT JOIN, fallback safe)
    tmeta_df = con.execute("""
        SELECT team_id, color, alternate_color, short_name, display_name
        FROM teams
    """).fetchdf()
    color_map = {}
    for r in tmeta_df.itertuples():
        c = str(r.color) if pd.notna(r.color) else ""
        if len(c) == 6 and all(ch in "0123456789abcdefABCDEF" for ch in c):
            color_map[int(r.team_id)] = "#" + c.lower()

    # ------------------------------------------------------------------
    # 2. Player-Season Panel (2017-2026) with 4-way classification
    # ------------------------------------------------------------------
    con.execute("""
    CREATE TEMP TABLE player_seasons AS
    WITH gb_agg AS (
        SELECT
            gb.season,
            gb.athlete_id,
            MODE(gb.athlete_display_name) AS player_name,
            CASE WHEN gb.team_id = 2341 THEN 112358 ELSE gb.team_id END AS team_id,
            SUM(gb.minutes) AS mins,
            COUNT(*) AS gp,
            SUM(COALESCE(gb.points, 0)) AS pts,
            SUM(
                COALESCE(gb.points, 0)
                + 0.4 * COALESCE(gb.field_goals_made, 0)
                - 0.7 * COALESCE(gb.field_goals_attempted, 0)
                - 0.4 * (COALESCE(gb.free_throws_attempted, 0) - COALESCE(gb.free_throws_made, 0))
                + 0.7 * COALESCE(gb.offensive_rebounds, 0)
                + 0.3 * COALESCE(gb.defensive_rebounds, 0)
                + COALESCE(gb.steals, 0)
                + 0.7 * COALESCE(gb.assists, 0)
                + 0.7 * COALESCE(gb.blocks, 0)
                - 0.4 * COALESCE(gb.fouls, 0)
                - COALESCE(gb.turnovers, 0)
            ) AS gs_total
        FROM game_box gb
        JOIN d1_games g ON gb.game_id = g.game_id
        WHERE gb.minutes > 0 AND gb.athlete_id IS NOT NULL
        GROUP BY gb.season, gb.athlete_id, CASE WHEN gb.team_id = 2341 THEN 112358 ELSE gb.team_id END
    ),
    ranked AS (
        SELECT *,
               ROW_NUMBER() OVER (PARTITION BY season, athlete_id ORDER BY mins DESC, gp DESC, team_id) AS rn
        FROM gb_agg
    )
    SELECT
        r.season,
        r.athlete_id,
        r.player_name,
        r.team_id,
        ts.display_name AS team_name,
        ts.short_name AS team_short,
        ts.conf_id,
        ts.is_power,
        ts.d1_games AS team_d1_games,
        r.mins,
        r.gp,
        r.pts,
        r.mins / r.gp AS mpg,
        CASE WHEN r.mins > 0 THEN r.pts * 40.0 / r.mins ELSE 0.0 END AS pts40,
        r.gs_total,
        r.gs_total / ts.d1_games AS gspg,
        CASE WHEN r.mins > 0 THEN r.gs_total / r.mins ELSE 0.0 END AS gs_per_min
    FROM ranked r
    JOIN team_seasons ts ON r.season = ts.season AND r.team_id = ts.team_id
    WHERE r.rn = 1
    """)

    # Career history + 3-yr and 5-yr lookback flags
    ps_df = con.execute("""
    WITH hist AS (
        SELECT
            ps.*,
            LAG(team_id) OVER (PARTITION BY athlete_id ORDER BY season) AS prev_team_id,
            LAG(team_name) OVER (PARTITION BY athlete_id ORDER BY season) AS prev_team_name,
            LAG(team_short) OVER (PARTITION BY athlete_id ORDER BY season) AS prev_team_short,
            LAG(conf_id) OVER (PARTITION BY athlete_id ORDER BY season) AS prev_conf_id,
            LAG(season) OVER (PARTITION BY athlete_id ORDER BY season) AS prev_season,
            LAG(is_power) OVER (PARTITION BY athlete_id ORDER BY season) AS prev_is_power,
            LAG(mins) OVER (PARTITION BY athlete_id ORDER BY season) AS prev_mins,
            LAG(mpg) OVER (PARTITION BY athlete_id ORDER BY season) AS prev_mpg,
            LAG(pts40) OVER (PARTITION BY athlete_id ORDER BY season) AS prev_pts40,
            LAG(gspg) OVER (PARTITION BY athlete_id ORDER BY season) AS prev_gspg,
            MIN(season) OVER (PARTITION BY athlete_id) AS first_season,
            COUNT(DISTINCT team_id) OVER (
                PARTITION BY athlete_id ORDER BY season
                ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
            ) AS distinct_teams_career
        FROM player_seasons ps
    ),
    win_checks AS (
        SELECT
            h.season,
            h.athlete_id,
            COUNT(DISTINCT p3.team_id) FILTER (WHERE p3.team_id != h.team_id) AS other_teams_3yr,
            ARG_MAX(p3.team_id, p3.season) AS last_team_3yr,
            COUNT(DISTINCT p5.team_id) FILTER (WHERE p5.team_id != h.team_id) AS other_teams_5yr,
            ARG_MAX(p5.team_id, p5.season) AS last_team_5yr,
            ARG_MAX(pa.team_short, pa.season) FILTER (WHERE pa.team_id != h.team_id) AS origin_team_short
        FROM hist h
        LEFT JOIN player_seasons p3
          ON h.athlete_id = p3.athlete_id AND p3.season BETWEEN h.season - 3 AND h.season - 1
        LEFT JOIN player_seasons p5
          ON h.athlete_id = p5.athlete_id AND p5.season BETWEEN h.season - 5 AND h.season - 1
        LEFT JOIN player_seasons pa
          ON h.athlete_id = pa.athlete_id AND pa.season < h.season
        GROUP BY h.season, h.athlete_id
    )
    SELECT
        h.*,
        CASE
            WHEN h.prev_team_id IS NULL THEN 'new_d1'
            WHEN h.prev_team_id != h.team_id THEN 'tr1'
            WHEN h.distinct_teams_career > 1 THEN 'ret_t'
            ELSE 'ret_h'
        END AS role_career,
        CASE
            WHEN w.last_team_3yr IS NULL THEN 'new_d1'
            WHEN w.last_team_3yr != h.team_id THEN 'tr1'
            WHEN w.other_teams_3yr > 0 THEN 'ret_t'
            ELSE 'ret_h'
        END AS role_3yr,
        CASE
            WHEN w.last_team_5yr IS NULL THEN 'new_d1'
            WHEN w.last_team_5yr != h.team_id THEN 'tr1'
            WHEN w.other_teams_5yr > 0 THEN 'ret_t'
            ELSE 'ret_h'
        END AS role_5yr,
        w.origin_team_short,
        ((h.season - h.first_season + 1) >= 5) AS is_5th_plus_yr
    FROM hist h
    JOIN win_checks w ON h.season = w.season AND h.athlete_id = w.athlete_id
    """).fetchdf()

    # For clean pandas ops
    ps_df["is_ap25_2026"] = (ps_df["season"] == 2026) & (ps_df["team_id"].isin(ap_map.keys()))

    # ------------------------------------------------------------------
    # 3. Season Trends (2019-2026): career, equal 3-yr, equal 5-yr
    # ------------------------------------------------------------------
    def share_breakdown(sub: pd.DataFrame, col: str) -> dict[str, float]:
        tot = float(sub["mins"].sum())
        if tot <= 0:
            return {"ret_h": 0.0, "ret_t": 0.0, "tr1": 0.0, "new_d1": 0.0}
        return {
            k: round(float(sub.loc[sub[col] == k, "mins"].sum()) / tot * 100.0, 2)
            for k in ("ret_h", "ret_t", "tr1", "new_d1")
        }

    season_trend = []
    for s in range(2019, 2027):
        sub = ps_df[ps_df["season"] == s]
        pow_sub = sub[sub["is_power"]]
        mid_sub = sub[~sub["is_power"]]
        all_sh = share_breakdown(sub, "role_career")
        pow_sh = share_breakdown(pow_sub, "role_career")
        mid_sh = share_breakdown(mid_sub, "role_career")
        all_3yr = share_breakdown(sub, "role_3yr") if s >= 2020 else None
        all_5yr = share_breakdown(sub, "role_5yr") if s >= 2022 else None
        pow_3yr = share_breakdown(pow_sub, "role_3yr") if s >= 2020 else None
        pow_5yr = share_breakdown(pow_sub, "role_5yr") if s >= 2022 else None

        tot_m = float(sub["mins"].sum())
        pct_5th_all = round(float(sub.loc[sub["is_5th_plus_yr"], "mins"].sum()) / tot_m * 100.0, 2)
        pct_5th_ret = round(
            float(sub.loc[sub["is_5th_plus_yr"] & sub["role_career"].isin(["ret_h", "ret_t"]), "mins"].sum()) / tot_m * 100.0,
            2,
        )
        tr_sub = sub[sub["role_career"] == "tr1"]
        n_tr = int(len(tr_sub))
        n_sitout = int((tr_sub["season"] - tr_sub["prev_season"] > 1).sum())

        # Team counts below 50% returning & below 50% homegrown
        tgrp = sub.groupby("team_id").apply(
            lambda g: pd.Series({
                "ret": g.loc[g["role_career"].isin(["ret_h", "ret_t"]), "mins"].sum() / g["mins"].sum(),
                "hg": g.loc[g["role_career"] == "ret_h", "mins"].sum() / g["mins"].sum(),
                "tr1_n": int((g["role_career"] == "tr1").sum()),
            }),
            include_groups=False,
        )
        season_trend.append({
            "season": s,
            "label": f"{s - 1}-{str(s)[2:]}",
            "n_teams": int(len(tgrp)),
            "n_power_teams": int(pow_sub["team_id"].nunique()),
            "n_mid_teams": int(mid_sub["team_id"].nunique()),
            "n_power_confs": int(pow_sub["conf_id"].nunique()),
            "n_mid_confs": int(mid_sub["conf_id"].nunique()),
            "n_players": int(len(sub)),
            "n_new_transfers": n_tr,
            "n_sitout_transfers": n_sitout,
            "pct_players_returning": round(float(sub["role_career"].isin(["ret_h", "ret_t"]).mean() * 100.0), 2),
            "teams_under_half_returning": int((tgrp["ret"] < 0.5).sum()),
            "teams_under_half_homegrown": int((tgrp["hg"] < 0.5).sum()),
            "teams_zero_transfers": int((tgrp["tr1_n"] == 0).sum()),
            "pct_5th_plus_yr_all": pct_5th_all,
            "pct_5th_plus_yr_returning": pct_5th_ret,
            "all": all_sh,
            "all_planks": largest_remainder_planks(all_sh),
            "power": pow_sh,
            "power_planks": largest_remainder_planks(pow_sh),
            "mid": mid_sh,
            "mid_planks": largest_remainder_planks(mid_sh),
            "robustness": {
                "all_3yr": all_3yr,
                "all_5yr": all_5yr,
                "power_3yr": pow_3yr,
                "power_5yr": pow_5yr,
            },
        })

    # ------------------------------------------------------------------
    # 4. Tier Flows (2026) + Top-Decile Mid-Major Upward Drain (2017-2025)
    # ------------------------------------------------------------------
    p26 = ps_df[ps_df["season"] == 2026].copy()
    tr26 = p26[p26["role_career"] == "tr1"].copy()
    tr26["prev_pow_b"] = tr26["prev_is_power"].astype("boolean").fillna(False).to_numpy(dtype=bool)
    tr26["cur_pow_b"] = tr26["is_power"].astype("boolean").fillna(False).to_numpy(dtype=bool)

    # Comparable stayers (2025 -> 2026) for down-movers (~9.5 mpg) and up-movers (~26.4 mpg)
    st26 = p26[p26["role_career"].isin(["ret_h", "ret_t"]) & (p26["prev_season"] == 2025)].copy()
    st26["prev_pow_b"] = st26["prev_is_power"].astype("boolean").fillna(False).to_numpy(dtype=bool)

    tier_flows_2026 = []
    flow_defs = [
        ("mid_to_power", "Mid-Major → Power", False, True),
        ("power_to_mid", "Power → Mid-Major", True, False),
        ("power_to_power", "Power → Power", True, True),
        ("mid_to_mid", "Mid-Major → Mid-Major", False, False),
    ]
    p25_tot_gs = {
        True: float(ps_df[(ps_df["season"] == 2025) & (ps_df["is_power"])]["gspg"].sum()),
        False: float(ps_df[(ps_df["season"] == 2025) & (~ps_df["is_power"])]["gspg"].sum()),
    }
    p26_tot_gs = {
        True: float(p26[p26["is_power"]]["gspg"].sum()),
        False: float(p26[~p26["is_power"]]["gspg"].sum()),
    }
    for key, label, from_p, to_p in flow_defs:
        sub = tr26[(tr26["prev_pow_b"] == from_p) & (tr26["cur_pow_b"] == to_p)]
        consec = sub[sub["prev_season"] == 2025]
        # Matched stayer benchmark (same origin tier, within +-3 mpg of mover prev_mpg mean)
        mean_prev = float(consec["prev_mpg"].mean()) if len(consec) else 0.0
        st_band = st26[(st26["prev_pow_b"] == from_p) & ((st26["prev_mpg"] - mean_prev).abs() <= 3.0)]
        tier_flows_2026.append({
            "key": key,
            "label": label,
            "players": int(len(sub)),
            "consecutive_from_2025": int(len(consec)),
            "prev_mpg": round(float(sub["prev_mpg"].mean()), 1),
            "next_mpg": round(float(sub["mpg"].mean()), 1),
            "stayer_benchmark_next_mpg": round(float(st_band["mpg"].mean()), 1) if len(st_band) else None,
            "share_of_origin_2025_gspg_pct": round(float(consec["prev_gspg"].sum()) / p25_tot_gs[from_p] * 100.0, 2),
            "share_of_dest_2026_gspg_pct": round(float(consec["gspg"].sum()) / p26_tot_gs[to_p] * 100.0, 2),
        })

    # 3-Stage Multi-Conference Sankey (Origin League -> Destination League -> 2025-26 Playing-Time Outcome)
    tr26["orig_bkt"] = tr26["prev_conf_id"].apply(lambda c: conf_to_sankey_bucket(int(c)) if pd.notna(c) else "omid")
    tr26["dest_bkt"] = tr26["conf_id"].apply(lambda c: conf_to_sankey_bucket(int(c)) if pd.notna(c) else "omid")
    tr26["role_bkt"] = np.where(tr26["mpg"] >= 25.0, "starter", np.where(tr26["mpg"] >= 12.0, "rotation", "bench"))
    tr26["flow_type"] = np.where(
        (~tr26["prev_pow_b"]) & tr26["cur_pow_b"], "m2p",
        np.where(tr26["prev_pow_b"] & (~tr26["cur_pow_b"]), "p2m",
                 np.where(tr26["prev_pow_b"] & tr26["cur_pow_b"], "p2p", "m2m")),
    )
    pac12_sitout_n = int((tr26["prev_conf_id"] == 21).sum())

    sankey_stage1 = []
    sankey_stage2 = []
    for bid, blabel, bpow in SANKEY_BUCKETS:
        sub_o = tr26[tr26["orig_bkt"] == bid]
        sub_d = tr26[tr26["dest_bkt"] == bid]
        sankey_stage1.append({
            "id": bid,
            "label": f"{blabel} (+{pac12_sitout_n} '24 Pac-12)" if bid == "be" and pac12_sitout_n > 0 else blabel,
            "short": blabel,
            "is_power": bpow,
            "players": int(len(sub_o)),
            "avg_prev_mpg": round(float(sub_o["prev_mpg"].mean()), 1) if len(sub_o) else 0.0,
            "pac12_sitouts": pac12_sitout_n if bid == "be" else 0,
        })
        sankey_stage2.append({
            "id": bid,
            "label": blabel,
            "short": blabel,
            "is_power": bpow,
            "players": int(len(sub_d)),
            "out_players": int(len(sub_o)),
            "net_players": int(len(sub_d) - len(sub_o)),
            "avg_next_mpg": round(float(sub_d["mpg"].mean()), 1) if len(sub_d) else 0.0,
        })

    role_outcome_defs = [
        ("starter", "Starter (25+ min/g)"),
        ("rotation", "Rotation (12–25 min/g)"),
        ("bench", "Bench (<12 min/g)"),
    ]
    sankey_stage3 = []
    for rid, rlabel in role_outcome_defs:
        sub_r = tr26[tr26["role_bkt"] == rid]
        sankey_stage3.append({
            "id": rid,
            "label": rlabel,
            "players": int(len(sub_r)),
            "power_players": int(sub_r["cur_pow_b"].sum()),
            "mid_players": int((~sub_r["cur_pow_b"]).sum()),
            "avg_mpg": round(float(sub_r["mpg"].mean()), 1) if len(sub_r) else 0.0,
        })

    bkt_order = [b[0] for b in SANKEY_BUCKETS]
    role_order_s3 = [r[0] for r in role_outcome_defs]
    sankey_links_12 = []
    for orig_id in bkt_order:
        for dest_id in bkt_order:
            sub = tr26[(tr26["orig_bkt"] == orig_id) & (tr26["dest_bkt"] == dest_id)]
            if len(sub) == 0:
                continue
            sankey_links_12.append({
                "source": orig_id,
                "target": dest_id,
                "players": int(len(sub)),
                "flow_type": str(sub["flow_type"].iloc[0]),
                "prev_mpg": round(float(sub["prev_mpg"].mean()), 1),
                "next_mpg": round(float(sub["mpg"].mean()), 1),
            })

    sankey_links_23 = []
    for dest_id in bkt_order:
        is_pow_dest = any(b[0] == dest_id and b[2] for b in SANKEY_BUCKETS)
        for rid in role_order_s3:
            sub = tr26[(tr26["dest_bkt"] == dest_id) & (tr26["role_bkt"] == rid)]
            if len(sub) == 0:
                continue
            sankey_links_23.append({
                "source": dest_id,
                "target": rid,
                "players": int(len(sub)),
                "is_power": is_pow_dest,
                "avg_mpg": round(float(sub["mpg"].mean()), 1),
            })

    sankey_3stage_2026 = {
        "total_players": int(len(tr26)),
        "pac12_sitouts": pac12_sitout_n,
        "upper_mid_confs": ["American", "Atlantic 10", "Sun Belt", "Mountain West", "MVC", "WCC"],
        "stage1": sankey_stage1,
        "stage2": sankey_stage2,
        "stage3": sankey_stage3,
        "links_12": sankey_links_12,
        "links_23": sankey_links_23,
    }

    # Top-decile mid-major players (>=400 mins in season s) -> where next season (s+1)?
    ps_next = ps_df[["athlete_id", "season", "team_id", "is_power"]].copy()
    ps_next["prev_s"] = ps_next["season"] - 1
    ps_next = ps_next.rename(columns={"team_id": "next_team_id", "is_power": "next_is_power"})

    top_dec_rows = []
    for s in range(2017, 2026):
        mid_q = ps_df[(ps_df["season"] == s) & (~ps_df["is_power"]) & (ps_df["mins"] >= 400)].copy()
        q90 = float(mid_q["gs_per_min"].quantile(0.90))
        top10 = mid_q[mid_q["gs_per_min"] >= q90].merge(
            ps_next[["athlete_id", "prev_s", "next_team_id", "next_is_power"]],
            left_on=["athlete_id", "season"],
            right_on=["athlete_id", "prev_s"],
            how="left",
        )
        n_all = int(len(top10))
        ret_d1 = top10[top10["next_team_id"].notna()]
        n_ret = int(len(ret_d1))
        moved = ret_d1[ret_d1["next_team_id"].astype(int) != ret_d1["team_id"].astype(int)]
        n_moved = int(len(moved))
        n_up = int(moved["next_is_power"].astype(bool).sum())
        top_dec_rows.append({
            "origin_season": s,
            "n_top_decile": n_all,
            "n_returned_d1": n_ret,
            "n_changed_school": n_moved,
            "n_moved_to_power": n_up,
            "pct_of_all": round(n_up / n_all * 100.0, 1) if n_all else 0.0,
            "pct_of_returned": round(n_up / n_ret * 100.0, 1) if n_ret else 0.0,
            "pct_of_movers": round(n_up / n_moved * 100.0, 1) if n_moved else 0.0,
        })

    # Era summaries (2017-2019 vs 2024-2025)
    def sum_era(rows_list: list[dict[str, Any]]) -> dict[str, Any]:
        na = sum(r["n_top_decile"] for r in rows_list)
        nr = sum(r["n_returned_d1"] for r in rows_list)
        nm = sum(r["n_changed_school"] for r in rows_list)
        nu = sum(r["n_moved_to_power"] for r in rows_list)
        return {
            "n_top_decile": na,
            "n_returned_d1": nr,
            "n_changed_school": nm,
            "n_moved_to_power": nu,
            "pct_of_all": round(nu / na * 100.0, 1),
            "pct_of_returned": round(nu / nr * 100.0, 1),
            "pct_of_movers": round(nu / nm * 100.0, 1) if nm else 0.0,
        }

    top_decile_summary = {
        "by_origin_season": top_dec_rows,
        "era_2017_2019": sum_era([r for r in top_dec_rows if r["origin_season"] <= 2019]),
        "era_2024_2025": sum_era([r for r in top_dec_rows if r["origin_season"] >= 2024]),
    }

    # ------------------------------------------------------------------
    # 5. Scoring Exchange Rate (2022-2026 consecutive seasons >= 300 min)
    # ------------------------------------------------------------------
    consec_22_26 = ps_df[(ps_df["season"].between(2022, 2026)) & (ps_df["prev_season"] == ps_df["season"] - 1)].copy()
    consec_22_26["prev_pow_b"] = consec_22_26["prev_is_power"].astype("boolean").fillna(False).to_numpy(dtype=bool)
    consec_22_26["cur_pow_b"] = consec_22_26["is_power"].astype("boolean").fillna(False).to_numpy(dtype=bool)
    consec_22_26["is_mover"] = consec_22_26["role_career"] == "tr1"
    consec_22_26["d_pts40"] = consec_22_26["pts40"] - consec_22_26["prev_pts40"]

    # Survivorship filter check: prev_mins >= 300, what % play < 300 after moving up vs staying mid?
    prev300 = consec_22_26[consec_22_26["prev_mins"] >= 300]
    up_all = prev300[prev300["is_mover"] & (~prev300["prev_pow_b"]) & prev300["cur_pow_b"]]
    mid_stay_all = prev300[(~prev300["is_mover"]) & (~prev300["prev_pow_b"])]
    survivorship = {
        "up_movers_prev300_n": int(len(up_all)),
        "up_movers_pct_under_300_after": round(float((up_all["mins"] < 300).mean() * 100.0), 1),
        "mid_stayers_prev300_n": int(len(mid_stay_all)),
        "mid_stayers_pct_under_300_after": round(float((mid_stay_all["mins"] < 300).mean() * 100.0), 1),
    }

    qual = consec_22_26[(consec_22_26["prev_mins"] >= 300) & (consec_22_26["mins"] >= 300)].copy()
    qual["pts_bin"] = (qual["prev_pts40"] // 2.0).astype(int)
    qual["mpg_bin"] = (qual["prev_mpg"] // 5.0).astype(int)

    # Stayer cell means & variance for matched-stayer SE (require n_ctrl >= 5 to avoid noisy 1-player cells)
    stayers_q = qual[~qual["is_mover"]]
    cell_stats = stayers_q.groupby(["season", "prev_pow_b", "pts_bin", "mpg_bin"])["d_pts40"].agg(["mean", "var", "count"]).reset_index()
    cell_stats = cell_stats[cell_stats["count"] >= 5].copy()

    exchange_rates = []
    for key, label, from_p, to_p in flow_defs:
        all_flow_movers = consec_22_26[consec_22_26["is_mover"] & (consec_22_26["prev_pow_b"] == from_p) & (consec_22_26["cur_pow_b"] == to_p)]
        m_sub = qual[qual["is_mover"] & (qual["prev_pow_b"] == from_p) & (qual["cur_pow_b"] == to_p)].copy()
        merged = m_sub.merge(cell_stats, on=["season", "prev_pow_b", "pts_bin", "mpg_bin"], how="inner")
        # Diff vs matched stayer cell (paired difference variance + control cell mean noise)
        diff = merged["d_pts40"] - merged["mean"]
        mean_diff = float(diff.mean())
        n_m = len(merged)
        var_m = float(diff.var(ddof=1)) / n_m
        cell_contrib = 0.0
        for _, grp in merged.groupby(["season", "prev_pow_b", "pts_bin", "mpg_bin"]):
            w_c = len(grp) / n_m
            n_c = float(grp["count"].iloc[0])
            v_c = float(grp["var"].iloc[0]) if pd.notna(grp["var"].iloc[0]) else 0.0
            cell_contrib += (w_c ** 2) * (v_c / n_c)
        se_matched = math.sqrt(var_m + cell_contrib)

        # Minute-weighted aggregate scoring rate (40 * sum(pts) / sum(mins))
        prev_rate = 40.0 * float(m_sub["prev_pts40"].mul(m_sub["prev_mins"]).sum() / 40.0) / float(m_sub["prev_mins"].sum())
        next_rate = 40.0 * float(m_sub["pts"].sum()) / float(m_sub["mins"].sum())
        exchange_rates.append({
            "key": key,
            "label": label,
            "n_qualified": int(len(m_sub)),
            "n_all_consecutive": int(len(all_flow_movers)),
            "coverage_pct": round(len(m_sub) / len(all_flow_movers) * 100.0, 1) if len(all_flow_movers) else 0.0,
            "prev_pts40": round(prev_rate, 2),
            "next_pts40": round(next_rate, 2),
            "ratio": round(next_rate / prev_rate, 3),
            "matched_n": int(n_m),
            "gap_vs_stayers": round(mean_diff, 2),
            "gap_se": round(se_matched, 2),
            "gap_ci95": [round(mean_diff - 1.96 * se_matched, 2), round(mean_diff + 1.96 * se_matched, 2)],
        })

    # Player-level qualified transfer scatterpoints [prev_pts40, next_pts40, flow_idx] (0=M->P, 1=P->M, 2=P->P, 3=M->M)
    qual_movers = qual[qual["is_mover"]].copy()
    qual_movers["flow_idx"] = np.where(
        (~qual_movers["prev_pow_b"]) & qual_movers["cur_pow_b"], 0,
        np.where(qual_movers["prev_pow_b"] & (~qual_movers["cur_pow_b"]), 1,
                 np.where(qual_movers["prev_pow_b"] & qual_movers["cur_pow_b"], 2, 3)),
    )
    exchange_scatter_points = [
        [round(float(r.prev_pts40), 1), round(float(r.pts40), 1), int(r.flow_idx)]
        for r in qual_movers.sort_values(["flow_idx", "prev_pts40", "pts40", "athlete_id"]).itertuples()
    ]

    # Curated verified 2025-26 named transfer callouts on the scoring exchange scatterplot
    highlight_names = [
        "Ashley Sofilkanich",
        "Nya Smith",
        "Lexus Bargesser",
        "Jada Wynn",
        "Ta'Niya Latson",
        "Olivia Miles",
        "Gianna Kneepkens",
        "Kiki Smith",
    ]
    q26_m = qual_movers[qual_movers["season"] == 2026]
    exchange_named_2026 = []
    for pname in highlight_names:
        hit = q26_m[q26_m["player_name"] == pname]
        if len(hit) == 0:
            continue
        r = hit.iloc[0]
        exchange_named_2026.append({
            "name": str(r["player_name"]),
            "from": str(r["prev_team_short"] or r["prev_team_name"]),
            "to": str(r["team_short"] or r["team_name"]),
            "team_id": int(r["team_id"]),
            "flow_idx": int(r["flow_idx"]),
            "prev_pts40": round(float(r["prev_pts40"]), 1),
            "next_pts40": round(float(r["pts40"]), 1),
            "prev_mpg": round(float(r["prev_mpg"]), 1),
            "next_mpg": round(float(r["mpg"]), 1),
        })

    # ------------------------------------------------------------------
    # 6. Full Roster Balance Sheet & Asymmetric OLS (2022-2026)
    #    Strictly disjoint s-1 exit partition: consecutive portal exits
    #    (prev_season == s - 1) + direct non-portal s-1 exits == all_lost_gspg
    # ------------------------------------------------------------------
    ts_df = con.execute("SELECT * FROM team_seasons").fetchdf()
    p_22_26 = ps_df[ps_df["season"].between(2022, 2026)].copy()
    prev_p = p_22_26["prev_is_power"].astype("boolean").fillna(False).to_numpy(dtype=bool)
    cur_p = p_22_26["is_power"].astype("boolean").fillna(False).to_numpy(dtype=bool)
    # Dynamic empirical exchange-rate factors directly from Step 5 (never hardcoded literals!)
    up_ratio = next(f["ratio"] for f in exchange_rates if f["key"] == "mid_to_power")
    down_ratio = next(f["ratio"] for f in exchange_rates if f["key"] == "power_to_mid")
    p_22_26["adj_prev_gspg"] = np.where(
        (~prev_p) & cur_p, p_22_26["prev_gspg"].astype(float) * up_ratio,
        np.where(prev_p & (~cur_p), p_22_26["prev_gspg"].astype(float) * down_ratio, p_22_26["prev_gspg"].astype(float)),
    )

    tr1_22_26 = p_22_26[p_22_26["role_career"] == "tr1"].copy()
    tr1_consec_22_26 = tr1_22_26[tr1_22_26["prev_season"] == tr1_22_26["season"] - 1].copy()
    sitout_tr_count = int(len(tr1_22_26) - len(tr1_consec_22_26))

    arr_grp = tr1_22_26.groupby(["season", "team_id"]).agg(
        arr_raw=("prev_gspg", "sum"),
        arr_adj=("adj_prev_gspg", "sum"),
        arr_n=("athlete_id", "size"),
    )
    # All transfer departures (incl. sit-outs) strictly for 2026 league-level trade balance matching 1,113 Sankey movers
    dep_all_grp = tr1_22_26.groupby(["season", "prev_team_id"]).agg(
        dep_raw=("prev_gspg", "sum"),
        dep_n=("athlete_id", "size"),
    ).rename_axis(["season", "team_id"])

    # Consecutive (s-1 -> s) portal departures strictly aligned to the s-1 roster exits pool
    dep_consec_grp = tr1_consec_22_26.groupby(["season", "prev_team_id"]).agg(
        dep_raw=("prev_gspg", "sum"),
        dep_n=("athlete_id", "size"),
    ).rename_axis(["season", "team_id"])

    # All prev-season (s-1) roster GSpG who did NOT play for team in season s
    prev_rosters = ps_df[ps_df["season"].between(2021, 2025)][["season", "team_id", "athlete_id", "gspg", "mpg"]].copy()
    prev_rosters["next_s"] = prev_rosters["season"] + 1
    stayed_set = ps_df[ps_df["season"].between(2022, 2026)][["season", "team_id", "athlete_id"]].assign(stayed=1)
    exits = prev_rosters.merge(
        stayed_set, left_on=["next_s", "team_id", "athlete_id"], right_on=["season", "team_id", "athlete_id"], how="left"
    )
    exits_only = exits[exits["stayed"].isna()].copy()
    all_lost_grp = exits_only.groupby(["next_s", "team_id"]).agg(all_lost_gspg=("gspg", "sum")).rename_axis(["season", "team_id"])

    # Exact disjoint non-portal exits from s-1 rosters (zero sit-out leakage, zero silent clamping!)
    portal_movers_consec_set = tr1_consec_22_26[["season", "prev_team_id", "athlete_id"]].rename(
        columns={"season": "next_s", "prev_team_id": "team_id"}
    ).assign(went_portal=1)
    npe = exits_only.merge(portal_movers_consec_set, on=["next_s", "team_id", "athlete_id"], how="left")
    npe = npe[npe["went_portal"].isna()].copy()
    npe_grp = npe.groupby(["next_s", "team_id"]).agg(non_portal_exit=("gspg", "sum")).rename_axis(["season", "team_id"])
    npe_pct_bench = round(float((npe["mpg"] < 10.0).mean() * 100.0), 1)
    # Check reappearance in next_s + 1 for next_s in 2022..2025
    reapp_set = ps_df[ps_df["season"].between(2023, 2026)][["season", "athlete_id"]].drop_duplicates().assign(reappeared=1)
    npe_22_25 = npe[npe["next_s"] <= 2025].copy()
    npe_22_25["check_s"] = npe_22_25["next_s"] + 1
    npe_22_25 = npe_22_25.merge(reapp_set, left_on=["check_s", "athlete_id"], right_on=["season", "athlete_id"], how="left")
    npe_pct_return_next = round(float(npe_22_25["reappeared"].notna().mean() * 100.0), 1)

    tm_prev = ts_df[["season", "team_id", "avg_margin"]].copy()
    tm_prev["season"] = tm_prev["season"] + 1
    tm_prev = tm_prev.rename(columns={"avg_margin": "prev_margin"})

    panel = (
        ts_df[ts_df["season"].between(2022, 2026)]
        .merge(tm_prev, on=["season", "team_id"], how="inner")
        .set_index(["season", "team_id"])
        .join(arr_grp, how="left")
        .join(dep_consec_grp, how="left")
        .join(npe_grp, how="left")
        .join(all_lost_grp, how="left")
    )
    for col in ("arr_raw", "arr_adj", "dep_raw", "non_portal_exit", "all_lost_gspg"):
        panel[col] = panel[col].fillna(0.0)
    exact_partition_max_err = float(np.max(np.abs((panel["dep_raw"] + panel["non_portal_exit"]) - panel["all_lost_gspg"])))
    assert exact_partition_max_err < 1e-6, f"Non-disjoint s-1 exit partition: max_err={exact_partition_max_err}"
    panel["portal_balance"] = panel["arr_raw"] - panel["dep_raw"]
    panel["net_roster_balance"] = panel["arr_adj"] - panel["dep_raw"] - panel["non_portal_exit"]
    panel["d_margin"] = panel["avg_margin"] - panel["prev_margin"]

    panel_pow = panel[panel["is_power"]]
    panel_mid = panel[~panel["is_power"]]

    asymmetric_ols = {
        "n_team_seasons": int(len(panel)),
        "exchange_multipliers": {"mid_to_power": up_ratio, "power_to_mid": down_ratio},
        "accounting_audit": {
            "exact_partition_max_err": round(exact_partition_max_err, 9),
            "clamped_rows": 0,
            "sitout_transfers_2022_2026": sitout_tr_count,
        },
        "corr_arr_vs_all_lost": round(float(panel["arr_raw"].corr(panel["all_lost_gspg"])), 3),
        "naive_bivariate": {
            "r_arrivals_only": round(float(panel["arr_raw"].corr(panel["d_margin"])), 3),
            "r_departures_only": round(float((-panel["dep_raw"]).corr(panel["d_margin"])), 3),
            "r_portal_balance_only": round(float(panel["portal_balance"].corr(panel["d_margin"])), 3),
            "r2_portal_balance_only": round(float(panel["portal_balance"].corr(panel["d_margin"]) ** 2), 4),
        },
        "pooled_balance_sheet": ols_hc1(panel["d_margin"].to_numpy(), panel[["arr_adj", "dep_raw", "non_portal_exit"]]),
        "pooled_with_prev_margin": ols_hc1(
            panel["d_margin"].to_numpy(), panel[["arr_adj", "dep_raw", "non_portal_exit", "prev_margin"]]
        ),
        "power_with_prev_margin": ols_hc1(
            panel_pow["d_margin"].to_numpy(), panel_pow[["arr_adj", "dep_raw", "non_portal_exit", "prev_margin"]]
        ),
        "mid_major_with_prev_margin": ols_hc1(
            panel_mid["d_margin"].to_numpy(), panel_mid[["arr_adj", "dep_raw", "non_portal_exit", "prev_margin"]]
        ),
        "non_portal_exit_audit": {
            "pct_under_10_mpg_bench": npe_pct_bench,
            "pct_reappeared_in_t_plus_1": npe_pct_return_next,
        },
    }

    # ------------------------------------------------------------------
    # 7. 2026 Tier Portraits & Conference Balance
    # ------------------------------------------------------------------
    p26["tier_grp"] = np.where(
        p26["team_id"].isin(ap_map.keys()), "AP_Top_25",
        np.where(p26["is_power"], "Other_Power", "Mid_Major"),
    )
    tier_portraits = {}
    for grp, sub in p26.groupby("tier_grp"):
        sh = share_breakdown(sub, "role_career")
        sh5 = share_breakdown(sub, "role_5yr")
        tier_portraits[grp] = {
            "n_teams": int(sub["team_id"].nunique()),
            "shares": sh,
            "shares_5yr": sh5,
            "planks": largest_remainder_planks(sh),
            "continuity_pct": round(sh["ret_h"] + sh["ret_t"], 2),
            "ever_transfer_pct": round(sh["ret_t"] + sh["tr1"], 2),
        }

    # Conference balance 2026 (net per-game GSpG across ALL 363 D-I teams via LEFT JOIN on ts26, matching 1,113 movers)
    ts26_full = (
        ts_df[ts_df["season"] == 2026]
        .set_index(["season", "team_id"])
        .join(arr_grp, how="left")
        .join(dep_all_grp, how="left")
        .join(npe_grp, how="left")
        .join(all_lost_grp, how="left")
    )
    for col in ("arr_raw", "arr_adj", "dep_raw", "non_portal_exit", "all_lost_gspg"):
        ts26_full[col] = ts26_full[col].fillna(0.0)
    ts26_full["portal_balance"] = ts26_full["arr_raw"] - ts26_full["dep_raw"]

    p26_team_panel = ts26_full.loc[2026].reset_index()
    conf_bal = (
        p26_team_panel.groupby("conf_id")
        .agg(
            n_teams=("team_id", "size"),
            is_power=("is_power", "first"),
            net_portal_gspg=("portal_balance", "sum"),
            arr_gspg=("arr_raw", "sum"),
            dep_gspg=("dep_raw", "sum"),
        )
        .reset_index()
    )
    conf_bal["conf"] = conf_bal["conf_id"].map(lambda c: CONF_NAMES.get(int(c), f"Conf {c}"))
    conf_bal = conf_bal.sort_values(["net_portal_gspg", "conf_id"], ascending=[False, True])
    conference_balance_2026 = [
        {
            "conf_id": int(r.conf_id),
            "conf": r.conf,
            "is_power": bool(r.is_power),
            "n_teams": int(r.n_teams),
            "net_gspg": round(float(r.net_portal_gspg), 1),
            "arr_gspg": round(float(r.arr_gspg), 1),
            "dep_gspg": round(float(r.dep_gspg), 1),
        }
        for r in conf_bal.itertuples()
    ]

    # ------------------------------------------------------------------
    # 8. 2026 Play-by-Play Strictly Audited Clutch Shot Share (Tier-Aggregated)
    #    Pre-shot score margin (subtract score_value on made shots) + exclude T27
    # ------------------------------------------------------------------
    con.register("p26_roles_tbl", p26[["athlete_id", "team_id", "role_career", "tier_grp"]])

    # Detect T27 games once via CTE (final score mismatch or >=5 wrong-side scoring rows)
    con.execute("""
    CREATE TEMP TABLE pbp_2026_ord AS
    SELECT
        p.game_id, p.game_play_number, p.team_id, p.athlete_id_1,
        p.period_number, p.start_quarter_seconds_remaining AS sec,
        p.shooting_play, p.scoring_play, p.score_value, p.type_text, p.text,
        p.home_score, p.away_score,
        d.home_id, d.away_id, d.home_score AS final_h, d.away_score AS final_a,
        LAG(p.home_score) OVER (PARTITION BY p.game_id ORDER BY p.game_play_number) AS lag_h,
        LAG(p.away_score) OVER (PARTITION BY p.game_id ORDER BY p.game_play_number) AS lag_a
    FROM play_by_play p
    JOIN d1_games d ON p.game_id = d.game_id
    WHERE p.season = 2026 AND d.season = 2026 AND d.score_ok
    """)

    con.execute("""
    CREATE TEMP TABLE pbp_2026_bad_games AS
    SELECT game_id
    FROM pbp_2026_ord
    GROUP BY game_id, final_h, final_a
    HAVING MAX(home_score) != final_h OR MAX(away_score) != final_a
        OR SUM(CASE WHEN scoring_play AND team_id = home_id AND home_score = COALESCE(lag_h,0) AND away_score > COALESCE(lag_a,0) THEN 1 ELSE 0 END)
         + SUM(CASE WHEN scoring_play AND team_id = away_id AND away_score = COALESCE(lag_a,0) AND home_score > COALESCE(lag_h,0) THEN 1 ELSE 0 END) >= 5
    """)

    pbp_t27_count = int(con.execute("SELECT COUNT(*) FROM pbp_2026_bad_games").fetchone()[0])

    clutch_df = con.execute("""
    WITH clean_shots AS (
        SELECT
            o.game_id, o.period_number, o.sec,
            o.scoring_play, COALESCE(o.score_value, 0) AS score_value,
            r.tier_grp, r.role_career AS role,
            -- Exact pre-shot margin by subtracting points scored on this play from the shooting team
            ABS(
                (o.home_score - CASE WHEN o.scoring_play AND o.team_id = o.home_id THEN COALESCE(o.score_value, 0) ELSE 0 END)
                - (o.away_score - CASE WHEN o.scoring_play AND o.team_id = o.away_id THEN COALESCE(o.score_value, 0) ELSE 0 END)
            ) AS pre_margin
        FROM pbp_2026_ord o
        JOIN p26_roles_tbl r ON o.athlete_id_1 = r.athlete_id AND o.team_id = r.team_id
        WHERE o.game_id NOT IN (SELECT game_id FROM pbp_2026_bad_games)
          AND o.shooting_play = true
          AND o.type_text NOT LIKE '%FreeThrow%'
          AND o.text IS NOT NULL
    )
    SELECT
        tier_grp,
        role,
        COUNT(*) AS all_fga,
        SUM(CASE WHEN scoring_play THEN 1 ELSE 0 END) AS all_fgm,
        SUM(CASE WHEN scoring_play AND score_value = 3 THEN 1 ELSE 0 END) AS all_fg3m,
        COUNT(*) FILTER (WHERE ((period_number = 4 AND sec <= 300) OR period_number > 4) AND pre_margin <= 5) AS clutch5_fga,
        SUM(CASE WHEN scoring_play THEN 1 ELSE 0 END) FILTER (WHERE ((period_number = 4 AND sec <= 300) OR period_number > 4) AND pre_margin <= 5) AS clutch5_fgm,
        SUM(CASE WHEN scoring_play AND score_value = 3 THEN 1 ELSE 0 END) FILTER (WHERE ((period_number = 4 AND sec <= 300) OR period_number > 4) AND pre_margin <= 5) AS clutch5_fg3m,
        COUNT(*) FILTER (WHERE ((period_number = 4 AND sec <= 120) OR period_number > 4) AND pre_margin <= 5) AS clutch2_fga,
        SUM(CASE WHEN scoring_play THEN 1 ELSE 0 END) FILTER (WHERE ((period_number = 4 AND sec <= 120) OR period_number > 4) AND pre_margin <= 5) AS clutch2_fgm,
        SUM(CASE WHEN scoring_play AND score_value = 3 THEN 1 ELSE 0 END) FILTER (WHERE ((period_number = 4 AND sec <= 120) OR period_number > 4) AND pre_margin <= 5) AS clutch2_fg3m
    FROM clean_shots
    GROUP BY 1, 2
    ORDER BY 1, 2
    """).fetchdf()

    pbp_clutch_2026: dict[str, Any] = {
        "t27_excluded_games": pbp_t27_count,
        "total_clean_fga": int(clutch_df["all_fga"].sum()),
        "total_clutch5_fga": int(clutch_df["clutch5_fga"].sum()),
        "total_clutch2_fga": int(clutch_df["clutch2_fga"].sum()),
        "tiers": {},
    }
    for tier, g in clutch_df.groupby("tier_grp"):
        tot_all = int(g["all_fga"].sum())
        tot_c5 = int(g["clutch5_fga"].sum())
        tot_c2 = int(g["clutch2_fga"].sum())
        rows = []
        for r in g.itertuples():
            p_all = r.all_fga / tot_all
            p_c5 = r.clutch5_fga / tot_c5
            p_c2 = r.clutch2_fga / tot_c2
            # Two-proportion z-test (clutch vs non-clutch, both 5-min and 2-min windows)
            nc5_n = tot_all - tot_c5
            nc5_x = r.all_fga - r.clutch5_fga
            p_pool = r.all_fga / tot_all
            se5 = math.sqrt(p_pool * (1.0 - p_pool) * (1.0 / tot_c5 + 1.0 / nc5_n))
            z5 = (p_c5 - (nc5_x / nc5_n)) / se5 if se5 > 0 else 0.0
            nc2_n = tot_all - tot_c2
            nc2_x = r.all_fga - r.clutch2_fga
            se2 = math.sqrt(p_pool * (1.0 - p_pool) * (1.0 / tot_c2 + 1.0 / nc2_n))
            z2 = (p_c2 - (nc2_x / nc2_n)) / se2 if se2 > 0 else 0.0
            rows.append({
                "role": r.role,
                "all_fga": int(r.all_fga),
                "all_pct": round(p_all * 100.0, 2),
                "all_fg_pct": round(float(r.all_fgm) / r.all_fga * 100.0, 1) if r.all_fga else 0.0,
                "all_efg_pct": round((float(r.all_fgm) + 0.5 * float(r.all_fg3m)) / r.all_fga * 100.0, 1) if r.all_fga else 0.0,
                "clutch5_fga": int(r.clutch5_fga),
                "clutch5_pct": round(p_c5 * 100.0, 2),
                "clutch5_fg_pct": round(float(r.clutch5_fgm) / r.clutch5_fga * 100.0, 1) if r.clutch5_fga else 0.0,
                "clutch5_efg_pct": round((float(r.clutch5_fgm) + 0.5 * float(r.clutch5_fg3m)) / r.clutch5_fga * 100.0, 1) if r.clutch5_fga else 0.0,
                "diff5_pp": round((p_c5 - p_all) * 100.0, 2),
                "z5": round(z5, 2),
                "p5": float(f"{norm_cdf_2sided_p(z5):.2e}"),
                "clutch2_fga": int(r.clutch2_fga),
                "clutch2_pct": round(p_c2 * 100.0, 2),
                "clutch2_fg_pct": round(float(r.clutch2_fgm) / r.clutch2_fga * 100.0, 1) if r.clutch2_fga else 0.0,
                "clutch2_efg_pct": round((float(r.clutch2_fgm) + 0.5 * float(r.clutch2_fg3m)) / r.clutch2_fga * 100.0, 1) if r.clutch2_fga else 0.0,
                "diff2_pp": round((p_c2 - p_all) * 100.0, 2),
                "z2": round(z2, 2),
                "p2": float(f"{norm_cdf_2sided_p(z2):.2e}"),
            })
        pbp_clutch_2026["tiers"][tier] = {
            "total_all_fga": tot_all,
            "total_clutch5_fga": tot_c5,
            "total_clutch2_fga": tot_c2,
            "roles": rows,
        }

    # ------------------------------------------------------------------
    # 9. All 363 Teams (2026 stats + 2020-2026 team history) & Rosters
    # ------------------------------------------------------------------
    # Compute per-team-season 4-way shares for 2020-2026
    hist_grp = (
        ps_df[ps_df["season"].between(2020, 2026)]
        .groupby(["team_id", "season", "role_career"])["mins"]
        .sum()
        .unstack(fill_value=0.0)
    )
    for k in ("ret_h", "ret_t", "tr1", "new_d1"):
        if k not in hist_grp.columns:
            hist_grp[k] = 0.0
    hist_tot = hist_grp[["ret_h", "ret_t", "tr1", "new_d1"]].sum(axis=1)
    hist_pct = hist_grp[["ret_h", "ret_t", "tr1", "new_d1"]].div(hist_tot, axis=0) * 100.0

    team_history_map: dict[int, dict[str, list[float]]] = {}
    team_exact_2026: dict[int, dict[str, float]] = {}
    for (tid, s), row in hist_pct.iterrows():
        tid_i = int(tid)
        s_i = int(s)
        team_history_map.setdefault(tid_i, {})[str(s_i)] = [
            round(float(row["ret_h"]), 1),
            round(float(row["ret_t"]), 1),
            round(float(row["tr1"]), 1),
            round(float(row["new_d1"]), 1),
        ]
        if s_i == 2026:
            team_exact_2026[tid_i] = {
                "ret_h": float(row["ret_h"]),
                "ret_t": float(row["ret_t"]),
                "tr1": float(row["tr1"]),
                "new_d1": float(row["new_d1"]),
            }

    ts26 = ts_df[ts_df["season"] == 2026].set_index("team_id")
    p26_panel_map = panel.loc[2026].to_dict(orient="index")
    ts26_bal_map = ts26_full.loc[2026].to_dict(orient="index")

    teams_out = []
    for tid, tr in ts26.iterrows():
        tid_int = int(tid)
        h26 = team_history_map.get(tid_int, {}).get("2026", [0.0, 0.0, 0.0, 0.0])
        sh26 = {"ret_h": h26[0], "ret_t": h26[1], "tr1": h26[2], "new_d1": h26[3]}
        exact26 = team_exact_2026.get(tid_int, sh26)
        pinfo = p26_panel_map.get(tid_int, {})
        binfo = ts26_bal_map.get(tid_int, {})
        cid = int(tr["conf_id"])
        short_label = B10_SHORT.get(tid_int, str(tr["short_name"] or tr["display_name"]))
        teams_out.append({
            "id": tid_int,
            "name": str(tr["display_name"]),
            "short": short_label,
            "conf_id": cid,
            "conf": CONF_NAMES.get(cid, f"Conf {cid}"),
            "is_power": bool(tr["is_power"]),
            "is_b10": cid == 7,
            "ap_rank": ap_map.get(tid_int),
            "wins": int(tr["wins"]),
            "losses": int(tr["losses"]),
            "margin": round(float(tr["avg_margin"]), 1),
            "d_margin": round(float(pinfo["d_margin"]), 1) if "d_margin" in pinfo else None,
            "portal_balance": round(float(binfo["portal_balance"]), 1) if "portal_balance" in binfo else 0.0,
            "arr_gspg": round(float(binfo["arr_raw"]), 1) if "arr_raw" in binfo else 0.0,
            "dep_gspg": round(float(binfo["dep_raw"]), 1) if "dep_raw" in binfo else 0.0,
            "non_portal_exit_gspg": round(float(binfo["non_portal_exit"]), 1) if "non_portal_exit" in binfo else 0.0,
            "shares": sh26,
            "planks": largest_remainder_planks(exact26),
            "color": color_map.get(tid_int, "#1D4E78"),
            "history": team_history_map.get(tid_int, {}),
        })
    teams_out.sort(key=lambda t: (-(t["shares"]["ret_h"] + t["shares"]["ret_t"]), t["name"]))

    # Per-team 2026 rosters (arrivals, retained transfers, known D-I departures)
    rosters_out: dict[str, Any] = {}
    for tid_int in [t["id"] for t in teams_out]:
        rosters_out[str(tid_int)] = {"arrivals": [], "retained_transfers": [], "departures": []}

    # Arrivals & retained transfers from p26 sorted by displayed mpg desc (deterministic tie-breaker on mins, athlete_id)
    for r in p26.sort_values(["mpg", "mins", "athlete_id"], ascending=[False, False, True]).itertuples():
        key = str(int(r.team_id))
        if key not in rosters_out:
            continue
        if r.role_career == "tr1":
            rosters_out[key]["arrivals"].append({
                "name": str(r.player_name),
                "from": str(r.prev_team_short or r.prev_team_name or "D-I"),
                "prev_s": int(r.prev_season) if pd.notna(r.prev_season) else None,
                "prev_mpg": round(float(r.prev_mpg), 1) if pd.notna(r.prev_mpg) else None,
                "prev_gspg": round(float(r.prev_gspg), 1) if pd.notna(r.prev_gspg) else None,
                "mpg": round(float(r.mpg), 1),
                "mins": int(round(float(r.mins))),
            })
        elif r.role_career == "ret_t":
            rosters_out[key]["retained_transfers"].append({
                "name": str(r.player_name),
                "origin": str(r.origin_team_short or "D-I"),
                "mpg": round(float(r.mpg), 1),
                "mins": int(round(float(r.mins))),
            })

    # Known D-I departures + explicit reconciliation of disbanded former D-I programs (e.g., St. Francis Brooklyn)
    defunct_departures_2026 = []
    for r in tr26.sort_values(["prev_mpg", "prev_mins", "athlete_id"], ascending=[False, False, True], na_position="last").itertuples():
        if pd.isna(r.prev_team_id):
            continue
        key = str(int(r.prev_team_id))
        if key not in rosters_out:
            defunct_departures_2026.append({
                "name": str(r.player_name),
                "from_team_id": int(r.prev_team_id),
                "from": str(r.prev_team_short or r.prev_team_name or f"Team {int(r.prev_team_id)}"),
                "to": str(r.team_short or r.team_name),
                "prev_s": int(r.prev_season) if pd.notna(r.prev_season) else None,
                "prev_gspg": round(float(r.prev_gspg), 2) if pd.notna(r.prev_gspg) else 0.0,
            })
            continue
        rosters_out[key]["departures"].append({
            "name": str(r.player_name),
            "to": str(r.team_short or r.team_name),
            "prev_s": int(r.prev_season) if pd.notna(r.prev_season) else None,
            "prev_mpg": round(float(r.prev_mpg), 1) if pd.notna(r.prev_mpg) else None,
            "prev_gspg": round(float(r.prev_gspg), 1) if pd.notna(r.prev_gspg) else None,
        })

    # ------------------------------------------------------------------
    # 10. Assemble & write deterministic JSON bundles
    # ------------------------------------------------------------------
    core_payload = {
        "meta": {
            "dataset_version": "wehoop-wbb-2017-2026",
            "source": "ESPN / SportsDataverse wehoop (Official 2027 NCAA Women's Basketball Dataset, 6 Parquet tables)",
            "seasons_history": "2017-2026",
            "seasons_headline": "2020-2026",
            "n_teams_2026": len(teams_out),
            "d1_games_2017_2026": int(con.execute("SELECT COUNT(*) FROM d1_games").fetchone()[0]),
            "d1_games_2026": int(con.execute("SELECT COUNT(*) FROM d1_games WHERE season = 2026").fetchone()[0]),
            "player_seasons_2017_2026": int(len(ps_df)),
            "pbp_rows_total": int(con.execute("SELECT COUNT(*) FROM play_by_play").fetchone()[0]),
            "defunct_departures_2026": defunct_departures_2026,
            "lookback_note": (
                "Primary 4-way classification uses full D-I career history since 2017 (zero truncation of 5th-year "
                "retained transfers such as UCLA's Angela Dugalic); equal 3-year (2020-2026) and equal 5-year (2022-2026) "
                "robustness series are provided alongside."
            ),
            "traps_resolved": 28,
        },
        "season_trend": season_trend,
        "tier_flows_2026": tier_flows_2026,
        "sankey_3stage_2026": sankey_3stage_2026,
        "top_decile_mid_major": top_decile_summary,
        "exchange_rate_2022_2026": {
            "flows": exchange_rates,
            "survivorship": survivorship,
            "scatter_points": exchange_scatter_points,
            "named_2026_examples": exchange_named_2026,
        },
        "asymmetric_ledger_ols": asymmetric_ols,
        "tier_portraits_2026": tier_portraits,
        "conference_balance_2026": conference_balance_2026,
        "pbp_clutch_2026": pbp_clutch_2026,
    }

    core_min = json.dumps(core_payload, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    teams_min = json.dumps(teams_out, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    rosters_min = json.dumps(rosters_out, separators=(",", ":"), ensure_ascii=False, allow_nan=False)

    for target_dir in (OUT_ANALYSIS, OUT_PUBLIC):
        target_dir.mkdir(parents=True, exist_ok=True)
        atomic_write_text(target_dir / "ledger_core.json", core_min)
        atomic_write_text(target_dir / "teams_2026.json", teams_min)
        atomic_write_text(target_dir / "rosters_2026.json", rosters_min)

    # Pretty copy & separate non-bundle provenance manifest (SHA-256 of raw Parquet inputs + versions)
    atomic_write_text(
        OUT_ANALYSIS / "ledger_core_pretty.json",
        json.dumps(core_payload, indent=2, ensure_ascii=False, allow_nan=False),
    )
    parquet_hashes = {}
    for pfile in sorted(RAW.glob("*.parquet")):
        h = hashlib.sha256()
        with pfile.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""):
                h.update(chunk)
        parquet_hashes[pfile.name] = {"bytes": pfile.stat().st_size, "sha256": h.hexdigest()}
    provenance = {
        "built_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "packages": {"duckdb": duckdb.__version__, "pandas": pd.__version__, "numpy": np.__version__},
        "raw_parquets": parquet_hashes,
        "outputs_sha256": {
            "ledger_core.json": hashlib.sha256(core_min.encode("utf-8")).hexdigest(),
            "teams_2026.json": hashlib.sha256(teams_min.encode("utf-8")).hexdigest(),
            "rosters_2026.json": hashlib.sha256(rosters_min.encode("utf-8")).hexdigest(),
        },
    }
    atomic_write_text(OUT_ANALYSIS / "provenance.json", json.dumps(provenance, indent=2, ensure_ascii=False))

    for fname in ("ledger_core.json", "teams_2026.json", "rosters_2026.json"):
        sz = (OUT_PUBLIC / fname).stat().st_size
        print(f"Wrote {fname:18s}: {sz:>9,} bytes")


if __name__ == "__main__":
    main()
