// S2 World/HUD, S3 Orientation, S5 Forecast, S6 Titan Encounter, S7 Catch Result, S14 Tag celebration.
import { icon } from './icons.js';
import { fishMark } from './marks.js';
import { worldScene } from './hud.js';
import { tierChip, clockChip } from './chrome.js';
import { esc } from './util.js';

export function renderS2(device, stateKey, ui) {
  const allowed = ['idle', 'line', 'bite', 'reel', 'catch', 'hush', 'docked', 'dockempty', 'holdfull', 'turn', 'tagged'];
  const key = allowed.includes(stateKey) ? stateKey : 'idle';
  const cfg = { toast: ui.toast || '' };
  if (key === 'catch') cfg.ribbon = 'common';
  if (key === 'tagged') cfg.tag = 'receipt';
  return worldScene(device, key, cfg);
}

export function renderS3(device, stateKey) {
  if (stateKey === 'hush') return worldScene(device, 'orient', { forceHush: true });
  return worldScene(device, 'orient', {});
}

export function renderS5(device, stateKey) {
  const f = ['open', 'hush', 'tagged'].includes(stateKey) ? stateKey : 'open';
  return worldScene(device, f === 'hush' ? 'hush' : 'idle', { forecast: f, expandedTicket: true });
}

export function renderS6(device, stateKey, ui) {
  const allowed = ['phase1', 'phase2', 'phase3', 'pause', 'bite', 'tag-ready', 'escape', 'cross-turn'];
  const key = allowed.includes(stateKey) ? stateKey : 'phase2';
  return worldScene(device, 'idle', { fight: key, toast: ui.toast || '' });
}

export function renderS14(device, stateKey, ui) {
  const key = stateKey === 'receipt' ? 'receipt' : 'default';
  // Tag card sits on the same 0:37 fixture it names; the collapsed receipt pairs with the Last call ("tagged") HUD.
  return worldScene(device, key === 'receipt' ? 'tagged' : 'idle', { tag: key, toast: ui.toast || '' });
}

export function catchCard(device) {
  return `<div class="dialog-center">
    <section class="catch-card catch-card--desktop almanac grain ${device === 'phone' ? '' : 'is-desktop'}" role="dialog" aria-modal="true" aria-labelledby="cc-title" style="${device === 'phone' ? 'width:356px' : 'width:460px'}">
      <header class="cc-head">
        <div><div class="sh-kicker">Form C-3 · Catch record · Tide 4,104</div><h2 class="sh-title" id="cc-title">Catch Card</h2></div>
      </header>
      <div class="cc-meta">${clockChip('0:42', 'Open water')}</div>
      <div class="cc-body">
        <div class="cc-plate">
          ${fishMark('hogfish')}
          <span class="stamp stamp--kelp">New</span>
        </div>
        <div class="cc-title-row">
          <div>
            <h3 class="cc-species">Hogfish</h3>
            <div class="row" style="gap:8px;flex-wrap:wrap">${tierChip('Rare')}<span class="tag tag--kelp">${icon('check', 'ic ic--xs')} New species</span></div>
          </div>
          <div class="cc-weight" aria-label="4.6 pounds"><b>4.6</b><span>lb</span></div>
        </div>
        <p class="cc-newline"><span class="tag tag--sea">New in your Captain’s Log</span> A rare catch for the Log.</p>
        <div class="cc-facts">
          <div><span class="kicker">Value</span><b>In hold: $28</b><small>hold 4/6</small></div>
          <div><span class="kicker">Zone</span><b>Mid-Sea Channels</b><small>2 of 8 recorded</small></div>
        </div>
        <p class="cc-factline">A curious wrasse with a long snout and a taste for urchins — the reef’s pinkest fish. Caught slow in the Mid-Sea Channels.</p>
        <button type="button" class="btn btn--primary btn--lg btn--block" data-act="go" data-screen="S2" data-state="idle">Back to fishing</button>
      </div>
    </section>
  </div>`;
}

export function renderS7(device, stateKey, ui) {
  const key = ['ribbon', 'card', 'deferred'].includes(stateKey) ? stateKey : 'ribbon';
  if (key === 'card') {
    return worldScene(device, 'catch', { scrim: true, extra: catchCard(device), expandedTicket: false });
  }
  return worldScene(device, key === 'deferred' ? 'tagged' : 'catch', { ribbon: key === 'deferred' ? 'deferred' : 'common' });
}
