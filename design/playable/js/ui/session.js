// S13 Session ended — honest terminal card, with a keep-this-watch safety door.
import { icon } from './icons.js';

export function render(app) {
  const desktop = app.layout === 'desktop';
  return `<div class="sess-wrap"><section class="sess-card ${desktop ? 'sess-card--desktop' : ''} almanac grain" role="alertdialog" aria-modal="true" aria-labelledby="sess-title" aria-describedby="sess-desc">
    <div class="sess-glyph">${icon('alert', 'ic ic--lg')}</div>
    <div class="kicker">Station One · Tide desk</div>
    <h2 id="sess-title" tabindex="-1" data-autofocus data-fkey="dialog-title">This watch has ended.</h2>
    <p id="sess-desc">Sessions live in memory, so this watch cannot be rejoined once it is left.</p>
    <div class="sess-cols">
      <div><b>Kept</b><ul><li>Call sign</li><li>Settings</li><li>Orientation tips</li></ul></div>
      <div><b>Lost</b><ul><li>Cash and hold</li><li>Launches and upgrades</li><li>Log stamps and Tide Marks</li><li>Tidebook record and chits</li><li>Current slip</li></ul></div>
    </div>
    <p class="helper">A fresh watch starts with an empty Log and 20 play-money chits. No accounts, no purchases.</p>
    <div class="sess-actions">
      <button type="button" class="btn btn--primary btn--lg btn--block" data-act="session-fresh" data-fkey="session-fresh">Start a fresh watch</button>
      <button type="button" class="btn btn--ghost btn--block" data-act="session-cancel" data-fkey="session-cancel">Keep this watch</button>
    </div>
  </section></div>`;
}

export const actions = {};
