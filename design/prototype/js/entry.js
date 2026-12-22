// S0 Loading + S1 Join.
import { icon } from './icons.js';
import { bureauSeal } from './marks.js';
import { BRAND, WATCH } from './data.js';
import { esc } from './util.js';

function bg(device, scrim = true) {
  return `<canvas class="world-canvas" data-world-cfg='{"device":"${device}","mode":"join","state":"idle"}' aria-hidden="true"></canvas>${scrim ? '<div class="load-shade" aria-hidden="true"></div>' : ''}`;
}

export function renderS0(device, state) {
  const isError = state === 'error';
  const slow = state === 'slow';
  const stage = slow ? 'Tuning the tide desk…' : 'Charting the Nine Reefs…';
  const pct = slow ? 42 : 64;
  if (isError) {
    return `<div class="scene scene--load" data-device="${device}">
      ${bg(device)}
      <section class="load-error-card almanac grain" role="alertdialog" aria-modal="true" aria-labelledby="load-err-title">
        <div class="err-glyph">${icon('alert', 'ic ic--lg')}</div>
        <div class="kicker">Station One · Tide desk</div>
        <h2 id="load-err-title">No answer from Station One.</h2>
        <p>Check your connection and try again.</p>
        <div class="load-error-actions">
          <button type="button" class="btn btn--primary" data-act="go" data-screen="S0" data-state="loading">Try again</button>
          <button type="button" class="btn btn--secondary" data-act="s0-check">Check connection</button>
        </div>
      </section>
      <div class="load-foot">Bureau of Titanology · Station One, Coral Keys · The Nine Reefs, 1956</div>
      <div class="sr-only">Loading failed. No answer from Station One. Check your connection and try again.</div>
    </div>`;
  }
  return `<div class="scene scene--load" data-device="${device}">
    ${bg(device)}
    <div class="load-col">
      <div class="kicker load-pres">Openwater presents</div>
      <div class="load-word">Tides<br>of Titans</div>
      <div class="load-rule" aria-hidden="true"></div>
      <div class="load-stage">${stage}</div>
      <div class="load-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Loading the Nine Reefs"><i style="width:${pct}%"></i></div>
      ${slow ? '<div class="load-slow">Still charting — the tide desk is slow today.</div>' : ''}
      <p class="load-note">No account needed. One watch, one sitting.</p>
    </div>
    <div class="load-foot">Bureau of Titanology · Station One, Coral Keys · The Nine Reefs, 1956</div>
  </div>`;
}

export function renderS1(device, state, ui, prefs) {
  const editing = state === 'edit' || state === 'invalid';
  const callSign = ui.callSign || WATCH.callSign;
  const draft = editing ? (ui.callDraft != null ? ui.callDraft : callSign) : '';
  const err = state === 'invalid' ? (ui.callErr || 'Call sign can\u2019t be empty. Use Warden 27 or type one.') : (state === 'error' ? 'Couldn\u2019t start your watch. Try again in a moment.' : '');
  const hapticsAvailable = typeof navigator !== 'undefined' && 'vibrate' in navigator;
  const toggles = [
    ['sound', 'Sound: ' + (prefs.sound ? 'On' : 'Off'), prefs.sound, true],
    ['captions', 'Captions: ' + (prefs.captions ? 'On' : 'Off'), prefs.captions, true],
  ];
  if (hapticsAvailable) toggles.push(['haptics', prefs.haptics ? 'Haptics: On' : 'Haptics: Off', prefs.haptics, true]);
  const callBlock = editing ? `
    <div class="call-edit">
      <label class="field-label" for="callsign-input">Call sign</label>
      <input id="callsign-input" data-field="callsign" class="field" name="callsign" type="text" autocomplete="off" spellcheck="false" maxlength="16" value="${esc(draft)}" aria-describedby="callsign-help${err ? ' callsign-err' : ''}" aria-invalid="${err ? 'true' : 'false'}">
      <div class="call-btns">
        <button type="button" class="btn btn--primary btn--sm" data-act="s1-use">Use this call sign</button>
        <button type="button" class="btn btn--ghost btn--sm" data-act="s1-cancel">Cancel</button>
      </div>
      <p class="helper" id="callsign-help">Letters, numbers, spaces, _ - . · 16 characters.</p>
      ${err ? `<p class="field-err" id="callsign-err" data-err="callsign" role="alert">${icon('alert', 'ic ic--sm')}<span>${esc(err)}</span></p>` : ''}
    </div>` : `
    <div class="call-row">
      <span class="call-text">You\u2019ll join as <b>${esc(callSign)}</b></span>
      <button type="button" class="link-btn" data-act="s1-edit" aria-label="Edit call sign, currently ${esc(callSign)}">Edit</button>
    </div>`;
  return `<div class="scene scene--join" data-device="${device}">
    ${bg(device, false)}
    <div class="join-shade" aria-hidden="true"></div>
    <div class="join-wrap">
      <section class="join-card almanac grain" aria-labelledby="join-title">
        <div class="join-kicker">Openwater presents</div>
        <h1 class="join-word" id="join-title">Tides of Titans</h1>
        <div class="join-bureau">Bureau of Titanology · Tide Wardens</div>
        <p class="join-promise">One shared sea. A Titan every 60 seconds. Cast, tag it, call the next tide.</p>
        <div class="join-call">${callBlock}</div>
        <button type="button" class="btn btn--primary btn--lg btn--block join-cta" data-act="s1-start">Start your watch</button>
        ${err && !editing ? `<p class="field-err" role="alert" style="margin:-4px 0 10px !important">${icon('alert', 'ic ic--sm')}<span>${esc(err)}</span></p>` : ''}
        <div class="join-prefs" role="group" aria-label="Sound and accessibility">
          ${toggles.map(([k, label, on, avail]) => `<button type="button" class="pref-toggle" data-act="pref" data-pref="${k}" aria-pressed="${on}" ${avail ? '' : 'disabled title="Not available on this device"'}>${label}</button>`).join('')}
        </div>
        <div class="join-links">
          <button type="button" class="link-btn" data-act="go" data-screen="S12" data-state="help">How to play</button>
          <span class="small">No account · no downloads</span>
        </div>
        <p class="join-memory">${esc(BRAND.session)}</p>
        <p class="join-credits">Bureau of Titanology · Station One, Coral Keys · The Nine Reefs, 1956.</p>
      </section>
    </div>
    <div class="sr-only">Join screen. ${esc(callSign)}. One shared sea. A Titan every 60 seconds. Cast, tag it, call the next tide.</div>
  </div>`;
}
