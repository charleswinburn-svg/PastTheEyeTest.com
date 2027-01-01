# PastTheEyeTest.com — Developer Reference

Comprehensive reference for the project across both repos. Use this when starting fresh sessions to bring an assistant up to speed quickly.

---

## Repos

| Repo | Path | Hosted | Purpose |
|------|------|--------|---------|
| `charleswinburn-svg/PastTheEyeTest.com` | `~/project/` | Vercel | React + Vite frontend, MLB stats UI |
| `charleswinburn-svg/pitch-plus-api` | `~/pitch-plus-api/` | Render free tier | FastAPI Pitch+ scoring service |

**Live API:** `https://pitch-plus-api.onrender.com`
- `/health` returns model + baseline counts
- `/score` POST endpoint accepts `{pitches: [...], is_aaa: bool}`

---

## Frontend (`~/project/`)

### Tech stack
- React + Vite, Tailwind, Cloudscraper-bypassed FanGraphs API
- Dev server: `npm run dev` → `http://localhost:5173`

### Key files

| Path | Purpose |
|------|---------|
| `src/baseball/Summaries.jsx` | Main pitcher/hitter card component, fetches Pitch+ from API |
| `src/baseball/SummaryComponents.jsx` | PitchTable with Stuff+/Loc+/Tun+/Pitch+ columns |
| `src/baseball/BaseballApp.jsx` | Top-level routing |
| `src/baseball/HitterCard.jsx` | Hitter percentile bar charts |
| `src/baseball/PitcherCard.jsx` | Pitcher percentile bar charts |
| `src/baseball/SharedComponents.jsx` | Reusable UI primitives |
| `src/baseball/mlbApi.js` | All MLB Stats API + Savant + parsing helpers (~1100 lines) |
| `baseball_pipeline.py` | Generates `public/baseball_data_{year}.json` from FG + Savant |
| `fangraphs_cookies.txt` | Browser-exported cookies for FG Cloudflare bypass |

### Routes, colors and posts

- **Routes and navigation** (`src/nav/navConfig.js`, `src/router.jsx`, `src/App.jsx`): `/` Articles and
  Updates · `/posts/<slug>` · `/mlb/<section>[/<sub>]` · `/nhl/<view>` · `/palette` (hidden preview).
  `navConfig.js` is the one list of sections, paths and labels; the left sidebar (a drawer plus a bottom
  bar on phones) and the page titles read it. State is in the query string, so views can be linked:
  `/mlb/pitchers?player=694973&season=2026`, `/mlb/summaries/pitcher-season?player=694973&type=R`,
  `/nhl/goalies?id=…&season=…&v=1y`, `/nhl/leaderboards/skaters`. Page controls render into the top bar via
  `<Toolbar>` (`src/nav/Toolbar.jsx`), styled from `src/nav/toolbarStyles.js` so MLB and NHL match.
  Sections without a 2027-projection version open in the latest real season. One `ThemeProvider` in `App.jsx`.
- **One color scale** (`src/ui/colorScale.js`): every value color (percentiles, Plus stats,
  stat-vs-average cells, heatmaps, NHL tiers) comes from `ACTIVE_PALETTE` (Ice → Fire: glacier ice
  = worst, frost = average, orange = best). `binColor`/`textOnBin`/`BIN_COLORS` and `nhlColors.js`
  are built on it. Change the stops there and the whole site follows; `/palette` shows the result.
  The UI accent (tabs, borders) is `accent` in `ThemeContext.jsx` (ice blue; amber kept as `brand`).
- **Percentile rows** use the 100-box strip (`src/ui/PercentileBoxes.jsx`, via `PercentileBoxRow`).
- **Summaries side panels** (`src/baseball/SummarySidePanels.jsx`): "Release point" and
  "Stuff+ by pitch (violin)" options in the left/right dropdowns.

#### Posting an article or update

1. Copy `src/content/posts/_TEMPLATE.md` to `src/content/posts/YYYY-MM-DD-your-slug.md`
   (the URL becomes `/posts/your-slug`).
2. Fill in the front matter: `title`, `type` (`article` = card with its own page, `update` = shown
   in full in the Updates feed), `summary`, optional `tags`, `cover`, `pinned: true`. Remove `draft: true`.
3. Write Markdown below it. Images go in `public/posts/your-slug/` and are linked as `/posts/your-slug/x.png`.
4. Commit. The next build includes it (posts are bundled at build time).
5. **X card:** `share: /posts/your-slug/share.jpg` (1200×630) is the picture X shows when the link is
   posted. Make one from the lead photo with `python3 scripts/make_share_image.py <photo> <share.jpg>`.
   The build (`scripts/socialPages.js`) writes `dist/posts/<slug>/index.html` with the post's
   og:/twitter: tags, and `vercel.json` serves it for `/posts/<slug>`. Share with the post's
   **Post on X** button, or paste the link at the end of an X post: X shows the card and hides the link.

### Data files in `public/`

| File | Source | Refresh |
|------|--------|---------|
| `baseball_data_2026.json` | `baseball_pipeline.py` | After every game day |
| `baseball_trends.json` | Pipeline | Daily |
| `evla_2026.json`, `evla_st_2026.json` | Pipeline | Daily |
| `league_avgs_2026.json` | Pipeline | Daily |
| `race2k_2026.json` | Pipeline | Daily |
| `iswing.json` | `iswing_update.py` (iSwing+ v9) | Daily |
| `rookies_mlb.json` | `build_rookies.py` — season → rookie ids for the leaderboards' "Rookies only" filter (`src/ui/Rookies.jsx`, `?rookies=1`): MLB's own list for real seasons, the 130 AB / 50 IP / 45 roster days rule for the projection season (built once; `--projection` rebuilds) | Daily in season |
| `nhl/rookies.json` | `nhl/rookies.py`, in the NHL nightly export — the same for the NHL, by the Calder Trophy rule | Nightly |
| `iswing_waterfall_{year}.json` | `iswing_update.py` — per-hitter iSwing+ breakdown (Summaries → Hitter iSwing+) | Daily |
| `iswing_meta.json` | `iswing_update.py` — seasons scored by the current model (drives the *new* labels) | Daily |
| `similarity_hitters_{year}.json` | `build_similarity_hitters.py` — hitter similarity vectors (Similar Players panel) | After data updates |
| `similarity_pitchers_{year}.json` | `build_similarity_pitchers.py` — pitcher similarity vectors + per-type arsenal shapes | After scoring |
| `hitter_spray_{year}.json` | `build_hitter_xrv.py` (manual, `.venv-xrv`) — per hitter and batter side, LF/CF/RF (±15° spray split) season totals: RV (Σ delta_run_exp) vs model xRV (Σ per-pitch `xrv`, same scale), BBE %, Barrel% (barrels / zone BBE), avg EV, EV90, avg LA, each percentiled within the same-side pool (qualified hitters with ≥20 BBE from that side; Barrel%/EV/LA stats need ≥5 BBE in the zone). Spray table on the hitter card | With the xRV build |
| `counting_stats_{year}.json` | `baseball_pipeline.py` (`build_counting_stats`) — FanGraphs season lines (G/PA/HR… Off/Def/WPA/WAR; G/GS/IP/W/L/SV… ERA/xERA/WAR) keyed by MLBAM id, for the season-totals table under the cards. Needs FG cookies; left untouched when FG is unreachable | With the pipeline |

### Card layout (MLB cards)

- **Pitcher card** = header · Pro+ bubbles · percentile bars · arsenal · footer (that's the card PNG).
  Beside it on wide screens (under it when narrow): the **release-point diagram**
  (`PitcherSidePanels.jsx` → `ReleaseDiagram`, from `similarity_pitchers_{year}.json`) over the
  **modeling distributions** (`PitcherDistributions.jsx` in `compact` mode). Those panels show no
  heading on the site; their Save-as-PNG adds the player header/footer (`CapturePanel.jsx`, which
  reveals `[data-ptet-capture-only]` elements only inside the html2canvas clone).
- **Hitter card**: under the rolling chart, `HitterBattedBallPanel.jsx` (spray chart with the All /
  Hits-only toggle, 95+ EV and whiff zone plots) and, as its own card/PNG below it, the LF/CF/RF spray-zone field + table
  (`SprayZonePanel.jsx`, from `hitter_spray_{year}.json`). The batted-ball panel is
  built from the player's Savant per-pitch rows
  (`fetchSavantPlayerSeasonCached`, shared with the rolling chart). The Summaries "Hitter Game" /
  "Hitter Season" tabs were removed in its favour.
- Both cards: `CountingStatsTable.jsx` (one row per season 2023→, horizontally scrollable) above
  Similar Players.

### Player similarity (Similar Players panel)

`src/baseball/SimilarPlayers.jsx` sits below the rolling chart on the MLB hitter and
pitcher cards and ranks the most similar player-seasons (2023–2026). The model lives in
`similarity_common.py` (Python) and `src/baseball/similarity.js` (browser) — keep them in step:

- Every stat is z-scored within its own season, clipped ±3. Component distance = weighted RMS
  of z-differences over the stats both players have (a component is blank below half shared).
- Component % = `100 · max(0, 1 − d / D)` with `D` the pool's 95th-percentile pairwise distance
  (`meta.calib`). Overall % = mean of the component %s; the Isolate chips rank on one component alone.
- Hitters: swing traits · contact quality · whiff · discipline. Pitchers: arsenal (pitch type to
  pitch type, usage-weighted, penalty for a pitch only one throws, plus pitch mix) · release ·
  whiff/stuff · command · contact allowed. Horizontal pitcher quantities are mirrored to an
  arm-side convention so LHP/RHP compare directly.
- Expanding a pitcher comp shows `src/baseball/SimilarityFigures.jsx`: a side-corrected movement
  plot (both arsenals overlaid) and a catcher's-view release diagram (arm angle, release height,
  horizontal release, per-pitch-type release points) with a side-view extension strip. The
  per-type release points come from the builder (`rel_x` / `rel_z`, weight 0 in the distance).

Build (hitters need only committed files; pitchers need the season Statcast parquet and the
season grade files from `score_pitches.py`):

```bash
python3 build_similarity_hitters.py --year 2026            # + --parquet tmp/pitch_xrv_2026.parquet for xSLGcon
python3 build_similarity_pitchers.py --year 2026 --parquet tmp/pitch_xrv_2026.parquet --season-dir tmp/output/season
node scripts/test_similarity.mjs                            # sanity checks against the built files
```

Hitter swing traits (bat speed, swing length, fast-swing %, attack angle, tilt, direction, intercept)
are computed from that season's competitive swings — `competitive_swings_{year}.csv` (gitignored,
written by `iswing_update.py --backfill`) plus the daily CSV — so every season uses our swing filter.
Without the CSV the builder prints a WARNING and falls back to the Savant leaderboard values
(bat speed / swing length / fast swing %) and `public/merged_stats.csv` (attack angle / tilt), which use
Savant's own filter. iSwing+ comes from `iswing.json` (re-scored daily for every season); the waterfall
contributions are used only when `iswing_waterfall_{year}.json` reports the model in `iswing_meta.json`.
Rebuild the similarity files after `iswing_update.py` or `baseball_pipeline.py` run — they are snapshots.
Not yet in CI: add both builders to `score-pitches.yml` after the scoring step when ready to ship.

### iSwing+ (v9.1)

One XGBRegressor predicting xwOBAcon per competitive swing from 10 swing-mechanics, adjustability
and effort features (`notebooks/iSwing_Plus_v9_1.ipynb`). Model files at the repo root:
`iswing_model.pkl`, `iswing_scaler.pkl`, `iswing_config.json`.

- Daily: `python3 iswing_update.py` fetches new swings into `competitive_swings_2023_2026.csv`, then
  re-scores every season on hand (that CSV plus the `competitive_swings_{year}.csv` backfill files) and
  writes `iswing.json`, `iswing_waterfall_{year}.json`, `iswing_games_{year}.json`, `iswing_meta.json`
  plus the current-season hitter-card files.
- No leakage: each season is scored from its own swings only. The speed-over-expected norms (fixed
  plate_x bins) are per season and effort_level uses the hitter's own 90th-percentile bat speed that
  season, exactly as in the notebook. iSwing+ is normalized within each season (min 25 swings).
- `python3 iswing_verify.py [--leaderboard iSwing_leaderboard.csv]` re-derives every season with the
  notebook's own code and checks the site's numbers against it, checks that the swings are the
  notebook's (row counts + feature fingerprint it printed), and compares with the notebook's exported
  leaderboard when given.
- `python3 iswing_update.py --resync 2024 2025 2026` rebuilds seasons exactly the way the notebook
  scrapes them (its date windows, pybaseball's game types `R|PO|S`, and the bottom-10% bat-speed
  filter applied within each window), replaces them and re-scores. The daily job filters each day's
  fetch instead, so run this after a season ends to line the site up with a notebook re-scrape.
- Past seasons (one-time): `python3 iswing_update.py --backfill 2023 2024 2025` fetches each season from
  Savant into `competitive_swings_{year}.csv` (gitignored; keep them — the daily run re-scores them), or
  `--csv PATH` takes them from an existing swings CSV.
- Waterfall bars are the model's own feature contributions vs the average qualified hitter,
  converted to iSwing+ points; they always sum to the hitter's iSwing+ − 100.
- The *new* label shows on iSwing+ only for seasons listed in `iswing_meta.json`;
  set `SHOW_ISWING_NEW = false` in `SharedComponents.jsx` to retire it.

### Pitch+ integration in React

In `Summaries.jsx`:

```js
fetch("https://pitch-plus-api.onrender.com/score", {
  method: "POST",
  body: JSON.stringify({ pitches: payload, is_aaa: isAAA }),
})
```

Returns per-pitch grades. Aggregated by pitch type:

```js
{ FF: { stuffPlus: 105, locPlus: 98, tunnelPlus: 102, pitchPlus: 103 } }
```

Spread into PitchTable rows (in `SummaryComponents.jsx`):

```jsx
const ppData = pitchPlus?.[row.type] || {};
const rowExt = pitchPlus ? { ...row, ...ppData } : row;
```

`EFF_KEYS` includes `stuffPlus`, `locPlus`, `tunnelPlus`, `pitchPlus` — all use 100-centered red/green coloring.

### Two-way player handling (Ohtani)

Three places use **per-group** dedup sets so two-way players appear in both pitchers and hitters:

1. `mlbApi.js#fetchLeagueStatLeaders` — `seenPitchers` and `seenHitters` are independent
2. `Summaries.jsx` roster merge (line ~134) — separate sets when merging `fetchAllPlayers` + `fetchLeagueStatLeaders`
3. `Summaries.jsx` boxscore scan (line ~152) — separate sets when scanning game boxscores

`fetchGameLog(playerId, season, group, sportId)` accepts `sportId` so MLB tab pulls sportId=1 only and AAA tab pulls sportId=11 only. Two-way players see correct level on each tab.

### Player coverage

- `fetchAllPlayers()` — 40-man rosters via `/teams/{id}/roster?rosterType=fullRoster`
- `fetchLeagueStatLeaders()` — paginated `/stats?stats=season&playerPool=All`, returns ~4300 pitchers including DFA'd/released
- Boxscore scan as third tier of redundancy
- Result: ~4300 pitchers loaded, 3300 hitters

### FanGraphs Cloudflare bypass

All leaderboard pulls go through `fg_client.py` (`fetch_rows`). Since 2026-12-15 FanGraphs returns at most
**200 rows per request**, so it pages until the whole leaderboard is in, and returns nothing rather than a
cut-off one. Order of fallback:

1. **Browser cookies** (most reliable) — uses `fangraphs_cookies.txt` from `Get cookies.txt LOCALLY` Chrome extension
2. **cloudscraper** — handles JS challenges
3. **Direct API** — plain `requests`
4. **Selenium**, then **pybaseball** — last resorts, for the pitching leaderboard only

Before writing, `baseball_pipeline.py` compares each file with the existing one and keeps the old data when a
section or stat falls below 60% of its previous count (warnings are repeated at the end of the run). Use
`--force` when a big drop is real. Checks: `python3 scripts/test_fg_client.py`.

Cookies expire every few hours — re-export when pipeline 403s.

---

## Backend (`~/pitch-plus-api/`)

### Tech stack
- FastAPI on Render free tier (cold starts ~30s)
- Python 3.11, LightGBM 4.x, pandas, numpy
- Push to `main` → Render auto-redeploys (~3 min)

### Pitch+ Modeling System

Four 100-centered grades per pitch:

```
Pitch+ = combined overall grade
├── Stuff+    →  Pitch quality in isolation (velo, movement, spin, release, slot)
├── Location+ →  Location quality given pitch type and batter side
└── Tunnel+   →  Sequencing/tunneling vs pitcher's fastball
```

**Combination formula** (`models/final_model_config.json`):
```
xRV_final = 0.827 × xRV_stuff + 0.867 × xRV_location + 0.211 × xRV_tunnel + 0.0049
```

Holdout R² ≈ 0.033 combined (pitch quality is genuinely noisy — most run value variance is sequencing/batter quality/randomness).

### Stuff Model (v4 — current)

`models/stuff_model_2025.txt` + `stuff_model_metadata.json` define 22 features:

| Group | Features |
|-------|----------|
| Velocity | `release_speed`, `fb_velo`, `delta_velo` |
| Movement | `arm_side_break` (handedness-corrected pfx_x), `pfx_z`, `total_movement` |
| Spin | `release_spin_rate`, `spin_axis_sin`, `spin_axis_cos`, `spin_efficiency` |
| Release | `release_extension`, `release_pos_x` |
| Drag | `ay`, `ay_residual` (actual − regression(velo,spin) per pitch type) |
| Arm slot | `arm_angle`, `arm_angle_std`, `arm_angle_dev`, `pfx_x_dev_from_slot`, `pfx_z_dev_from_slot` |
| Categorical | `p_throws_cat`, `stand_cat`, `same_side` |

**Monotone constraints** on 5 features force sensible directions: more velo/extension/lower drag/more ride → never worse Stuff. Holdout R² = 0.0021 (lower than v3 unconstrained but generalizes better to extreme values).

**Slot regression** (per `pitch_type, p_throws`) in `models/slot_regression.json`:
```
expected_arm_side_break = slope_x * arm_angle + intercept_x
expected_pfx_z          = slope_z * arm_angle + intercept_z
```
Pitchers without `arm_angle` baseline → all 5 AA features = NaN, LightGBM uses learned default branches (effectively neutralizing AA splits).

### Location Models

10 separate per-pitch-type LightGBM models (`location_model_FF_2025.txt` etc.). Features:
- `plate_x`, `plate_z` (raw)
- `plate_x_adj` (handedness-mirrored)
- `zone_center_dist` (Euclidean)
- `in_zone` (binary)
- `out_of_zone_dist` (Euclidean from nearest zone edge)
- `balls`, `strikes`, `count_state`
- `stand_cat`, `same_side`

Forkballs (FO) alias to splitter (FS) for scoring; "Forkball" still displays in UI.

### Tunnel Model

`models/tunnel_model_2025.txt` — uses Stuff features + fastball baselines from `pitcher_baselines.json`:
- `fb_tunnel_x/z` (FB at tunnel point ~25 ft from plate)
- `fb_plate_x/z` (FB plate location)
- `release_diff_x/z`, `tunnel_diff_x/z`, `late_break_x/z`

### Norm calibration (`pitch_plus_norm.json`)

`build_component_norms.py` supports three modes per component:

| Mode | Default for | Effect |
|------|-------------|--------|
| `per-type` | Loc+ | Each pitch type centered at 100. Hides cross-type quality differences. |
| `global` | (none) | One mean/std for all pitches. Sweepers center ~107, FFs ~97. |
| `hybrid` ⭐ | Stuff+, Tun+, Pitch+ | Global mean (cross-type comparable) + per-type std (within-type spread preserved). |

Why hybrid for Stuff+: sweepers genuinely have lower xRV than fastballs (-0.010 vs -0.001 mean). Per-type forces both to 100, hiding that fact. Hybrid lets sweepers correctly grade ~107.

```bash
python3 build_component_norms.py --parquet pitch_xrv_2025.parquet
# Defaults: stuff/tun/pitch=hybrid, loc=per-type
```

### Critical files

```
~/pitch-plus-api/
├── server.py                    # FastAPI scoring endpoint (~370 lines)
├── score_pitches.py             # Batch scoring used by leaderboard scripts
├── models/
│   ├── stuff_model_2025.txt              # v4 LightGBM Stuff model
│   ├── stuff_model_metadata.json
│   ├── tunnel_model_2025.txt             # Tunnel model
│   ├── location_model_{FF,SI,FC,SL,ST,CU,KC,CH,FS,SV}_2025.txt  # 10 location models
│   ├── final_model_config.json           # Weights + intercept
│   ├── pitch_plus_norm.json              # MLB norms (means/stds per type)
│   ├── pitch_plus_norm_aaa.json          # AAA norms (lower-bar opponents)
│   ├── pitcher_baselines.json            # Per-pitcher rolling FB metrics (~1000 pitchers)
│   ├── pitcher_arm_angles.json           # Per-pitcher rolling 3-start arm angle
│   └── slot_regression.json              # Per-(pitch_type, hand) slot coefs
├── statcast_mlb_2025.parquet             # 2025 Statcast w/ arm_angle (~700K pitches)
├── statcast_mlb_2026.parquet             # 2026 Statcast (current season)
├── pitch_xrv_2025.parquet                # 2025 with xRV computed
└── pitch_xrv_2026.parquet                # 2026 with xRV computed
```

### Build scripts

| Script | What |
|--------|------|
| `build_pitcher_baselines.py` | Rolling 60-day FB baselines for tunneling |
| `build_arm_angle_baselines.py` | Rolling 3-start arm angle stats |
| `build_slot_regression.py` | Per-(pitch_type, hand) slot + drag regression |
| `build_component_norms.py` | Calibrate Stuff+/Loc+/Tun+/Pitch+ norms (chunked, hybrid mode) |
| `build_aaa_norms.py` | AAA-specific norms |
| `fetch_statcast_chunked.py` | Pull Statcast → parquet (auto-detects opening day, preserves game_type/game_pk) |
| `fetch_statcast_aaa.py` | Pull AAA Statcast (Savant minors search) → `pitch_aaa_{yr}.parquet`; `--probe YEAR` validates the source first |
| `build_pitcher_arsenal.py --level aaa` | AAA arsenal panel → `public/pitcher_arsenal_aaa_{yr}.json` |
| `build_pitcher_grade_dist.py --level aaa` | AAA grade distributions (MLB scale) → `public/pitcher_grade_dist_aaa_{yr}.json` |

AAA pitcher cards are graded on the MLB scale but never touch MLB files: the whole AAA build runs via
`pitch-plus-api/update_aaa_pitchers.sh`, which writes only `*_aaa_*` outputs and checksums every MLB file before and after.

### Diagnostic scripts

| Script | What |
|--------|------|
| `diff_scoring.py` | Compare live API output vs script output (catches sync drift) |
| `show_stdev.py` | Empirical stds at pitch / game / season level |
| `diag_stuff_by_pitch_type.py` | Per-type xRV distribution, per-type vs global Stuff+ |

### Leaderboard scripts

| Script | What |
|--------|------|
| `daily_stuff_plus.py` `<date>` | Top 10 starters/relievers by Stuff+ for date |
| `daily_location_plus.py` `<date>` | Same for Location+ |
| `daily_tunnel_plus.py` `<date>` | Same for Tunnel+ |
| `daily_pitch_plus.py` `<date>` | Same for Pitch+ |
| `daily_starter_pitchplus.py` `<date>` | Top 10 starters (≥50 pitches) |
| `daily_reliever_pitchplus.py` `<date>` | Top 10 relievers (≥10 pitches) |
| `season_starter_pitchplus.py` | ≥4 GS, ≥20 IP starters |
| `season_reliever_pitchplus.py` | ≥6 G, 0 GS pure relievers |
| `season_pitchtype_leaders.py` | Top 10 per pitch type (≥10 thrown) |
| `season_bottom10_pitchplus.py` | Worst starters + relievers combined |
| `pitch_plus_player.py` | Single player arsenal lookup by name |
| `pitch_plus_leaderboard.py` | Combined overall + per-type leaders |
| `pitch_plus_distribution.py` | Histograms across pitch types |
| `pitch_plus_bellcurves.py` | KDE bell curves |
| `pitch_plus_bellcurves_colab.py` | Colab-friendly version |

All season scripts use `reg_season_filter.py` to exclude spring training/postseason.

### server.py architecture

```
POST /score {pitches, is_aaa} →
  map_pitch()        — MLB API JSON → flat dict (pfxX/pfxZ from inches→feet via /12)
  engineer features  — Stuff (22) + Location (per-pitch-type) + Tunnel features
  predict()          — DataFrame to LightGBM (preserves categorical dtypes — critical bug fix)
  combine            — weighted xRV_stuff + xRV_loc + xRV_tunnel + intercept
  normalize          — z-score per type → 100-centered grade per component
  return per-pitch [stuff_plus, loc_plus, tunnel_plus, pitch_plus, xRV components]
```

Loaded on startup: stuff/tunnel/10×location models, pitcher_baselines, pitcher_arm_angles, slot_regression, MLB+AAA norms.

`/health` returns counts of all loaded resources for debugging.

---

## Critical bug fixes applied

These took significant debugging — preserve the fixes:

1. **pfx_x/pfx_z units** — MLB Stats API returns INCHES, models trained in FEET. React divides by 12 in `Summaries.jsx#payload` construction.
2. **Categorical encoding** — Server must pass `pd.Categorical(...)` directly, NOT `.codes`. And pass DataFrame (not `.values`/numpy) to `model.predict()` so categoricals survive.
3. **out_of_zone_dist** — Euclidean (sqrt of squares), not Manhattan (sum). Mismatched training-time formula caused location drift.
4. **Trailing-60-day baselines** — Both `score_pitches.py` and `server.py` read from same canonical `models/pitcher_baselines.json`, rebuilt daily.
5. **Two-way players** — Per-group `seen` sets (3 places: mlbApi, Summaries roster merge, Summaries boxscore scan) so Ohtani lands in both pitchers and hitters.
6. **fetchGameLog sportId** — Pass sportId so MLB tab gets MLB games only and AAA tab gets AAA games only.
7. **Sweepers being flattened** — Hybrid norm mode (global mean + per-type std) preserves cross-type quality differences.
8. **Memory in batch scoring** — `build_component_norms.py` uses 50K-row chunking to avoid OOM with v3+ feature set.

---

## Common workflows

### Daily refresh (could be a GitHub Action)
```bash
cd ~/pitch-plus-api
python3 fetch_statcast_chunked.py --year 2026
python3 build_pitcher_baselines.py --parquet pitch_xrv_2026.parquet
python3 build_arm_angle_baselines.py --year 2026
git add models/*.json
git commit -m "nightly baseline refresh"
git push   # Render auto-redeploys
```

### When models retrain
```bash
cd ~/pitch-plus-api
cp new_stuff_model.txt models/stuff_model_2025.txt
cp new_metadata.json models/stuff_model_metadata.json
python3 build_slot_regression.py --parquet statcast_mlb_2025.parquet
python3 build_component_norms.py --parquet pitch_xrv_2025.parquet
git add models/ && git commit -m "model retrain" && git push
```

### Daily leaderboards
```bash
python3 daily_pitch_plus.py 2026-04-25
python3 season_starter_pitchplus.py
python3 season_pitchtype_leaders.py
```

### Frontend dev
```bash
cd ~/project
# Refresh FanGraphs cookies if pipeline 403s:
#   1. Visit fangraphs.com in Chrome (logged in)
#   2. Use 'Get cookies.txt LOCALLY' extension
#   3. cp downloaded cookies.txt fangraphs_cookies.txt

python3 baseball_pipeline.py public 2026  # generates public/*.json
npm run dev
```

### Verify Render is alive
```bash
curl -s https://pitch-plus-api.onrender.com/health
# Should return: {"status":"ok", "models":10, "baselines":1000+, "arm_angles":850+, ...}
```

---

## Local environment

| Tool | Path/Version |
|------|-------------|
| Python | `/usr/bin/python3` (3.11) |
| Chromium | `/usr/bin/chromium` |
| Chromedriver | `/usr/bin/chromedriver` |
| Node | via NodeSource |
| Pip | Use `--break-system-packages` flag (Debian Bookworm) |

User runs Linux container on a Chromebook (`~` is `/home/charleswinburn`). Downloads come from `/mnt/chromeos/MyFiles/Downloads/`.

---

## Pending / nice-to-haves

- Move daily refresh into a GitHub Action so Render always has fresh baselines without manual push
- AAA per-pitch arm_angle (Savant's CSV API doesn't expose minor league level — currently NaN-falls-back for AAA-only pitchers)
- Investigate increasing combined model R² past 0.033 — likely needs better count-context features
- Explore adding pitch sequence (previous pitch type/location) as Tunnel input
- Bell curve dashboard in React using same data as `pitch_plus_bellcurves.py`

---

## Quick-start prompt for a fresh chat

> I'm working on PastTheEyeTest.com — a baseball stats web app with a Pitch+ scoring system. Two repos: `~/project/` (React/Vite frontend) and `~/pitch-plus-api/` (FastAPI on Render free tier providing live Pitch+ scoring). The Pitch+ system is a 3-stage LightGBM model (Stuff + Location + Tunnel) producing four 100-centered grades. I have a developer README I can paste with full details. What I need help with today: [TASK]
