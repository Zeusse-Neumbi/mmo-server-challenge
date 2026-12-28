// Local persistence — the only things allowed to survive a watch:
// preferences, call sign and orientation bits. Game state is never stored.
const K = { prefs: 'oott.v1.prefs', call: 'oott.v1.callsign', orient: 'oott.v1.orientation' };

const osReduce = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
};

export function defaultPrefs() {
  const reduce = osReduce();
  return {
    sound: true, ambient: true, captions: true, haptics: true,
    reduceMotion: reduce, reducedVisuals: reduce,
    leftHanded: false, reelMode: 'hold', stick: 'floating',
    textSize: 'M', highContrast: false, quality: 'auto', onscreen: false,
  };
}

function read(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw == null ? null : JSON.parse(raw);
  } catch (e) { return null; }
}
function write(key, value) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode / quota */ }
}

export function loadPrefs() {
  const d = defaultPrefs();
  const raw = read(K.prefs);
  if (!raw || typeof raw !== 'object') return d;
  const out = { ...d };
  for (const k of Object.keys(d)) {
    if (typeof raw[k] === typeof d[k]) out[k] = raw[k];
  }
  // enum guards
  if (!['hold', 'toggle'].includes(out.reelMode)) out.reelMode = 'hold';
  if (!['floating', 'fixed'].includes(out.stick)) out.stick = 'floating';
  if (!['S', 'M', 'L'].includes(out.textSize)) out.textSize = 'M';
  if (!['auto', 'high', 'mid', 'low'].includes(out.quality)) out.quality = 'auto';
  return out;
}
export function savePrefs(prefs) { write(K.prefs, prefs); }

export function loadCallSign(fallback) {
  const raw = read(K.call);
  return sanitizeCallSign(typeof raw === 'string' ? raw : '') || fallback;
}
export function saveCallSign(callSign) { write(K.call, sanitizeCallSign(callSign)); }

export function loadOrientation() {
  const raw = read(K.orient);
  const out = { mask: 0, skipped: false };
  if (raw && typeof raw === 'object') {
    out.mask = Number.isFinite(raw.mask) ? (raw.mask & 0x3f) : 0;
    out.skipped = !!raw.skipped;
  }
  return out;
}
export function saveOrientation(orientation) {
  write(K.orient, { mask: orientation.mask & 0x3f, skipped: !!orientation.skipped });
}

/** ASCII [A-Za-z0-9 _.-], trimmed, 1–16 characters. Returns '' when invalid. */
export function sanitizeCallSign(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s || s.length > 16 || !/^[A-Za-z0-9 _.\-]+$/.test(s)) return '';
  return s;
}

/** Validate a call-sign edit and return {value} or {err} with locked copy. */
export function validateCallSign(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { err: 'Call sign can\u2019t be empty. Use Warden 27 or type one.' };
  if (s.length > 16) return { err: 'Call sign is too long. Use 16 characters or fewer.' };
  if (!/^[A-Za-z0-9 _.\-]+$/.test(s)) return { err: 'Use only letters, numbers, spaces, _ - .' };
  return { value: s };
}
