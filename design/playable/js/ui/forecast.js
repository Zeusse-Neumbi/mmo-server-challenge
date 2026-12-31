// S5 Tide Forecast — popover under the dial: now, next three Titans, the Wake.
import { icon } from './icons.js';
import { titanMark } from './marks.js';
import { esc, fmtClock, fmtTide, wakeDiving } from './dom.js';
import { scrim, sheetClock } from './surface.js';

const wait = (sec) => { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60), s = sec % 60; return `${m}:${String(s).padStart(2, '0')}`; };

export function render(app) {
  const device = app.layout === 'desktop' ? 'desktop' : 'phone';
  const v = app.view, t = v.titan, hush = v.phase === 'hush', diving = wakeDiving(v, app.data), lastCasts = hush && !diving;
  const nexts = [1, 2, 3].map((n) => {
    const tt = app.data.titans[(v.period + n) % app.data.titans.length];
    return { n, tt, sec: v.secondsToTurn + (n - 1) * 60 };
  });
  const cands = v.tidebook.candidates || [];
  const p = v.player, distWake = Math.hypot(p.x - v.hotspot.x, p.y - v.hotspot.y);
  const nearWake = distWake <= app.data.gameplay.world.wakeCrowdRadius;
  const wake = v.wakeCrowd >= 50 ? 'Stampede +30%' : v.wakeCrowd >= 10 ? 'Wake bonus +15%' : 'standard band';
  const wakeLine = diving
    ? `The Hush — the Wake is quiet. Tide turns in ${fmtClock(v.secondsToTurn)}.`
    : `${lastCasts ? 'THE WAKE · LAST CASTS — ' : ''}${nearWake ? `${v.wakeCrowd} Wardens at the Wake · ${wake}.` : '200 m Wake · 280 m cast ring. Get within 250 m to see the crowd and its bonus.'}`;
  const hushLine = diving ? `The Hush — the Wake is quiet. Tide turns in <span data-live="turn">${fmtClock(v.secondsToTurn)}</span>.` : wakeLine;
  const tagged = v.player.taggedThisPeriod ? '<p class="fc-rule fc-tagged"><b>Tagged this tide</b> — ordinary fishing at the Wake.</p>' : '';
  const body = `<div class="forecast-head"><div><div class="sh-kicker">Form F-1 · Tide ${fmtTide(v.period)}</div><h2 class="sh-title" id="fc-title" tabindex="-1" data-fkey="sheet-title" data-autofocus>Tide Forecast</h2></div><button type="button" class="icon-btn" data-act="close-sheet" data-fkey="sheet-close" aria-label="Close Tide Forecast">${icon('close')}</button></div>
    <div class="forecast-body">
      <div class="forecast-phase"><span><b>${esc(v.phaseLabel)}</b></span><span><span data-live="turn">${fmtClock(v.secondsToTurn)}</span> to the turn</span></div>
      <div class="forecast-now"><span class="fc-sil">${titanMark(t.art)}</span><div><small>Now at the Wake</small><b>${esc(t.name)}</b><div class="small muted">${esc(t.creature)} · ${t.styles.length} phase${t.styles.length > 1 ? 's' : ''} · base ${'$' + Math.round(t.baseBountyCents / 100)}</div></div></div>
      <ol class="forecast-next" aria-label="Next three Titans">${nexts.map(({ n, tt, sec }, i) => `<li class="${i === 0 ? 'is-next' : ''}"><span class="fc-n">${n}</span><span class="fc-name">${esc(tt.name)}<small>${tt.styles.join(' → ')}</small></span><span class="fc-in">in <span data-live="next" data-n="${n}">${wait(sec)}</span></span></li>`).join('')}</ol>
      <div class="forecast-wake"><b>${icon('wave', 'ic ic--sm')} Wake at ${esc(v.hotspot.atollName)}</b><span>${hushLine}</span></div>
      ${tagged}
      <p class="fc-rule"><b>Titan hooks close at 0:57.</b> Tidebook books close at 0:50; the Wake stays live until 0:57.</p>
      <p class="fc-rule"><b>Tidebook geometry:</b> ${hush ? 'Books closed for this tide; next slips open after the Turn.' : cands.map((c) => `${esc((app.data.atolls[c.atoll] || {}).name || '')} ${c.percent}% · pays ${Number(c.multiplier).toFixed(2)}×`).join(' · ')}</p>
      <p class="fc-rule">Two to four atolls are in reach each tide. The odds come from the reef’s geometry, not the crowd.</p>
      <button type="button" class="btn btn--secondary btn--block" data-act="forecast-tidebook" data-fkey="forecast-tb">Open Tidebook</button>
      <details class="fc-details"><summary>How the tide decides</summary><p>The tide turns to the atoll where the Wake surfaces. The Pool returns 95%; the other 5% keeps the lamps lit. Chits are play money with no cash value.</p></details>
    </div>
    <div class="fc-foot"><span>${sheetClock(app)}</span><span>Play money</span></div>`;
  return scrim() + `<section class="forecast-pop forecast-pop--${device} almanac grain" role="dialog" aria-modal="true" aria-labelledby="fc-title">${body}</section>`;
}

export const actions = {
  'forecast-tidebook': (app) => app.openSheet('tidebook', {}),
};
