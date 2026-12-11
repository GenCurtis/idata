import React, { useEffect, useState } from 'react';
import type { LedgerCore, TeamRecord } from '../types';
import { buildTeamsCsv } from '../utils/scoutingVerdict';
import { SmoothCollapse } from './SmoothCollapse';

interface FormulaAuditSectionProps {
  core: LedgerCore;
  teams: TeamRecord[];
  openSignal?: number;
}

export const FormulaAuditSection: React.FC<FormulaAuditSectionProps> = ({ core, teams, openSignal = 0 }) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (openSignal > 0) setOpen(true);
  }, [openSignal]);

  const olsPow = core.asymmetric_ledger_ols.power_with_prev_margin;
  const olsMid = core.asymmetric_ledger_ols.mid_major_with_prev_margin;
  const olsPool = core.asymmetric_ledger_ols.pooled_with_prev_margin;
  const naive = core.asymmetric_ledger_ols.naive_bivariate;
  const mults = core.asymmetric_ledger_ols.exchange_multipliers;
  const apNewClutch = core.pbp_clutch_2026.tiers.AP_Top_25.roles.find((r) => r.role === 'new_d1')!;
  const apRetTClutch = core.pbp_clutch_2026.tiers.AP_Top_25.roles.find((r) => r.role === 'ret_t')!;
  const apPortrait = core.tier_portraits_2026.AP_Top_25;
  const row2025 = core.season_trend.find((r) => r.season === 2025)!;
  const row2026 = core.season_trend.find((r) => r.season === 2026)!;
  const upFlow = core.exchange_rate_2022_2026.flows.find((f) => f.key === 'mid_to_power')!;
  const surv = core.exchange_rate_2022_2026.survivorship;

  const scoringTaxPct = Math.round((1 - upFlow.ratio) * 100);
  const powDepPts = (Math.abs(olsPow.params.dep_raw.coef) * 10).toFixed(1);
  const powArrPts = (olsPow.params.arr_adj.coef * 10).toFixed(1);
  const powDepArrRatio = (Math.abs(olsPow.params.dep_raw.coef) / olsPow.params.arr_adj.coef).toFixed(2);
  const powDepGradPct = Math.round(
    (Math.abs(olsPow.params.dep_raw.coef) / Math.abs(olsPow.params.non_portal_exit.coef) - 1) * 100,
  );
  const powWaldDepArr = olsPow.wald_tests?.dep_vs_arr;
  const powWaldDepGrad = olsPow.wald_tests?.dep_vs_grad;
  const midWaldDepArr = olsMid.wald_tests?.dep_vs_arr;
  const apNewDropRelPct = Math.round(((apNewClutch.all_pct - apNewClutch.clutch5_pct) / apNewClutch.all_pct) * 100);

  const scrollToExplorer = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => {
      const el = document.getElementById('school-search') as HTMLInputElement | null;
      el?.focus({ preventScroll: true });
    }, 450);
  };

  const handleDownloadCsv = () => {
    const csv = buildTeamsCsv(teams);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'roster_ledger_363_teams_2025_26.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      {/* Cohesive story synthesis + compact 3-rule empirical Roster Capital Playbook + neutral CTA */}
      <section className="story-ending" aria-label="Closing takeaway and roster playbook">
        <p className="story-ending-lead">
          Since the 2021 rule change, the transfer portal has rewarded retention over raw volume. Across all{' '}
          {core.meta.n_teams_2026} programs, and in the final five minutes of close games, the strongest teams keep
          their transfers into year two.
        </p>

        <div className="playbook-block" aria-label="Empirical roster benchmarks for athletic directors and coaches">
          <h3 className="playbook-title">Three empirical benchmarks for roster builders</h3>
          <div className="playbook-grid">
            <article className="playbook-item">
              <span className="playbook-num">01 · Retention First</span>
              <strong>Protect proven starters before shopping</strong>
              <p>
                In Power leagues, losing one starter equivalent to the portal associates with a −{powDepPts} pts/g
                swing vs. +{powArrPts} pts/g added ({powDepArrRatio}× asymmetry, and {powDepGradPct}% steeper than
                graduation exits).
              </p>
            </article>
            <article className="playbook-item">
              <span className="playbook-num">02 · Discount Up-Transfers</span>
              <strong>Price the {scoringTaxPct}% tax and {surv.up_movers_pct_under_300_after}% bench risk</strong>
              <p>
                Mid-major regulars moving up retain {upFlow.ratio.toFixed(2)}× of their prior scoring rate, and nearly
                1 in 4 ({surv.up_movers_pct_under_300_after}%) drop below 300 minutes the next season.
              </p>
            </article>
            <article className="playbook-item">
              <span className="playbook-num">03 · Buy &amp; Keep</span>
              <strong>Value compounds in Year 2, not as rentals</strong>
              <p>
                AP Top 25 teams lead every tier in returning transfers ({apPortrait.shares.ret_t.toFixed(1)}% of
                minutes; {apRetTClutch.clutch5_efg_pct.toFixed(1)}% crunch eFG% on {apRetTClutch.clutch5_fga} shots)
                while cutting freshmen late-game shots by {apNewDropRelPct}%.
              </p>
            </article>
          </div>
          <p className="playbook-caveat">
            These 2022–2026 figures are league-wide historical associations. They inform roster planning alongside
            coaching, injuries, and recruiting, and do not predict outcomes for any single school.
          </p>
        </div>

        <div className="ending-actions">
          <button type="button" className="cta-btn" onClick={scrollToExplorer}>
            ↑ Explore your school&apos;s 200-minute court
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => {
              setOpen(true);
              document.getElementById('methodology')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          >
            ↓ Inspect formulas &amp; cleaning log
          </button>
          <button type="button" className="ghost-btn" onClick={handleDownloadCsv}>
            Download {core.meta.n_teams_2026}-Team CSV
          </button>
        </div>
      </section>

      {/* Discreet 3-column human credits + complete source citations + collapsed judge/analyst appendix */}
      <footer className="credits-footer" id="methodology">
        <div className="credits-lines">
          <div>
            <strong>Data Sources &amp; Citations</strong>
            Official 2027 BTAA / NCAA Division I Women&apos;s Basketball dataset via{' '}
            <a href="https://wehoop.sportsdataverse.org/" target="_blank" rel="noopener noreferrer">
              SportsDataverse <code>wehoop</code>
            </a>{' '}
            &amp; ESPN (2016–17 through 2025–26): {core.meta.d1_games_2017_2026.toLocaleString()} completed D-I games,{' '}
            {core.meta.player_seasons_2017_2026.toLocaleString()} player-seasons,{' '}
            {core.meta.pbp_rows_total.toLocaleString()} play-by-play events, and the April 6, 2026{' '}
            <strong>AP Top 25 Final Poll</strong>. Box-score impact uses John Hollinger&apos;s <code>GameScore</code>{' '}
            formula; rule timelines reference NCAA April 2021 immediate-eligibility and pandemic extra-year waivers.
            School color borders follow official <code>.edu</code> university brand guides (79 Power programs); crests
            load from ESPN&apos;s public logo CDN (<code>a.espncdn.com</code>) with color fallbacks.
          </div>
          <div>
            <strong>Scope &amp; Open Data</strong>
            Tracks moves between NCAA Division I programs. Junior-college, international, and Division II/III newcomers
            appear under <em>Freshmen &amp; New</em>. Players leaving a roster without appearing on another D-I team in
            2025–26 (graduations, pro exits, injuries, or redshirts) are counted separately from known D-I transfers.
            <div className="credits-links">
              <button type="button" className="inline-school-link" onClick={handleDownloadCsv}>
                363-Team CSV
              </button>
              <span aria-hidden="true">·</span>
              <a href="./data/ledger_core.json" target="_blank" rel="noopener noreferrer">
                ledger_core.json
              </a>
              <span aria-hidden="true">·</span>
              <a href="./data/teams_2026.json" target="_blank" rel="noopener noreferrer">
                teams_2026.json
              </a>
              <span aria-hidden="true">·</span>
              <a href="https://github.com/GenCurtis/idata" target="_blank" rel="noopener noreferrer">
                Source Code
              </a>
            </div>
          </div>
          <div>
            <strong>Author &amp; AI Disclosure</strong>
            By{' '}
            <a href="https://yuchao-wang.netlify.app/" target="_blank" rel="noopener noreferrer">
              <strong>Yu-Chao (Curtis) Wang</strong>
            </a>{' '}
            · Purdue University. Created for the 2027 Purdue{' '}
            <em>Boiler Up, Hammer Data Challenge</em> and Big Ten Academic Alliance (BTAA) Data Viz Championship. AI
            coding and research assistants supported data engineering, verification checks, and front-end build tooling.
            Reproducible scripts compute every published figure from the six official dataset tables (none are estimated
            by a language model) and check each value against live JSON parity gates.
          </div>
        </div>

        {/* Default-collapsed technical appendix for judges and analysts */}
        <div className="tech-accordion">
          <button
            type="button"
            className="tech-accordion-btn"
            aria-expanded={open}
            aria-controls="tech-appendix-panel"
            onClick={() => setOpen((v) => !v)}
          >
            <span>Methodology, Formulas &amp; Data Cleaning Log</span>
            <span aria-hidden="true" className={`tech-accordion-icon ${open ? 'open' : ''}`}>
              +
            </span>
          </button>

          <SmoothCollapse open={open}>
            <div className="tech-accordion-body" id="tech-appendix-panel">
              <div className="tech-grid">
                <div>
                  <h3 className="chart-h3">Exact Statistical Definitions &amp; Models</h3>
                  <pre className="formula-pre">{`1. 4-Way Player-Minute Split (by numeric athlete_id, D-I vs. D-I):
   • Homegrown Returner : same team as prior D-I season, zero prior other D-I teams since 2017
   • Retained Transfer  : same team as prior D-I season, played for ≥1 other D-I team earlier
   • First-Year Transfer: different D-I team than prior D-I season
   • D-I Rookie         : first Division I appearance (freshmen, JUCO, int'l, D-II/III)
   200 Planks = Hamilton largest-remainder integer split of exact unrounded minute shares.

2. Box-Score Impact Rate (Hollinger GameScore; immune to missing 2024–25 calendar dates):
   GameScore = PTS + 0.4·FGM − 0.7·FGA − 0.4·(FTA − FTM)
             + 0.7·ORB + 0.3·DRB + STL + 0.7·AST + 0.7·BLK − 0.4·PF − TOV
   Impact/Team-Game = Σ GameScore / Team_DI_Games(season)

3. Roster Balance Sheet Regression (2022–2026, OLS with HC1 robust SEs, strictly disjoint s−1 exit partition):
   ΔMargin(team, s) = β₀ + β₁·AdjArrivals + β₂·ConsecPortalDepartures
                    + β₃·NonPortalExits + β₄·Margin(s−1) + ε
   (Mid→Power arrivals scaled ×${mults.mid_to_power.toFixed(3)}; Power→Mid ×${mults.power_to_mid.toFixed(3)}; 0 clamped rows)
   • Pooled (n=${olsPool.n}, R²=${olsPool.r2.toFixed(3)}): Arr +${olsPool.params.arr_adj.coef.toFixed(3)}, Dep ${olsPool.params.dep_raw.coef.toFixed(3)}, Non-Portal ${olsPool.params.non_portal_exit.coef.toFixed(3)}
   • Power  (n=${olsPow.n}, R²=${olsPow.r2.toFixed(3)}): Arr +${olsPow.params.arr_adj.coef.toFixed(3)} [${olsPow.params.arr_adj.ci95[0].toFixed(3)}, ${olsPow.params.arr_adj.ci95[1].toFixed(3)}],
                           Dep ${olsPow.params.dep_raw.coef.toFixed(3)} [${olsPow.params.dep_raw.ci95[0].toFixed(3)}, ${olsPow.params.dep_raw.ci95[1].toFixed(3)}],
                           Non-Portal ${olsPow.params.non_portal_exit.coef.toFixed(3)} [${olsPow.params.non_portal_exit.ci95[0].toFixed(3)}, ${olsPow.params.non_portal_exit.ci95[1].toFixed(3)}]
   • HC1 Wald contrasts (Power, per 10 GSpG):
                           |Dep|−Arr  = ${powWaldDepArr ? `+${powWaldDepArr.diff_per10.toFixed(2)} [+${powWaldDepArr.ci95_per10[0].toFixed(2)}, +${powWaldDepArr.ci95_per10[1].toFixed(2)}], z=${powWaldDepArr.z.toFixed(2)}, p=${powWaldDepArr.p.toFixed(4)}` : 'n/a'}
                           |Dep|−|Grad| = ${powWaldDepGrad ? `+${powWaldDepGrad.diff_per10.toFixed(2)} [+${powWaldDepGrad.ci95_per10[0].toFixed(2)}, +${powWaldDepGrad.ci95_per10[1].toFixed(2)}], z=${powWaldDepGrad.z.toFixed(2)}, p=${powWaldDepGrad.p.toFixed(4)}` : 'n/a'}
   • Mid-Maj(n=${olsMid.n}, R²=${olsMid.r2.toFixed(3)}): Arr +${olsMid.params.arr_adj.coef.toFixed(3)} [${olsMid.params.arr_adj.ci95[0].toFixed(3)}, ${olsMid.params.arr_adj.ci95[1].toFixed(3)}],
                           Dep ${olsMid.params.dep_raw.coef.toFixed(3)} [${olsMid.params.dep_raw.ci95[0].toFixed(3)}, ${olsMid.params.dep_raw.ci95[1].toFixed(3)}]${midWaldDepArr ? ` (|Dep|−Arr p=${midWaldDepArr.p.toFixed(3)})` : ''}
   • Why naive arrivals-only r = +${naive.r_arrivals_only.toFixed(3)} misleads: arrivals correlate r = +${core.asymmetric_ledger_ols.corr_arr_vs_all_lost.toFixed(3)} with lost production.

4. Pre-Shot Crunch-Time Filter (2025–26 Play-by-Play):
   PreShotMargin = |(H − pts_H_on_play) − (A − pts_A_on_play)| ≤ 5
   Window = (Q4 ∧ sec ≤ 300) ∨ OT. AP Top 25 D-I rookies: ${apNewClutch.all_pct.toFixed(1)}% → ${apNewClutch.clutch5_pct.toFixed(1)}% (z = ${apNewClutch.z5.toFixed(2)}, p = ${apNewClutch.p5.toExponential(1)}).`}</pre>
                </div>

                <div>
                  <h3 className="chart-h3">Data Cleaning &amp; Verification Log</h3>
                  <ul className="audit-clean-list">
                    <li>
                      <strong>Player identity &amp; start year:</strong> Career tracking starts in 2016–17 (pre-2017
                      box-score coverage is sparse) and groups players by numeric ID rather than name spelling.
                      Multi-team appearances within one season resolve to the player&apos;s maximum-minute primary team.
                    </li>
                    <li>
                      <strong>Strict Division I matchups &amp; historical conferences:</strong> Removed 255–405 annual
                      games against non-D-I opponents so blowouts do not distort margins. Conference memberships are
                      drawn from each season&apos;s game logs rather than the 2026–27 team directory, with two missing
                      historical conference tags restored (Texas A&amp;M-Corpus Christi 2023; Dayton 2024).
                    </li>
                    <li>
                      <strong>2024–25 calendar gap:</strong> Source tables omit 19 regular-season dates and 8 March
                      tournament dates in 2024–25. Expressing all metrics as minute shares and per-team-game impact
                      rates avoids total-minute bias (verified via masked 2024 simulation showing &lt;0.01% share
                      drift).
                    </li>
                    <li>
                      <strong>Forfeits &amp; school rebranding:</strong> Excluded 0–0 placeholder rows and 2–0 forfeits
                      from scoring margins, and unified LIU Brooklyn into LIU after their 2019 merger to eliminate 9
                      phantom transfers.
                    </li>
                    <li>
                      <strong>COVID extra-year graduation cliff:</strong> Fifth-year+ players dropped from{' '}
                      {row2025.pct_5th_plus_yr_all.toFixed(1)}% of all minutes in 2024–25 to{' '}
                      {row2026.pct_5th_plus_yr_all.toFixed(1)}% in 2025–26 as pandemic eligibility expired. We note this
                      drop below the headline comparison so readers do not mistake one-time graduations for portal
                      churn.
                    </li>
                    <li>
                      <strong>Play-by-play score-swap filter:</strong> Excluded{' '}
                      {core.pbp_clutch_2026.t27_excluded_games} 2025–26 games whose play-by-play home/away score
                      columns mismatched official box scores, and computed game margin <em>before</em> adding each
                      shot&apos;s points to avoid post-shot selection bias.
                    </li>
                  </ul>
                </div>
              </div>

              <div style={{ marginTop: 24 }}>
                <h3 className="chart-h3">Lookback-Window Sensitivity Check (Full Career vs. Fixed 5-Yr &amp; 3-Yr Windows)</h3>
                <p className="chart-sub" style={{ marginBottom: 10 }}>
                  Confirms the 2019–20 to 2025–26 decline in homegrown minutes and rise in retained transfers hold under
                  fixed equal-length lookback windows (not just from a growing historical database).
                </p>
                <div className="data-table-wrap" style={{ marginTop: 0 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Season</th>
                        <th className="num">Career Homegrown</th>
                        <th className="num">5-Yr Window HG</th>
                        <th className="num">3-Yr Window HG</th>
                        <th className="num">Career Retained Tr.</th>
                        <th className="num">5-Yr Retained Tr.</th>
                        <th className="num">3-Yr Retained Tr.</th>
                        <th className="num">5th+ Yr All Min</th>
                      </tr>
                    </thead>
                    <tbody>
                      {core.season_trend
                        .filter((r) => r.season >= 2020)
                        .map((r) => (
                          <tr key={r.season}>
                            <td className="num">{r.label.replace('-', '–')}</td>
                            <td className="num">{r.all.ret_h.toFixed(2)}%</td>
                            <td className="num">
                              {r.robustness.all_5yr ? `${r.robustness.all_5yr.ret_h.toFixed(2)}%` : '—'}
                            </td>
                            <td className="num">
                              {r.robustness.all_3yr ? `${r.robustness.all_3yr.ret_h.toFixed(2)}%` : '—'}
                            </td>
                            <td className="num">{r.all.ret_t.toFixed(2)}%</td>
                            <td className="num">
                              {r.robustness.all_5yr ? `${r.robustness.all_5yr.ret_t.toFixed(2)}%` : '—'}
                            </td>
                            <td className="num">
                              {r.robustness.all_3yr ? `${r.robustness.all_3yr.ret_t.toFixed(2)}%` : '—'}
                            </td>
                            <td className="num">{r.pct_5th_plus_yr_all.toFixed(2)}%</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </SmoothCollapse>
        </div>
      </footer>
    </>
  );
};
