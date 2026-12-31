// In-place 1 Hz patches for live sheet chrome and inline sheet timers.
import { fmtClock, fmtTide } from './dom.js';

function setText(el, text) { if (el.__text !== text) { el.__text = text; el.textContent = text; } }
function wait(sec) { sec = Math.max(0, Math.round(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; }

export function patchSheetClock(app) {
  const v = app.view; if (!v) return;
  const closed = v.phase === 'hush';
  const time = v.secondsToTurn >= 60 ? '1:00' : fmtClock(v.secondsToTurn);
  const text = closed ? `Tide ${fmtTide(v.period)} · books closed · ${time}` : `Tide ${fmtTide(v.period)} · ${time} · books open`;
  app.root.querySelectorAll('[data-sheet-clock]').forEach((el) => {
    setText(el, text);
    const chip = el.closest('.tide-chip'); if (chip) chip.classList.toggle('is-closed', closed);
  });
  const tbc = app.overlayRoot && app.overlayRoot.querySelector('[data-tb-clock]');
  if (tbc) {
    const left = Math.max(0, Math.min(50, Math.ceil((app.data.gameplay.tidebook.lockTick - v.periodTick) / app.data.gameplay.world.tickHz)));
    const txt = closed ? `Books closed · ${fmtClock(v.secondsToTurn)}` : `${fmtClock(left)} to close`;
    setText(tbc, txt);
    const chip = tbc.closest('.tb-topline'); if (chip) chip.classList.toggle('is-closed', closed);
  }
  const turn = fmtClock(v.secondsToTurn);
  app.root.querySelectorAll('[data-live="turn"]').forEach((el) => setText(el, turn));
  app.root.querySelectorAll('[data-live="phase-turn"]').forEach((el) => setText(el, closed ? 'The Hush' : `${turn} to turn`));
  app.root.querySelectorAll('[data-live="next"]').forEach((el) => setText(el, wait(v.secondsToTurn + ((Number(el.getAttribute('data-n')) || 1) - 1) * 60)));
  const closeSec = Math.max(0, Math.ceil((app.data.gameplay.tidebook.lockTick - v.periodTick) / app.data.gameplay.world.tickHz));
  const closeTxt = fmtClock(Math.min(50, closeSec));
  app.root.querySelectorAll('[data-live="close"]').forEach((el) => setText(el, closeTxt));
  const rs = app.overlayRoot && app.overlayRoot.querySelector('[data-act="radio-send"]');
  if (!rs) return;
  const draft = app.ui.radioDraft || '', bytes = new TextEncoder().encode(draft).length;
  const full = !!(app.client && app.client.chat && app.client.chat.length >= 120), cool = Math.max(0, Math.ceil(((v.chatReadyTick || 0) - v.tick) / 20));
  const pending = !!app.ui.radioPending;
  const dis = pending || cool > 0 || full || !draft.trim() || bytes > 120;
  const label = pending ? 'Sending…' : cool > 0 ? `Wait ${cool} s` : full ? 'Full' : 'Send';
  if (rs.__label !== label) { rs.__label = label; rs.textContent = label; }
  if (rs.disabled !== dis) rs.disabled = dis;
  const h = app.overlayRoot.querySelector('[data-radio-cool]');
  if (h) setText(h, cool > 0 ? `Send again in ${cool} s.` : full ? 'Radio log full · 120 messages max' : 'Enter sends · 120 bytes max');
}
