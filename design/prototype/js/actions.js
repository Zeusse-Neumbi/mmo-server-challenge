// Event delegation and simulated prototype actions. No network, no engine.
import { store, go, refresh, setGuide, setNotes, setView, announce, syncGuide } from './store.js';
import { GUIDE, SCREENS, PICK_CARDS, LAUNCHES, CRATES, WATCH, DREDGE_FINDS } from './data.js';
import { utf8Bytes, fmtChits } from './util.js';

const signals = { radioTimer: null };
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const $ = (sel, root = document) => root.querySelector(sel);

function curDraft() {
  if (store.ui.tbDraft) return { ...store.ui.tbDraft };
  if (store.state === 'open' || store.state === 'zero') return { atoll: null, stake: 0 };
  return { atoll: 'Siren Atoll', stake: 10 };
}
function maxStake() { return Math.min(25, 20); }

function validateCallSign(raw) {
  const v = String(raw || '').trim();
  if (!v) return { err: 'Call sign can\u2019t be empty. Use Warden 27 or type one.' };
  if (utf8Bytes(v) > 16) return { err: 'Call sign is too long. Use 16 characters or fewer.' };
  if (!/^[A-Za-z0-9 _.\-]+$/.test(v)) return { err: 'Use only letters, numbers, spaces, _ - .' };
  return { value: v };
}

function togglePref(key) {
  const p = store.ui.prefs;
  if (key === 'haptics' && !('vibrate' in navigator)) return;
  p[key] = !p[key];
  if (key === 'reduceMotion' && p[key]) p.reducedVisuals = p.reducedVisuals || false;
  refresh();
  announce(`${key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())} ${p[key] ? 'on' : 'off'}.`);
}

function castNow(hush) {
  if (store.screen === 'S2' && hush) go({ screen: 'S2', state: 'line', toast: 'The Wake has gone quiet — regular fishing only.' });
  else go({ screen: 'S2', state: 'line', toast: '' });
  announce('Line out.');
}

function submitCallSign(scope) {
  const root = scope && scope.closest ? (scope.closest('.screen') || scope.closest('.join-card') || document) : document;
  const input = root.querySelector('[data-field="callsign"]');
  const raw = input ? input.value : (store.ui.callDraft || '');
  store.ui.callDraft = raw;
  const res = validateCallSign(raw);
  if (res.err) {
    store.ui.callErr = res.err; store.state = 'invalid'; refresh();
    return;
  }
  store.ui.callSign = res.value; store.ui.callDraft = null; store.ui.callErr = '';
  store.state = 'default'; refresh(); announce(`Call sign set to ${res.value}.`);
}

function radioSend(scope) {
  const root = scope && scope.closest ? (scope.closest('.screen') || document) : document;
  const input = root.querySelector('[data-field="radio"]');
  const raw = (input ? input.value : store.ui.radioDraft || '').trim();
  if (!raw) { store.ui.radioErr = 'Type a message first.'; refresh(); return; }
  const bytes = utf8Bytes(raw);
  if (bytes > 120) { store.ui.radioErr = `Too long by ${bytes - 120} bytes. Messages can be 120 bytes.`; refresh(); announce(store.ui.radioErr, true); return; }
  if ((store.ui.radioCooldown || 0) > 0) return;
  store.ui.chatMsgs.push({ voice: store.ui.callSign || WATCH.callSign, ch: 'wardens', text: raw, t: 'now' });
  store.ui.radioDraft = ''; store.ui.radioErr = ''; store.ui.radioCooldown = 2;
  refresh();
  announce('Message sent to nearby Wardens.');
  window.clearInterval(signals.radioTimer);
  signals.radioTimer = window.setInterval(() => {
    store.ui.radioCooldown = Math.max(0, (store.ui.radioCooldown || 0) - 1);
    if (store.ui.radioCooldown <= 0) window.clearInterval(signals.radioTimer);
    if (store.screen === 'S11') refresh();
  }, 1000);
}

function onAction(act, el) {
  if (el && el.getAttribute('aria-disabled') === 'true') return;
  switch (act) {
    case 'verb': {
      const verb = el.dataset.verb;
      if (verb === 'cast') castNow(store.state === 'hush');
      else if (verb === 'reel-in') go({ screen: 'S2', state: 'idle', toast: 'Line reeled in.' });
      else if (verb === 'hook') {
        if (store.screen === 'S6') { go({ screen: 'S6', state: 'phase1' }); announce('Titan hooked. Hold to reel.'); }
        else { go({ screen: 'S2', state: 'reel' }); announce('Hooked. Hold to reel.'); }
      } else if (verb === 'tag') {
        if (store.screen === 'S6' || store.screen === 'S14') {
          go({ screen: 'S14', state: 'default' });
          announce('Tagged The Commodore. Bounty $46. Sighted stamp logged. +$25 stamp bonus.');
        }
      }
      break;
    }
    case 'dock': go({ screen: 'S8', state: 'docked', tab: 'sell' }); break;
    case 'course': pinCourse(); break;
    case 'dredge': {
      const find = DREDGE_FINDS[(store.ui.dredgeIdx || 0) % DREDGE_FINDS.length];
      store.ui.dredgeIdx = (store.ui.dredgeIdx || 0) + 1;
      const line = `Dredge find: ${find.name} · Tide Marks +${find.marks.toLocaleString('en-US')}`;
      store.ui.toast = line; refresh(); announce(`${line}.`);
      break;
    }
    case 'skip-tips': go({ screen: 'S2', state: 'idle', guide: -1, toast: 'Hints are in Help. Press ? any time.' }); announce('Tips skipped. Hints are in Help.'); break;
    case 'replay-tips': go({ screen: 'S3', state: 'default', guide: -1, toast: 'Tips restarted.' }); break;
    case 'describe': announce('Open water, 37 seconds to the turn. Wake at Siren Atoll, 2,140 m northeast. 34 Wardens at the Wake. Hold 3 of 6. Cash $128. Tidebook: 20 chits of play money, no cash value.'); refresh(); break;
    case 'sound': togglePref('sound'); break;
    case 's1-edit': store.ui.callDraft = store.ui.callSign || WATCH.callSign; store.ui.callErr = ''; store.state = 'edit'; refresh({ focusSel: '[data-field="callsign"]' }); break;
    case 's1-use': submitCallSign(el); break;
    case 's1-cancel': store.ui.callDraft = null; store.ui.callErr = ''; store.state = 'default'; refresh(); break;
    case 's1-start': store.ui.callSign = (store.ui.callSign || WATCH.callSign).trim() || WATCH.callSign; go({ screen: 'S2', state: 'line', toast: 'Your line is out, Warden. Welcome to the Nine Reefs.' }); break;
    case 'pref': togglePref(el.dataset.pref); if (store.screen === 'S12' && el.dataset.pref === 'sound') { /* noop */ } break;
    case 'pref-set': if (el.dataset.pref) { store.ui.prefs[el.dataset.pref] = el.dataset.value; refresh(); announce(`${el.dataset.pref} set to ${el.dataset.value}.`); } break;
    case 's0-check': announce('Check your connection, then choose Try again.', true); break;
    case 'tb-pick': { const d = curDraft(); d.atoll = el.dataset.atoll; store.ui.tbDraft = d; store.ui.toast = ''; refresh(); announce(`${d.atoll} selected.`); break; }
    case 'tb-step': { const d = curDraft(); d.stake = clamp((d.stake || 0) + Number(el.dataset.d), 0, maxStake()); store.ui.tbDraft = d; store.ui.toast = ''; refresh(); announce(`Stake ${d.stake} chits.`); break; }
    case 'tb-quick': { const d = curDraft(); const v = el.dataset.v === 'max' ? maxStake() : Number(el.dataset.v); d.stake = clamp(v, 0, maxStake()); store.ui.tbDraft = d; store.ui.toast = ''; refresh(); announce(`Stake ${d.stake} chits.`); break; }
    case 'tb-to-review': { const d = curDraft(); if (!d.atoll || !(d.stake > 0)) break; store.ui.tbDraft = d; store.state = 'review'; syncGuide(); refresh(); break; }
    case 'tb-back': if (store.screen === 'S10' && store.state === 'review') { store.state = 'open'; syncGuide(); refresh({ focusSel: '[data-act="tb-pick"]' }); } break;
    case 'tb-sign': {
      if (store.screen !== 'S10' || store.state !== 'review' || store.ui.tbBusy) break;
      const d = curDraft(); store.ui.tbDraft = d; store.ui.tbBusy = true; refresh();
      window.setTimeout(() => {
        store.ui.tbBusy = false; store.state = 'placed'; syncGuide(); refresh();
        const c = { 'Siren Atoll': 2.50, 'Tidebreaker': 2.79, 'Coral Keys': 3.39 }[d.atoll] || 2.5;
        announce(`Slip stamped: ${d.atoll} · ${d.stake} chits · pays ${c.toFixed(2)}× · returns ${fmtChits(Math.floor(d.stake * c * 10 + 1e-9))} chits.`);
      }, 420);
      break;
    }
    case 'tb-change': if (store.state === 'placed') { store.state = 'review'; syncGuide(); refresh(); } break;
    case 'tb-tear': if (store.state === 'placed') { store.state = 'open'; store.ui.tbDraft = null; store.ui.toast = 'Slip torn up. Stake returned.'; syncGuide(); refresh(); announce('Slip torn up. Stake returned.'); } break;
    case 'tb-next': if (['win', 'lose', 'courtesy'].includes(store.state)) { store.state = 'open'; store.ui.tbDraft = null; store.ui.toast = ''; syncGuide(); refresh(); } break;
    case 'qm-tab': store.tab = el.dataset.tab; refresh(); break;
    case 'qm-sell': if (!store.ui.sold) { store.ui.sold = true; store.ui.cash += 30; store.ui.toast = 'Sold 3 fish · +$30'; refresh(); announce('Sold 3 fish. +$30.'); } break;
    case 'qm-buy-launch': {
      const key = el.dataset.key, l = LAUNCHES.find((x) => x.key === key);
      if (!l || store.ui.owned[key] || store.ui.cash < l.price) break;
      if (key === 'cruiser' && !store.ui.owned.bay) break;
      store.ui.cash -= l.price; store.ui.owned[key] = true; store.ui.justBought = key;
      store.ui.toast = `Bought ${l.name} · −$${l.price}`; refresh();
      announce(`${l.name} bought. ${key === 'bay' ? 'Hold now 15.' : 'The Deeps are open.'}`);
      break;
    }
    case 'qm-open-crate': {
      const key = el.dataset.key, c = CRATES.find((x) => x.key === key);
      if (!c || !store.ui.owned[c.needs] || store.ui.cash < c.price) break;
      store.ui.cash -= c.price; store.ui.cratesBought[key] = (store.ui.cratesBought[key] || 0) + 1;
      store.ui.pickCrate = key; store.ui.pickSel = null; store.tab = 'crates';
      go({ screen: 'S15', state: 'pick' });
      announce('Three upgrades revealed. Choose one to keep.');
      break;
    }
    case 'qm-course': pinCourse(); break;
    case 'log-tab': store.state = el.dataset.tab; store.ui.logFilter = 'all'; syncGuide(); refresh(); break;
    case 'log-filter': store.ui.logFilter = el.dataset.filter; refresh(); break;
    case 'chart-sel': if (store.ui.chartSel === el.dataset.atoll) { pinCourse(el.dataset.atoll); break; } store.ui.chartSel = el.dataset.atoll; refresh(); break;
    case 'chart-zoom': {
      const z = el.dataset.z; let cur = store.ui.chartZoom || 1;
      if (z === 'in') cur = Math.min(1.4, +(cur + 0.2).toFixed(1));
      else if (z === 'out') cur = Math.max(1, +(cur - 0.2).toFixed(1));
      else cur = 1;
      store.ui.chartZoom = cur; refresh(); break;
    }
    case 'set-course': pinCourse(el.dataset.atoll); break;
    case 'radio-filter': store.state = el.dataset.filter === 'all' ? 'feed' : el.dataset.filter; syncGuide(); refresh(); break;
    case 'radio-send': radioSend(el); break;
    case 'pick-card': store.ui.pickSel = el.dataset.key; store.state = 'selected'; syncGuide(); refresh(); { const c = PICK_CARDS.find((x) => x.key === el.dataset.key); if (c) announce(`${c.name} +${c.boost}% selected.`); } break;
    case 'pick-keep': {
      const c = PICK_CARDS.find((x) => x.key === store.ui.pickSel); if (!c) break;
      store.ui.gearExtra[c.key] = (store.ui.gearExtra[c.key] || 0) + c.boost;
      store.ui.pickSel = null; store.ui.pickCrate = null;
      go({ screen: 'S8', state: 'docked', tab: 'crates', toast: `Kept ${c.name} +${c.boost}%` });
      announce(`Kept ${c.name} +${c.boost}%.`);
      break;
    }
    case 's13-fresh': {
      const keep = { callSign: store.ui.callSign, prefs: store.ui.prefs };
      store.ui = {
        ...store.ui, ...keep, cash: 128, owned: { skiff: true, bay: false, cruiser: false }, sold: false, justBought: '',
        gearExtra: {}, cratesBought: { tin: 0, surveyor: 0, deep: 0 }, pickSel: null, pickCrate: null,
        tbDraft: null, tbBusy: false, toast: '', logFilter: 'all', chartSel: 'Siren Atoll', chartZoom: 1,
        radioDraft: '', radioCooldown: 0, radioErr: '', chatMsgs: [], dredgeIdx: 0,
      };
      go({ screen: 'S2', state: 'idle', guide: -1, toast: 'Fresh watch. 20 chits are on the Bureau.' });
      announce('Fresh watch started.');
      break;
    }
    case 'leave-watch': go({ screen: 'S13', state: 'lost', guide: -1 }); break;
    default: break;
  }
}

function pinCourse(atoll) {
  const name = atoll || 'Siren Atoll';
  go({ screen: 'S2', state: 'idle', guide: -1, toast: `Course set — sailing to ${name}.` });
  announce(`Course set. Sailing to ${name} at cruising speed. Cancel with the stick, a new pin, arrival or opening a sheet.`);
}

function onClick(e) {
  const viewBtn = e.target.closest('[data-set-view]');
  if (viewBtn) { setView(viewBtn.dataset.setView); return; }
  const guideBtn = e.target.closest('[data-guide]');
  if (guideBtn) {
    const dir = guideBtn.dataset.guide;
    if (dir === 'next') setGuide(store.guide < 0 ? 0 : Math.min(GUIDE.length - 1, store.guide + 1));
    else setGuide(store.guide <= 0 ? 0 : store.guide - 1);
    return;
  }
  const shellBtn = e.target.closest('[data-shell]');
  if (shellBtn) {
    const what = shellBtn.dataset.shell;
    if (what === 'notes') setNotes(!store.notes);
    else if (what === 'notes-close') setNotes(false);
    else if (what === 'motion') { store.ui.prefs.reduceMotion = !store.ui.prefs.reduceMotion; refresh(); announce(`Reduce motion ${store.ui.prefs.reduceMotion ? 'on' : 'off'}.`); }
    return;
  }
  const navBtn = e.target.closest('[data-nav-screen]');
  if (navBtn) {
    const scr = navBtn.dataset.navScreen;
    go({ screen: scr, state: undefined, tab: scr === 'S8' ? 'sell' : undefined });
    return;
  }
  const chip = e.target.closest('[data-chip-state]');
  if (chip) {
    const scr = chip.dataset.chipScreen || store.screen;
    go({ screen: scr, state: chip.dataset.chipState, tab: scr === 'S8' ? (store.tab || 'sell') : undefined });
    return;
  }
  const copyBtn = e.target.closest('[data-copy-link]');
  if (copyBtn) {
    const url = location.href;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => announce('Prototype link copied.')).catch(() => announce('Copy failed. Select the address bar instead.')); else announce('Select the address bar to copy this link.');
    return;
  }
  const actEl = e.target.closest('[data-act]');
  if (actEl) {
    if (actEl.matches('[data-act="go"]')) {
      const scr = actEl.dataset.screen || 'S2';
      const patch = { screen: scr, state: actEl.dataset.state || undefined };
      if (actEl.dataset.tab) patch.tab = actEl.dataset.tab;
      if (actEl.dataset.pref) { /* none */ }
      go(patch);
      return;
    }
    onAction(actEl.dataset.act, actEl);
    return;
  }
  if (e.target.matches('canvas.world-canvas')) {
    if (store.screen === 'S2' && ['idle', 'orient', 'hush'].includes(store.state)) castNow(store.state === 'hush');
  }
}

function onInput(e) {
  const t = e.target;
  if (t.matches('[data-field="radio"]')) {
    const v = t.value; store.ui.radioDraft = v;
    const bytes = utf8Bytes(v), over = bytes > 120, empty = !v.trim();
    const help = t.closest('.composer');
    const counter = help ? help.querySelector('[data-counter="radio"]') : null;
    const send = help ? help.querySelector('.composer-send') : null;
    if (counter) { counter.textContent = `${bytes}/120 bytes`; counter.classList.toggle('is-over', over); }
    t.setAttribute('aria-invalid', over ? 'true' : 'false');
    if (send) send.disabled = over || empty || (store.ui.radioCooldown || 0) > 0;
    let err = help ? help.querySelector('.field-err') : null;
    if (over) {
      if (!err && help) { err = document.createElement('p'); err.className = 'field-err'; err.dataset.err = 'radio'; help.appendChild(err); }
      if (err) err.textContent = `Too long by ${bytes - 120} bytes. Messages can be 120 bytes.`;
    } else if (err && !store.ui.radioErr) { err.remove(); }
  } else if (t.matches('[data-field="callsign"]')) {
    store.ui.callDraft = t.value;
    const wrap = t.closest('.call-edit');
    const errEl = wrap ? wrap.querySelector('[data-err="callsign"]') : null;
    if (errEl) {
      const res = validateCallSign(t.value);
      if (!res.err) { errEl.remove(); t.setAttribute('aria-invalid', 'false'); }
    }
  }
}

function onKey(e) {
  const t = e.target;
  if (e.key === 'Enter' && t && t.matches && t.matches('[data-field="callsign"]')) { e.preventDefault(); submitCallSign(t); return; }
  if (e.key === 'Enter' && t && t.matches && t.matches('[data-field="radio"]')) { e.preventDefault(); radioSend(t); return; }
  if (e.key === 'Escape') {
    if (store.notes) { setNotes(false); return; }
    const openDetails = document.querySelector('#docs-menu[open]');
    if (openDetails) { openDetails.removeAttribute('open'); return; }
    if (store.screen === 'S1' && (store.state === 'edit' || store.state === 'invalid')) { store.ui.callDraft = null; store.ui.callErr = ''; store.state = 'default'; refresh(); return; }
    if (['S15', 'S13', 'S0', 'S6'].includes(store.screen)) return;
    if (store.screen !== 'S2') go({ screen: 'S2', state: 'idle', guide: -1 });
  }
}

function liveDown(e) {
  const el = e.target.closest('[data-act="hold"]');
  if (!el || el.disabled) return;
  if (!el.classList.contains('is-down')) { el.classList.add('is-down'); el.dataset.liveDown = '1'; }
  try { el.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
}
function liveUp() {
  document.querySelectorAll('[data-live-down="1"]').forEach((el) => { el.classList.remove('is-down'); delete el.dataset.liveDown; });
}

export function bindActions() {
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', liveDown);
  document.addEventListener('pointerup', liveUp);
  document.addEventListener('pointercancel', liveUp);
  document.addEventListener('pointerdown', (e) => { if (store.notes && !e.target.closest('#notes') && !e.target.closest('#notes-toggle')) { /* keep notes until toggled */ } });
}
