// In-place 1 Hz patches for live sheet chrome (header clock, Tidebook clock, Radio send).
import { fmtClock, fmtTide } from './dom.js';

export function patchSheetClock(app) {
  const v = app.view; if (!v) return;
  const closed = v.phase === 'hush';
  const time = v.secondsToTurn >= 60 ? '1:00' : fmtClock(v.secondsToTurn);
  const text = closed ? `Tide ${fmtTide(v.period)} · books closed · ${time}` : `Tide ${fmtTide(v.period)} · ${time} · books open`;
  app.root.querySelectorAll('[data-sheet-clock]').forEach((el) => {
    if (el.__text !== text) { el.__text = text; el.textContent = text; }
    const chip = el.closest('.tide-chip'); if (chip) chip.classList.toggle('is-closed', closed);
  });
  const tbc = app.overlayRoot && app.overlayRoot.querySelector('[data-tb-clock]');
  if (tbc) {
    const left = Math.max(0, Math.min(50, Math.ceil((app.data.gameplay.tidebook.lockTick - v.periodTick) / app.data.gameplay.world.tickHz)));
    const txt = closed ? `Books closed · ${fmtClock(v.secondsToTurn)}` : `${fmtClock(left)} to close`;
    if (tbc.__text !== txt) { tbc.__text = txt; tbc.textContent = txt; }
    const chip = tbc.closest('.tb-topline'); if (chip) chip.classList.toggle('is-closed', closed);
  }
  const rs = app.overlayRoot && app.overlayRoot.querySelector('[data-act="radio-send"]');
  if (!rs) return;
  const draft = app.ui.radioDraft || '';
  const bytes = new TextEncoder().encode(draft).length;
  const cool = Math.max(0, Math.ceil(((v.chatReadyTick || 0) - v.tick) / 20));
  const dis = cool > 0 || !draft.trim() || bytes > 120;
  const label = cool > 0 ? `Wait ${cool} s` : 'Send';
  if (rs.__label !== label) { rs.__label = label; rs.textContent = label; }
  if (rs.disabled !== dis) rs.disabled = dis;
  const h = app.overlayRoot.querySelector('[data-radio-cool]');
  if (h) {
    const ht = cool > 0 ? `Send again in ${cool} s.` : 'Enter sends · 120 bytes max';
    if (h.__text !== ht) { h.__text = ht; h.textContent = ht; }
  }
}
