import { useEffect, useMemo, useState } from "react";
import { useTheme } from "../baseball/ThemeContext.jsx";
import { useLocation, setQuery } from "../router.jsx";

// ═══════════════════════════════════════════════════════════
// ROOKIES-ONLY FILTER (the player leaderboards, MLB and NHL)
// ═══════════════════════════════════════════════════════════
// The lists are season → player ids: /rookies_mlb.json (build_rookies.py) and
// /nhl/rookies.json (nhl/rookies.py). The switch is ?rookies=1 in the address, so it can be
// linked and stays on when the season changes.

const cache = new Map();
function load(url) {
  if (!cache.has(url)) {
    cache.set(url, fetch(url).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .catch(() => { cache.delete(url); return {}; }));
  }
  return cache.get(url);
}

// { on, available, keep(playerId) }. `on` is false when the season has no list, so the board
// then shows everyone with the button off. While the list loads, `keep` lets nobody through.
export function useRookies(url, season) {
  const { query } = useLocation();
  const [lists, setLists] = useState(null);
  useEffect(() => {
    let live = true;
    load(url).then(d => { if (live) setLists(d); });
    return () => { live = false; };
  }, [url]);
  return useMemo(() => {
    const list = lists?.[String(season)];
    const ids = new Set(list || []);
    const available = !lists || !!list;
    return { on: query.rookies === "1" && available, available, keep: id => ids.has(Number(id)) };
  }, [lists, season, query.rookies]);
}

export function RookieToggle({ rookies, season, style }) {
  const { theme: t } = useTheme();
  const { on, available } = rookies;
  const year = String(season).endsWith("P") ? String(season).slice(0, 4) : null;
  return (
    <button type="button" aria-pressed={on} disabled={!available}
      onClick={() => setQuery({ rookies: on ? null : 1 })}
      title={!available ? "No rookie list for this season"
        : year ? `Show only players who will still be rookies in ${year}` : "Show only this season's rookies"}
      style={{
        padding: "7px 12px", fontSize: 11, fontWeight: 700, fontFamily: "inherit", whiteSpace: "nowrap",
        background: on ? `${t.accent}26` : t.inputBg, color: on ? t.accent : t.textMuted,
        border: `1px solid ${on ? t.accent : t.inputBorder}`, borderRadius: 6,
        cursor: available ? "pointer" : "not-allowed", opacity: available ? 1 : 0.5, ...style,
      }}>
      Rookies only
    </button>
  );
}
