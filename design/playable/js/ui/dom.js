// DOM, format and live-region helpers shared by the UI modules.
import { icon } from './icons.js';
export { icon };
export { esc, utf8Bytes, clamp, fmtTime, fmtChits, fmtTide } from './util.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** True once the Titan Wake has dived (wakeCloseTick, 1140), not at Tidebook close (1000). */
export function wakeDiving(v, data) {
  if (!v) return false;
  const close = v.wakeCloseTick ?? data?.gameplay?.world?.wakeCloseTick ?? data?.gameplay?.tidebook?.lockTick ?? 1000;
  return v.periodTick != null ? v.periodTick >= close : v.phase === 'hush';
}

/** Whole-dollar display for wallet, prices and receipts. */
export function money(cents) {
  const n = Math.round((Number(cents) || 0) / 100);
  return '$' + n.toLocaleString('en-US');
}
/** Whole-cent preview used only where a sub-dollar value is the point (release bounty). */
export function exactMoney(cents) {
  const n = Math.round(Number(cents) || 0);
  if (n % 100 === 0) return '$' + (n / 100).toLocaleString('en-US');
  return '$' + (n / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function fmtLb(weightHundredths) {
  const v = (Number(weightHundredths) || 0) / 100;
  const digits = v < 10 ? 2 : 1;
  return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export function fmtClock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}
export function pct(x) { return Math.round((Number(x) || 0) * 100); }
export function signed(n) { return (n > 0 ? '+' : '') + n; }

let assertiveId = 0, politeQueue = [], politeBusy = false;
const POLITE_GAP_MS = 800;
/** Announce through the two locked persistent live regions. Polite copy queues; quiet hints yield to events. */
export function announce(text, assertive = false, quiet = false) {
  if (!text) return;
  if (assertive) {
    const el = document.getElementById('sr-alert');
    if (!el) return;
    const id = ++assertiveId;
    el.textContent = '';
    window.setTimeout(() => { if (id === assertiveId) el.textContent = String(text); }, 30);
    return;
  }
  const el = document.getElementById('sr-status');
  if (!el || (quiet && (politeBusy || politeQueue.length))) return;
  politeQueue.push(String(text));
  if (!politeBusy) flushPolite(el);
}
function flushPolite(el) {
  if (!politeQueue.length) { politeBusy = false; return; }
  politeBusy = true;
  const text = politeQueue.shift();
  el.textContent = '';
  window.setTimeout(() => {
    el.textContent = text;
    window.setTimeout(() => flushPolite(el), POLITE_GAP_MS);
  }, 30);
}

/** Idempotent: convert loaded same-origin stylesheet px font sizes to rem (deferred module runs after linked sheets). */
export function remifyFontSizes(sheets = typeof document !== 'undefined' ? document.styleSheets : []) {
  const walk = (rules) => {
    for (const rule of Array.from(rules || [])) {
      if (rule.cssRules) walk(rule.cssRules);
      const fs = rule.style && rule.style.getPropertyValue ? rule.style.getPropertyValue('font-size').trim() : '';
      const m = /^(\d+(?:\.\d+)?)px$/.exec(fs);
      if (m) rule.style.setProperty('font-size', `${+(Number(m[1]) / 16).toFixed(6)}rem`, rule.style.getPropertyPriority ? rule.style.getPropertyPriority('font-size') : '');
    }
  };
  for (const sheet of Array.from(sheets || [])) {
    try { walk(sheet.cssRules); } catch (e) { /* cross-origin sheet */ }
  }
}

/** Capture the focus target inside a host before it re-renders. */
export function captureFocus(host) {
  const el = document.activeElement;
  if (!el || !host || !host.contains(el)) return null;
  const key = el.getAttribute('data-fkey');
  const sel = typeof el.selectionStart === 'number' ? [el.selectionStart, el.selectionEnd] : null;
  if (key != null) return { key, sel };
  if (el.id) return { id: el.id, sel };
  return null;
}
export function restoreFocus(host, token) {
  if (!host || !token) return false;
  let el = null;
  if (token.key != null) el = host.querySelector(`[data-fkey="${cssEsc(token.key)}"]`);
  if (!el && token.id) el = document.getElementById(token.id);
  if (el && typeof el.focus === 'function') {
    try {
      el.focus({ preventScroll: true });
      if (token.sel && typeof el.setSelectionRange === 'function') el.setSelectionRange(token.sel[0], token.sel[1]);
      return true;
    } catch (e) { /* noop */ }
  }
  return false;
}
function cssEsc(s) { return String(s).replace(/["\\]/g, '\\$&'); }

/** Focus the first useful element in a dialog/sheet. */
export function focusInitial(host, preferred = '[data-autofocus]') {
  if (!host) return;
  const el = host.querySelector(preferred) || host.querySelector('[data-fkey]') || host.querySelector('button:not([disabled]), h2[tabindex]');
  if (el && typeof el.focus === 'function') { try { el.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
}

export function focusables(root) {
  if (!root) return [];
  const sel = 'a[href], button:not([disabled]):not(.overlay-scrim):not(.dialog-scrim), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
  return Array.from(root.querySelectorAll(sel)).filter((el) => el.getAttribute('tabindex') !== '-1' && (el.offsetParent !== null || el.getClientRects().length > 0));
}

/** Tab trap for L3/L4 surfaces. Returns true when the key was consumed. */
export function trapTab(e, root) {
  if (e.key !== 'Tab' || !root) return false;
  const list = focusables(root);
  if (!list.length) { e.preventDefault(); return true; }
  const first = list[0], last = list[list.length - 1];
  const active = document.activeElement;
  const idx = list.indexOf(active);
  if (e.shiftKey) {
    if (idx <= 0) { e.preventDefault(); last.focus(); return true; }
  } else if (idx === -1 || active === last) { e.preventDefault(); first.focus(); return true; }
  return false;
}

export function debounce(fn, ms) {
  let t = 0;
  return (...args) => { window.clearTimeout(t); t = window.setTimeout(() => fn(...args), ms); };
}

/** HTML-escape attribute JSON for data attributes. */
export function attr(obj) {
  return String(JSON.stringify(obj)).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}
