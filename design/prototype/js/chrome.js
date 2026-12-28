// Shared paper surface chrome: clock chip + sheet (phone) / rail (desktop) shell.
import { icon } from './icons.js';

// Shared sheet header clock (locked copy): "Tide 4,104 · 0:32 · books open" / "Tide 4,104 · books closed · 0:07".
export function clockChip(time, phase = 'Open water', closed = false) {
  void phase;
  const text = closed ? `Tide 4,104 · books closed · ${time}` : `Tide 4,104 · ${time} · books open`;
  return `<span class="tide-chip ${closed ? 'is-closed' : ''}"><span class="dot" aria-hidden="true"></span>${text}</span>`;
}

export function tideChip(text, closed = false) {
  return `<span class="tide-chip ${closed ? 'is-closed' : ''}"><span class="dot" aria-hidden="true"></span>${text}</span>`;
}

export function closeBtn(screen, state, label) {
  return `<button type="button" class="icon-btn" data-act="go" data-screen="${screen || 'S2'}" data-state="${state || 'idle'}" aria-label="Close ${label}">${icon('close')}</button>`;
}

export function surface(device, o) {
  const close = o.closable === false ? '' : (o.closeHtml || closeBtn(o.closeScreen, o.closeState, o.label));
  const headLeft = `<div class="surface-head-left"><div class="sh-kicker">${o.kicker || ''}</div>${o.titleHtml || `<h2 class="sh-title">${o.title || ''}</h2>`}</div>`;
  const top = `<div class="sh-top">${headLeft}<div class="sheet-head-r">${close}</div></div>`;
  const meta = (o.chip || o.right) ? `<div class="sh-meta">${o.chip || ''}${o.right ? `<div class="sh-meta-r">${o.right}</div>` : ''}</div>` : '';
  const foot = o.foot ? `<footer class="${device === 'desktop' ? 'rail-foot' : 'sheet-foot'}">${o.foot}</footer>` : '';
  const cue = '<div class="scroll-cue" aria-hidden="true">Scroll for more ↓</div>';
  if (device === 'desktop') {
    return `<aside class="rail almanac grain" role="dialog" aria-modal="true" aria-label="${o.label}">
      <header class="rail-head">${top}${meta}</header>
      <div class="rail-body-wrap"><div class="rail-body paper-scroll">${o.body}<div class="scroll-end" aria-hidden="true"></div></div>${cue}</div>${foot}
    </aside>`;
  }
  const grab = o.grab === false ? '' : '<div class="sheet-grab" aria-hidden="true"><span></span></div>';
  return `<section class="sheet ${o.cls || 'sheet--page'} almanac grain" role="dialog" aria-modal="true" aria-label="${o.label}">
    ${grab}<header class="sheet-head">${top}${meta}</header>
    <div class="sheet-body-wrap"><div class="sheet-body paper-scroll">${o.body}<div class="scroll-end" aria-hidden="true"></div></div>${cue}</div>${foot}
  </section>`;
}

export function pips(tier) {
  const map = { Common: 1, Rare: 2, Epic: 3, Legendary: 4 };
  const n = map[tier] || 1;
  let html = '';
  for (let i = 0; i < 4; i++) html += `<i class="pip ${i < n ? '' : 'pip--off'}"></i>`;
  return `<span class="pips" aria-hidden="true">${html}</span>`;
}

export function tierChip(tier) {
  return `<span class="tierpips tier-${tier.toLowerCase()}">${pips(tier)} <span>${tier}</span></span>`;
}
