// Atoll crests (monoline, 24 grid) and flat Titan / fish silhouettes.

// Keys match data/atolls.json `crest` values (16/16).
export const CRESTS = {
  keys: '<path d="M12 20.5v-4.6M12 15.9c0-2.7-3.1-3.5-3.1-6.4M12 15.9c0-2.7 3.1-3.5 3.1-6.4M8.9 9.7V7M15.1 9.7V7"/><rect x="9.1" y="18.2" width="5.8" height="2.5" rx=".3"/><path d="M12 20.7v.1"/>',
  shoal: '<path d="M9.4 4.2C7.2 5.4 6.6 7.6 7 9.5c.3 1.3 1.7 1.8 3 1.3l5.8-2.6c2-.9 3.8.1 4 2.1.2 1.8-1 3.2-2.8 3.4-1.5.1-2.6-.6-3-1.8"/><circle cx="8.7" cy="7" r=".9" fill="currentColor" stroke="none"/><path d="M4 17.2h16M6.2 20.4h11.6"/>',
  sirens: '<path d="M10.6 6a7 7 0 1 0 0 12"/><path d="M13.4 8.6a4.8 4.8 0 0 0 0 6.8M16.4 6.3a8.1 8.1 0 0 1 0 11.4"/>',
  drift: '<path d="M3.4 10.2h11.2M6 14h13.2M4.2 17.8h9.6"/><path d="M8.2 7.4c1.6-1.6 4.4-1.4 5.8.4M15.6 17.8l3.4-3.8M17.2 10.2l2.6-2.4"/>',
  breaker: '<path d="M2.8 16.2c2.5-4.6 6.1-5.6 9.2-3.5 1.7 1.1 3.6.8 5-.8 1 2.4 2 3.9 4.2 4.3M2.8 20.2h18.4"/><path d="M13.2 3.6l4.2 8.8H9z"/>',
  glass: '<path d="M8.2 4h7.6l4 5.4L16 20H8L4 9.4z"/><path d="M4 9.4h16M9.4 4l-1 5.4L12 20l3.6-10.6-1-5.4"/><circle cx="8.3" cy="17.2" r=".8" fill="currentColor" stroke="none"/><circle cx="12" cy="17.2" r=".8" fill="currentColor" stroke="none"/><circle cx="15.7" cy="17.2" r=".8" fill="currentColor" stroke="none"/>',
  gale: '<path d="M3.8 7.2h10.4a2.2 2.2 0 1 0-2.2-2.8M3.4 11.6h13.2M5.6 16h9.8a2.2 2.2 0 1 1-2.2 2.8"/><path d="M17.4 9.8c2.4 2.7 2 6.3-1 8.4"/>',
  amber: '<path d="M12 3.2l6.2 3.6v7.4L12 20.8l-6.2-6.6V6.8z"/><path d="M5.8 6.8L12 10.4l6.2-3.6M12 10.4v10.4"/><circle cx="12" cy="7.6" r="1" fill="currentColor" stroke="none"/>',
  spire: '<path d="M12 3.4L5.2 13.2h13.6z"/><path d="M2.8 13.2h18.4M4.2 16.4h15.6"/><circle cx="9" cy="19.2" r="1" fill="currentColor" stroke="none"/><circle cx="14" cy="20.4" r=".7" fill="currentColor" stroke="none"/>',
  cay: '<path d="M2.6 11.8l6.6-2.2c1.8-2.3 4.8-2.8 7.2-1.3l4.2-1.7-3.4 3.5c.6 2.9-1.1 5.6-4.2 6.4-2.7.7-5.4-.4-6.8-2.7z"/><path d="M10.2 9.5c.5-2.4 2.3-4 4.5-4.5-.8 1.4-.8 2.8-.5 4.4"/><circle cx="12" cy="20.3" r="1.2"/>',
  reach: '<circle cx="12" cy="12" r="3.3"/><path d="M8.7 12c-2.7 0-4.3-1-4.3-3.5M15.3 12c2.7 0 4.3-1 4.3-3.5M10.2 14.9c-1 2.2-2.8 3-5 2.6M13.8 14.9c1 2.2 3 3 5 2.6"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  pearl: '<path d="M3.2 9.2c0 5.4 4 8.8 8.8 8.8s8.8-3.4 8.8-8.8"/><path d="M3.2 9.2L7 12M20.8 9.2L17 12"/><circle cx="12" cy="12.4" r="3.4"/><path d="M8.6 20.4h6.8"/>',
  storm: '<path d="M6.2 15.4a3.6 3.6 0 0 1-.4-7.2 5 5 0 0 1 9.4-1.4 4 4 0 0 1 2.6 7.1"/><path d="M12.4 14.4l-1.8 3.2h2.8l-1.6 3.2"/>',
  cobalt: '<path d="M3 17.6c2.5-3.8 5.9-4.6 8.4-2.6 2-3.4 5.2-4.2 9.6-2.2"/><path d="M5.2 20.8c3.4-7.8 6.4-11.6 9.6-12 2.4-.3 4.4.8 5.8 3.2"/><circle cx="8.4" cy="7.4" r="1.2"/>',
  trident: '<path d="M12 3.4v17.4M7.4 4.2l.8 6.2c.3 2 1.7 3.2 3.8 3.2M16.6 4.2l-.8 6.2c-.3 2-1.7 3.2-3.8 3.2"/><path d="M8.8 18.4h6.4M7.4 8.4L5.6 5M16.6 8.4l1.8-3.4"/>',
  gate: '<path d="M4.4 20.6V9.4L12 3.8l7.6 5.6v11.2"/><path d="M8.8 20.6v-6.2a3.2 3.2 0 0 1 6.4 0v6.2M2.6 20.6h18.8"/>',
};

export function crest(key, cls = '') {
  const body = CRESTS[key] || CRESTS.keys;
  return `<svg class="crest ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

// Flat two-value Titan masses on a 120 x 72 box (raw SVG path data; fill = currentColor, evenodd).
// Keys match data/titans.json `art` values (6/6).
export const TITAN_PATHS = {
  commodore:
    'M8 44C6 41 8 37 13 35 20 25 34 19 50 20 62 12 80 16 92 28L111 12C115 26 115 44 110 60L92 47C80 60 56 64 34 59 22 56 11 51 8 44Z' +
    'M44 33a3.4 3.4 0 1 0 6.8 0 3.4 3.4 0 1 0-6.8 0Z' +
    'M62 29C68 35 68 46 62 52 65 45 65 35 62 29Z' +
    'M42 21L48 10 59 12 64 22Z' +
    'M51 42C61 42 72 48 76 59 65 58 56 52 51 42Z' +
    'M38 59L30 70 50 62Z',
  perigee:
    'M60 19C74 8 98 9 113 18 99 29 88 39 79 48L60 41 41 48C32 39 21 29 7 18 22 9 46 8 60 19Z' +
    'M60 40C57 53 51 63 42 70L50 70C55 63 59 55 61 47Z' +
    'M60 19L56 9 61 12 66 9Z',
  comma:
    'M10 60C18 44 32 52 40 42 47 33 40 26 50 19 63 10 86 11 103 19 108 21 110 26 108 30 100 24 85 20 71 22 62 23 60 29 65 35 72 43 64 53 51 54 40 55 33 49 27 55 23 59 24 65 30 67 21 69 11 66 10 60Z' +
    'M104 22L118 14 114 30Z',
  harbourmaster:
    'M18 53C16 31 35 16 60 16 85 16 104 31 102 53Z' +
    'M28 33L20 22 31 25Z' +
    'M92 33L100 22 89 25Z' +
    'M66 17h15v-9H66zM81 9h7v4h-7zM58 52l-8 12h12l4-10ZM78 53l6 11H72l-4-9ZM30 40l-18 3 5-8ZM90 40l18 3-5-8Z',
  lampwick:
    'M22 46C26 32 45 25 63 29 78 32 87 41 95 46L109 34C113 42 113 53 108 61L95 51C83 61 54 63 35 56 27 53 21 50 22 46Z' +
    'M47 28C43 18 35 13 27 15L24 20C32 18 38 22 41 30Z' +
    'M17.5 15a6.5 6.5 0 1 0 13 0 6.5 6.5 0 1 0-13 0Z',
  ledger:
    'M15 43C21 31 40 25 60 27 81 25 99 31 107 42 102 52 83 58 60 56 40 56 21 52 15 43Z' +
    'M30 36h9v8h-9zM84 36h4v4h-4zM90 36h9v4h-9zM84 44h4v4h-4zM90 44h9v4h-9z' +
    'M50 55C48 64 53 68 59 68 63 64 63 58 61 55ZM75 55C75 63 79 67 85 66 88 62 86 57 84 55Z' +
    'M103 41L119 30 114 47 119 64 103 49Z',
};

export function titanMark(kind, cls = '') {
  const d = TITAN_PATHS[kind] || TITAN_PATHS.commodore;
  return `<svg class="titan-mark ${cls}" viewBox="0 0 120 72" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="${d}"/></svg>`;
}

// Small fish illustration for the Catch Card.
export function fishMark(kind = 'seatrout', cls = '') {
  const spots =
    kind === 'hogfish'
      ? '<circle cx="44" cy="34" r="1.6"/><circle cx="54" cy="28" r="1.4"/><circle cx="62" cy="38" r="1.6"/><circle cx="70" cy="29" r="1.3"/><circle cx="40" cy="42" r="1.2"/>'
      : '<circle cx="38" cy="33" r="1.3"/><circle cx="46" cy="26" r="1.1"/><circle cx="52" cy="38" r="1.3"/><circle cx="60" cy="27" r="1.1"/><circle cx="64" cy="40" r="1.2"/><circle cx="70" cy="32" r="1"/><circle cx="34" cy="42" r="1"/>';
  const body =
    kind === 'hogfish'
      ? '<path d="M18 38C26 24 46 18 66 22 82 25 92 34 100 40L116 28C121 38 121 50 116 60L100 48C92 54 82 62 66 65 46 69 26 62 18 48L10 44Z"/>'
      : '<path d="M14 40C24 26 46 22 66 26 82 29 92 36 100 42L116 32C120 42 120 52 116 62L100 50C90 58 76 62 60 62 40 62 22 54 14 44Z"/>';
  return `<svg class="fish-mark ${cls}" viewBox="0 0 128 84" fill="currentColor" aria-hidden="true">${body}<circle cx="32" cy="38" r="3.4" fill="none" stroke="var(--paper-ivory, #faf9f5)" stroke-width="2.2"/><circle cx="32" cy="38" r="1.3"/><path d="M52 46C62 44 72 48 78 56 68 60 56 58 52 46Z" fill="none" stroke="var(--paper-ivory, #faf9f5)" stroke-width="2.4" stroke-linejoin="round"/>${spots}</svg>`;
}

// Bureau seal — small bell/compass roundel used in the shell header and desktop top bar.
export function bureauSeal(cls = '') {
  return `<svg class="seal ${cls}" viewBox="0 0 48 48" fill="none" stroke="currentColor" aria-hidden="true">
    <circle cx="24" cy="24" r="21" stroke-width="1.5"/><circle cx="24" cy="24" r="17" stroke-width="1" stroke-dasharray="1.5 3"/>
    <path d="M24 10v5M24 33v5M10 24h5M33 24h5M14 14l3.5 3.5M30.5 30.5L34 34M34 14l-3.5 3.5M17.5 30.5L14 34" stroke-width="1.2"/>
    <path d="M18 28c0-4.6 2.4-8.6 6-10.4 3.6 1.8 6 5.8 6 10.4z" stroke-width="1.6"/><path d="M24 31v3.5M20.5 34.5h7" stroke-width="1.6"/><circle cx="24" cy="27" r="1.4" fill="currentColor" stroke="none"/>
  </svg>`;
}
