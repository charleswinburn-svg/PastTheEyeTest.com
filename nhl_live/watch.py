"""Game cards as games finish: checks every minute and pushes each game the moment it can be scored.

    NHL_DATA=/var/lib/pte-nhl/game_cards python -m nhl_live.watch          # what nhl/games_live.sh runs
    NHL_DATA=~/nhl python -m nhl_live.watch --once --no-push               # one check, nothing pushed (a test)

A game can be scored once it is final and the NHL's shift chart covers every period, usually a few minutes after the
horn. Each minute this looks at yesterday's and today's games (New York dates, so late West Coast games still count),
scores the ones that just became ready, writes public/nhl/game_cards/<date>.json and index.json, and commits and pushes
only those files. Games already up are not scored again (the nightly run rescores the recent days in full).

It stops once every game of both days is up (or postponed), and in any case between 09:00 and 17:00 UTC so it never
overlaps the nightly run or the baseball update in the same checkout.
"""
import argparse
import os
import subprocess
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from .live import Live
from .publish import REPO, log, nhl_today, note_days, published, write_day

EVERY = 60                  # seconds between checks
QUIET_UTC = (9, 17)         # hours (UTC) when it does not run: the nightly run and the baseball update


def quiet_hours():
    h = datetime.now(timezone.utc).hour
    return QUIET_UTC[0] <= h < QUIET_UTC[1]


def git(*args):
    return subprocess.run(["git", "-C", str(REPO), *args], capture_output=True, text=True)


def mid_rebase():
    g = REPO / ".git"
    return (g / "rebase-merge").exists() or (g / "rebase-apply").exists()


def push(rel, msg):
    """Commit only the game-card files and push them. Never leaves the checkout in the middle of a rebase."""
    if mid_rebase():
        log("games: NOT pushed: the checkout is in the middle of a rebase. Finish or abort it by hand (nhl/README.md)")
        return False
    git("add", "--", rel)
    if git("diff", "--cached", "--quiet", "--", rel).returncode == 0:
        return True
    who = [] if git("config", "user.email").stdout.strip() else \
        ["-c", "user.name=auto-update", "-c", "user.email=auto@pasttheeyetest.com"]
    c = git(*who, "commit", "-q", "-m", msg, "--", rel)
    if c.returncode:
        log(f"games: commit failed: {(c.stderr or c.stdout).strip()[-300:]}")
        return False
    branch = git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
    if branch == "HEAD":
        log("games: NOT pushed: the checkout is not on a branch")
        return False
    for attempt in range(3):
        p = git("pull", "--rebase", "--autostash", "-X", "theirs", "origin", branch)   # our data files win a conflict
        if p.returncode:
            if mid_rebase():
                git("rebase", "--abort")                   # back to where it was, local changes restored
            log(f"games: pull failed (attempt {attempt + 1}): {(p.stderr or p.stdout).strip()[-300:]}")
            time.sleep(5 * (attempt + 1))
            continue
        r = git("push", "origin", f"HEAD:{branch}")
        if r.returncode == 0:
            log(f"games: pushed to {branch}")
            return True
        log(f"games: push failed (attempt {attempt + 1}): {r.stderr.strip()[-300:]}")
        time.sleep(5 * (attempt + 1))
    log("games: not pushed this time; the commit is local and goes out with the next push")
    return False


def check(L, out, today):
    """One pass over yesterday's and today's games. Returns ({day: still waiting} for days with new games,
    names of the new games, games not up yet)."""
    changed, names, left = {}, [], 0
    for day in (today - timedelta(days=1), today):
        try:
            sched = L.schedule(day.isoformat())
        except Exception as e:
            log(f"games: schedule for {day} failed: {type(e).__name__}: {e}")
            left += 1
            continue
        done = published(out, day)
        open_ = [g for g in sched if g["game_id"] not in done and g["state"] not in ("PPD", "CNCL")]
        left += len(open_)
        if not any(g["final"] for g in open_):
            continue
        _, waiting = write_day(L, out, day, keep=done, sched=sched)
        new = published(out, day) - done
        if new:
            changed[day] = waiting
            names += [f"{g['away']}@{g['home']}" for g in sched if g["game_id"] in new]
            left -= len(new)
    return changed, names, left


def watch(data_dir, site_dir, do_push=True, once=False, today=None):
    site = Path(site_dir)
    out = site / "game_cards"          # not "games": a folder must not share the page /nhl/games's path
    out.mkdir(parents=True, exist_ok=True)
    rel = os.path.relpath(out, REPO)
    L = Live(data_dir, site)
    log("games: watching for finished games")
    while True:
        day = today or nhl_today()
        try:
            changed, names, left = check(L, out, day)
        except Exception as e:                              # a bad minute (network, feed): try again next minute
            log(f"games: check failed: {type(e).__name__}: {e}")
            changed, names, left = {}, [], 1
        if changed:
            note_days(out, changed, day, data_dir)
            log(f"games: up: {', '.join(names)}")
            if do_push:
                push(rel, f"NHL game cards: {', '.join(names)}")
        if once:
            return
        if left == 0:
            log("games: every game of today and yesterday is up; stopping")
            return
        if quiet_hours():
            log(f"games: stopping for the day ({left} game(s) not up yet; the nightly run picks them up)")
            return
        time.sleep(EVERY)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--once", action="store_true", help="one check, then stop")
    ap.add_argument("--no-push", action="store_true", help="write the files but do not commit or push")
    ap.add_argument("--today", type=date.fromisoformat, help="testing: act as if it were this date in New York")
    a = ap.parse_args()
    watch(os.environ.get("NHL_DATA", "~/nhl"), os.environ.get("NHL_SITE_DIR", REPO / "public" / "nhl"),
          not a.no_push, a.once, a.today)


if __name__ == "__main__":
    main()
