// S11 Radio & chat + S12 Settings & Help.
import { icon } from './icons.js';
import { DISPATCHES, WATCH, BRAND } from './data.js';
import { esc, utf8Bytes } from './util.js';
import { worldScene } from './hud.js';
import { surface, clockChip } from './chrome.js';

const CH_LABEL = { bureau: 'Bureau dispatch', wardens: 'Warden chat' };

export function renderS11(device, stateKey, ui) {
  const filter = ['bureau', 'wardens'].includes(stateKey) ? stateKey : 'all';
  const empty = stateKey === 'empty';
  let lines = DISPATCHES.slice().reverse();
  if (filter === 'bureau') lines = lines.filter((l) => l.ch === 'bureau');
  if (filter === 'wardens') lines = lines.filter((l) => l.ch === 'wardens');
  (ui.chatMsgs || []).forEach((m) => { if (filter === 'all' || filter === 'wardens') lines.push(m); });
  const feed = empty ? '' : lines.map((l) => `<article class="radio-line ${l.ch === 'wardens' ? 'is-w' : ''}">
      <div class="rl-head"><span class="rl-voice">${esc(l.voice)}</span><span class="rl-ch">${CH_LABEL[l.ch]}</span><span class="rl-time">${esc(l.t)}</span></div>
      <p>${esc(l.text)}</p>
    </article>`).join('');
  const draft = ui.radioDraft || '';
  const bytes = utf8Bytes(draft);
  const over = bytes > 120;
  const cool = ui.radioCooldown || 0;
  const sendDisabled = over || !draft.trim() || cool > 0;
  const filters = [['all', 'All'], ['bureau', 'Bureau'], ['wardens', 'Wardens']];
  const body = `<div class="radio-meta">
      <span class="small muted">Bureau dispatches, Pool notices and nearby Wardens.</span>
    </div>
    <div class="radio-filters" role="group" aria-label="Filter radio feed">
      ${filters.map(([k, l]) => `<button type="button" class="chip-btn" data-act="radio-filter" data-filter="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}
      <span class="radio-near"><span class="tag">${icon('dot', 'ic ic--xs')} 12 nearby</span></span>
    </div>
    ${empty
      ? `<div class="empty-state radio-empty"><span class="empty-glyph">${icon('radio', 'ic ic--xl')}</span><h3>The radio is quiet. Bureau dispatches arrive on the tide.</h3><p>Try All, or wait for the next Turn bell at 0:00.</p><button type="button" class="btn btn--secondary btn--sm" data-act="go" data-screen="S11" data-state="feed">Show the feed</button></div>`
      : `<div class="radio-feed" role="log" aria-label="Radio feed" aria-live="polite" aria-relevant="additions text">${feed}</div>`}
    <p class="radio-safety">${icon('info', 'ic ic--xs')} Nearby Wardens see this for a few seconds. Keep it kind. No trading, parties or private messages.</p>`;
  const composer = `<div class="composer">
      <label class="field-label" for="radio-input">Message</label>
      <div class="composer-row">
        <input id="radio-input" data-field="radio" class="field composer-input" type="text" name="message" placeholder="Message nearby Wardens" autocomplete="off" enterkeyhint="send" value="${esc(draft)}" aria-describedby="radio-count radio-err" ${over ? 'aria-invalid="true"' : ''}>
        <button type="button" class="btn btn--primary composer-send" data-act="radio-send" ${sendDisabled ? 'disabled' : ''}>${cool > 0 ? 'Wait ' + cool + ' s' : 'Send'}</button>
      </div>
      <div class="composer-help">
        <span id="radio-count" data-counter="radio" class="mono ${over ? 'is-over' : ''}">${bytes}/120 bytes</span>
        <span>${cool > 0 ? `Send again in ${cool} s.` : 'Enter sends · 120 bytes max'}</span>
      </div>
      ${ui.radioErr || over ? `<p class="field-err" id="radio-err" data-err="radio">${icon('alert', 'ic ic--sm')}<span>${esc(ui.radioErr || 'Too long. Messages can be 120 bytes.')}</span></p>` : ''}
    </div>`;
  const overlay = surface(device, {
    label: 'Radio', kicker: 'Form D-1 · Radio', title: 'Radio',
    chip: clockChip('0:37', 'Open water'), body, foot: composer, cls: 'sheet--page',
  });
  return worldScene(device, 'idle', { scrim: true, overlay, toast: ui.toast || '' });
}

function switchRow(key, label, on, sub, disabled, act = 'pref') {
  return `<button type="button" class="switch" role="switch" aria-checked="${on}" data-act="${act}" data-pref="${key}" ${disabled ? 'disabled aria-disabled="true"' : ''}>
    <span class="switch-text"><span class="switch-label">${label}</span>${sub ? `<span class="switch-sub">${sub}</span>` : ''}</span>
    <span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span>
  </button>`;
}

function segRow(label, key, options, value, sub, act = 'pref-set') {
  return `<div class="pref-seg">
    <div class="switch-text"><span class="switch-label">${label}</span>${sub ? `<span class="switch-sub">${sub}</span>` : ''}</div>
    <div class="mini-seg" role="group" aria-label="${label}">
      ${options.map(([v, l]) => `<button type="button" class="${value === v ? 'is-on' : ''}" data-act="${act}" data-pref="${key}" data-value="${v}" aria-pressed="${value === v}">${l}</button>`).join('')}
    </div>
  </div>`;
}

const HOWTO = [
  ['Sail', 'Use the stick, WASD or arrows. Tap water to set a pin, then Set course.'],
  ['Cast, Hook & Reel', 'Reel in to cancel a waiting line. Stop, then cast within 80 m. Hook on “Bite!” and hold to reel.'],
  ['Dredge', 'Press Dredge for a Dredge find and Tide Marks.'],
  ['Wake & Titans', 'Cast inside the gold Wake before 0:50. Hold the line, then tap Tag.'],
  ['Tidebook & chits', 'Sign one slip per tide with play-money chits. No slip is a valid call.'],
  ['Quartermaster, launches & crates', 'Dock to sell and buy. Launches add hold space and open waters. Supply Crates hold three field upgrades; choose one to keep.'],
  ['Sessions', 'Sessions live in memory. Refresh or close starts a fresh watch.'],
];

export function renderS12(device, stateKey, ui, prefs) {
  const helpOpen = stateKey === 'help';
  const hapticsOk = typeof navigator !== 'undefined' && 'vibrate' in navigator;
  const coarse = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const body = `
    <section class="set-sec" aria-labelledby="set-sound">
      <h3 class="set-title" id="set-sound">Sound &amp; feel</h3>
      <div class="set-card">
        ${switchRow('sound', 'Sound effects', prefs.sound)}
        ${switchRow('ambient', 'Ambient', prefs.ambient)}
        ${switchRow('captions', 'Captions', prefs.captions, 'Sound cues mirrored as on-screen text')}
        ${switchRow('haptics', 'Haptics', prefs.haptics && hapticsOk, hapticsOk ? '' : 'Not available on this device', !hapticsOk)}
        ${switchRow('reduceMotion', 'Reduce motion', prefs.reduceMotion, 'Stops canvas motion, pulses and stamp animation')}
        ${switchRow('reducedVisuals', 'Reduced visuals', prefs.reducedVisuals, 'Static sea, fewer particles')}
      </div>
    </section>
    <section class="set-sec" aria-labelledby="set-controls">
      <h3 class="set-title" id="set-controls">Controls &amp; reading</h3>
      <div class="set-card">
        ${switchRow('leftHanded', 'Left-handed', prefs.leftHanded, 'Mirrors the stick and the action cluster')}
        ${segRow('Reel', 'reelMode', [['hold', 'Hold'], ['toggle', 'Toggle']], prefs.reelMode, 'Hold to raise; release to drop — or tap to latch')}
        ${segRow('Stick', 'stick', [['floating', 'Floating'], ['fixed', 'Fixed']], prefs.stick, 'Touch layout')}
        ${segRow('Text size', 'textSize', [['S', 'S'], ['M', 'M'], ['L', 'L']], prefs.textSize, '0.9× / 1× / 1.2×')}
        ${switchRow('highContrast', 'High contrast', prefs.highContrast, 'Stronger panel edges and focus rings')}
        ${segRow('Quality', 'quality', [['auto', 'Auto'], ['high', 'High'], ['mid', 'Mid'], ['low', 'Low']], prefs.quality, 'Sea detail')}
        ${coarse ? '' : switchRow('onscreen', 'On-screen controls', prefs.onscreen, 'Touch is not detected on this device; stick stays off')}
      </div>
    </section>
    <section class="set-sec" aria-labelledby="set-help">
      <h3 class="set-title" id="set-help">Help</h3>
      <div class="set-card">
        <details class="howto" ${helpOpen ? 'open' : ''}>
          <summary>How to play</summary>
          <dl class="howto-list">
            ${HOWTO.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}
          </dl>
        </details>
        <div class="howto-foot">
          <button type="button" class="btn btn--secondary btn--block" data-act="replay-tips">${icon('refresh', 'ic ic--sm')} Replay tips</button>
          <p class="helper">Closes this sheet and shows the first hint again.</p>
        </div>
      </div>
    </section>
    <section class="set-sec" aria-labelledby="set-about">
      <h3 class="set-title" id="set-about">About</h3>
      <div class="set-card set-about">
        <div class="about-row"><span>Call sign</span><b>${esc(ui.callSign || WATCH.callSign)}</b></div>
        <div class="about-row"><span>Tide</span><b>4,104 · The Nine Reefs, 1956</b></div>
        <p class="about-credits">Openwater: Tides of Titans. A Bureau of Titanology production, Station One, Coral Keys, the Nine Reefs, 1956.<br>No accounts. No purchases. Chits are play money.</p>
        <p class="helper">${esc(BRAND.session)}</p>
        <button type="button" class="btn btn--ghost about-leave" data-act="leave-watch">Leave watch…</button>
        <p class="tiny meta" style="text-align:center">${esc(BRAND.version)}</p>
      </div>
    </section>`;
  const overlay = surface(device, {
    label: 'Settings &amp; Help', kicker: 'Bureau of Titanology · S-4', title: 'Settings &amp; Help',
    chip: clockChip('0:37', 'Open water'), body, cls: 'sheet--page',
  });
  return worldScene(device, 'idle', { scrim: true, overlay, toast: ui.toast || '' });
}
