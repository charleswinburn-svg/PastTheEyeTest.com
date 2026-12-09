#!/usr/bin/env bash
# games_live.sh: NHL game cards as each game finishes (nhl_live/watch.py). Cron starts it every afternoon:
#
#   0 17 * * * /var/www/pasttheeyetest.com/nhl/games_live.sh > /dev/null 2>&1
#
# It checks every minute and pushes each game's card as soon as the NHL's shift chart is complete (a few minutes
# after the horn). It stops once the night's games are all up, and before 09:00 UTC in any case, so it never
# overlaps the nightly run. A second copy exits quietly. Log: $NHL_DATA_DIR/logs/games_live_latest.log

set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export NHL_DATA_DIR="${NHL_DATA_DIR:-/var/lib/pte-nhl}"
VENV="${NHL_VENV:-$NHL_DATA_DIR/venv}"
export NHL_DATA="${NHL_GAME_MODELS:-$NHL_DATA_DIR/game_cards}"

mkdir -p "$NHL_DATA_DIR/logs"
exec 9>"$NHL_DATA_DIR/games_live.lock"
if ! flock -n 9; then
    echo "nhl/games_live.sh is already running"
    exit 0
fi

LOG="$NHL_DATA_DIR/logs/games_live_$(date -u +%Y-%m-%d_%H%M).log"
ln -sfn "$LOG" "$NHL_DATA_DIR/logs/games_live_latest.log"
{ ls -1t "$NHL_DATA_DIR"/logs/games_live_20*.log 2>/dev/null || true; } | tail -n +31 | xargs -r rm -f

cd "$REPO"
exec "$VENV/bin/python" -u -m nhl_live.watch "$@" >> "$LOG" 2>&1
