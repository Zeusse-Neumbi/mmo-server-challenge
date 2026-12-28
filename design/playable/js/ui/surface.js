// Live paper surface chrome shared by all S8–S12 sheets and S4/S5 overlays.
import { icon } from './icons.js';
import { esc, fmtChits, fmtClock, fmtTide } from './dom.js';
export { tierChip } from './chrome.js';

/** Clock chip text for a sheet header; app.pulse updates [data-sheet-clock]. */
export function sheetClock(app) {
  const v = app.view;
  if (!v) return '';
  const closed = v.phase === 'hush';
  const time = v.secondsToTurn >= 60 ? '1:00' : fmtClock(v.secondsToTurn);
  const text = closed ? `Tide ${fmtTide(v.period)} · books closed · ${time}` : `Tide ${fmtTide(v.period)} · ${time} · books open`;
  return `<span class="tide-chip ${closed ? 'is-closed' : ''}"><span class="dot" aria-hidden="true"></span><span data-sheet-clock>${text}</span></span>`;
}
export function closeButton(label) {
  return `<button type="button" class="icon-btn" data-act="close-sheet" data-fkey="sheet-close" aria-label="Close ${esc(label)}">${icon('close')}</button>`;
}

/** Shared sheet/rail shell. `o` = { label, kicker, title, titleHtml, body, foot, chip, right, cls, closable, closeHtml, grab }. */
export function surface(device, o) {
  const close = o.closable === false ? '' : (o.closeHtml || closeButton(o.label || 'sheet'));
  const headLeft = `<div class="surface-head-left"><div class="sh-kicker">${o.kicker || ''}</div>${o.titleHtml || `<h2 class="sh-title" tabindex="-1" data-fkey="sheet-title">${o.title || ''}</h2>`}</div>`;
  const top = `<div class="sh-top">${headLeft}<div class="sheet-head-r">${close}</div></div>`;
  const meta = (o.chip || o.right) ? `<div class="sh-meta">${o.chip || ''}${o.right ? `<div class="sh-meta-r">${o.right}</div>` : ''}</div>` : '';
  const foot = o.foot ? `<footer class="${device === 'desktop' ? 'rail-foot' : 'sheet-foot'}">${o.foot}</footer>` : '';
  const cue = '<div class="scroll-cue" aria-hidden="true">Scroll for more ↓</div>';
  if (device === 'desktop') {
    return `<aside class="rail almanac grain" role="dialog" aria-modal="true" aria-label="${esc(o.label || '')}">
      <header class="rail-head">${top}${meta}</header>
      <div class="rail-body-wrap"><div class="rail-body paper-scroll" tabindex="-1">${o.body || ''}<div class="scroll-end" aria-hidden="true"></div></div>${cue}</div>${foot}
    </aside>`;
  }
  const grab = o.grab === false ? '' : '<div class="sheet-grab" aria-hidden="true"><span></span></div>';
  return `<section class="sheet ${o.cls || 'sheet--page'} almanac grain" role="dialog" aria-modal="true" aria-label="${esc(o.label || '')}">
    ${grab}<header class="sheet-head">${top}${meta}</header>
    <div class="sheet-body-wrap"><div class="sheet-body paper-scroll" tabindex="-1">${o.body || ''}<div class="scroll-end" aria-hidden="true"></div></div>${cue}</div>${foot}
  </section>`;
}

export function scrim() {
  return '<button type="button" class="overlay-scrim" data-act="close-sheet" tabindex="-1" aria-label="Close"></button>';
}

/** Tidebook top line: close time + chit balance. */
export function topLine(app, { closed = false } = {}) {
  const v = app.view, tb = v.tidebook;
  const sec = Math.max(0, Math.ceil((app.data.gameplay.tidebook.lockTick - v.periodTick) / app.data.gameplay.world.tickHz));
  const closeTxt = (closed || v.phase === 'hush') ? `Books closed · ${fmtClock(sec)}` : `${fmtClock(sec)} to close`;
  return `<div class="tb-topline ${closed ? 'is-closed' : ''}">
    <span class="tb-clock"><span class="dot" aria-hidden="true"></span>${closeTxt}</span>
    <span class="tb-balance"><b>${fmtChits(tb.balanceTenths)} chits</b><span class="tag tag--plain">Play money</span></span>
  </div>`;
}
