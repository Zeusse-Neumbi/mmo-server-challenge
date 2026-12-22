// Monoline 24px bureau glyphs (1.75 stroke, round caps). No icon fonts, no fills.

const P = {
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.4 9.2a2.7 2.7 0 1 1 4 2.4c-.9.6-1.4 1.1-1.4 2.1"/><circle cx="12" cy="16.9" r=".9" fill="currentColor" stroke="none"/>',
  settings: '<circle cx="12" cy="12" r="6.8"/><circle cx="12" cy="12" r="2.1"/><path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.4 5.4l1.8 1.8M16.8 16.8l1.8 1.8M18.6 5.4l-1.8 1.8M7.2 16.8l-1.8 1.8"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  'chevron-right': '<path d="M9 5l7 7-7 7"/>',
  'chevron-left': '<path d="M15 5l-7 7 7 7"/>',
  'chevron-down': '<path d="M5 9l7 7 7-7"/>',
  'chevron-up': '<path d="M5 15l7-7 7 7"/>',
  check: '<path d="M4.5 12.5l5 5L19.5 7"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="1.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><circle cx="12" cy="15.2" r="1.1" fill="currentColor" stroke="none"/>',
  hourglass: '<path d="M6.5 3.5h11M6.5 20.5h11M7.5 3.5c0 5 4.5 5.4 4.5 8.5s-4.5 3.5-4.5 8.5M16.5 3.5c0 5-4.5 5.4-4.5 8.5s4.5 3.5 4.5 8.5"/>',
  pin: '<path d="M12 21s6.5-6.1 6.5-11.2A6.5 6.5 0 0 0 5.5 9.8C5.5 14.9 12 21 12 21z"/><circle cx="12" cy="9.6" r="2.2"/>',
  'arrow-ne': '<path d="M7 17L17 7M9 7h8v8"/>',
  'arrow-n': '<path d="M12 20V5M6.5 10.5L12 5l5.5 5.5"/>',
  fish: '<path d="M3 12c3-4 8.2-5 12.4-2.4L20 6.5v11l-4.6-3.1C11.2 17 6 16 3 12z"/><circle cx="8.2" cy="11.2" r=".9" fill="currentColor" stroke="none"/><path d="M11.5 9.4c.8 1.6.8 3.6 0 5.2"/>',
  rod: '<path d="M4 20L19 5"/><path d="M19 5c1.4 3.2 1.2 6.3-.8 9.3"/><path d="M18.2 14.3c-1 .2-1.8 2-1 3.3 1 1.7 3.6 1 3.6-1.1 0-1.6-1.6-2.4-2.6-2.2z"/>',
  reel: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.2a4.8 4.8 0 1 1-4.4 6.7"/><path d="M7.6 10.6v3.3h3.2"/>',
  stamp: '<path d="M8.5 15.5h7M9.2 15.5V12c0-1.8-2.4-2.6-2.4-5.3C6.8 4.9 9 3.5 12 3.5s5.2 1.4 5.2 3.2c0 2.7-2.4 3.5-2.4 5.3v3.5"/><rect x="5.5" y="15.5" width="13" height="4.2" rx="1"/>',
  crate: '<path d="M3.5 8L12 3.6 20.5 8v8.4L12 20.4 3.5 16.4z"/><path d="M3.5 8l8.5 4.2L20.5 8M12 12.2v8.2M7.6 5.9l8.6 4.3v4"/>',
  cash: '<circle cx="12" cy="12" r="8.6"/><path d="M12 6.8v10.4M14.9 8.9h-4.2a2 2 0 0 0 0 4h2.6a2 2 0 0 1 0 4H9"/>',
  hold: '<path d="M4 9.5h16l-1.6 9.2a1.6 1.6 0 0 1-1.6 1.3H7.2a1.6 1.6 0 0 1-1.6-1.3z"/><path d="M8 9.5V7.2a4 4 0 0 1 8 0v2.3M9 13.2h6"/>',
  book: '<path d="M4.5 5.2c2.8-.8 5.2-.6 7.5.9 2.3-1.5 4.7-1.7 7.5-.9v13c-2.8-.8-5.2-.6-7.5.9-2.3-1.5-4.7-1.7-7.5-.9z"/><path d="M12 6.1v13"/>',
  ticket: '<path d="M4 7.5h16v3a1.8 1.8 0 0 0 0 3.5v3H4v-3a1.8 1.8 0 0 0 0-3.5z"/><path d="M9.4 8v1.6M9.4 11.2v1.6M9.4 14.4V16"/>',
  table: '<path d="M12 4v16M6 20h12M4.5 7.5h15M6.5 7.5l-3 5.2a3.2 3.2 0 0 0 6 0zM17.5 7.5l-3 5.2a3.2 3.2 0 0 0 6 0z"/>',
  radio: '<path d="M12 21V9M8.5 21h7M12 9l-5-5"/><path d="M7.4 10.2a6.4 6.4 0 0 0 0 8.6M16.6 10.2a6.4 6.4 0 0 1 0 8.6M4.8 7.6a10 10 0 0 0 0 13.8M19.2 7.6a10 10 0 0 1 0 13.8"/><circle cx="12" cy="9" r="1.4" fill="currentColor" stroke="none"/>',
  chart: '<path d="M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2z"/><path d="M9 4.5v13M15 6.5v13"/><path d="M11.6 11.4l1.8 1.3 1-2.1"/>',
  compass: '<circle cx="12" cy="12" r="8.6"/><path d="M15.4 8.6l-1.9 4.9-4.9 1.9 1.9-4.9z"/>',
  sound: '<path d="M4 9.8h3.2L12 6v12l-4.8-3.8H4z"/><path d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.8a7.4 7.4 0 0 1 0 10.4"/>',
  ear: '<path d="M7 10a5 5 0 1 1 9.6 2c-.8 1.8-2.6 2.4-3.3 4.2-.8 2-3.4 2.3-4.6.5"/><path d="M10 10.2a2 2 0 1 1 3.7 1.1c-.5 1-1.7 1.4-2 2.6"/>',
  bell: '<path d="M6 16.5c1.2-1 1.6-2.4 1.6-4.5 0-2.6 1.6-4.8 4.4-4.8s4.4 2.2 4.4 4.8c0 2.1.4 3.5 1.6 4.5z"/><path d="M10 19.2a2 2 0 0 0 4 0M12 5.2V3.6"/>',
  dredge: '<path d="M5 4v9a4 4 0 0 0 4 4h3a4 4 0 0 0 4-4V8"/><path d="M13 4l3 3 3-3M9 20.5h6M12 17v3.5"/>',
  dock: '<path d="M3 16.5h18M6 16.5v4M18 16.5v4M12 16.5v4"/><path d="M8 16.5c0-3 1.8-5 4-6.5 2.2 1.5 4 3.5 4 6.5"/><path d="M12 4v6"/>',
  tag: '<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-6.6 6.6a1.5 1.5 0 0 1-2.1 0z"/><circle cx="7.8" cy="7.8" r="1.3"/>',
  wave: '<path d="M2.5 9c2.4 0 2.4-2 4.8-2s2.4 2 4.7 2 2.4-2 4.8-2 2.4 2 4.7 2M2.5 15c2.4 0 2.4-2 4.8-2s2.4 2 4.7 2 2.4-2 4.8-2 2.4 2 4.7 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  edit: '<path d="M4 20l1-4.2L16.4 4.4a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3L8.2 19z"/><path d="M14.6 6.2l3.2 3.2M4 20h5"/>',
  send: '<path d="M3.5 11.5L20.5 4l-6 16.5-3.4-6.6z"/><path d="M11.1 13.9L20.5 4"/>',
  dot: '<circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/>',
  dash: '<path d="M6 12h12"/>',
  alert: '<path d="M12 4L2.8 19.5h18.4z"/><path d="M12 9.8v4.6"/><circle cx="12" cy="16.9" r=".9" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.2"/><circle cx="12" cy="8" r=".9" fill="currentColor" stroke="none"/>',
  map: '<path d="M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2zM9 4.5v13M15 6.5v13"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5"/><path d="M19.6 4.5v4.2h-4.2"/>',
  timer: '<circle cx="12" cy="13.2" r="7.6"/><path d="M12 9.2v4.2l2.6 1.8M9.5 3h5M12 3v2.6"/>',
  bellbuoy: '<path d="M12 3v3M8.5 16.5h7l-1.2-6a3.4 3.4 0 0 0-4.6 0z"/><path d="M4 16.5h16M6.5 20c1.8-1 3.6-1 5.5 0 1.9-1 3.7-1 5.5 0"/>',
  minusbox: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 12h8"/>',
  compassneedle: '<path d="M12 3l4 9-4 9-4-9z"/><path d="M12 8v4"/>',
};

export function icon(name, cls = '', label) {
  const body = P[name] || P.dot;
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" ${a11y}>${body}</svg>`;
}

export const ICON_NAMES = Object.keys(P);
