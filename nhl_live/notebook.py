"""The game-score notebook's own functions, loaded for the hockey game card.

notebooks/nhl/nhl_game_score.ipynb is the model code, as for the nightly ratings (nhl/nbrun.py): its setup, scraper,
game-score and live-scoring cells run here unchanged in one namespace, with the Drive folder swapped for NHL_DATA and
the Colab-only lines dropped. Two things the notebook reads from Drive come from elsewhere instead:

  * the 5v5 and special-teams context ratings (off_3y, def_3y, pp_off_3y, pk_def_3y) come from the site's season
    files, public/nhl/skaters_*.json, which the nightly run keeps current;
  * the "better than" pool is in goals above replacement, from NHL_DATA/live/game_scores.parquet (nhl_live.season).

NHL_DATA needs the notebook's saved models: game_score_model.json, live_xg_meta.json and live_xg_{EV,PP,SH,EN}.json.
To change the model, change the notebook in Colab and replace the file in notebooks/nhl/ (keep the name).
"""
import ast
import os
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))
from nhl import nbrun  # noqa: E402

NB = REPO / "notebooks" / "nhl" / "nhl_game_score.ipynb"
SECTIONS = {1, 2, 3}                       # setup, scraper functions, game score functions
LIVE_SECTION = 9                           # live scoring: only the cell that defines score_game
DRIVE_READS = {"LIVE_RATINGS", "_hist", "POOL"}   # set here instead (see the module note)
MODEL_FILES = ["game_score_model.json", "live_xg_meta.json"] + [f"live_xg_{s}.json" for s in ("EV", "PP", "SH", "EN")]


def missing(data_dir):
    return [f for f in MODEL_FILES if not (Path(data_dir) / f).exists()]


def _drop_drive_reads(src):
    """Blank the top-level statements that read player_ratings.csv / game_scores.csv (line numbers kept)."""
    lines = src.split("\n")
    for node in ast.parse(src).body:
        names = set()
        if isinstance(node, ast.Assign):
            for t in node.targets:
                names |= {n.id for n in ast.walk(t) if isinstance(n, ast.Name)}
        elif isinstance(node, ast.Delete):
            names |= {n.id for t in node.targets for n in ast.walk(t) if isinstance(n, ast.Name)}
        if names & DRIVE_READS:
            for k in range(node.lineno - 1, node.end_lineno):
                lines[k] = ""
    return "\n".join(lines)


def load(data_dir, quiet=True):
    """Run the notebook's function cells; returns their namespace."""
    data_dir = Path(os.path.expanduser(str(data_dir)))
    gone = missing(data_dir)
    if gone:
        raise FileNotFoundError(f"{data_dir} is missing {', '.join(gone)} (from the game-score notebook, sections 7-8)")
    ns = {"__name__": "nhl_game_score"}
    for num, _title, cells in nbrun.sections(NB):
        if num in SECTIONS:
            run = cells
        elif num == LIVE_SECTION:
            run = [(i, s) for i, s in cells if "def score_game" in s]
        else:
            continue
        for i, src in run:
            src = nbrun._clean(src, data_dir)
            if num == LIVE_SECTION:
                src = _drop_drive_reads(src)
            nbrun._exec_cell(src, f"<{NB.name} cell {i}>", ns)
    ns["session"].headers.update({"User-Agent": "pte-game-cards/0.1"})
    ns["CACHE_DIR"].mkdir(parents=True, exist_ok=True)
    _every_count(ns)
    return ns


COUNTS = ("a1", "a2", "blocks", "pen_taken", "pen_drawn", "fo_won", "fo_lost", "takeaways", "giveaways", "hits")


def _every_count(ns):
    """event_counts leaves out a column nobody had in that game, and a game with no penalties then breaks
    components (out.pen_drawn). Over a season every column is there, so only a single game needs this."""
    inner = ns["event_counts"]

    def event_counts(sh, ev):
        out = inner(sh, ev)
        for c in COUNTS:
            if c not in out:
                out[c] = 0.0
        return out
    ns["event_counts"] = event_counts
