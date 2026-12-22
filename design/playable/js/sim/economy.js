// Quartermaster, supply crates and the core USE (Dredge) action.
//
// Transactions are at-dock only (<= dockRadius of any atoll centre). Crates
// pause for new purchases during the closing window (t = 45–60 s,
// tickInPeriod >= openEnd); an already-revealed pick survives the Turn.
// Dredge = core USE: weights 600/250/100/40/9/1, rewards 1/5/25/100/1000/
// 10000 Tide Marks, 2-tick reply, 20-tick cooldown (data/core.json).

import { dockedAt } from './state.js';

export const CORE_USE = Object.freeze({
  cooldownTicks: 20,
  replyTicks: 2,
  outcomes: Object.freeze([
    { name: 'common', weight: 600, reward: 1 },
    { name: 'uncommon', weight: 250, reward: 5 },
    { name: 'rare', weight: 100, reward: 25 },
    { name: 'epic', weight: 40, reward: 100 },
    { name: 'legendary', weight: 9, reward: 1000 },
    { name: 'mythic', weight: 1, reward: 10000 },
  ]),
});

function useConfig(ctx) {
  return ctx.use || CORE_USE;
}

/** C_SELL {} -> S_SELL (docked only; sells the whole hold). */
export function sellHold(state, ctx, msg, emit, reject) {
  const p = state.player;
  if (!dockedAt(ctx, p.x, p.y)) return reject('C_SELL', 'NOT_AT_TOWN', 'Dock at a station to sell.');
  if (!p.hold.length) return reject('C_SELL', 'EMPTY', 'Your hold is empty.');
  const count = p.hold.length;
  let totalCents = 0;
  for (const f of p.hold) totalCents += f.valueCents;
  p.hold = [];
  p.cashCents += totalCents;
  emit({ type: 'S_SELL', count, totalCents, cashCents: p.cashCents });
}

/** C_BUY_LAUNCH {level} -> S_BOUGHT (next launch only, docked, cash up front). */
export function buyLaunch(state, ctx, msg, emit, reject) {
  const p = state.player;
  const level = msg.level;
  if (!Number.isInteger(level) || level < 0 || level >= ctx.launches.length) {
    return reject('C_BUY_LAUNCH', 'BAD_INPUT', 'Unknown launch.');
  }
  if (!dockedAt(ctx, p.x, p.y)) return reject('C_BUY_LAUNCH', 'NOT_AT_TOWN', 'Dock at a station to buy a launch.');
  if (level <= p.launchLevel) return reject('C_BUY_LAUNCH', 'ALREADY_OWNED', 'You already own that launch.');
  if (level !== p.launchLevel + 1) return reject('C_BUY_LAUNCH', 'NEED_BOAT', 'Buy the next launch up first.');
  const launch = ctx.launches[level];
  if (p.cashCents < launch.priceCents) return reject('C_BUY_LAUNCH', 'NO_MONEY', 'Not enough cash for that launch.');
  p.cashCents -= launch.priceCents;
  p.launchLevel = level;
  emit({
    type: 'S_BOUGHT', kind: 'launch', level, name: launch.name,
    priceCents: launch.priceCents, cashCents: p.cashCents,
    holdCap: launch.hold, launchLevel: p.launchLevel,
  });
}

/** C_OPEN_CRATE {tier} -> S_CRATE_REVEAL (rolls 3 cards, keeps one pending). */
export function openCrate(state, ctx, msg, emit, reject) {
  const p = state.player;
  const cr = state.crates;
  const tier = msg.tier;
  const crate = Number.isInteger(tier) ? ctx.crates.find((c) => c.tier === tier) : null;
  if (!crate) return reject('C_OPEN_CRATE', 'BAD_INPUT', 'Unknown supply crate.');
  const periodTick = state.tick % ctx.periodTicks;
  if (periodTick >= ctx.openEnd) {
    return reject('C_OPEN_CRATE', 'LOCKED', 'Crates pause while the tide turns.');
  }
  if (!dockedAt(ctx, p.x, p.y)) return reject('C_OPEN_CRATE', 'NOT_AT_TOWN', 'Dock at a station to open a crate.');
  if (cr.pendingPick) return reject('C_OPEN_CRATE', 'PENDING_BOX', 'Choose one card from the open crate first.');
  if (p.launchLevel < crate.launchLevel) {
    const needed = ctx.launches[crate.launchLevel];
    return reject('C_OPEN_CRATE', 'NEED_BOAT', `Needs ${needed ? needed.name : 'a bigger launch'}.`);
  }
  const i = ctx.crates.indexOf(crate);
  const bought = cr.bought[i];
  if (crate.maxBought != null && bought >= crate.maxBought) {
    return reject('C_OPEN_CRATE', 'SOLD_OUT', 'That crate is sold out for this watch.');
  }
  const priceCents = ctx.rules.boxPriceCents(crate, bought);
  if (p.cashCents < priceCents) return reject('C_OPEN_CRATE', 'NO_MONEY', 'Not enough cash for that crate.');
  const rng = state.rng;
  const R = ctx.rules;
  const odds = R.boxOdds(crate, cr.sinceEpic[i], cr.sinceLegendary[i]);
  const firstBox = bought === 0;
  const tiers = [R.tierFromU(odds, rng.f64()), R.tierFromU(odds, rng.f64()), R.tierFromU(odds, rng.f64())];
  const rolledBest = Math.max(tiers[0], tiers[1], tiers[2]);
  // Pity: guaranteed Epic / Legendary on the Nth crate without one.
  if (rolledBest < 2 && cr.sinceEpic[i] + 1 >= crate.epicPity) tiers[0] = 2;
  if (crate.legendaryPity != null && rolledBest < 3 && cr.sinceLegendary[i] + 1 >= crate.legendaryPity) tiers[0] = 3;
  // First crate of each tier always has at least a Rare when all three rolled Common.
  if (firstBox && rolledBest < 1 && tiers[0] === 0) tiers[0] = 1;
  const swap = rng.below(3);
  const tmp = tiers[0];
  tiers[0] = tiers[swap];
  tiers[swap] = tmp;
  const best = Math.max(tiers[0], tiers[1], tiers[2]);
  // Three different stats on offer (partial Fisher-Yates in core order 0..5).
  const statOrder = [0, 1, 2, 3, 4, 5];
  for (let k = 0; k < 3; k++) {
    const j = k + rng.below(6 - k);
    const t = statOrder[k];
    statOrder[k] = statOrder[j];
    statOrder[j] = t;
  }
  const cards = [];
  for (let k = 0; k < 3; k++) {
    const rarity = tiers[k];
    const stat = statOrder[k];
    const rarityDef = ctx.rarities[rarity];
    const boost = R.boostAmount(rarity, rng.f64());
    cards.push({
      index: k, stat,
      statKey: ctx.stats[stat]?.key ?? String(stat),
      statName: ctx.stats[stat]?.name ?? String(stat),
      rarity, rarityName: rarityDef?.name ?? String(rarity), boost,
    });
  }
  p.cashCents -= priceCents;
  cr.bought[i] = bought + 1;
  cr.sinceEpic[i] = best >= 2 ? 0 : cr.sinceEpic[i] + 1;
  cr.sinceLegendary[i] = best >= 3 ? 0 : cr.sinceLegendary[i] + 1;
  cr.pendingPick = { tier, priceCents, cards };
  emit({ type: 'S_CRATE_REVEAL', tier, priceCents, cards: cards.map((c) => ({ ...c })), cashCents: p.cashCents });
}

/** C_PICK_CRATE {index} -> S_CRATE_KEPT (applies the boost to stats + eff). */
export function pickCrate(state, ctx, msg, emit, reject) {
  const cr = state.crates;
  const pick = cr.pendingPick;
  if (!pick) return reject('C_PICK_CRATE', 'BAD_STATE', 'No supply crate is open.');
  if (!Number.isInteger(msg.index) || msg.index < 0 || msg.index > 2) {
    return reject('C_PICK_CRATE', 'BAD_INPUT', 'Pick card 0, 1 or 2.');
  }
  const card = pick.cards[msg.index];
  if (!card) return reject('C_PICK_CRATE', 'BAD_INPUT', 'Pick card 0, 1 or 2.');
  const p = state.player;
  p.stats[card.stat] += card.boost;
  p.eff = ctx.rules.statEffs(p.stats);
  cr.pendingPick = null;
  emit({
    type: 'S_CRATE_KEPT', tier: pick.tier, index: card.index,
    stat: card.stat, statKey: card.statKey, statName: card.statName,
    rarity: card.rarity, rarityName: card.rarityName, boost: card.boost,
    eff: p.eff.slice(), stats: p.stats.slice(),
  });
}

export function canDredgeNow(state) {
  return !state.cast && !state.fight && !state.dredge.pending && state.tick >= state.dredge.readyTick;
}

/** C_USE {} -> S_USE_RESULT after `replyTicks` ticks. */
export function requestUse(state, ctx, msg, emit, reject) {
  const cfg = useConfig(ctx);
  if (state.dredge.pending || state.tick < state.dredge.readyTick) {
    return reject('C_USE', 'RATE', 'Dredge is still coming up.');
  }
  if (state.cast || state.fight) return reject('C_USE', 'BAD_STATE', 'Not while your line is out.');
  state.dredge.pending = { replyTick: state.tick + Math.max(1, cfg.replyTicks) };
  state.dredge.readyTick = state.tick + (cfg.cooldownTicks ?? 20);
}

/** Called by the tick loop when the pending USE reply comes due. */
export function resolveUse(state, ctx, emit) {
  const pending = state.dredge.pending;
  if (!pending || state.tick < pending.replyTick) return false;
  const cfg = useConfig(ctx);
  const outcomes = cfg.outcomes || CORE_USE.outcomes;
  const total = outcomes.reduce((a, o) => a + o.weight, 0);
  const u = state.rng.f64();
  let acc = 0;
  let index = outcomes.length - 1;
  for (let i = 0; i < outcomes.length; i++) {
    acc += outcomes[i].weight / total;
    if (u < acc) { index = i; break; }
  }
  const outcome = outcomes[index];
  state.player.tideMarks += outcome.reward;
  state.dredge.pending = null;
  emit({
    type: 'S_USE_RESULT', outcomeIndex: index, name: outcome.name, reward: outcome.reward,
    tideMarks: state.player.tideMarks, balance: state.player.tideMarks, tick: state.tick,
  });
  return true;
}
