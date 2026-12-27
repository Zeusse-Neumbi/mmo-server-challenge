// S1 Join — one-tap entry, optional inline call sign, compact prefs.
import { icon } from './icons.js';
import { esc } from './dom.js';
import { validateCallSign } from '../store.js';
import { announce } from './dom.js';

const lockCopy = 'One shared sea. A Titan every 60 seconds. Cast, tag it, call the next tide.';

export function render(app) {
  const device = app.layout === 'desktop' ? 'desktop' : 'phone';
  const edit = !!app.ui.callEdit;
  const draft = edit ? app.ui.callDraft || '' : '';
  const err = edit ? app.ui.callErr || '' : '';
  const hapticsOk = typeof navigator !== 'undefined' && 'vibrate' in navigator;
  const toggles = [];
  toggles.push(`<button type="button" class="pref-toggle" data-act="pref-toggle" data-pref="sound" aria-pressed="${!!app.prefs.sound}">Sound: ${app.prefs.sound ? 'On' : 'Off'}</button>`);
  toggles.push(`<button type="button" class="pref-toggle" data-act="pref-toggle" data-pref="captions" aria-pressed="${!!app.prefs.captions}">Captions: ${app.prefs.captions ? 'On' : 'Off'}</button>`);
  if (hapticsOk) toggles.push(`<button type="button" class="pref-toggle" data-act="pref-toggle" data-pref="haptics" aria-pressed="${!!app.prefs.haptics}">Haptics: ${app.prefs.haptics ? 'On' : 'Off'}</button>`);
  const call = edit
    ? `<div class="call-edit">
        <label class="field-label" for="callsign-input">Call sign</label>
        <input id="callsign-input" data-field="callsign" data-fkey="callsign-input" class="field" type="text" name="callsign" autocomplete="off" spellcheck="false" maxlength="16" value="${esc(draft)}" aria-describedby="callsign-help${err ? ' callsign-err' : ''}" aria-invalid="${err ? 'true' : 'false'}">
        <div class="call-btns">
          <button type="button" class="btn btn--primary btn--sm" data-act="join-use">Use this call sign</button>
          <button type="button" class="btn btn--ghost btn--sm" data-act="join-cancel">Cancel</button>
        </div>
        <p class="helper" id="callsign-help">Letters, numbers, spaces, _ - . · 16 characters.</p>
        ${err ? `<p class="field-err" id="callsign-err" data-err="callsign" role="alert">${icon('alert', 'ic ic--sm')}<span>${esc(err)}</span></p>` : ''}
      </div>`
    : `<div class="call-row"><span class="call-text">You’ll join as <b>${esc(app.callSign)}</b></span><button type="button" class="link-btn" data-act="join-edit" aria-label="Edit call sign, currently ${esc(app.callSign)}">Edit</button></div>`;
  return `<div class="scene scene--join" data-device="${device}">
    <div class="join-shade" aria-hidden="true"></div>
    <div class="join-wrap">
      <section class="join-card almanac grain" aria-labelledby="join-title">
        <div class="join-kicker">Openwater presents</div>
        <h1 class="join-word" id="join-title">Tides of Titans</h1>
        <div class="join-bureau">Bureau of Titanology · Tide Wardens</div>
        <p class="join-promise">${lockCopy}</p>
        <div class="join-call">${call}</div>
        <button type="button" class="btn btn--primary btn--lg btn--block join-cta" data-act="join-start">Start your watch</button>
        <div class="join-prefs" role="group" aria-label="Sound and accessibility">${toggles.join('')}</div>
        <div class="join-links">
          <button type="button" class="link-btn" data-act="join-help">How to play</button>
          <span class="small">No account · no downloads</span>
        </div>
        <p class="join-memory">Sessions live in memory — refreshing starts a fresh watch. Only your call sign, settings and orientation hints are kept on this device.</p>
        <p class="join-credits">Bureau of Titanology · Station One, Coral Keys · The Sixteen Reefs, 1956.</p>
      </section>
    </div>
  </div>`;
}

/** Focus the call sign field after an explicit Edit action. */
export function afterRender(app, host) {
  if (app.ui.focusCall) {
    app.ui.focusCall = false;
    const input = host.querySelector('[data-field="callsign"]');
    if (input) { try { input.focus({ preventScroll: true }); input.select(); } catch (e) { /* noop */ } }
  }
}

export const actions = {
  'join-edit': (app) => {
    app.ui.callEdit = true; app.ui.callDraft = app.callSign; app.ui.callErr = ''; app.ui.focusCall = true;
  },
  'join-cancel': (app) => { app.ui.callEdit = false; app.ui.callDraft = ''; app.ui.callErr = ''; app.ui.focusCall = false; },
  'join-use': (app) => {
    const res = validateCallSign(app.ui.callDraft || '');
    if (res.err) { app.ui.callErr = res.err; announce(res.err, true); return; }
    app.callSign = res.value;
    app.saveCallSign(res.value);
    app.client.callSign = res.value;
    app.ui.callEdit = false; app.ui.callDraft = ''; app.ui.callErr = ''; app.ui.callFocus = false;
    announce(`Call sign set to ${res.value}.`);
  },
  'join-start': (app) => {
    if (app.ui.callEdit) {
      const res = validateCallSign(app.ui.callDraft || '');
      if (res.err) { app.ui.callErr = res.err; announce(res.err, true); return; }
      app.callSign = res.value; app.saveCallSign(res.value); app.client.callSign = res.value;
      app.ui.callEdit = false; app.ui.callDraft = ''; app.ui.callErr = '';
    }
    app.startJoin();
  },
  'pref-toggle': (app, el) => { app.togglePref(el.dataset.pref); },
  'join-help': (app) => { app.openSheet('settings', { help: true }); },
};
