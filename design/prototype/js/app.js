// Prototype shell: top bar, navigator, guide stepper, notes drawer, device frames, URL sync, canvas boot.
import { store, parseLocation, setRenderer, setView, setNotes, refresh } from './store.js';
import { SCREENS, SCREEN_GROUPS, GUIDE, BRAND, WATCH } from './data.js';
import { renderDevice } from './render.js';
import { WorldArt } from './art.js';
import { bureauSeal } from './marks.js';
import { bindActions } from './actions.js';
import { esc } from './util.js';

const DOCS = [
  ['Brief', '../BRIEF.md', 'Scope'],
  ['Story Bible', '../STORY_BIBLE.md', 'Lore + copy'],
  ['Game Design', '../GAME_DESIGN.md', 'Rules + numbers'],
  ['UX Architecture', '../UX_ARCHITECTURE.md', 'Flows + states'],
  ['UX Mobile', '../UX_MOBILE.md', 'Phone + a11y'],
  ['Design System', '../DESIGN_SYSTEM.md', 'Visual system'],
  ['Copy Deck', '../COPY_DECK.md', 'Canonical strings'],
];

const $ = (s, r = document) => r.querySelector(s);
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function docsLinks() {
  return DOCS.map(([label, href, tag]) => `<a href="${href}" target="_blank" rel="noopener">${label} <span>${tag}</span></a>`).join('');
}

function groupOf(screen) {
  const g = SCREEN_GROUPS.find((x) => x.items.includes(screen));
  return g ? g.label : '';
}

function stateLabel() {
  const s = SCREENS[store.screen];
  const found = s.states.find(([k]) => k === store.state);
  let label = found ? found[1] : store.state;
  if (store.screen === 'S8' && store.tab) label += ' · ' + store.tab;
  return label;
}

function guideDots() {
  const dots = [];
  for (let i = 0; i < GUIDE.length; i++) dots.push(`<i class="gd ${i === store.guide ? 'is-now' : i < store.guide ? 'is-done' : ''}"></i>`);
  return `<span class="guide-dots" aria-hidden="true">${dots.join('')}</span>`;
}

function renderShellChrome() {
  $('#brand-seal').innerHTML = bureauSeal();
  document.querySelectorAll('[data-set-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.setView === store.view)));
  const g = store.guide >= 0 ? GUIDE[store.guide] : null;
  $('#guide-label').textContent = g ? `Step ${store.guide + 1} of ${GUIDE.length} · ${g.label}` : 'Free browse · next: Join';
  const prev = $('.guide-prev'), next = $('.guide-next');
  prev.disabled = store.guide <= 0;
  next.disabled = store.guide >= GUIDE.length - 1;
  next.textContent = store.guide < 0 ? 'Start' : 'Next';
  const gl = $('.guide-readout');
  if (gl && !gl.querySelector('.guide-dots')) gl.insertAdjacentHTML('beforeend', guideDots());
  const gd = $('.guide-dots');
  if (gd) gd.outerHTML = guideDots();
  const mt = $('#motion-toggle');
  if (mt) mt.setAttribute('aria-pressed', String(!!store.ui.prefs.reduceMotion));
  const nt = $('#notes-toggle');
  if (nt) nt.setAttribute('aria-pressed', String(!!store.notes));

  // navigator
  $('#nav-list').innerHTML = SCREEN_GROUPS.map((grp) => `<div class="nav-group">
      <div class="nav-group-label"><span>${grp.label}</span><span class="nav-group-count">${grp.items.length}</span></div>
      <div class="nav-group-items">${grp.items.map((id) => `<button type="button" class="nav-item" data-nav-screen="${id}" aria-current="${store.screen === id}"><span class="nav-id">${id}</span><span>${esc(SCREENS[id].short)}</span>${id === 'S9' ? '<span class="nav-dot" aria-hidden="true"></span>' : ''}</button>`).join('')}</div>
    </div>`).join('');
  $('#nav-foot').innerHTML = `<div class="nav-foot-kicker">Docs &amp; canon</div>${docsLinks()}<p class="nav-foot-note">${esc(BRAND.bureau)} · Design prototype v0.1b. Simulated state only — no engine, no network, no accounts.</p>`;
  $('#docs-menu-panel').innerHTML = docsLinks();

  // stage bar
  const meta = SCREENS[store.screen];
  const chips = meta.states.map(([k, l]) => `<button type="button" class="state-chip" data-chip-state="${k}" aria-pressed="${store.state === k}">${esc(l)}</button>`).join('');
  $('#stage-bar').innerHTML = `<span class="stage-docket">${store.screen} · ${esc(groupOf(store.screen))}</span><span class="stage-title">${esc(meta.title)}</span><span class="stage-sep" aria-hidden="true"></span>
    <div class="stage-states" role="group" aria-label="Screen states"><span class="stage-states-label">State</span>${chips}</div>
    <div class="stage-actions"><span class="stage-hint">${esc(guideNote())}</span><button type="button" class="shell-btn" data-copy-link>Copy link</button></div>`;

  // notes drawer
  const notes = $('#notes');
  notes.hidden = !store.notes;
  $('#notes-title').textContent = meta.title;
  $('#notes-body').textContent = meta.note;
  $('#notes-states').innerHTML = meta.states.map(([k, l]) => `<button type="button" data-chip-state="${k}" aria-pressed="${store.state === k}">${esc(l)}</button>`).join('');
  $('#notes-docs').innerHTML = docsLinks();
}

function guideNote() {
  if (store.guide >= 0) {
    const g = GUIDE[store.guide];
    return `Guide ${store.guide + 1}/${GUIDE.length}: ${g.hint}`;
  }
  return 'URL: ?view=phone|desktop|both&screen=S2&state=idle&bare=1';
}

function captureFocus() {
  const el = document.activeElement;
  if (!el || !el.closest || !el.closest('#stage')) return null;
  const attrs = {};
  ['id', 'data-act', 'data-verb', 'data-screen', 'data-tab', 'data-state', 'data-key', 'data-atoll', 'data-pref', 'data-value', 'data-filter', 'data-d', 'data-v', 'data-z', 'aria-label'].forEach((k) => {
    const v = el.getAttribute(k); if (v != null) attrs[k] = v;
  });
  return Object.keys(attrs).length ? attrs : null;
}

function restoreFocus(attrs, focusSel) {
  let target = null;
  if (focusSel) { try { target = $(`#stage ${focusSel}`); } catch (e) { target = null; } }
  if (!target && attrs) {
    const dataKeys = ['data-act', 'data-verb', 'data-screen', 'data-tab', 'data-state', 'data-key', 'data-atoll', 'data-pref', 'data-value', 'data-filter', 'data-d', 'data-v', 'data-z', 'aria-label'];
    if (attrs.id) { try { target = document.getElementById(attrs.id); } catch (e) { target = null; } }
    if (!target) {
      for (let n = dataKeys.length; n >= 0 && !target; n--) {
        const parts = dataKeys.slice(0, n).filter((k) => attrs[k] != null).map((k) => `[${k}="${escAttr(attrs[k])}"]`);
        if (!parts.length) continue;
        try { const found = $(`#stage ${parts.join('')}`); if (found) target = found; } catch (e) { /* try shorter */ }
      }
    }
  }
  if (target && typeof target.focus === 'function' && !target.disabled) {
    target.focus({ preventScroll: true });
    if (target.tagName === 'INPUT' && target.type === 'text') { try { target.setSelectionRange(target.value.length, target.value.length); } catch (e) { /* noop */ } }
  }
}

function attachCanvases(root) {
  root.querySelectorAll('canvas[data-world-cfg]').forEach((c) => {
    let cfg = null;
    try { cfg = JSON.parse(c.dataset.worldCfg); } catch (e) { cfg = null; }
    if (!cfg) cfg = { device: c.closest('.screen') ? c.closest('.screen').dataset.device : 'phone', mode: 'idle', state: 'idle' };
    const dev = c.closest('.screen');
    if (dev && dev.dataset.device) cfg.device = dev.dataset.device;
    WorldArt.attach(c, cfg);
  });
}

// Suffix duplicated element ids and their ARIA/url references per device (Both view renders two screens).
function namespaceIds(html, suffix) {
  let out = html.replace(/\bid="([^"]+)"/g, (m, id) => `id="${id}-${suffix}"`);
  out = out.replace(/\b(aria-labelledby|aria-describedby|for)="([^"]+)"/g, (m, attr, val) => `${attr}="${val.split(/\s+/).map((v) => `${v}-${suffix}`).join(' ')}"`);
  out = out.replace(/url\(#([^)]+)\)/g, (m, id) => `url(#${id}-${suffix})`);
  out = out.replace(/href="#([^"]+)"/g, (m, id) => `href="#${id}-${suffix}"`);
  return out;
}

function visibleFocusables(root) {
  return [...root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
}

// Bottom scroll cue + breathing room for scrollable sheet/rail bodies.
function initScrollCues(root) {
  root.querySelectorAll('.sheet-body-wrap, .rail-body-wrap').forEach((wrap) => {
    const body = wrap.querySelector('.sheet-body');
    if (!body || wrap.dataset.cueBound) return;
    wrap.dataset.cueBound = '1';
    const update = () => {
      const end = body.querySelector('.scroll-end');
      // Measure real content end (ignores the body's bottom padding so the cue only appears when content is cut).
      const contentBottom = end ? end.getBoundingClientRect().bottom : body.getBoundingClientRect().bottom;
      const bodyRect = body.getBoundingClientRect();
      const overflow = contentBottom > bodyRect.bottom - 2;
      const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 6;
      wrap.classList.toggle('has-overflow', overflow && !atEnd);
      wrap.classList.toggle('at-end', atEnd);
    };
    body.addEventListener('scroll', update, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(update).observe(body);
    update();
    requestAnimationFrame(update);
  });
}

// Classify each device screen for compact (320 px) and landscape rules without relying on window media queries.
function initResponsiveFrames(root) {
  root.querySelectorAll('.screen').forEach((scr) => {
    const apply = () => {
      const w = scr.clientWidth, h = scr.clientHeight;
      scr.classList.toggle('screen--narrow', w < 360);
      scr.classList.toggle('screen--landscape', w > h && h < 560);
      scr.classList.toggle('screen--short', h < 640 && w <= h);
    };
    apply();
    if (window.ResizeObserver) new ResizeObserver(apply).observe(scr);
  });
}

function ensureModalFocus(stage) {
  const modals = [...stage.querySelectorAll('[role="alertdialog"], [role="dialog"][aria-modal="true"]')];
  if (!modals.length) return;
  const active = document.activeElement;
  const scr = active && active.closest ? active.closest('.screen') : null;
  const target = modals.find((m) => m.closest('.screen') === scr) || modals[0];
  if (target.contains(active)) return;
  // Focus the dialog container itself (tabindex -1): screen readers announce the labelled dialog, no stray focus ring.
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}

function trapTab(e) {
  if (e.key !== 'Tab') return;
  const modals = [...document.querySelectorAll('#stage [role="alertdialog"], #stage [role="dialog"][aria-modal="true"]')];
  if (!modals.length) return;
  const active = document.activeElement;
  const scr = active && active.closest ? active.closest('.screen') : null;
  const dlg = modals.find((m) => m.closest('.screen') === scr) || modals[0];
  const f = visibleFocusables(dlg);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (!dlg.contains(active)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && (active === first || active === dlg)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
}

function layoutStage() {
  const stage = $('#stage');
  if (!stage || store.bare) return;
  const frames = [...stage.querySelectorAll('.device-sizer')];
  if (!frames.length) return;
  const both = frames.length > 1;
  const rect = stage.getBoundingClientRect();
  const availW = Math.max(120, stage.clientWidth - 48);
  const availH = Math.max(140, window.innerHeight - rect.top - 24);
  const dims = { phone: { w: 410, h: 864 }, desktop: { w: 1440, h: 900 } };
  let totalW = 0, maxH = 0;
  frames.forEach((f) => { const d = dims[f.dataset.device]; totalW += d.w; maxH = Math.max(maxH, d.h); });
  if (both) totalW += 30;
  const scale = Math.min(1, availW / totalW, availH / maxH);
  frames.forEach((f) => {
    const d = dims[f.dataset.device];
    f.style.width = `${Math.round(d.w * scale)}px`;
    f.style.height = `${Math.round(d.h * scale) + 24}px`;
    const frame = f.querySelector('.device-frame');
    if (frame) frame.style.setProperty('--s', scale.toFixed(4));
  });
}

function render(opts = {}) {
  const p = store.ui.prefs;
  document.documentElement.classList.toggle('bare', !!store.bare);
  document.documentElement.dataset.motion = p.reduceMotion ? 'reduce' : '';
  document.documentElement.dataset.visuals = p.reducedVisuals ? 'low' : '';
  const prevFocus = captureFocus();
  const stage = $('#stage');
  if (!store.bare) renderShellChrome();
  const devices = store.bare ? [store.view === 'desktop' ? 'desktop' : 'phone'] : store.view === 'both' ? ['phone', 'desktop'] : [store.view];
  stage.innerHTML = devices.map((d) => {
    const html = namespaceIds(renderDevice(d, store), d);
    const cap = d === 'phone' ? 'Phone · 390×844' : 'Desktop · 1440×900';
    return `<div class="device-sizer" data-device="${d}">
      <div class="device-frame ${d}" role="group" aria-label="${d === 'phone' ? 'Phone view, 390 by 844 CSS pixels' : 'Desktop view, 1440 by 900 CSS pixels'}">
        ${d === 'phone' ? '<span class="notch" aria-hidden="true"></span>' : ''}
        <div class="screen" data-device="${d}" data-text="${p.textSize}" data-hand="${p.leftHanded ? 'left' : 'right'}" data-contrast="${p.highContrast ? 'high' : 'normal'}">${html}</div>
      </div>
      <div class="device-cap"><span><b>${d === 'phone' ? 'Phone' : 'Desktop'}</b> · ${d === 'phone' ? '390×844' : '1440×900'}</span><span>${store.screen} · ${esc(SCREENS[store.screen].short)} · ${esc(stateLabel())}</span></div>
    </div>`;
  }).join('');
  if (!store.bare) layoutStage();
  attachCanvases(stage);
  initScrollCues(stage);
  initResponsiveFrames(stage);
  restoreFocus(prevFocus, opts.focusSel);
  ensureModalFocus(stage);
  WorldArt.refreshMotion();
  document.body.classList.toggle('notes-open', store.notes && !store.bare);
}

function boot() {
  parseLocation();
  setRenderer(render);
  bindActions();
  render();
  document.addEventListener('keydown', trapTab);
  window.addEventListener('resize', layoutStage);
  window.addEventListener('load', () => initScrollCues($('#stage')));
  window.addEventListener('popstate', () => { parseLocation(); render(); });
  window.addEventListener('hashchange', () => { parseLocation(); render(); });
  document.addEventListener('click', (e) => {
    const menu = $('#docs-menu');
    if (menu && menu.open && !e.target.closest('#docs-menu')) menu.open = false;
  });
  const mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  if (mq && mq.addEventListener) mq.addEventListener('change', () => WorldArt.refreshMotion());
}

boot();
