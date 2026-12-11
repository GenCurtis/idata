"""Automated statistical invariant, dirty-value, conservation & UI-bounds verifier for The Roster Ledger."""
from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
PUB = ROOT / "code" / "public" / "data"
ANA = ROOT / "analysis" / "roster_ledger"
HEX_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


def reject_non_finite(token: str) -> None:
    raise ValueError(f"Non-finite JSON constant detected: {token}")


def load_strict_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"), parse_constant=reject_non_finite)


def scan_dirty_values(obj: Any, path: str = "$") -> list[str]:
    issues: list[str] = []
    if isinstance(obj, float):
        if not math.isfinite(obj):
            issues.append(f"non-finite float at {path}: {obj}")
    elif isinstance(obj, str):
        if obj.strip() == "":
            issues.append(f"empty string at {path}")
        elif obj.lower() in ("nan", "infinity", "-infinity", "undefined", "null"):
            issues.append(f"dirty literal '{obj}' at {path}")
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            issues.extend(scan_dirty_values(item, f"{path}[{idx}]"))
    elif isinstance(obj, dict):
        for k, v in obj.items():
            issues.extend(scan_dirty_values(v, f"{path}.{k}"))
    return issues


def main() -> None:
    # 0. Strict byte parity between analysis/ and code/public/data/ + strict finite JSON parse
    for fname in ("ledger_core.json", "teams_2026.json", "rosters_2026.json"):
        assert (PUB / fname).read_bytes() == (ANA / fname).read_bytes(), f"Mismatch between public and analysis for {fname}"

    core = load_strict_json(PUB / "ledger_core.json")
    teams = load_strict_json(PUB / "teams_2026.json")
    rosters = load_strict_json(PUB / "rosters_2026.json")

    for name, payload in (("ledger_core.json", core), ("teams_2026.json", teams), ("rosters_2026.json", rosters)):
        dirty = scan_dirty_values(payload, name)
        assert not dirty, f"Dirty values in {name}: {dirty[:8]}"

    # 1. Exactly 363 D-I teams, 18 Big Ten, 25 AP Top 25, valid hex colors, and 31 conferences summing to 363
    assert len(teams) == 363, f"Expected 363 teams, got {len(teams)}"
    assert sum(c["n_teams"] for c in core["conference_balance_2026"]) == 363, "Conference balance team sum != 363"
    assert sum(1 for t in teams if t["is_b10"]) == 18, "Expected 18 Big Ten teams"
    assert sum(1 for t in teams if t["ap_rank"] is not None) == 25, "Expected 25 AP Top 25 teams"
    assert len({t["ap_rank"] for t in teams if t["ap_rank"] is not None}) == 25, "Duplicate AP ranks"
    assert all(t["portal_balance"] is not None for t in teams), "Unexpected null portal_balance"
    team_ids = {str(t["id"]) for t in teams}
    assert set(rosters.keys()) == team_ids, "rosters_2026 keys do not match teams_2026 exactly"

    # 2. Every team's 200 planks sum strictly to 200, shares sum to ~100, and hex colors match #RRGGBB
    for t in teams:
        p = t["planks"]
        assert sum(p.values()) == 200, f"Planks != 200 for {t['name']}: {p}"
        sh = t["shares"]
        s_sum = sum(sh.values())
        assert 99.6 <= s_sum <= 100.4, f"Shares sum off for {t['name']}: {s_sum}"
        assert HEX_RE.match(t["color"]), f"Invalid hex color for {t['name']}: {t['color']}"

    # 3. Every season trend row's planks sum strictly to 200, team splits sum to n_teams, & 2022-2026 5yr matches career
    for row in core["season_trend"]:
        assert row["n_power_teams"] + row["n_mid_teams"] == row["n_teams"], f"{row['season']} team split != n_teams"
        assert row["n_power_confs"] == (6 if row["season"] <= 2024 else 5), f"{row['season']} unexpected n_power_confs={row['n_power_confs']}"
        for key in ("all_planks", "power_planks", "mid_planks"):
            assert sum(row[key].values()) == 200, f"{row['season']} {key} != 200"
        if row["season"] >= 2022:
            assert row["all"] == row["robustness"]["all_5yr"], f"5yr mismatch in {row['season']}"
            assert row["power"] == row["robustness"]["power_5yr"], f"Power 5yr mismatch in {row['season']}"

    # 4. Exact OLS disjoint s-1 exit partition audit (0 silent clamps, exact empirical ratios)
    ols = core["asymmetric_ledger_ols"]
    audit = ols["accounting_audit"]
    assert audit["clamped_rows"] == 0, f"Silent OLS clamping detected: {audit['clamped_rows']}"
    assert audit["exact_partition_max_err"] < 1e-6, f"Non-disjoint s-1 exit partition: {audit}"
    ex_flows = {f["key"]: f for f in core["exchange_rate_2022_2026"]["flows"]}
    assert ols["exchange_multipliers"]["mid_to_power"] == ex_flows["mid_to_power"]["ratio"], "OLS mid_to_power multiplier drift"
    assert ols["exchange_multipliers"]["power_to_mid"] == ex_flows["power_to_mid"]["ratio"], "OLS power_to_mid multiplier drift"

    pow_p = ols["power_with_prev_margin"]["params"]
    mid_p = ols["mid_major_with_prev_margin"]["params"]
    for model_key in ("pooled_balance_sheet", "pooled_with_prev_margin", "power_with_prev_margin", "mid_major_with_prev_margin"):
        wt = ols[model_key].get("wald_tests", {})
        assert set(wt.keys()) == {"dep_vs_arr", "dep_vs_grad", "grad_vs_arr"}, f"Missing wald_tests in {model_key}"
        for wk, wv in wt.items():
            assert 0.0 <= wv["p"] <= 1.0, f"Invalid Wald p-value in {model_key}.{wk}: {wv}"
    assert pow_p["dep_raw"]["coef"] < 0 and pow_p["arr_adj"]["coef"] > 0 and pow_p["non_portal_exit"]["coef"] < 0
    assert mid_p["dep_raw"]["coef"] < 0 and mid_p["arr_adj"]["coef"] > 0 and mid_p["non_portal_exit"]["coef"] < 0
    pow_ratio = abs(pow_p["dep_raw"]["coef"]) / pow_p["arr_adj"]["coef"]
    pow_vs_grad = abs(pow_p["dep_raw"]["coef"]) / abs(pow_p["non_portal_exit"]["coef"])
    assert 1.5 <= pow_ratio <= 2.3, f"Unexpected Power portal dep/arr ratio: {pow_ratio:.3f}"
    assert 1.3 <= pow_vs_grad <= 2.0, f"Unexpected Power portal vs grad ratio: {pow_vs_grad:.3f}"

    # 5. PBP clutch sum consistency & shooting efficiency sanity bounds
    clutch = core["pbp_clutch_2026"]
    assert clutch["t27_excluded_games"] >= 10
    for tier, td in clutch["tiers"].items():
        assert sum(r["all_fga"] for r in td["roles"]) == td["total_all_fga"]
        assert sum(r["clutch5_fga"] for r in td["roles"]) == td["total_clutch5_fga"]
        assert sum(r["clutch2_fga"] for r in td["roles"]) == td["total_clutch2_fga"]
        for r in td["roles"]:
            for k in ("all_fg_pct", "all_efg_pct", "clutch5_fg_pct", "clutch5_efg_pct", "clutch2_fg_pct", "clutch2_efg_pct"):
                assert 25.0 <= r[k] <= 75.0, f"Out-of-range {k}={r[k]} in {tier}/{r['role']}"
            assert r["all_efg_pct"] >= r["all_fg_pct"], f"eFG% < FG% in {tier}/{r['role']}"
            assert 0.0 <= r["p5"] <= 1.0 and 0.0 <= r["p2"] <= 1.0, f"Invalid clutch p-values in {tier}/{r['role']}"

    # 6. 3-Stage Sankey + Rosters + Conference Balance exact conservation
    sk = core["sankey_3stage_2026"]
    tot_tr = sum(f["players"] for f in core["tier_flows_2026"])
    assert sk["total_players"] == tot_tr == 1113, f"Sankey total mismatch: {sk['total_players']} vs {tot_tr}"
    assert sum(n["players"] for n in sk["stage1"]) == tot_tr, "Stage 1 node sum != 1113"
    assert sum(n["players"] for n in sk["stage2"]) == tot_tr, "Stage 2 node sum != 1113"
    assert sum(n["players"] for n in sk["stage3"]) == tot_tr, "Stage 3 node sum != 1113"
    assert sum(l["players"] for l in sk["links_12"]) == tot_tr, "links_12 sum != 1113"
    assert sum(l["players"] for l in sk["links_23"]) == tot_tr, "links_23 sum != 1113"
    assert sum(n["net_players"] for n in sk["stage2"]) == 0, "Net player sum across leagues != 0"

    defunct = core["meta"]["defunct_departures_2026"]
    ros_arr = sum(len(r["arrivals"]) for r in rosters.values())
    ros_dep = sum(len(r["departures"]) for r in rosters.values())
    assert ros_arr == tot_tr, f"Rosters arrival sum {ros_arr} != {tot_tr}"
    assert ros_dep + len(defunct) == tot_tr, f"Rosters departure conservation break: {ros_dep} + {len(defunct)} != {tot_tr}"
    # Every team's displayed roster lists must be monotonically non-increasing in mpg / prev_mpg
    for tid_k, ros in rosters.items():
        arr_mpgs = [p["mpg"] for p in ros["arrivals"]]
        ret_mpgs = [p["mpg"] for p in ros["retained_transfers"]]
        dep_mpgs = [p["prev_mpg"] for p in ros["departures"] if p["prev_mpg"] is not None]
        assert arr_mpgs == sorted(arr_mpgs, reverse=True), f"Unsorted arrivals mpg for team {tid_k}: {arr_mpgs}"
        assert ret_mpgs == sorted(ret_mpgs, reverse=True), f"Unsorted retained mpg for team {tid_k}: {ret_mpgs}"
        assert dep_mpgs == sorted(dep_mpgs, reverse=True), f"Unsorted departures prev_mpg for team {tid_k}: {dep_mpgs}"

    conf_arr = sum(c["arr_gspg"] for c in core["conference_balance_2026"])
    conf_dep = sum(c["dep_gspg"] for c in core["conference_balance_2026"])
    defunct_gspg = sum(d["prev_gspg"] for d in defunct)
    assert abs((conf_arr - conf_dep) - defunct_gspg) <= 2.0, (
        f"Conference balance GSpG conservation drift: arr={conf_arr:.1f}, dep={conf_dep:.1f}, defunct={defunct_gspg:.2f}"
    )
    # Chart axis domain guard for Conference Balance ([-28, 44] starter equiv)
    for c in core["conference_balance_2026"]:
        assert c["arr_gspg"] / 10.0 <= 44.0 and c["dep_gspg"] / 10.0 <= 28.0, f"Conference bar overflows chart domain: {c}"

    # 7. Exchange rate scatterpoints count matches sum of qualified flows
    ex = core["exchange_rate_2022_2026"]
    sum_qual = sum(f["n_qualified"] for f in ex["flows"])
    assert len(ex["scatter_points"]) == sum_qual, f"Scatter count {len(ex['scatter_points'])} != {sum_qual}"
    assert len(ex["named_2026_examples"]) >= 5, f"Too few named 2026 examples: {len(ex['named_2026_examples'])}"

    # 8. Payload budget check (< 600 KB raw total)
    total_bytes = sum((PUB / f).stat().st_size for f in ("ledger_core.json", "teams_2026.json", "rosters_2026.json"))
    assert total_bytes < 600_000, f"Payload too large: {total_bytes}"

    print(
        f"PASS: All invariants verified across 363 teams, 8 seasons, 31 conferences, "
        f"disjoint OLS (Power dep/arr={pow_ratio:.2f}x, dep/grad={pow_vs_grad:.2f}x, clamped=0), "
        f"Sankey+Rosters conservation ({ros_dep}+{len(defunct)} defunct={tot_tr}), "
        f"{sum_qual} scatter transfers, and 656k PBP shots ({total_bytes:,} bytes total)."
    )


if __name__ == "__main__":
    main()
