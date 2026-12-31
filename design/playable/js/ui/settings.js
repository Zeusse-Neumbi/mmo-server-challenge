// S12 Settings & Help — one scrollable paper sheet, no tabs.
import { icon } from './icons.js';
import { esc, fmtClock, fmtTide } from './dom.js';
import { surface, scrim, sheetClock } from './surface.js';

function sw(app, key, label, sub, disabled = false) {
  const on = !!app.prefs[key];
  return `<button type="button" class="switch" role="switch" aria-checked="${on}" data-act="pref" data-fkey="pref-${key}" data-pref="${key}" ${disabled ? 'disabled aria-disabled="true"' : ''}>
    <span class="switch-text"><span class="switch-label">${label}</span>${sub ? `<span class="switch-sub">${sub}</span>` : ''}</span>
    <span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span></button>`;
}
function seg(app, key, label, options, sub) {
  const cur = app.prefs[key];
  return `<div class="pref-seg"><div class="switch-text"><span class="switch-label">${label}</span>${sub ? `<span class="switch-sub">${sub}</span>` : ''}</div>
    <div class="mini-seg" role="group" aria-label="${label}">${options.map(([v, l]) => `<button type="button" class="${cur === v ? 'is-on' : ''}" data-act="pref-set" data-fkey="pref-${key}-${v}" data-pref="${key}" data-value="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div></div>`;
}

const HOWTO = [
  ['Sail', 'Use the left stick, WASD or arrows. Left-tap water to sail there and cast automatically when you stop in range; right-click sets a pin, then Set course. Moving manually, tapping the travel pill or opening a sheet cancels it.'],
  ['Cast, Hook & Reel', 'Stop and cast within 160 m. Tap Hook on “Bite!”, then hold to keep the fish in your line and release to drop. Moving or Reel in cancels a waiting cast.'],
  ['Dredge', 'Press Dredge (T) for a find and Tide Marks. It has a one-second cooldown.'],
  ['Wake & Titans', 'Cast inside the gold Wake before 0:57. Hold through the phases, then tap Tag. One tag per tide. The Bureau tags titans; it never kills them.'],
  ['Tidebook & chits', 'One slip per tide. Chits are play money with no cash value. Books close at 0:50 and slips settle at the Turn. A courtesy chit arrives at the Turn if your balance is under one chit.'],
  ['Quartermaster, launches & crates', 'Dock within 140 m to sell and buy. Launches add hold space and open new waters. Every Supply Crate holds three field upgrades; choose one to keep.'],
  ['Radio & sessions', 'Chat messages can be 120 bytes, once every 2 s. Sessions live in memory: refreshing starts a fresh watch with only your call sign, settings and tips kept.'],
];

export function render(app, sheet) {
  const device = app.layout === 'desktop' ? 'desktop' : 'phone';
  const hapticsOk = typeof navigator !== 'undefined' && 'vibrate' in navigator;
  const coarse = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const v = app.view;
  const fromJoin = app.screen !== 'world';
  const body = `
    <section class="set-sec" aria-labelledby="set-sound"><h3 class="set-title" id="set-sound">Sound &amp; feel</h3><div class="set-card">
      ${sw(app, 'sound', 'Sound effects')}${sw(app, 'ambient', 'Ambient')}${sw(app, 'captions', 'Captions', 'Sound cues mirrored as on-screen text')}
      ${sw(app, 'haptics', 'Haptics', hapticsOk ? 'Vibration cues on supported devices' : 'Not available on this device', !hapticsOk)}
      ${sw(app, 'reduceMotion', 'Reduce motion', 'Stops canvas motion, pulses and stamp animation')}${sw(app, 'reducedVisuals', 'Reduced visuals', 'Static sea, fewer particles')}
    </div></section>
    <section class="set-sec" aria-labelledby="set-controls"><h3 class="set-title" id="set-controls">Controls &amp; reading</h3><div class="set-card">
      ${sw(app, 'leftHanded', 'Left-handed', 'Mirrors the stick and the action cluster')}
      ${seg(app, 'reelMode', 'Reel', [['hold', 'Hold'], ['toggle', 'Toggle']], 'Hold to raise; release to drop — or tap to latch')}
      ${seg(app, 'stick', 'Stick', [['floating', 'Floating'], ['fixed', 'Fixed']], 'Touch layout')}
      ${seg(app, 'textSize', 'Text size', [['S', 'S'], ['M', 'M'], ['L', 'L']], '0.9× / 1× / 1.2×')}
      ${sw(app, 'highContrast', 'High contrast', 'Stronger panel edges and focus rings')}
      ${seg(app, 'quality', 'Quality', [['auto', 'Auto'], ['high', 'High'], ['mid', 'Mid'], ['low', 'Low']], 'Sea detail')}
      ${coarse ? '' : sw(app, 'onscreen', 'On-screen controls', 'Shows the on-screen stick for mouse or keyboard play')}
    </div></section>
    <section class="set-sec" aria-labelledby="set-help"><h3 class="set-title" id="set-help">Help</h3><div class="set-card">
      <details class="howto" ${sheet.help ? 'open' : ''}><summary>How to play</summary><dl class="howto-list">${HOWTO.map(([k, txt]) => `<div><dt>${esc(k)}</dt><dd>${esc(txt)}</dd></div>`).join('')}</dl></details>
      <div class="howto-foot"><button type="button" class="btn btn--secondary btn--block" data-act="replay-tips" data-fkey="replay-tips" ${fromJoin ? 'disabled aria-disabled="true"' : ''}>${icon('refresh', 'ic ic--sm')} Replay tips</button><p class="helper">${fromJoin ? 'Available once your watch starts.' : 'Closes this sheet and shows the first hint again.'}</p>
      ${fromJoin ? '' : `<button type="button" class="btn btn--secondary btn--block" style="margin-top:6px" data-act="describe" data-fkey="describe-btn">${icon('ear', 'ic ic--sm')} Hear surroundings</button><p class="helper">Reads the tide, Wake, hold and your place aloud.</p>`}</div>
    </div></section>
    <section class="set-sec" aria-labelledby="set-about"><h3 class="set-title" id="set-about">About</h3><div class="set-card set-about">
      <div class="about-row"><span>Call sign</span><b>${esc(app.callSign)}</b></div>
      <div class="about-row"><span>Tide</span><b>${fromJoin ? 'The Sixteen Reefs, 1956' : `Tide ${fmtTide(v.period)} · <span data-live="turn">${fmtClock(v.secondsToTurn)}</span> to turn`}</b></div>
      <p class="about-credits">Openwater: Tides of Titans. A Bureau of Titanology production, Station One, Coral Keys, the Sixteen Reefs, 1956.<br>No accounts. No purchases. Chits are play money.</p>
      <p class="helper">Sessions live in memory — refreshing starts a fresh watch. Only your call sign, settings and orientation hints are kept on this device.</p>
      ${fromJoin ? '' : `<button type="button" class="btn btn--ghost about-leave" data-act="leave-watch" data-fkey="leave-watch">Leave watch…</button>`}
      <p class="tiny meta" style="text-align:center">Playable slice v0.2 · local watch · 1,000 Wardens</p>
    </div></section>`;
  return scrim() + surface(device, {
    label: 'Settings & Help', kicker: 'Bureau of Titanology · S-4', title: 'Settings & Help', chip: fromJoin ? '' : sheetClock(app), cls: 'sheet--page', body,
  });
}

export const actions = {
  pref: (app, el) => { app.togglePref(el.dataset.pref); },
  'pref-set': (app, el) => { app.setPref(el.dataset.pref, el.dataset.value); },
};
