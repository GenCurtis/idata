# The Roster Ledger

How do transfers change who gets the 200 player-minutes in a basketball game? The Roster Ledger follows roster continuity and turnover in NCAA Division I women’s basketball from 2019–20 through 2025–26. Explore conference flows or look up a team to see who stayed, arrived, and left. [Open the interactive site](https://gencurtis.github.io/idata/).

Yu-Chao (Curtis) Wang created the site for Purdue’s 2027 Boiler Up, Hammer Data Challenge and the Big Ten Academic Alliance Data Viz Championship. [Author and methods](https://gencurtis.github.io/idata/#methodology).

## Run the site

From the repository root, install the dependencies with Node.js 22 and start the development server.

```sh
npm --prefix code ci
npm --prefix code run dev
```

`npm --prefix code run verify` runs the tests, builds the site in `code/dist/`, and checks the displayed statistics against the published data. `npm --prefix code run benchmark` checks the built site in Chromium.

## Reproduce the data

The site reads three JSON files in `code/public/data/`. To recalculate them, download `games.parquet`, `team_box.parquet`, `game_box.parquet`, `play_by_play.parquet`, `teams.parquet`, and `rankings.parquet` into `data/raw/`. [Official competition dataset](https://uofi.app.box.com/s/vhbl9evt5aoqyiduq4pkgehm5on9cuaq).

Create a Python 3.11 environment with `uv venv .venv --python 3.11 --link-mode hardlink`. Activate it with `.venv\Scripts\Activate.ps1` in PowerShell or `source .venv/bin/activate` on macOS and Linux, then run these commands from the repository root.

```sh
uv pip install --link-mode hardlink -r requirements.txt
python -I experiments/rq1-roster-ledger/build_data.py
python -I experiments/rq1-roster-ledger/verify_data.py
```
