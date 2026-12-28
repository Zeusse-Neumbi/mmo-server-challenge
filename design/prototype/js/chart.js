// Hydrographic chart SVG (S4) and HUD mini-chart drawings. Pure inline SVG, tokens only.
import { ATOLLS } from './data.js';

const CLAMP = (v, a, b) => Math.max(a, Math.min(b, v));

export function miniChartSVG(kind = 'card') {
  if (kind === 'chip') {
    return `<svg viewBox="0 0 56 56" aria-hidden="true">
      <rect width="56" height="56" fill="var(--night)"/>
      <g stroke="var(--night-rule)" stroke-width="1"><path d="M0 19h56M0 38h56M19 0v56M38 0v56"/></g>
      <path d="M4 34c4-5 12-5 16-1 3 3 1 8-4 9-6 1-12-2-12-8z" fill="var(--night-panel)" stroke="var(--foam-muted)" stroke-width="1.2"/>
      <path d="M30 14c5-4 13-3 17 1 2 3-2 6-7 6s-12-2-10-7z" fill="var(--night-panel)" stroke="var(--foam-muted)" stroke-width="1.2"/>
      <path d="M36 34c4-3 11-2 13 2 1 3-3 6-8 5-4 0-7-3-5-7z" fill="var(--night-panel)" stroke="var(--foam-muted)" stroke-width="1.2"/>
      <ellipse cx="38" cy="24" rx="7" ry="4" fill="none" stroke="var(--hud-brass)" stroke-width="1.5"/>
      <circle cx="38" cy="24" r="1.8" fill="var(--hud-brass)"/>
      <path d="M11 39l5-5 3 1-1 3-5 5z" fill="var(--hud-sea)"/>
      <path d="M14 37c5-5 12-8 20-11" fill="none" stroke="var(--hud-sea)" stroke-width="1.2" stroke-dasharray="2 3"/>
      <path d="M49 6v6M46 9h6" stroke="var(--hud-brass)" stroke-width="1.2"/>
    </svg>`;
  }
  const pts = ATOLLS.map((a) => ({ ...a, sx: (a.x / 720) * 180, sy: (a.y / 560) * 160 }));
  const dots = pts.map((a) => {
    if (a.wake) return `<circle cx="${a.sx.toFixed(1)}" cy="${a.sy.toFixed(1)}" r="7" fill="none" stroke="var(--hud-brass)" stroke-width="1.6"/><circle cx="${a.sx.toFixed(1)}" cy="${a.sy.toFixed(1)}" r="2" fill="var(--hud-brass)"/>`;
    return `<circle cx="${a.sx.toFixed(1)}" cy="${a.sy.toFixed(1)}" r="${a.visited ? 2.5 : 1.7}" fill="${a.visited ? 'var(--foam-2)' : 'var(--night)'}" stroke="${a.visited ? 'var(--foam-2)' : 'var(--foam-muted)'}" stroke-width="1"/>`;
  }).join('');
  const wake = pts.find((a) => a.wake), coral = pts[0];
  return `<svg viewBox="0 0 180 160" aria-hidden="true">
    <rect width="180" height="160" fill="var(--night)"/>
    <g stroke="var(--night-raised)" stroke-width="1">${[1, 2, 3, 4].map((i) => `<path d="M${i * 36} 0v160M0 ${i * 32}h180"/>`).join('')}</g>
    <g stroke="var(--hud-brass)" stroke-width="1.4"><path d="M4 12V4h8M168 4h8v8M176 148v8h-8M12 156H4v-8"/></g>
    <path d="M58 40c14-12 42-10 54 2 6 6-2 15-14 16-16 2-34-2-40-8-3-4-2-7 0-10z" fill="var(--night-panel)" opacity=".85"/>
    <path d="M112 104c14-10 40-8 52 4 6 6-2 15-16 16-16 1-34-4-40-10-4-4-2-7 4-10z" fill="var(--night-panel)" opacity=".85"/>
    <path d="M20 116c12-8 30-6 38 3 5 6-2 13-14 14-12 1-26-3-30-8-3-4 0-7 6-9z" fill="var(--night-panel)" opacity=".85"/>
    <path d="M${(coral.sx + 3).toFixed(1)} ${(coral.sy - 3).toFixed(1)} Q ${((coral.sx + wake.sx) / 2).toFixed(1)} ${(wake.sy + 22).toFixed(1)} ${(wake.sx - 4).toFixed(1)} ${(wake.sy + 4).toFixed(1)}" fill="none" stroke="var(--hud-sea)" stroke-width="1.2" stroke-dasharray="3 3"/>
    <path d="M${coral.sx.toFixed(1)} ${coral.sy.toFixed(1)} l9 3-3 3-2 4z" fill="var(--hud-sea)" transform="rotate(-38 ${coral.sx.toFixed(1)} ${coral.sy.toFixed(1)})"/>
    ${dots}
    <path d="M11 8l3-5 3 5M14 3v7" stroke="var(--hud-brass)" stroke-width="1.1" fill="none"/>
    <text x="8" y="22" font-family="IBM Plex Mono, monospace" font-size="7.5" fill="var(--foam-muted)" letter-spacing="1">N</text>
    <text x="8" y="152" font-family="IBM Plex Mono, monospace" font-size="8" fill="var(--foam-2)">N 2.1k NE</text>
  </svg>`;
}

// Station layout on the chart plate (720 x 560), spaced so names stay clear at 390px width.
export const CHART_POS = {
  1: { x: 92, y: 346 }, 2: { x: 210, y: 190 }, 3: { x: 400, y: 246 }, 4: { x: 566, y: 98 },
  5: { x: 342, y: 338 }, 6: { x: 610, y: 318 }, 7: { x: 242, y: 470 }, 8: { x: 486, y: 456 }, 9: { x: 640, y: 196 },
};

function islandBlob(x, y, k = 1, dashed = false) {
  const d = `M${x - 34 * k} ${y + 2} C ${x - 36 * k} ${y - 14 * k}, ${x - 14 * k} ${y - 24 * k}, ${x + 4 * k} ${y - 19 * k} C ${x + 24 * k} ${y - 26 * k}, ${x + 42 * k} ${y - 10 * k}, ${x + 34 * k} ${y + 5 * k} C ${x + 26 * k} ${y + 19 * k}, ${x + 2 * k} ${y + 16 * k}, ${x - 12 * k} ${y + 20 * k} C ${x - 24 * k} ${y + 22 * k}, ${x - 34 * k} ${y + 12 * k}, ${x - 34 * k} ${y + 2} Z`;
  return `<path d="${d}" fill="var(--paper-ivory)" stroke="var(--ink)" stroke-width="2.2" ${dashed ? 'stroke-dasharray="5 4"' : ''}/><path d="${d}" fill="none" stroke="var(--ink-muted)" stroke-width="1.1" stroke-dasharray="2 5" transform="translate(${x} ${y}) scale(.7) translate(${-x} ${-y})"/>`;
}

function pctPill(x, y, label) {
  return `<g><rect x="${x - 32}" y="${y - 16}" width="64" height="32" rx="5" fill="var(--paper-ivory)" stroke="var(--sea-ink)" stroke-width="2.6"/><text x="${x}" y="${y + 8}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="22" font-weight="600" fill="var(--sea-ink)">${label}</text></g>`;
}

export function chartSVG(mode = 'open', compact = false) {
  const hush = mode === 'hush';
  const P = CHART_POS;
  const gridV = [60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 660].map((x) => `<path d="M${x} 14V546" stroke="var(--paper-edge)" stroke-width="${x % 120 === 0 ? 1.3 : 0.8}"/>`).join('');
  const gridH = [60, 120, 180, 240, 300, 360, 420, 480, 540].map((y) => `<path d="M14 ${y}H706" stroke="var(--paper-edge)" stroke-width="${y % 120 === 0 ? 1.3 : 0.8}"/>`).join('');
  const soundingData = [[58, 196, '74'], [286, 104, '42'], [666, 72, '38'], [682, 344, '310'], [300, 286, '58'], [454, 392, '22'], [684, 452, '390'], [126, 508, '340'], [580, 526, '185'], [388, 526, '205'], [566, 248, '260'], [44, 430, '96']];
  const soundings = compact ? '' : soundingData
    .map(([x, y, t]) => `<text x="${x}" y="${y}" font-family="IBM Plex Mono, monospace" font-size="16" fill="var(--ink-meta)" opacity=".8">${t}</text>`).join('');

  const markers = ATOLLS.map((a) => {
    const p = P[a.n];
    const k = a.n === 3 ? 1.2 : a.n === 1 ? 1.15 : 1;
    const wake = a.wake;
    const medBack = wake || a.visited ? 'var(--sea-ink)' : 'var(--paper-ivory)';
    const medText = wake || a.visited ? 'var(--paper-ivory)' : 'var(--sea-ink)';
    const ring = wake
      ? `<circle cx="${p.x}" cy="${p.y}" r="${hush ? 38 : 40}" fill="none" stroke="var(--brass-deep)" stroke-width="${hush ? 2.6 : 3.6}" ${hush ? 'stroke-dasharray="8 7"' : ''} opacity="${hush ? 0.62 : 1}"/>
         <circle cx="${p.x}" cy="${p.y}" r="26" fill="none" stroke="var(--brass-deep)" stroke-width="2" stroke-dasharray="3 5" opacity="${hush ? 0.4 : 0.9}"/>`
      : '';
    const lx = CLAMP(p.x, 74, 626);
    const medX = p.x - 27 * k, medY = p.y - 21 * k;
    return `<g>
      ${ring}
      ${islandBlob(p.x, p.y, k, !a.visited && !wake)}
      <circle cx="${medX.toFixed(1)}" cy="${medY.toFixed(1)}" r="18" fill="${medBack}" stroke="${a.visited || wake ? 'var(--sea-ink)' : 'var(--ink-muted)'}" stroke-width="2.2" ${!a.visited && !wake ? 'stroke-dasharray="4 3"' : ''}/>
      <text x="${medX.toFixed(1)}" y="${(medY + 7).toFixed(1)}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="20" font-weight="600" fill="${medText}">${a.n}</text>
      <text x="${lx}" y="${p.y + (a.wake ? 68 : 56)}" text-anchor="middle" font-family="Public Sans, sans-serif" font-size="22" font-weight="700" fill="var(--ink)">${a.name}</text>
    </g>`;
  }).join('');

  const arcs = hush ? '' : `
    <g fill="none" stroke="var(--sea-ink)" stroke-width="3.2" stroke-dasharray="9 7" opacity=".85">
      <path d="M420 214 Q 476 152 ${P[4].x - 22} ${P[4].y + 20}"/>
      <path d="M374 286 Q 258 358 146 376"/>
    </g>
    <circle cx="${P[3].x}" cy="${P[3].y}" r="50" fill="none" stroke="var(--sea-ink)" stroke-width="2.6" stroke-dasharray="7 6" opacity=".7"/>
    ${pctPill(300, 262, '38%')}
    ${pctPill(470, 182, '34%')}
    ${pctPill(250, 320, '28%')}
`;

  const route = `<path d="M174 392 Q 268 344 368 270" fill="none" stroke="var(--sea-ink)" stroke-width="2.6" stroke-dasharray="2 8" stroke-linecap="round"/>
    <g transform="translate(158 406) rotate(48)"><path d="M0 -21 L14 15 L0 7 L-14 15 Z" fill="var(--sea-ink)" stroke="var(--paper-ivory)" stroke-width="2.6"/></g>
    <text x="180" y="446" font-family="Public Sans, sans-serif" font-size="22" font-weight="700" fill="var(--sea-ink)">You</text>`;

  const wakePlate = hush
    ? `<g><rect x="174" y="112" width="212" height="32" rx="4" fill="var(--paper-manila)" stroke="var(--ink-muted)" stroke-width="2" stroke-dasharray="5 3"/><text x="280" y="134" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="17" font-weight="600" letter-spacing="1" fill="var(--ink-2)">TITAN DIVING</text></g>`
    : `<g><path d="M330 144 L370 214" stroke="var(--brass-deep)" stroke-width="1.6" stroke-dasharray="3 4" fill="none"/><rect x="158" y="112" width="244" height="34" rx="4" fill="var(--brass-deep)"/><text x="280" y="135" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="17" font-weight="600" letter-spacing="1" fill="var(--paper-ivory)">WAKE · THE COMMODORE</text></g>`;

  return `<svg class="chart-svg" viewBox="0 0 720 560" role="img" aria-labelledby="chart-svg-title">
    <title id="chart-svg-title">Archipelago Chart of the Nine Reefs. Wake and The Commodore at Siren Atoll. You are near Coral Keys. Tidebook candidates: Siren Atoll 38 percent, Tidebreaker 34 percent, Coral Keys 28 percent.</title>
    <defs><clipPath id="chartclip"><rect x="22" y="22" width="676" height="516"/></clipPath></defs>
    <rect x="12" y="12" width="696" height="536" fill="var(--paper-ivory)" stroke="var(--ink)" stroke-width="2.5"/>
    <rect x="20" y="20" width="680" height="520" fill="none" stroke="var(--ink)" stroke-width="1"/>
    <g clip-path="url(#chartclip)">
      <path d="M22 300 C 40 180, 180 120, 300 170 C 340 220, 320 320, 250 390 C 170 450, 60 420, 30 360 Z" fill="var(--tag-bg-soft)" opacity=".9"/>
      <path d="M290 150 C 360 78, 540 70, 640 140 C 700 200, 660 320, 580 380 C 480 440, 350 410, 300 350 C 260 290, 256 210, 290 150 Z" fill="var(--tag-bg)" opacity=".82"/>
      <path d="M170 450 C 260 404, 450 394, 556 420 C 620 436, 650 472, 656 540 L 110 540 C 118 500, 140 466, 170 450 Z" fill="var(--tag-bg-base)" opacity=".88"/>
      <path d="M640 180 C 688 180, 704 230, 702 300 L 698 470 C 662 430, 646 360, 636 280 C 630 230, 628 200, 640 180 Z" fill="var(--tag-bg)" opacity=".6"/>
    </g>
    ${gridV}${gridH}
    <g opacity=".5" fill="none" stroke="var(--ink-muted)" stroke-width="1.2">
      <path d="M56 250 C 90 190, 190 156, 250 196 C 286 222, 268 282, 214 300 C 160 316, 82 300, 56 250Z" stroke-dasharray="3 5"/>
      <path d="M330 250 C 372 208, 470 206, 520 248 C 556 280, 530 330, 470 342 C 408 352, 336 310, 330 250Z" stroke-dasharray="3 5"/>
      <path d="M262 488 C 322 460, 436 462, 486 486 C 516 502, 478 524, 412 520 C 340 516, 268 508, 262 488Z" stroke-dasharray="3 5"/>
    </g>
    ${soundings}
    <g font-family="IBM Plex Mono, monospace" font-size="${compact ? '13.5' : '15'}" font-weight="600" letter-spacing="${compact ? '1.6' : '2.4'}" fill="var(--ink-muted)">
      <text x="${compact ? '96' : '100'}" y="92">REEF SHALLOWS</text>
      <text x="${compact ? '474' : '460'}" y="58">MID-SEA CHANNELS</text>
      <text x="${compact ? '356' : '360'}" y="536">ABYSSAL DEEP</text>
    </g>
    ${arcs}
    ${markers}
    ${route}
    ${wakePlate}
    <g transform="translate(664 498)"><path d="M0 -22 L8 8 0 2 -8 8 Z" fill="var(--ink)"/><text x="0" y="28" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="18" font-weight="600" fill="var(--ink)">N</text></g>
    <g transform="translate(44 524)"><path d="M0 0h116M0 -6v12M58 -4v8M116 -6v12" stroke="var(--ink)" stroke-width="2.5" fill="none"/><text x="0" y="-12" font-family="IBM Plex Mono, monospace" font-size="16" font-weight="600" fill="var(--ink)">0</text><text x="116" y="-12" text-anchor="end" font-family="IBM Plex Mono, monospace" font-size="16" font-weight="600" fill="var(--ink)">500 m</text></g>
  </svg>`;
}
