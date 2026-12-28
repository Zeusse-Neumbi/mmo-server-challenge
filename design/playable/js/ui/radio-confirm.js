// In-dialog discard confirmation for an unsent Radio draft.
export function render(app) {
  const desktop = app.layout === 'desktop';
  return `<button type="button" class="dialog-scrim" data-act="radio-keep" tabindex="-1" aria-label="Keep writing"></button>
  <div class="dialog-center"><section class="sess-card ${desktop ? 'sess-card--desktop' : ''} radio-discard-card almanac grain" role="alertdialog" aria-modal="true" aria-labelledby="rd-title" aria-describedby="rd-desc">
    <div class="kicker">Radio · Unsent message</div>
    <h2 id="rd-title" tabindex="-1" data-autofocus data-fkey="dialog-title">Discard draft?</h2>
    <p id="rd-desc">Your message has not been sent and will be lost.</p>
    <div class="sess-actions">
      <button type="button" class="btn btn--primary btn--lg btn--block" data-act="radio-keep" data-fkey="radio-keep">Keep writing</button>
      <button type="button" class="btn btn--ghost btn--block" data-act="radio-discard" data-fkey="radio-discard">Discard</button>
    </div>
  </section></div>`;
}

export const actions = {};
