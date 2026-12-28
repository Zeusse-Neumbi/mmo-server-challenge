// Overlay components for the world scene: S6 fight ribbon + gauge, S5 forecast, S14 tag card, S7 ribbon.
import { icon } from './icons.js';
import { titanMark } from './marks.js';
import { esc } from './util.js';

export function tensionArc(t, state) {
  const danger = state === 'Snapping!';
  return `<span class="tension-arc ${danger ? 'is-danger' : ''}" style="--t:${t}" aria-hidden="true"><svg viewBox="0 0 120 120"><g transform="rotate(135 60 60)" fill="none"><circle class="trk" cx="60" cy="60" r="50" stroke-dasharray="235.62 314.16"/><circle class="fill" cx="60" cy="60" r="50"/><circle class="band" cx="60" cy="60" r="50" stroke-dasharray="52 314.16" stroke-dashoffset="-86"/></g></svg></span>`;
}

export function tensionPill(state, t) {
  const cls = state === 'Snapping!' ? 'is-danger' : state === 'Slack' ? 'is-slack' : '';
  return `<div class="tension-pill ${cls}"><span class="tp-shape" aria-hidden="true"></span><span class="tp-k">Line</span><span class="tp-state" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(t * 100)}" aria-valuetext="Tension: ${state}" aria-label="Line tension">${state}</span></div>`;
}

export function primaryBtn(p) {
  const cls = ['primary-btn', p.cls || ''].filter(Boolean).join(' ');
  const dis = p.disabled ? ' disabled aria-disabled="true"' : '';
  return `<button type="button" class="${cls}" data-act="${p.act || 'verb'}" ${p.verb ? `data-verb="${p.verb}"` : ''}${dis} aria-label="${esc(p.aria || p.label)}" aria-keyshortcuts="${p.key || 'Space'}">${p.arc != null ? tensionArc(p.arc, p.tension) : ''}<span class="press-ring" aria-hidden="true"></span>${icon(p.icon || 'rod')}<span class="primary-label">${esc(p.label)}</span></button>`;
}

export const S6_STATES = {
  phase1: {
    titan: 'The Commodore', kind: 'grouper', styles: ['Steady', 'Bulldog'], now: 0, style: 'Steady',
    styleLine: 'a slow, heavy draw.', call: null, progress: 34, tension: 0.58, sec: 37, time: '0:37',
    primary: { label: 'Reel (hold)', icon: 'reel', act: 'hold', cls: 'is-down', arc: 0.58, tension: 'Taut', key: 'Space' },
    cap: 'Hold to raise; release to drop.', hint: 'Hold to keep the Titan on the line.',
  },
  phase2: {
    titan: 'The Commodore', kind: 'grouper', styles: ['Steady', 'Bulldog'], now: 1, style: 'Bulldog',
    styleLine: 'planted like a mooring post.', call: 'The Commodore calls — a wet harrumph. Bulldog.',
    progress: 62, tension: 0.66, sec: 29, time: '0:29',
    primary: { label: 'Reel (hold)', icon: 'reel', act: 'hold', cls: 'is-down', arc: 0.66, tension: 'Taut', key: 'Space' },
    cap: 'Hold to raise; release to drop.', hint: 'Hold to keep the Titan on the line.',
  },
  phase3: {
    titan: 'The Ledger', kind: 'coelacanth', styles: ['Steady', 'Bulldog', 'Runner'], now: 2, style: 'Runner',
    styleLine: 'long runs, sweeping like a beam.', call: 'The Ledger calls again — one pen-stroke. Runner.',
    progress: 84, tension: 0.87, sec: 19, time: '0:19',
    primary: { label: 'Reel (hold)', icon: 'reel', act: 'hold', cls: 'is-down', arc: 0.87, tension: 'Snapping!', key: 'Space' },
    cap: 'Hold to raise; release to drop.', hint: 'Tempo: Runner. Hold to keep the Titan on the line.',
  },
  pause: {
    titan: 'The Comma', kind: 'eel', styles: ['Darter', 'Darter'], now: 1, style: 'Darter',
    styleLine: 'quick, sharp turns.', call: 'The Comma pauses… then darts.', pause: true,
    progress: 55, tension: 0.42, sec: 24, time: '0:24',
    primary: { label: 'Reel (hold)', icon: 'reel', act: 'hold', cls: '', arc: 0.42, tension: 'Slack', key: 'Space' },
    cap: 'No input needed. The pause is a beat.', hint: 'The Comma pauses… then darts.',
  },
  bite: {
    titan: 'The Commodore', kind: 'grouper', styles: ['Steady', 'Bulldog'], now: 0, style: 'Steady',
    styleLine: 'a slow, heavy draw.', call: null, progress: 0, tension: 0, sec: 33, time: '0:33', bite: true,
    primary: { label: 'Hook!', icon: 'fish', act: 'verb', verb: 'hook', cls: 'is-hook', key: 'Space' },
    cap: '<strong>Bite!</strong> Tap now.', hint: 'Bite! Tap now.',
  },
  'tag-ready': {
    titan: 'The Commodore', kind: 'grouper', styles: ['Steady', 'Bulldog'], now: 1, style: 'Bulldog',
    styleLine: 'planted like a mooring post.', call: 'The Commodore calls — a wet harrumph. Bulldog.',
    progress: 100, tension: 0.52, sec: 21, time: '0:21',
    primary: { label: 'Tag', icon: 'tag', act: 'verb', verb: 'tag', cls: 'is-tag', key: 'Space' },
    cap: '<strong>Tap to tag!</strong>', hint: 'Tag! Tap to land it.',
  },
  'cross-turn': {
    titan: 'The Ledger', kind: 'coelacanth', styles: ['Steady', 'Bulldog', 'Runner'], now: 2, style: 'Runner',
    styleLine: 'long runs, sweeping like a beam.', call: null, crossTurn: true, progress: 78, tension: 0.64, sec: 58,
    primary: { label: 'Reel (hold)', icon: 'reel', act: 'hold', cls: 'is-down', arc: 0.64, tension: 'Taut', key: 'Space' },
    cap: 'Hold to raise; release to drop.', hint: 'Still on the line · The Ledger. Old tide rules and old crowd count; the new tide stays untagged.',
  },
  escape: {
    titan: 'The Commodore', kind: 'grouper', styles: ['Steady', 'Bulldog'], now: 0, style: 'Steady',
    styleLine: 'a slow, heavy draw.', call: null, escaped: true, progress: 0, tension: 0, sec: 27, time: '0:27',
    primary: { label: 'Cast', icon: 'rod', cls: 'is-ghost', act: 'verb', verb: 'cast', key: 'Space' },
    cap: 'It slipped the line — it\u2019s still up.', hint: 'It slipped the line — it\u2019s still up.',
  },
};

function phaseRibbon(s6) {
  const pips = s6.styles.map((s, i) => `<span class="phase-pip ${i < s6.now ? 'is-done' : i === s6.now ? 'is-now' : ''}" aria-hidden="true">${i < s6.now ? '✓' : i + 1}</span>`).join('');
  const ribbonName = s6.crossTurn ? `Still on the line · ${s6.titan}` : s6.titan;
  return `<section class="phase-ribbon ${s6.crossTurn ? 'is-cross' : ''}" aria-label="${esc(ribbonName)} phase ${s6.now + 1} of ${s6.styles.length}, ${s6.style}">
    <div class="ribbon-row"><span class="ribbon-name">${esc(ribbonName)}</span><span class="ribbon-phase">Phase ${s6.now + 1} of ${s6.styles.length} · ${esc(s6.style.toUpperCase())}</span></div>
    <div class="ribbon-mid">
      <div class="phase-pips" role="img" aria-label="Phase ${s6.now + 1} of ${s6.styles.length}">${pips}</div>
      <div class="phase-style"><b>${esc(s6.style)}</b><span>${esc(s6.styleLine)}</span></div>
    </div>
    ${s6.pause ? '<div class="ribbon-pause" aria-label="The Comma pauses">…</div>' : ''}
    ${s6.crossTurn ? '<div class="ribbon-call">Old tide rules and old crowd count. The new tide stays untagged.</div>' : ''}
    ${s6.call && !s6.pause ? `<div class="ribbon-call">${esc(s6.call)}</div>` : ''}
    ${s6.escaped ? '<div class="ribbon-call" style="border-left-color:var(--hud-stamp)">The Wake goes still for a breath. Re-cast in 3 s.</div>' : ''}
  </section>`;
}

export function buildFight(device, key) {
  const s6 = S6_STATES[key] || S6_STATES.phase2;
  const crowd = `<div class="crowd-badge">${icon('wave')}<span>34 Wardens at the Wake · Wake bonus +15%</span></div>`;
  const ribbon = phaseRibbon(s6);
  const showProgress = !(s6.bite || s6.escaped || s6.pause);
  const bar = `<div class="s6-bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s6.progress}" aria-label="Landing progress"><i style="width:${s6.progress}%"></i></div>`;
  const progressHtml = showProgress ? `<div class="s6-progress ${s6.progress >= 100 ? 'is-full' : ''}">
      <div class="s6-progress-head"><span>Landing <b>${s6.progress}%</b></span><span>${s6.progress >= 100 ? 'Tag! Tap to land it' : 'Hold to reel'}</span></div>${bar}</div>` : '';
  const readoutHtml = `<div class="s6-readout">
      ${tensionPill(s6.primary.tension || 'Taut', s6.tension)}
      <div class="band-meter" aria-hidden="true"><i class="b-slack"></i><i class="b-taut"></i><i class="b-snap"></i></div>
      <div class="band-scale" aria-hidden="true"><span>Slack</span><b>Taut</b><span>Snapping!</span></div>
      <div class="s6-progress-head" style="margin:2px 0 0"><span>Landing <b>${s6.progress}%</b></span><span>${s6.progress >= 100 ? 'Ready to tag' : 'Hold to reel'}</span></div>${bar}
      <div class="band-scale" style="margin-top:-2px"><span>Hold Space or mouse to reel</span></div>
    </div>`;
  return {
    s6, crowd, fightHtml: ribbon,
    progressHtml: device === 'desktop' ? '' : progressHtml,
    readoutHtml: device === 'desktop' ? readoutHtml : '',
    art: { mode: 'titan', kind: s6.kind, phaseDim: s6.kind === 'angler' && s6.now >= 1, state: 'idle' },
    primary: s6.primary, sec: s6.sec, ticket: `Tidebook · closes 0:${String(Math.max(0, s6.sec - 10)).padStart(2, '0')}`,
    hint: s6.hint, cap: s6.cap,
  };
}

export function forecastPop(device, fstate) {
  const hush = fstate === 'hush';
  const sec = hush ? 7 : 37;
  const time = `0:${String(sec).padStart(2, '0')}`;
  const next3 = [
    { n: 2, name: 'Old Perigee', form: 'Manta · jumper → jumper', in: hush ? '0:07' : '0:37' },
    { n: 3, name: 'The Comma', form: 'Ribbon eel · darter → darter', in: hush ? '1:07' : '1:37' },
    { n: 4, name: 'The Harbourmaster', form: 'Hermit crab · bulldog → steady', in: hush ? '2:07' : '2:37' },
  ];
  return `<section class="forecast-pop forecast-pop--${device} almanac" role="dialog" aria-label="Tide Forecast">
    <div class="forecast-head">
      <div><div class="kicker">Tide Forecast · Tide 4,104</div><h2 class="h2">Tide Forecast</h2></div>
      <button type="button" class="icon-btn" data-act="go" data-screen="S2" data-state="idle" aria-label="Close Tide Forecast">${icon('close')}</button>
    </div>
    <div class="forecast-body">
      <div class="forecast-phase"><b>${hush ? 'The Hush' : 'Open water'}</b><span>${hush ? 'tide turns in ' : 'turns in '}${time}</span></div>
      <p class="fc-rule">Titan hooks close at 0:50. The Hush begins.</p>
      ${fstate === 'tagged' ? `<div class="fc-rule" style="display:flex;gap:7px;align-items:center;color:var(--kelp);font-weight:600">${icon('check', 'ic ic--sm')} Tagged this tide — ordinary fishing at the Wake.</div>` : ''}
      <div class="forecast-now">
        <span class="fc-sil">${titanMark('grouper')}</span>
        <div><small>Now at the Wake · Siren Atoll</small><b>The Commodore</b></div>
      </div>
      <ul class="forecast-next" aria-label="Next three Titans">
        ${next3.map((t, i) => `<li class="${hush && i === 0 ? 'is-next' : ''}"><span class="fc-n">${t.n}</span><span class="fc-name">${i === 0 ? 'Next' : 'Then'}: ${esc(t.name)}<small>${esc(t.form)}</small></span><span class="fc-in">in ${t.in}</span></li>`).join('')}
      </ul>
      <div class="forecast-wake">
        <b>${icon('wave', 'ic ic--sm')} 34 Wardens at the Wake · Wake bonus +15%</b>
        <span>Wake bonus: +15% bounty, bite 0.2 s faster. Stampede at 50+ Wardens: +30%, bite 0.4 s faster, one weight band higher.</span>
      </div>
      <details class="fc-details"><summary>How the Titan Tide works</summary>
        <p>The Titan Tide runs in a fixed six-tide cycle: The Commodore, Old Perigee, The Comma, The Harbourmaster, The Lampwick, The Ledger. Each Titan returns every six tides.${hush ? ' At the Hush the next Titan is already on its way.' : ''}</p>
      </details>
    </div>
    <div class="fc-foot"><span>Tide 4,104 · ${time} · books ${hush ? 'closed' : 'open'}</span><span>Six-tide cycle</span></div>
  </section>`;
}

export function tagCard(device, variant = 'default') {
  if (variant === 'receipt') {
    return `<button type="button" class="tag-receipt ${device === 'desktop' ? 'tag-receipt--desktop' : ''}" data-act="go" data-screen="S9" data-state="titans">${icon('tag')}<span>Tagged The Commodore · +$46 · Open Log</span></button>`;
  }
  return `<section class="tag-card ${device === 'desktop' ? 'tag-card--desktop' : ''} almanac" role="region" aria-label="Tagged The Commodore">
    <div class="tag-card-top">
      <div class="tc-head"><span class="kicker">Tide 4,104 · 0:37 · Tagged</span><span class="tag tag--brass">The Commodore</span></div>
      <span class="tag-stamp" aria-hidden="true">TAGGED</span>
    </div>
    <div class="tag-card-body">
      <h3>Tagged — The Commodore</h3>
      <div class="tag-bounty"><b>$46</b><span>Bounty $46<br>Base $40 · Wake bonus +15%</span></div>
      <div class="tag-stamp-row"><span class="stamp stamp--brass">Sighted</span><span>Sighted stamp logged · +$25</span></div>
      <div class="tag-note"><small>Field Note I · Sighted</small><p>“Holds court under the Tidebreaker dock steps. The hat-shaped barnacle on his crown is older than the station.”</p></div>
      <p class="tag-next">No hold slot used. The Bureau tags titans; it does not keep them. Next: sign a Tidebook slip before the Hush.</p>
    </div>
    <div class="tag-actions">
      <button type="button" class="btn btn--ghost" data-act="go" data-screen="S2" data-state="idle">Keep fishing</button>
      <button type="button" class="btn btn--primary" data-act="go" data-screen="S9" data-state="titans">Open Captain’s Log</button>
    </div>
  </section>`;
}

export function catchRibbon(device, variant = 'common') {
  const deferred = variant === 'deferred';
  const cls = ['catch-ribbon', device === 'desktop' ? 'catch-ribbon--desktop' : '', deferred ? 'catch-ribbon--deferred' : ''].filter(Boolean).join(' ');
  const title = deferred ? 'Special catch · Hogfish 4.6 lb' : 'Spotted Seatrout';
  const sub = deferred ? 'Catch Card after the bell' : '2.4 lb · $12 · hold 4/6';
  return `<div class="${cls}" role="region" aria-label="Catch logged">
    <span class="catch-ribbon-main"><b>${title}</b><span>${sub}</span></span>
    <button type="button" class="icon-btn" data-act="go" data-screen="S7" data-state="card" aria-label="Open Catch Card">${icon('chevron-right')}</button>
  </div>`;
}

export { phaseRibbon };
