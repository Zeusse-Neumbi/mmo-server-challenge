// Sim event → app side effects (toasts, live-region copy, cards, onboarding).
import { announce, money, fmtChits, fmtLb, fmtClock, esc, wakeDiving } from './dom.js';
import { settlementSentence } from './hud-overlays.js';
import { nearestStation, updateRadioStrip } from './hud.js';
import { appendLive as appendRadioLine } from './radio.js';

export const DREDGE_FINDS = ['Brass Button', 'Cracked Buoy Float', 'Bent Pocket Barometer', 'Warden’s Lost Whistle', 'Drowned Tide Table', 'Gilt Sounding Lead'];
const STAMP_NAMES = ['Sighted', 'Documented', 'Certified'];

const REASONS = {
  BAD_STATE: 'Not right now.', BAD_INPUT: 'That didn’t go through. Try again.',
  OUT_OF_RANGE: 'Too far. Cast within 160 m.', NOT_WATER: 'That’s not fishable water.',
  ZONE_LOCKED: 'Needs a bigger launch for that water.', COOLER_FULL: 'Hold full — dock at a station to sell.',
  STOP_TO_CAST: 'Stop to cast.', NOT_AT_TOWN: 'Dock within 140 m of a station to trade.',
  EMPTY: 'Your hold is empty. The Quartermaster is not offended.', NO_MONEY: 'Not enough cash.',
  ALREADY_OWNED: 'You already own that launch.', NEED_BOAT: 'Buy the previous launch first.',
  SOLD_OUT: 'Sold out this watch.', PENDING_BOX: 'Choose one to keep from the open Supply Crate first.',
  LOCKED: 'Closed for this tide.', RATE: 'One moment — try again shortly.', NOT_READY: 'Not ready yet.',
  NO_SLIP: 'No slip to tear up.', BAD_LEVEL: 'Buy the launches in order.',
};
function rejectMessage(app, ev) {
  const v = app.view, near = nearestStation(v, app.data.atolls).atoll.name;
  if (ev.reason === 'COOLER_FULL') return `Hold full — dock at ${near} to sell.`;
  if (ev.reason === 'NOT_AT_TOWN') return `Dock at ${near} to trade.`;
  if (ev.reason === 'ZONE_LOCKED') return `Needs ${v.player.launchLevel === 0 ? 'Bay Survey Launch' : 'Offshore Cruiser'}.`;
  if (ev.reason === 'CLOSED') return `Books closed. The tide turns in ${fmtClock(v.secondsToTurn)}.`;
  if (ev.message) return ev.message;
  return REASONS[ev.reason] || 'That didn’t go through. Try again.';
}

function atollName(app, idx) { return (app.data.atolls[idx] || {}).name || 'the Wake'; }
function titanFor(app, ev) {
  const id = ev.titanId != null ? ev.titanId : (app.view.titan ? app.view.titan.id : 0);
  return app.data.titans[id] || app.data.titans[0];
}
function speciesFor(app, id) { return app.data.species.species[id] || null; }

export function turnAnnouncement(app, ev) {
  const aName = atollName(app, ev.newAtoll != null ? ev.newAtoll : app.view.hotspot.atollIndex);
  const titan = app.view.titan || app.data.titans[0];
  let s = `The tide turns: ${titan.name} at ${aName}.`;
  if (ev.hadSlip) {
    if (ev.outcome === 'win') s += ` Your slip returns ${fmtChits(ev.returnTenths)} chits (+${fmtChits(ev.returnTenths - ev.stakeTenths)}).`;
    else if (ev.outcome === 'void') s += ` Tide called off. ${fmtChits(ev.stakeTenths)} chits returned.`;
    else s += ' The sea keeps this one.';
    s += ` Balance ${fmtChits(ev.balanceTenths)}.`;
    if (ev.courtesy) s += ' Courtesy chit +1.0.';
  } else if (app.view.tidebook.balanceTenths < app.data.gameplay.tidebook.courtesyBelowTenths && ev.courtesy) {
    s += ` Courtesy chit +1.0. Balance ${fmtChits(ev.balanceTenths)}.`;
  }
  return s;
}

function onCaught(app, ev) {
  const sp = speciesFor(app, ev.speciesId);
  const d = { ...ev, species: sp || { name: 'Catch', rarity: 0 } };
  app.markStep(1);
  app.sfx('land'); app.haptic('land');
  const special = !!((ev.flags && (ev.flags.first || ev.flags.personalBest)) || ev.band >= 1 || (sp && sp.rarity >= 3));
  const closing = app.view.phase === 'lastcall' || app.view.phase === 'hush';
  const wt = fmtLb(ev.weightHundredths);
  const cash = ev.flags && ev.flags.release ? ev.bountyCents : ev.valueCents;
  if (!(special && !closing)) announce(`Logged: ${sp ? sp.name : 'catch'}, ${wt} lb, ${money(cash)}. Hold ${ev.holdCount} of ${ev.holdCap}.`);
  if (special) {
    if (closing) { app.pendingCards.push(d); app.showRibbon(d, true, 6500, true); }
    else app.openCatchCard(d, true);
  } else {
    app.showRibbon(d, false, 2200);
  }
}

export function handleSimEvent(app, ev) {
  const type = ev.type;
  switch (type) {
    case 'S_JOINED':
      if (app.screen === 'join') app.enterWorld();
      break;
    case 'S_PHASE': {
      const wakeClose = app.data.gameplay.world.wakeCloseTick ?? app.data.gameplay.tidebook.lockTick;
      if (app.sound && app.sound.setHush) app.sound.setHush(ev.phase === 'hush' && (ev.tickInPeriod ?? 0) >= wakeClose);
      if (ev.phase === 'lastcall') { app.sfx('phase'); announce('Last call. Books close in 5 seconds.'); }
      else if (ev.phase === 'hush') { app.sfx('lock'); app.haptic('tick'); }
      break;
    }
    case 'S_TURN': {
      if (app.sound && app.sound.setHush) app.sound.setHush(false);
      app.ui.tbDraft = { atoll: null, stake: 0 }; app.ui.tbReview = false; app.ui.tbEdit = false; app.ui.tbResult = null;
      if (app.screen === 'world' && !(app.orientation.mask & 4)) { app.markStep(2); app.hintKey = ''; }
      const titan = app.data.titans[ev.titanId] || app.data.titans[0];
      const a = app.data.atolls[ev.atollIndex] || app.data.atolls[0];
      app.turnBanner = { text: `${titan.name} at ${a.name}`, until: performance.now() + 2800 };
      app.sfx('bell'); app.haptic('turn');
      app.pendingTurnAnnounce = { text: `The tide turns: ${titan.name} at ${a.name}. Next tide in 60 seconds.`, due: performance.now() + 420 };
      break;
    }
    case 'S_CAST_OK':
      app.markStep(0); app.sfx('cast'); app.haptic('tick');
      break;
    case 'S_REEL_IN':
      if (ev.reason === 'hush' && ev.isTitan) app.toast('The Titan dived before it bit.');
      app.sfx('soft');
      break;
    case 'S_NIBBLE':
      app.sfx('nibble');
      if (app.view.cast) app.addFx('ripple', app.view.cast.x, app.view.cast.y, 0.5);
      break;
    case 'S_BITE':
      app.sfx('bite'); app.haptic('bite'); announce('Bite! Hook now.', true);
      break;
    case 'S_MISSED':
      app.sfx('error');
      app.toast(ev.isTitan ? 'Missed the hook. The Titan sounds and slips away.' : 'Missed it. Hook the moment the bobber goes under.', 'error');
      break;
    case 'S_SPOOKED':
      app.sfx('soft');
      if (ev.isTitan) { app.toast('It sounds — the Wake goes still for a breath.'); announce('It sounds. The Wake goes still for a breath.'); }
      else app.toast('Spooked it. Wait for the bobber to go under.');
      break;
    case 'S_FIGHT_START':
      app.sfx('hook'); app.haptic('hook');
      announce(ev.isTitan ? 'Titan hooked. Hold to reel.' : 'Hooked. Hold to reel.');
      break;
    case 'S_TAG_READY':
      app.sfx('tagReady'); announce('Tag! Tap to land it.');
      break;
    case 'S_CAUGHT':
      onCaught(app, ev);
      break;
    case 'S_ESCAPED':
      app.sfx('lose');
      app.toast(ev.kind === 'titan' ? 'It slipped the line. It’s still up.' : 'It got away. The line went slack.');
      break;
    case 'S_TAG_RESULT': {
      const titan = titanFor(app, ev);
      app.tagCard = { data: { ...ev, titan }, until: performance.now() + 1600 };
      app.tagReceipt = null;
      app.markStep(3);
      app.sfx('tag'); app.haptic('tag');
      const tierIdx = ev.stampTierIndex != null ? ev.stampTierIndex : STAMP_NAMES.indexOf(ev.stampTier);
      const stampName = tierIdx >= 0 ? STAMP_NAMES[tierIdx] : (ev.stampTier || null);
      let line = `Tagged ${titan.name}. Bounty ${money(ev.bountyCents)}.`;
      if (ev.newStamp && stampName) line += ` ${stampName} stamp logged. +${money(ev.stampBonusCents || 0)} stamp bonus.`;
      line += ` Rank: ${ev.rankName || (app.view.player && app.view.player.rankName) || ''}.`;
      if (ev.fullAlmanac) line += ' Full Almanac. Every stamp in the book.';
      announce(line);
      break;
    }
    case 'S_USE_RESULT': {
      const name = DREDGE_FINDS[ev.outcomeIndex] || 'Dredge find';
      if (app.view?.player) app.addFx('splash', app.view.player.x, app.view.player.y, 0.85);
      app.toast(`Dredge find: ${name} · Tide Marks +${Number(ev.reward).toLocaleString('en-US')}`);
      app.sfx('soft');
      break;
    }
    case 'S_SELL':
      app.lastSell = ev; app.markStep(5); app.sfx('soft');
      if (!(app.sheet && app.sheet.kind === 'quartermaster')) app.toast(`Sold ${ev.count} ${ev.count === 1 ? 'fish' : 'fish'} · +${money(ev.totalCents)}`);
      break;
    case 'S_BOUGHT':
      app.lastBought = ev; app.sfx('soft');
      if (!(app.sheet && app.sheet.kind === 'quartermaster')) app.toast(`Bought ${ev.name} · −${money(ev.priceCents)}`);
      break;
    case 'S_CRATE_REVEAL':
      app.sfx('crate');
      app.openDialog('crate', { data: ev });
      announce('Three upgrades revealed. Choose one to keep.');
      break;
    case 'S_CRATE_KEPT':
      app.lastKept = ev;
      app.closeDialog(true);
      app.sfx('soft');
      app.toast(`Kept ${ev.statName} +${Math.round(ev.boost * 100)}%`, 'good');
      break;
    case 'S_TIDE_GLANCE':
      app.glance = ev;
      break;
    case 'S_TIDE_SIGNED': {
      app.lastSlip = { period: ev.period, atoll: ev.atoll, stake: ev.stake, multiplierCents: ev.multiplierCents, multiplier: ev.multiplier, percent: ev.percent };
      app.sfx('slip'); app.haptic('slip'); app.markStep(4);
      announce(`Slip stamped: ${ev.stake} ${ev.stake === 1 ? 'chit' : 'chits'} on ${atollName(app, ev.atoll)} at ${ev.percent} percent.`);
      break;
    }
    case 'S_TIDE_TORN':
      app.glance = null;
      app.sfx('soft'); app.toast('Slip torn up. Stake returned.');
      break;
    case 'S_STATION_DISCOVERED':
      app.toast(`Discovered ${atollName(app, ev.atoll)} · +${money(ev.bonusCents)}`, 'good'); app.sfx('soft');
      break;
    case 'S_TIDE_LOCKED':
      announce(`The Hush. Books closed.${ev.hadSlip ? ' Slip locked.' : ''} Tide turns in 10 seconds.`);
      break;
    case 'S_TIDE_RESULT': {
      app.tideResult = ev;
      const hasSlip = ev.hadSlip && ev.outcome !== 'none';
      if (app.sheet && app.sheet.kind === 'tidebook') app.ui.tbResult = ev;
      if (hasSlip) {
        app.pendingTurnAnnounce = null;
        const tbOpen = app.sheet && app.sheet.kind === 'tidebook';
        if (!tbOpen) app.settleRibbon = { data: ev, until: performance.now() + 4000 };
        if (ev.outcome === 'win') { app.sfx('win'); app.haptic('win'); }
        else app.sfx('lose');
        announce(turnAnnouncement(app, ev));
      }
      break;
    }
    case 'S_FEED':
      app.lastFeedLine = ev;
      if (app.client) app.view = app.client.view;
      updateRadioStrip(app);
      if (app.sheet && app.sheet.kind === 'radio') appendRadioLine(app, { ...ev, ch: 'bureau' });
      return;
    case 'S_TITAN_TAGGED_PEER': {
      const text = `${ev.callSign || 'A Warden'} tagged ${ev.titanName || titanFor(app, ev).name} (${ev.bandName || 'Ordinary'}, ${fmtLb(ev.weightHundredths)} lb) at ${ev.atollName || 'the Wake'}!`;
      const feedEv = { type: 'S_FEED', id: 'PEER_TAG', voice: 'Bureau', kind: 'bureau', text, tick: app.view?.tick ?? 0 };
      if (app.client) { if (!Array.isArray(app.client.feed)) app.client.feed = []; app.client.feed.push(feedEv); if (app.client.feed.length > 120) app.client.feed.shift(); }
      app.lastFeedLine = feedEv;
      updateRadioStrip(app);
      if (app.sheet && app.sheet.kind === 'radio') appendRadioLine(app, { ...feedEv, ch: 'bureau' });
      if (!app.client || !app.client.fight) app.toast(text, 'good');
      return;
    }
    case 'S_STANDINGS':
      break;
    case 'S_CHAT': {
      if (app.client) app.view = app.client.view;
      const ownAck = ev.from === 'own' && app.ui && !!app.ui.radioPending;
      if (ownAck) {
        if ((app.ui.radioDraft || '').trim() === app.ui.radioPending) app.ui.radioDraft = '';
        app.ui.radioPending = ''; app.ui.radioErr = ''; app.ui._radioFresh = true;
        if (app.sheet && app.sheet.kind === 'radio') break;
      }
      if (app.sheet && app.sheet.kind === 'radio') appendRadioLine(app, { ...ev, ch: 'wardens', kind: 'chat' });
      return;
    }
    case 'S_REJECT': {
      if (ev.op === 'C_STANDINGS' && ev.reason === 'RATE') return;
      const msg = rejectMessage(app, ev);
      const wasPending = !!(app.ui && app.ui.radioPending);
      app.toast(msg, 'error'); app.sfx('error'); app.haptic('error');
      announce(msg, true);
      if (app.ui && (ev.op === 'C_CHAT' || ev.op === 'WS')) app.ui.radioPending = '';
      if (ev.op === 'C_CHAT' && wasPending && app.sheet && app.sheet.kind === 'radio') app.ui.radioErr = msg;
      break;
    }
    default: break;
  }
  app.invalidate(type);
}

export function syncTideCues(app, fv) {
  const v = app.view;
  if (app.sound && app.sound.setHush) app.sound.setHush(wakeDiving(v, app.data));
  if (v && v.phase === 'hush' && v.secondsToTurn <= 5 && v.secondsToTurn > 0) {
    const key = `${v.period}:5`;
    if (app._fiveSecPeriod !== key) { app._fiveSecPeriod = key; app.sfx('tick2'); app.haptic('tick2'); announce('Five seconds.'); }
  } else if (v && v.phase !== 'hush') app._fiveSecPeriod = null;
  if (fv) { if (app._fightPhase != null && fv.phaseIndex > app._fightPhase) { app.sfx('phase'); app.haptic('phase'); } app._fightPhase = fv.phaseIndex; } else app._fightPhase = null;
}
