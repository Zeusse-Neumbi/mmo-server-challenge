// Preserve transient DOM state across sheet/dialog innerHTML patches.
export function snapshotSheet(host) { return Array.from(host.querySelectorAll('details')).map((d) => d.open); }
export function restoreSheet(host, details) {
  if (details && details.length) host.querySelectorAll('details').forEach((d, i) => { if (details[i] != null) d.open = details[i]; });
}
export function bindComposition(app, root) {
  root.addEventListener('compositionstart', () => { app._composing = true; }, true);
  root.addEventListener('compositionend', () => { app._composing = false; const t = document.activeElement; if (t && app.onInput) app.onInput({ target: t }); if (app.invalidate) app.invalidate('composition-end'); }, true);
}
