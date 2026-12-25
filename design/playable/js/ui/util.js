// Tiny shared helpers.
export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function utf8Bytes(s) {
  return new TextEncoder().encode(String(s)).length;
}
export function money(n) {
  return '$' + Math.round(n).toLocaleString('en-US');
}
export function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
export function fmtTime(sec) {
  const s = Math.max(0, Math.round(sec));
  return `0:${String(s).padStart(2, '0')}`;
}
export function pad2(n) { return String(n).padStart(2, '0'); }

// Tidebook ledger: values are whole tenths of a chit. Show integers whole and one decimal only when needed.
export function fmtChits(tenths) {
  const t = Math.round(Number(tenths) || 0);
  const sign = t < 0 ? '-' : '';
  const a = Math.abs(t);
  return a % 10 === 0 ? sign + String(a / 10) : sign + (a / 10).toFixed(1);
}
/** Live tide number shown to players (period 0 is Tide 1). */
export function fmtTide(period) {
  return (Math.max(0, Math.floor(Number(period) || 0)) + 1).toLocaleString('en-US');
}
