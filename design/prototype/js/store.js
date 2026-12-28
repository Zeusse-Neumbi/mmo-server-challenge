// Prototype store, URL sync, navigation and guide logic. No persistence beyond the URL.
import { GUIDE, SCREENS } from './data.js';

export const DEFAULT_STATE = {
  S0: 'loading', S1: 'default', S2: 'idle', S3: 'default', S4: 'open', S5: 'open', S6: 'phase2',
  S7: 'ribbon', S8: 'docked', S9: 'titans', S10: 'open', S11: 'feed', S12: 'default',
  S13: 'reconnecting', S14: 'default', S15: 'pick',
};

export function defaultState(screen) { return DEFAULT_STATE[screen] || 'default'; }

function validStates(screen) {
  return (SCREENS[screen] ? SCREENS[screen].states : []).map((s) => s[0]);
}

export const store = {
  view: 'both', screen: 'S2', state: 'idle', tab: null, bare: false, notes: false, guide: -1,
  ui: {
    callSign: 'Warden 27', callDraft: null, callErr: '',
    prefs: {
      sound: true, ambient: true, captions: true, haptics: true, reduceMotion: false, reducedVisuals: false,
      leftHanded: false, reelMode: 'hold', stick: 'floating', textSize: 'M', highContrast: false, quality: 'auto', onscreen: false,
    },
    cash: 128, owned: { skiff: true, bay: false, cruiser: false }, sold: false, justBought: '',
    gearExtra: {}, cratesBought: { tin: 0, surveyor: 0, deep: 0 }, pickSel: null, pickCrate: null,
    tbDraft: null, tbBusy: false, toast: '',
    logFilter: 'all', chartSel: 'Siren Atoll', chartZoom: 1,
    radioDraft: '', radioCooldown: 0, radioErr: '', chatMsgs: [], dredgeIdx: 0,
  },
};

export function guideIndex(screen, state) {
  return GUIDE.findIndex((g) => g.screen === screen && g.state === state);
}

export function parseLocation() {
  const q = new URLSearchParams(location.search);
  const hash = location.hash.replace(/^#\/?/, '');
  if (hash) {
    const hq = new URLSearchParams(hash);
    hq.forEach((v, k) => { q.set(k, v); });
  }
  const view = q.get('view');
  store.view = ['phone', 'desktop', 'both'].includes(view) ? view : 'both';
  store.bare = q.get('bare') === '1';
  store.notes = q.get('notes') === '1' && !store.bare;
  const scr = (q.get('screen') || '').toUpperCase();
  store.screen = SCREENS[scr] ? scr : 'S2';
  const st = q.get('state');
  store.state = validStates(store.screen).includes(st) ? st : defaultState(store.screen);
  const tab = q.get('tab');
  store.tab = tab && ['sell', 'launches', 'crates', 'gear'].includes(tab) ? tab : null;
  const g = q.get('guide');
  store.guide = g != null && /^\d+$/.test(g) && +g < GUIDE.length ? +g : guideIndex(store.screen, store.state);

  const p = store.ui.prefs;
  if (q.get('motion') === 'reduce') p.reduceMotion = true;
  if (q.get('visuals') === 'low') p.reducedVisuals = true;
  if (q.get('hand') === 'left') p.leftHanded = true;
  if (q.get('text') && ['S', 'M', 'L'].includes(q.get('text').toUpperCase())) p.textSize = q.get('text').toUpperCase();
  if (q.get('contrast') === 'high') p.highContrast = true;
}

export function syncUrl() {
  const q = new URLSearchParams();
  q.set('view', store.view);
  q.set('screen', store.screen);
  q.set('state', store.state);
  if (store.tab) q.set('tab', store.tab);
  if (store.guide >= 0) q.set('guide', String(store.guide));
  if (store.notes && !store.bare) q.set('notes', '1');
  if (store.bare) q.set('bare', '1');
  const p = store.ui.prefs;
  if (p.reduceMotion) q.set('motion', 'reduce');
  if (p.reducedVisuals) q.set('visuals', 'low');
  if (p.leftHanded) q.set('hand', 'left');
  if (p.highContrast) q.set('contrast', 'high');
  if (p.textSize !== 'M') q.set('text', p.textSize);
  const url = `${location.pathname}?${q.toString()}`;
  try { history.replaceState(null, '', url); } catch (e) { /* file:// or sandbox */ }
}

let renderFn = () => {};
export function setRenderer(fn) { renderFn = fn; }

export function refresh(opts = {}) {
  syncUrl();
  renderFn(opts);
}

export function go(patch = {}) {
  const prevScreen = store.screen, prevState = store.state;
  let screenChanged = false, stateChanged = false;
  if (patch.screen != null && SCREENS[patch.screen]) {
    screenChanged = patch.screen !== store.screen;
    store.screen = patch.screen;
    const want = patch.state != null ? patch.state : defaultState(store.screen);
    store.state = validStates(store.screen).includes(want) ? want : defaultState(store.screen);
    stateChanged = true;
  } else if (patch.state != null && validStates(store.screen).includes(patch.state)) {
    stateChanged = patch.state !== store.state;
    store.state = patch.state;
  }
  if (patch.tab !== undefined) store.tab = patch.tab;
  else if (screenChanged) store.tab = null;
  if (patch.view) store.view = patch.view;
  if (patch.notes !== undefined) store.notes = patch.notes;

  // per-navigation transient resets (prototype snapshots, not a live engine)
  if (screenChanged) {
    store.ui.radioErr = '';
    if (store.screen === 'S1') { store.ui.callDraft = store.state === 'edit' || store.state === 'invalid' ? store.ui.callSign : null; store.ui.callErr = ''; }
  }
  if (store.screen === 'S10' && (screenChanged || stateChanged)) {
    store.ui.tbBusy = false;
    if (store.state === 'open' || store.state === 'zero') store.ui.tbDraft = null;
    else if (!patch.keepDraft) store.ui.tbDraft = null;
  }
  if (store.screen === 'S15' && store.state === 'pick' && !patch.keepPick) store.ui.pickSel = null;
  if ('guide' in patch) store.guide = patch.guide;
  else if (screenChanged || stateChanged) store.guide = guideIndex(store.screen, store.state);
  if ('toast' in patch) store.ui.toast = patch.toast || '';
  else if (screenChanged || stateChanged) store.ui.toast = '';
  refresh();
}

export function syncGuide() {
  if (store.guide >= 0) store.guide = guideIndex(store.screen, store.state);
}

export function setView(view) {
  store.view = view;
  if (store.bare) store.bare = false;
  refresh();
}

export function setGuide(idx) {
  const i = Math.max(0, Math.min(GUIDE.length - 1, idx));
  const g = GUIDE[i];
  store.guide = i;
  store.ui.tbBusy = false;
  store.ui.tbDraft = null;
  store.ui.pickSel = null;
  store.ui.toast = '';
  go({ screen: g.screen, state: g.state, tab: g.screen === 'S8' ? 'sell' : undefined, guide: i, toast: '' });
  announce(`${i + 1} of ${GUIDE.length}. ${g.title}. ${g.hint}`);
}

export function setNotes(open) {
  store.notes = !!open;
  refresh();
}

export function announce(text, assertive = false) {
  const polite = document.getElementById('sr-status'), alert = document.getElementById('sr-alert');
  const el = assertive ? alert : polite;
  if (!el) return;
  el.textContent = '';
  window.setTimeout(() => { el.textContent = text; }, 30);
}

export function currentTime() { return '0:37'; }
