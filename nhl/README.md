# NHL pipeline

Runs the three notebooks in `notebooks/nhl/` on the droplet and pushes the results to GitHub:

```
NHL API ─▶ scrape ─▶ xG ─▶ ratings ─▶ check ─▶ export ─▶ push
           scraper    modeling  ratings            public/nhl/*.json
           notebook   notebook  notebook
```

One command does all of it: `nhl/nightly.sh`. Cron runs the same command every morning.

**The notebooks are the model code.** Nothing was re-typed into `.py` files. `nhl/nbrun.py`
executes their code cells as they are, with the Drive folder swapped for the droplet's data
folder and the Colab-only lines (Drive mount, `!pip`) dropped. To change the model, change the
notebook in Colab, download it, and replace the file in `notebooks/nhl/` (keep the file name).

## What goes where

| Where | What |
|---|---|
| GitHub, `public/nhl/` | The site files: every column of the skater and goalie ratings per season, players with flags, WAR history and tiers, team WAR, and `meta.json`. Pushed by the nightly run. |
| Droplet only, `/var/lib/pte-nhl/` | Everything the notebooks write to Drive today, under the same names: `shots_/events_/toi_/stints_YYYY.csv`, `players.csv`, `xg_final.csv`, `player_ratings.csv`, `goalie_ratings.csv`, `team_war.csv`, and `nhl_cache/`. |

The raw tables stay off GitHub because of their size: a season of shots is close to GitHub's
100 MB file limit and the play-by-play cache is several GB.

## One-time setup on the droplet

```bash
cd /var/www/pasttheeyetest.com && git pull
```

```bash
sudo mkdir -p /var/lib/pte-nhl && sudo chown "$USER" /var/lib/pte-nhl
```

Optional, and it saves hours on the first night: copy what you already have on Drive into
`/var/lib/pte-nhl/` (the season CSVs, `xg_final.csv`, `players.csv`, the `nhl_cache/` folder, and
`xg_config.json` if you saved one from Colab). Anything that is there is used; anything missing is built.

## Before bed: the first run

```bash
cd /var/www/pasttheeyetest.com && nohup nhl/nightly.sh > /dev/null 2>&1 &
```

```bash
tail -f /var/lib/pte-nhl/logs/latest.log
```

`nohup` keeps it running after you close the terminal. What the first run has to do:

| Step | From nothing | With the Drive files copied over |
|---|---|---|
| Scrape 2019-20 to now, plus details for about 2,500 players | 6–7 hours | minutes (current season only) |
| Tune the xG model (once; skipped when `xg_config.json` exists) | 1–2 hours | 1–2 hours, or none |
| Score xG, fit ratings, export, push | about 1–1.5 hours | about 1–1.5 hours |

If a stage fails, the log's last line says which one. Fix the cause and pick up from there:

```bash
nhl/nightly.sh --from ratings
```

## Every night: cron

```bash
crontab -e
```

Add this line (10:00 UTC, after the West Coast games and well before the 16:30 UTC baseball update):

```
0 10 * * * /var/www/pasttheeyetest.com/nhl/nightly.sh > /dev/null 2>&1
```

A normal night scrapes the new games, re-scores the current season's xG, refits the ratings,
checks the numbers and pushes `public/nhl/`. When no new games finished it stops after the
scrape. A second copy never starts while one is running.

The push goes to whatever branch the droplet's checkout is on, with the same pull-rebase-push
the baseball update uses, and commits only `public/nhl/`.

## What the run decides for you

- **Finished seasons are scraped once.** The current season is rebuilt from the cache each night
  from the schedule's finished games; games whose shift chart was missing are retried.
- **Games with no shift chart fall back to the NHL's printed shift report.** The shift API
  sometimes returns nothing for a run of games (all of October 22–28, 2026, for one). For those,
  `nhl/shift_reports.py` reads the "TOI Shift Report" pages on nhl.com instead; on games where
  both exist the two sources give identical shifts. The current season does this on its own
  every night. For earlier seasons, run it once:
  `nhl/nightly.sh --refill-shifts --refresh-all --all` (re-scores xG and rewrites every season's site files).
- **Duplicate shift records are merged** before anything is built (`merge_shifts` in `run.py`).
  The NHL's charts sometimes list a shift twice, which made the ice-time file undercount 5v5.
- **xG settings** (`xg_config.json`: `hp`, `ntrees`, `H`) come from section 8 of the modeling
  notebook. They are searched for once and reused; `--tune` searches again.
- **Earlier seasons' xG is kept** as it was; only the current season is re-scored each night.
  `python -m nhl.run xg --refresh-all` re-scores everything.
- **Earlier seasons' site files are kept** too, so a finished season's published numbers do not
  drift. `python -m nhl.run export --all` rewrites them; do that after changing a notebook and
  once when a season ends.
- **Checks before publishing.** If the current season's 5v5 minutes per game, xG-to-goals ratio
  or player counts look wrong, nothing is exported or pushed and yesterday's files stay live.
- **The ratings notebook still chooses its own shrinkage and weights each run**, as it does in
  Colab. When a choice differs from the previous run the log says so (`NOTE settings ...`).

## Team pages and the line tool

`nhl/team_site.py` writes `public/nhl/team_{season}.json` during the export stage, for the Teams and
Lines pages:

- **League ranks** on ten team numbers: goals and expected goals for and against per game,
  penalty differential per game, power play and penalty kill goals per 60, the same expected
  (power play adjusted for who shot, penalty kill adjusted for who was in goal), and team GSAx.
- **Every unit that played together**: 5v5 forward lines and D pairs, five-man power play units and
  four-man penalty kill units, with ice time, goals and expected goals for and against.
- **An optimal lineup** from the players in the lineup for at least 2 of the team's last 4 games: four
  lines, three pairs, two goalies, two power play and two penalty kill units, with typical minutes per
  game for each slot (measured from real usage), and an "out lately" note for good players who are
  missing (injured or scratched). How players are valued and units built is described at the top of
  `nhl/lineup.py`: every part of a player's ratings in goals per 60 (offense, defense, finishing, setup,
  penalties, faceoffs, power play, penalty kill), blended with his current deployment when his ratings
  rest on few minutes; real results for units that already play together; one of the team's top four
  centers on every line; left and right shots on D pairs and power plays. Decision trees on each unit's
  skill mix, and the handedness and no-center effects, are tested on seasons the ratings did not see
  and only used when they predict better. The log prints those tests and what a faceoff win is worth.

The Teams page shows the league ranks; the Lines page shows the units. The optimal lineup is still built into the
file but is not shown on the site.

`nhl/standings.py` writes `public/nhl/standings_{season}.json` in the same stage, for the season under way: the four
boxes at the top of the Teams page. Points% and place come from the NHL's standings. xPoints% comes from the shots in
`game_cards/`: each shot's xG is adjusted for the goalie in net, and each game is worth 2 points for the chance of
winning plus 1 for the chance of losing past regulation. Playoff odds come from 20,000 simulations of the games left.
To rebuild it alone: `python -m nhl.standings`.

The first run builds every season (a few extra minutes); after that only the current season is
rebuilt. If this step fails, the log says `WARNING team pages not rebuilt` and everything else
still publishes.

## Flags

`players.json` and every ratings row carry a two-letter `flag` code, from the NHL's country of
birth for each player. For a player who should show a different flag, add his id to
`nhl/flag_overrides.json`.

## Game cards

The `games` stage writes `public/nhl/game_cards/<date>.json` (each day's finished games: every player's goals above
replacement in parts, and the shots for the game flow) and `game_cards/index.json`. The site's NHL **Game cards** page reads
them. The scoring is the game-score notebook's own code (`notebooks/nhl/nhl_game_score.ipynb`, loaded by `nhl_live/`).

It needs the notebook's six saved models, copied once from Drive to the droplet:

```bash
mkdir -p /var/lib/pte-nhl/game_cards
# then copy into it: game_score_model.json, live_xg_meta.json, live_xg_EV.json, live_xg_PP.json, live_xg_SH.json, live_xg_EN.json
```

Without them the stage logs "games: skipped" and the rest of the night goes on as before. A problem while scoring is
logged as "games: FAILED" and never stops the ratings from being published.

- **As games finish:** `nhl/games_live.sh` watches the evening's games and pushes each card as soon as the NHL's
  shift chart is complete, usually a few minutes after the horn. Add it to cron next to the nightly line:

```
0 17 * * * /var/www/pasttheeyetest.com/nhl/games_live.sh > /dev/null 2>&1
```

  It checks once a minute, commits only `public/nhl/game_cards/`, and stops once every game is up (and before 09:00 UTC
  in any case, so it never overlaps the nightly run). Its log is `/var/lib/pte-nhl/logs/games_live_latest.log`.
- **Which days, nightly:** the last three days every night, plus any day still waiting on a game (unfinished, or the NHL's shift
  chart not complete yet) for up to a week.
- **"Better than" pool:** the season's baselines and every player-game so far are rebuilt once a week, in
  `game_cards/live/`. The first run of a season reads every game played so far, so it takes a while.
- **Backfill or rebuild by hand:**

```bash
NHL_DATA=/var/lib/pte-nhl/game_cards /var/lib/pte-nhl/venv/bin/python -m nhl_live.publish --since 2026-10-07 --pool
```

When you change `nhl_game_score.ipynb` in Colab, copy the notebook over `notebooks/nhl/nhl_game_score.ipynb` and its
saved models into `game_cards/`.

### Game logs and on/off for past seasons

Each day's run also rewrites `public/nhl/game_cards/logs/` (every player's games, for the player cards' game score
chart) and `public/nhl/game_cards/onoff/` (every skater's 5v5 on/off, game by game, for the **On/off** page). Seasons
before the first game cards come from `nhl_live.season`, which reads every game of a season and keeps the results in
`game_cards/live/`. Run it once for each past season, then rebuild both folders:

```bash
cd /var/www/pasttheeyetest.com
for y in 2019 2020 2021 2022 2023 2024 2025 2026; do
  NHL_DATA=/var/lib/pte-nhl/game_cards /var/lib/pte-nhl/venv/bin/python -m nhl_live.season $y
done
NHL_DATA=/var/lib/pte-nhl/game_cards /var/lib/pte-nhl/venv/bin/python -m nhl_live.game_logs
NHL_DATA=/var/lib/pte-nhl/game_cards /var/lib/pte-nhl/venv/bin/python -m nhl_live.onoff
```

A season the NHL has already cached takes a few minutes; one it hasn't takes longer, since every game's play-by-play
and shift chart is downloaded first. Running a season again replaces it.

## Handy commands

Run from the repository root with the pipeline's Python (`/var/lib/pte-nhl/venv/bin/python`).

| Command | What it does |
|---|---|
| `python -m nhl.run scrape` | Only fetch and build the tables |
| `python -m nhl.run scrape --refill-shifts` | Also retry earlier seasons' games that have no shift chart |
| `python -m nhl.run xg --tune` | Search for xG settings again, then score |
| `python -m nhl.run ratings --skip-diagnostics` | Fit the ratings without section 15's leader and repeatability tables |
| `python -m nhl.run check` | The pre-publish checks on what is on disk |
| `python -m nhl.run export --all` | Rewrite every season's site files |
| `python -m nhl.run games` | Score the recent days' game cards |
| `python -m nhl.run xg --set xg.N_TRIALS=10` | Override a notebook setting for one run (`scraper.`, `xg.` or `ratings.` then the setting's name) |

Environment variables: `NHL_DATA_DIR` (default `/var/lib/pte-nhl`), `NHL_SITE_DIR` (default
`public/nhl` in this repository), `NHL_VENV`, `NHL_FIRST_SEASON` (default 2019), `NHL_GAME_MODELS`
(default `$NHL_DATA_DIR/game_cards`).

## If a notebook's layout changes

`run.py` picks cells by the notebook's numbered headings (`## 8. Hyperparameter tuning`). It
runs scraper sections 1–2 (the functions; `run.py` itself decides which seasons to fetch),
modeling sections 1–5, 8 (only when tuning), 14–17, and ratings sections 1–16. If you renumber
or remove one of those, the run stops with a message naming the section, and the lists in
`run.py` need the new numbers.
