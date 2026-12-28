// Radio dispatcher: deterministic S_FEED lines built from data/feed.json
// templates. Only own events (join, tide thresholds, own tag/escape, own
// settled slip) produce lines; the crowd's bets and other Wardens' tags are
// never invented. {atoll}, {titan} and {n} are filled with canonical names.

export function createFeed(ctx) {
  const templates = ctx.feedById;
  const rotation = ctx.rotationIds || [];

  function line(id, vars = {}, fallback = id) {
    const tpl = templates.get(id);
    const raw = tpl ? tpl.line : fallback;
    const text = String(raw)
      .replace(/\{atoll\}/g, () => (vars.atoll != null ? String(vars.atoll) : ''))
      .replace(/\{titan\}/g, () => (vars.titan != null ? String(vars.titan) : ''))
      .replace(/\{n\}/g, () => (vars.n != null ? String(vars.n) : ''));
    return {
      type: 'S_FEED',
      id,
      voice: tpl ? tpl.voice : 'Tide Bulletin',
      kind: tpl ? tpl.kind : 'bureau',
      text,
    };
  }

  /** Rotation id for a tide: one of MARKET / WEATHER / OVERHEARD / INTERVAL_CLUB. */
  function rotationId(period) {
    if (!rotation.length) return null;
    const k = ((period % rotation.length) + rotation.length) % rotation.length;
    return rotation[k];
  }

  return { line, rotationId };
}
