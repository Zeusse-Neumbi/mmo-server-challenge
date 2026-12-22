// S5 Tide Forecast — popover under the dial: now, next three Titans, the Wake.
import { icon } from './icons.js';
import { titanMark } from './marks.js';
import { esc, fmtClock } from './dom.js';
import { scrim, sheetClock } from './surface.js';

const wait = (sec) => { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60), s = sec % 60; return `${m}:${String(s).padStart(2, '0')}`; };

export function render(app) {
  const device = app.layout === 'desktop' ? 'desktop' : 'phone';
  const v = app.view, t = v.titan, hush = v.phase === 'hush';
  const nexts = [1, 2, 3].map((n) => {
    const tt = app.data.titans[(v.period + n) % app.data.titans.length];
    return { n, tt, sec: v.secondsToTurn + (n - 1) * 60 };
  });
  const cands = v.tidebook.candidates || [];
  const wake = v.wakeCrowd >= 50 ? 'Stampede · +30% · bites 0.4 s faster' : v.wakeCrowd >= 10 ? 'Wake · +15% · bites 0.2 s faster' : 'Standard band (85 / 12 / 3)';
  const body = `<div class="forecast-head"><div><div class="sh-kicker">Form F-1 · Tide ${v.period + 1}</div><h2 class="sh-title" id="fc-title" tabindex="-1" data-fkey="sheet-title" data-autofocus>Tide Forecast</h2></div><button type="button" class="icon-btn" data-act="close-sheet" aria-label="Close Tide Forecast">${icon('close')}</button></div>
    <div class="forecast-body">
      <div class="forecast-phase"><span><b>${esc(v.phaseLabel)}</b></span><span>${fmtClock(v.secondsToTurn)} to the turn</span></div>
      <div class="forecast-now"><span class="fc-sil">${titanMark(t.art)}</span><div><small>Now at the Wake</small><b>${esc(t.name)}</b><div class="small muted">${esc(t.creature)} · ${t.styles.length} phase${t.styles.length > 1 ? 's' : ''} · base ${'$' + Math.round(t.baseBountyCents / 100)}</div></div></div>
      <ol class="forecast-next" aria-label="Next three Titans">${nexts.map(({ n, tt, sec }, i) => `<li class="${i === 0 ? 'is-next' : ''}"><span class="fc-n">${n}</span><span class="fc-name">${esc(tt.name)}<small>${tt.styles.join(' → ')}</small></span><span class="fc-in">in ${wait(sec)}</span></li>`).join('')}</ol>
      <div class="forecast-wake"><b>${icon('wave', 'ic ic--sm')} Wake at ${esc(v.hotspot.atollName)}</b><span>${hush ? `The Hush — the Wake is quiet. Tide turns in ${fmtClock(v.secondsToTurn)}.` : `Gold ring · 200 m. ${v.wakeCrowd} Wardens at the Wake · ${wake}.`}</span></div>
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
