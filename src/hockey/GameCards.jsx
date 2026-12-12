import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "../baseball/ThemeContext.jsx";
import { SearchableSelect, saveCardAsPng, NUM_FONT } from "../baseball/SharedComponents.jsx";
import FitToWidth from "../FitToWidth.jsx";
import { Segmented, rasterizeSvgImages, imagesSettled } from "./PlayerCard.jsx";
import GameCard, { cardWidth } from "./game/Card.jsx";
import { nhlCardModel } from "./game/model.js";
import { useNhl, logoUrl } from "./nhlData.js";

// ═══════════════════════════════════════════════════════════
// NHL GAME CARDS: pick a date and a game, then a team. The card (game/Card.jsx) shows that team's game: every
// player's goals above replacement in parts (forwards, defensemen, goalies), the expected-goals game flow and where
// the team's value came from. Each game is scored a few minutes after it ends, once the NHL posts its shift chart
// (nhl_live/watch.py; the nightly run rescores the recent days), into public/nhl/game_cards/<date>.json, with public/nhl/game_cards/index.json listing the dates.
// ═══════════════════════════════════════════════════════════

const OUTCOME = { OT: "OT", SO: "SO" };

export default function GameCards({ query, setQuery, wide, toolbarSlot }) {
  const { theme: t } = useTheme();
  const index = useNhl("game_cards/index.json");
  const dates = index.data?.dates || [];
  const date = query.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date) ? query.date : dates[dates.length - 1] || null;
  const has = dates.includes(date);
  const day = useNhl(has ? `game_cards/${date}.json` : null);
  const games = has && day.data?.date === date ? day.data.games : null;
  const id = query.game && /^\d+$/.test(query.game) ? +query.game : null;
  const game = games ? games.find(g => g.game_id === id) || games[0] || null : null;
  const side = query.side === "home" ? "home" : "away";
  const model = useMemo(() => (game?.players?.length ? nhlCardModel(game, side) : null), [game, side]);

  const cardRef = useRef(null), captureRef = useRef(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setSaving(false); }, [game?.game_id]);

  // The PNG is always the wide card. On a narrower screen a wide copy is drawn off-screen while saving and that copy
  // is captured, so a phone saves exactly the image a computer does (as the player cards do).
  const save = async () => {
    if (saving || !model) return;
    setSaving(true);
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      const ref = wide ? cardRef : captureRef;
      for (let i = 0; i < 90 && !ref.current; i++) await new Promise(r => requestAnimationFrame(r));
      if (!ref.current) return;
      await imagesSettled(ref.current);
      const restore = await rasterizeSvgImages(ref.current);
      // The card's height can end on a fraction of a pixel, which leaves the PNG's last row mostly page background.
      // Round it up to a whole pixel for the capture (the card's own background fills the extra).
      const root = ref.current.firstElementChild, r = root.getBoundingClientRect();
      root.style.height = `${Math.ceil(r.height * root.offsetWidth / r.width - 0.01)}px`;
      try { await saveCardAsPng(ref, `${game.date}_${game.teams[side].abbr}_nhl_game_card.png`); }
      finally { root.style.height = ""; restore(); }
    } finally { setSaving(false); }
  };

  const ctl = { padding: "7px 10px", background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 6, color: t.text, fontSize: 12,
                fontFamily: "inherit", colorScheme: t.id === "dark" ? "dark" : "light" };
  const btn = { padding: "6px 16px", fontSize: 11, fontWeight: 600, background: t.inputBg, color: t.textMuted,
                border: `1px solid ${t.inputBorder}`, borderRadius: 6, cursor: "pointer", fontFamily: "inherit" };
  const W = cardWidth(wide);
  const label = g => {
    const { away: a, home: h } = g.teams;
    const end = g.last_period && OUTCOME[g.last_period] ? ` (${OUTCOME[g.last_period]})` : "";
    return `${a.abbr} ${a.goals ?? ""} @ ${h.abbr} ${h.goals ?? ""}${end}`;
  };

  return (
    <div style={{ display: "grid", gap: 12, fontFamily: NUM_FONT }}>
      {toolbarSlot(
        <>
          {dates.length > 0 && (
            <input type="date" value={date || ""} min={dates[0]} max={dates[dates.length - 1]} aria-label="Date"
              onChange={e => setQuery({ date: e.target.value || null, game: null })} style={ctl} />
          )}
          {games && games.length > 0 && (
            <div style={{ flex: "0 1 300px", minWidth: 220 }}>
              <SearchableSelect value={game?.game_id} onChange={v => setQuery({ game: v })} placeholder="Game…"
                options={games.map(g => ({ value: g.game_id, label: label(g), logo: logoUrl(g.teams.home.abbr) }))}
                style={{ ...ctl, width: "100%" }} panelMinWidth={300} panelAlign="right" />
            </div>
          )}
        </>
      )}

      {index.error && <Notice t={t}>Could not load the list of game cards ({index.error}).</Notice>}
      {index.data && !dates.length && <Notice t={t}>No game cards yet. Each game's card goes up a few minutes after it ends.</Notice>}
      {date && dates.length > 0 && !has && <Notice t={t}>No game cards for {date}. Each game's card goes up a few minutes after it ends, once the NHL posts its shift chart.</Notice>}
      {has && day.error && <Notice t={t}>Could not load the games of {date} ({day.error}).</Notice>}
      {has && !games && !day.error && <Notice t={t}>Loading…</Notice>}
      {game && !model && <Notice t={t}>{game.note || "This game has no player values yet."}</Notice>}

      {model && (
        <div style={{ maxWidth: W, width: "100%", margin: "0 auto" }}>
          <div style={{ display: "flex", justifyContent: "flex-start", marginBottom: 10 }}>
            <Segmented t={t} value={side} onChange={s => setQuery({ side: s === "away" ? null : s })}
              options={[["away", game.teams.away.abbr], ["home", game.teams.home.abbr]]} />
          </div>
          <FitToWidth designWidth={W} lit={false}><div ref={cardRef}><GameCard m={model} t={t} wide={wide} /></div></FitToWidth>
          {saving && !wide && (
            <div aria-hidden="true" style={{ position: "fixed", left: -20000, top: 0, width: cardWidth(true), pointerEvents: "none" }}>
              <div ref={captureRef}><GameCard m={model} t={t} wide /></div>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}>
            <button type="button" style={{ ...btn, cursor: saving ? "wait" : "pointer" }} onClick={save} disabled={saving}>{saving ? "Saving…" : "Save as PNG"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Notice({ children, t }) {
  return <div style={{ background: t.cardBg, border: `1px solid ${t.cardBorder}`, borderRadius: 12, padding: "14px 18px", fontSize: 13, color: t.textSecondary }}>{children}</div>;
}
