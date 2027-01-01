// App controller — lifecycle, sheet/dialog hosts, input events, onboarding,
// toasts and the per-frame pulse. Game truth stays in sim adapter.
import { loadPrefs, saveOrientation } from '../store.js';
import { createSound } from '../audio/sound.js';
import { $, captureFocus, restoreFocus, trapTab, announce, esc, clamp } from './dom.js';
import * as hud from './hud.js';
import { renderHudOverlays, captionText } from './hud-overlays.js';
import * as join from './join.js';
import * as settings from './settings.js';
import * as chart from './chart.js';
import * as forecast from './forecast.js';
import * as quartermaster from './quartermaster.js';
import * as logbook from './logbook.js';
import * as tidebook from './tidebook.js';
import * as radio from './radio.js';
import * as radioConfirm from './radio-confirm.js';
import * as crate from './crate.js';
import * as catchUI from './catch.js';
import * as session from './session.js';
import { hintStepIndex, refreshHint as refreshHintFor } from './hint.js';
import { patchSheetClock } from './sheet-live.js';
import { snapshotSheet, restoreSheet, bindComposition } from './sheet-dom.js';
import { syncTideCues } from './events.js';
import { coreActions, lifecycleMethods } from './app-lifecycle.js';
const SHEET_MODULES = { settings, chart, forecast, quartermaster, log: logbook, tidebook, radio };
const DIALOG_MODULES = { crate, catch: catchUI, session, radioDiscard: radioConfirm };
const PREF_KEYS = ['sound', 'ambient', 'captions', 'haptics', 'reduceMotion', 'reducedVisuals', 'leftHanded', 'reelMode', 'stick', 'textSize', 'highContrast', 'quality', 'onscreen'];
export function createApp({ root, data, seedOverride = null, debug = false }) {
  const app = {
    root, data, debug, seedOverride, layout: 'phone', device: 'phone',
    prefs: loadPrefs(), callSign: '', orientation: { mask: 0, skipped: false },
    screen: 'boot', sheet: null, dialog: null, client: null, view: null, adapter: null,
    ui: { callEdit: false, callDraft: '', callErr: '', focusCall: false, radioDraft: '', radioPending: '', radioErr: '', tbDraft: null, tbReview: false, tbResult: null, crateSel: null, chartSel: null, chartZoom: 1, logFilter: 'all' },
    fx: [], toasts: [], toastCurrent: null, pendingCards: [], feed: [],
  };
  Object.assign(app, lifecycleMethods(), makeMethods());
  app.sound = createSound(); app.sound.setPrefs(app.prefs); app.hudEls = null;
  app.actions = Object.assign({}, join.actions, settings.actions, chart.actions, forecast.actions || {}, quartermaster.actions, logbook.actions, tidebook.actions, radio.actions, crate.actions, catchUI.actions, session.actions, coreActions());
  return app;
}
function makeMethods() {
  return {
    // ── boot & watch lifecycle ─────────────────────────────────────────
    // ── transient UI helpers ───────────────────────────────────────────
    sfx(name) { this.sound.play(name); if (this.prefs.captions && name !== 'soft') { const txt = captionText(name); if (txt) this.caption = { text: txt, until: performance.now() + 1900 }; } },
    haptic(name) { this.sound.haptic(name); },
    addFx(kind, x, y, scale = 1) {
      this.fx.push({ kind, x, y, scale, at: performance.now() });
      if (this.fx.length > 80) this.fx.shift();
    },
    toast(text, kind = '') {
      if (!text) return;
      this.toasts.push({ text: String(text), kind, dur: kind === 'error' ? 4500 : 3000 });
      if (this.toasts.length > 4) this.toasts.splice(0, this.toasts.length - 4);
      this.pumpToast(performance.now());
    },
    pumpToast(now) {
      if (this.toastCurrent) return;
      const t = this.toasts.shift();
      if (!t) { if (this.toastLayer.__html !== '') { this.toastLayer.innerHTML = ''; this.toastLayer.__html = ''; } return; }
      this.toastCurrent = { ...t, until: now + t.dur };
      const html = `<div class="toast ${t.kind ? 'is-' + t.kind : ''}">${esc(t.text)}</div>`;
      this.toastLayer.innerHTML = html; this.toastLayer.__html = html;
    },
    tickToast(now) {
      if (this.toastCurrent && now >= this.toastCurrent.until) { this.toastCurrent = null; this.pumpToast(now); }
    },
    markStep(idx) {
      const bit = 1 << idx;
      if (this.orientation.mask & bit) return;
      this.orientation.mask |= bit;
      saveOrientation(this.orientation);
    },
    skipTips() {
      this.orientation.skipped = true; saveOrientation(this.orientation);
      this.hint = null; this.hintKey = ''; this.hintAnnounceKey = '';
      announce('Tips skipped. How to play stays in Settings and Help.');
      this.invalidate('skip-tips');
    },
    replayTips() {
      this.orientation.mask = 0; this.orientation.skipped = false; saveOrientation(this.orientation);
      this.hintKey = ''; this.hintAnnounceKey = '';
      this.closeSheet();
      announce('Tips restarted.');
      this.invalidate('replay-tips');
    },
    showRibbon(data, special = false, ms = 2200, deferred = false) {
      this.ribbon = { data, special, deferred, until: performance.now() + ms };
      this.invalidate('ribbon');
    },
    expandRibbon() {
      if (!this.ribbon) return;
      const r = this.ribbon; this.ribbon = null;
      const i = this.pendingCards.indexOf(r.data); if (i >= 0) this.pendingCards.splice(i, 1);
      this.openCatchCard(r.data, r.special);
    },
    openCatchCard(data, special = false) {
      this.ribbon = null;
      this.openDialog('catch', { data, special });
    },
    flushPendingCards() {
      if (!this.pendingCards.length || this.dialog || this.sheet || this.client.fight) return;
      const ph = this.view.phase;
      if (ph === 'lastcall' || ph === 'hush') return;
      const d = this.pendingCards.shift();
      this.ribbon = null;
      this.openCatchCard(d, true);
    },
    // ── overlays (one L3/L4 at a time) ─────────────────────────────────
    openSheet(kind, opts = {}) {
      if (!SHEET_MODULES[kind]) return;
      if (this.screen === 'world' && this.client.fight) return;
      if (this.dialog) return;
      if (this.screen !== 'world' && !(this.screen === 'join' && kind === 'settings')) return;
      this.closeTransientInput();
      this.client.cancelCourse(true);
      this.client.setMove(0, 0);
      this.client.clearPin();
      const v = this.view;
      if (kind === 'chart') {
        const near = hud.nearestStation(v, this.data.atolls);
        this.sheet = { kind, sel: opts.atoll != null ? Number(opts.atoll) : (near.index), zoom: 1, panX: 0, panY: 0 };
      } else if (kind === 'settings') {
        this.sheet = { kind, help: opts.help === '1' || opts.help === true || opts.help === 'true', fromJoin: this.screen === 'join' };
      } else if (kind === 'quartermaster') {
        const tab = ['sell', 'launches', 'crates', 'gear'].includes(opts.tab) ? opts.tab : 'sell';
        this.lastSell = null; this.lastBought = null; this.lastKept = null;
        this.sheet = { kind, tab };
      } else if (kind === 'log') {
        const tab = ['titans', 'sealife', 'tidebook', 'stations'].includes(opts.tab) ? opts.tab : 'titans';
        this.sheet = { kind, tab };
      } else if (kind === 'tidebook') {
        const slip = v.tidebook.slip && v.tidebook.slip.period === v.period ? v.tidebook.slip : null;
        if (!this.ui.tbDraft) this.ui.tbDraft = slip ? { atoll: slip.atoll, stake: slip.stake } : { atoll: null, stake: 0 };
        else if (slip) this.ui.tbDraft = { atoll: slip.atoll, stake: slip.stake };
        this.ui.tbEdit = false; this.ui.tbReview = false; this.ui.tbResult = null; this.tideResult = null;
        this.sheet = { kind };
      } else if (kind === 'radio') {
        this.sheet = { kind, filter: 'all' };
      } else {
        this.sheet = { kind };
      }
      this._sheetFresh = true;
      this._sheetOpener = document.activeElement && this.root.contains(document.activeElement) ? document.activeElement : null;
      this.overlayRoot.inert = false;
      if (kind === 'tidebook') this.client.glance(); else if (kind === 'log') this.client.requestStandings();
      this.invalidate('open-sheet');
    },
    closeSheet(force = false) {
      if (!this.sheet) return;
      if (!force && this.sheet.kind === 'radio' && (this.ui.radioDraft || '').trim() && (this.ui.radioDraft || '').trim() !== this.ui.radioPending) { if (!this.dialog) this.openDialog('radioDiscard'); return; }
      const closedKind = this.sheet.kind;
      this.sheet = null; this._sheetFresh = false;
      if (closedKind === 'radio') { this.ui.radioDraft = ''; this.ui.radioPending = ''; this.ui.radioErr = ''; }
      if (closedKind === 'tidebook' && hintStepIndex(this) === 4) this.markStep(4);
      this.renderSheet();
      this.updateHudOverlays();
      this.applyInert();
      this.restoreSheetFocus();
      this.invalidate('close-sheet');
    },
    restoreSheetFocus() {
      const op = this._sheetOpener;
      this._sheetOpener = null;
      if (op && document.contains(op) && !op.disabled && !op.closest('[inert]')) { try { op.focus({ preventScroll: true }); return; } catch (e) { /* noop */ } }
      const primary = this.hudRoot.querySelector('[data-hud="primary"]');
      if (primary && !primary.disabled) { try { primary.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
    },
    openDialog(kind, data = {}) {
      if (!DIALOG_MODULES[kind]) return;
      this.closeTransientInput();
      if (kind === 'crate') this.ui.crateSel = null;
      this.dialog = { kind, ...data };
      this._dialogFresh = true;
      this._dialogAt = performance.now();
      this._dialogOpener = document.activeElement && this.root.contains(document.activeElement) ? document.activeElement : null;
      this.dialogRoot.inert = false;
      this.invalidate('open-dialog');
    },
    closeDialog(force = false) {
      if (!this.dialog) return;
      const kind = this.dialog.kind;
      if ((kind === 'crate' || kind === 'session') && !force) return;
      if (kind === 'catch' && !force && performance.now() - (this._dialogAt || 0) < 150) return;
      this.dialog = null; this._dialogFresh = false;
      this.renderDialog();
      this.applyInert();
      this.invalidate('close-dialog');
      if (kind === 'catch') this.flushPendingCards();
      if (!this.dialog) this.restoreDialogFocus();
    },
    restoreDialogFocus() {
      if (this.dialog) return;
      const op = this._dialogOpener; this._dialogOpener = null;
      if (this.sheet) {
        this.focusSheetStart(this.overlayRoot);
        const inp = this.overlayRoot.querySelector('[data-field="radio"]');
        if (inp) { try { inp.focus({ preventScroll: true }); return; } catch (e) { /* noop */ } }
        return;
      }
      if (op && document.contains(op) && !op.closest('[inert]')) { try { op.focus({ preventScroll: true }); return; } catch (e) { /* noop */ } }
      const primary = this.hudRoot.querySelector('[data-hud="primary"]');
      if (primary && !primary.disabled) { try { primary.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
    },
    // ── render hosts ───────────────────────────────────────────────────
    renderSheet() {
      const host = this.overlayRoot;
      if (!this.sheet) {
        if (host.__html !== '') { host.innerHTML = ''; host.__html = ''; }
        return;
      }
      const mod = SHEET_MODULES[this.sheet.kind];
      if (!mod || this._composing) return;
      const fresh = this._sheetFresh;
      const token = fresh ? null : captureFocus(host);
      const prevScroll = host.querySelector('.paper-scroll');
      const scrollTop = fresh ? 0 : (prevScroll ? prevScroll.scrollTop : 0);
      let html = '';
      try { html = mod.render(this, this.sheet) || ''; } catch (e) { console.error('sheet render failed', this.sheet.kind, e); html = ''; }
      if (host.__html !== html) { const details = fresh ? null : snapshotSheet(host); host.innerHTML = html; host.__html = html; restoreSheet(host, details); }
      if (!fresh) { const sc = host.querySelector('.paper-scroll'); if (sc) sc.scrollTop = scrollTop; }
      if (mod.afterRender) { try { mod.afterRender(this, host); } catch (e) { console.error(e); } }
      if (fresh) { this._sheetFresh = false; this.focusSheetStart(host); }
      else if (token) restoreFocus(host, token);
      this.updateScrollCues(host);
    },
    focusSheetStart(host) {
      const el = host.querySelector('[data-fkey="sheet-title"]') || host.querySelector('[data-autofocus]') || host.querySelector('.sheet button, .rail button, .page-full button');
      if (el) { try { el.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
    },
    renderDialog() {
      const host = this.dialogRoot;
      if (!this.dialog) { if (host.__html !== '') { host.innerHTML = ''; host.__html = ''; } return; }
      const mod = DIALOG_MODULES[this.dialog.kind];
      if (!mod || this._composing) return;
      const fresh = this._dialogFresh;
      const token = fresh ? null : captureFocus(host);
      let html = '';
      try { html = mod.render(this, this.dialog) || ''; } catch (e) { console.error('dialog render failed', this.dialog.kind, e); html = ''; }
      if (host.__html !== html) { const details = fresh ? null : snapshotSheet(host); host.innerHTML = html; host.__html = html; restoreSheet(host, details); }
      if (fresh) {
        this._dialogFresh = false;
        const el = host.querySelector('[data-autofocus]') || host.querySelector('[data-fkey="dialog-title"]') || host.querySelector('.sess-card button, .pick-card, .catch-card button');
        if (el) { try { el.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
      } else if (token) restoreFocus(host, token);
    },
    updateHudOverlays() { if (this.screen !== 'world' || !this.hudEls) return; hud.setHudOverlays(this, renderHudOverlays(this, performance.now())); },
    applyInert() {
      const modalSheet = !!(this.sheet || this.dialog);
      if (this.hudRoot) this.hudRoot.inert = modalSheet;
      if (this.overlayRoot) this.overlayRoot.inert = !!this.dialog;
      if (this.joinLayer) this.joinLayer.inert = this.screen === 'join' && modalSheet;
    },
    updateScrollCues(host = this.root) {
      if (!host) return;
      const wraps = host.querySelectorAll('.sheet-body-wrap, .rail-body-wrap');
      wraps.forEach((wrap) => {
        const body = wrap.querySelector('.sheet-body, .rail-body');
        if (!body) return;
        const over = body.scrollHeight > body.clientHeight + 3;
        wrap.classList.toggle('has-overflow', over);
        const atEnd = !over || body.scrollTop + body.clientHeight >= body.scrollHeight - 6;
        wrap.classList.toggle('at-end', atEnd);
      });
    },
    updateSheetClock() { patchSheetClock(this); },
    // ── hint / onboarding ──────────────────────────────────────────────
    refreshHint() { return refreshHintFor(this); },
    checkProximity() {
      if (this.screen !== 'world' || !this.view) return;
      const mask = this.orientation.mask || 0;
      if ((mask & 3) === 3 && !(mask & 4)) {
        const d = Math.hypot(this.view.player.x - this.view.hotspot.x, this.view.player.y - this.view.hotspot.y);
        if (d <= this.data.gameplay.world.hotspotRadius + 40) { this.markStep(2); this.hintKey = ''; }
      }
      if (!(mask & 2)) {
        // no-op: catch step completes on S_CAUGHT
      }
    },
    // ── input plumbing ────────────────────────────────────────────────
    closeTransientInput() {
      if (this.input) this.input.clearAll();
      if (this.client) this.client.pendingAutoCast = null;
    },
    primaryTap() {
      if (this.screen !== 'world' || this.sheet || this.dialog) return;
      const fv = this.client.getFightView();
      if (fv) {
        if (this.client.tagReady) { this.client.tag(); return; }
        if (this.prefs.reelMode === 'toggle' && !fv.localDone) { this.client.setReelDown(!this.client.reelDown); }
        return;
      }
      const pi = hud.primaryInfo(this);
      if (pi.disabled) return;
      this.performPrimary(pi);
    },
    performPrimary(pi = hud.primaryInfo(this)) {
      const c = this.client, v = this.view, p = v.player;
      switch (pi.act) {
        case 'cast': {
          const hs = v.hotspot, world = this.data.gameplay.world;
          const toX = hs.x - p.x, toY = hs.y - p.y, toL = Math.hypot(toX, toY);
          const wakeLive = v.periodTick < (world.wakeCloseTick ?? this.data.gameplay.tidebook.lockTick) && !p.taggedThisPeriod && toL <= (world.wakeCastRadius ?? hs.radius) + world.castRange;
          const len = Math.hypot(this.aimX || 0, this.aimY || 0);
          const dx = wakeLive ? (toL > 0.01 ? toX / toL : (p.dirX || 1)) : (len > 0.01 ? this.aimX / len : (p.dirX || 1));
          const dy = wakeLive ? (toL > 0.01 ? toY / toL : (p.dirY || 0)) : (len > 0.01 ? this.aimY / len : (p.dirY || 0));
          const step = wakeLive ? Math.max(24, Math.min(world.castRange, toL || 60)) : 70;
          c.castAt(p.x + dx * step, p.y + dy * step);
          break;
        }
        case 'reel-in': c.reelIn(); break;
        case 'hook': c.hook(); break;
        case 'tag': if (c.tagReady) c.tag(); break;
        case 'dock': this.openSheet('quartermaster', { tab: 'sell' }); break;
        case 'course': {
          const pin = pi.dest ? null : c.pin;
          if (pin) {
            c.setCoursePoint(pin.x, pin.y); c.clearPin();
            this.toast('Course set — sailing to pinned water.');
          } else {
            const near = pi.dest || hud.nearestStation(v, this.data.atolls);
            c.setCourseAtoll(near.index);
            this.toast(`Course set — sailing to ${near.atoll.name}.`);
          }
          this.invalidate('course');
          break;
        }
        default: break;
      }
    },
    tapWater(wx, wy) {
      if (this.screen !== 'world' || this.sheet || this.dialog) return;
      const c = this.client, v = this.view, p = v.player;
      if (this.client.fight) return;
      const size = this.data.gameplay.world.size ?? 10000; wx = clamp(wx, 0, size); wy = clamp(wy, 0, size);
      this.aimX = wx - p.x; this.aimY = wy - p.y;
      if (v.cast && v.cast.biting) { c.hook(); return; }
      if (v.cast) return;
      const dist = Math.hypot(wx - p.x, wy - p.y);
      if (p.moving || dist > this.data.gameplay.world.castRange) {
        c.setApproachCast(wx, wy);
        this.invalidate('course');
        return;
      }
      c.castAt(wx, wy);
    },
    // ── global listeners ──────────────────────────────────────────────
    bindGlobal() {
      this.hudRoot = $('#hud');
      this.overlayRoot = $('#overlay-root');
      this.dialogRoot = $('#dialog-root');
      this.toastLayer = $('#toast-layer');
      this.joinLayer = $('#join-layer');
      this.bootLayer = $('#boot-layer');
      let lastW = window.innerWidth, lastH = window.innerHeight;
      window.addEventListener('resize', () => {
        if (window.innerWidth === lastW && window.innerHeight === lastH) return;
        lastW = window.innerWidth; lastH = window.innerHeight;
        this.updateLayout(false);
        if (this.screen === 'world') { this.updateScrollCues(); this.invalidate('resize'); }
      });
      window.addEventListener('orientationchange', () => { this.clearAllInput(); });
      this.root.addEventListener('pointerdown', () => { if (!this.sound.unlocked) { this.sound.unlock(); this.sound.setPrefs(this.prefs); } }, { capture: true, passive: true });
      window.addEventListener('keydown', (e) => { if (!this.sound.unlocked) { this.sound.unlock(); this.sound.setPrefs(this.prefs); } }, { capture: true });
      this.root.addEventListener('click', (e) => this.onClick(e));
      this.root.addEventListener('input', (e) => this.onInput(e));
      bindComposition(this, this.root);
      this.root.addEventListener('scroll', (e) => { if (e.target && e.target.matches && e.target.matches('.paper-scroll')) this.updateScrollCues(e.target.closest('.sheet-body-wrap, .rail-body-wrap') ? e.target.closest('.sheet-body-wrap, .rail-body-wrap').parentElement : this.root); }, true);
      window.addEventListener('keydown', (e) => this.onGlobalKeyDown(e));
      window.addEventListener('keyup', (e) => { if (this.input) this.input.onKeyUp(e); });
      window.addEventListener('blur', () => this.clearAllInput());
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) { this.clearAllInput(); this.sound.suspend(); }
        else { this.sound.resume(); }
      });
      this.root.addEventListener('contextmenu', (e) => { if (e.target && e.target.id === 'world') e.preventDefault(); });
    },
    clearAllInput() { if (this.input) this.input.clearAll(); if (this.client) { this.client.setReelDown(false); this.client.pendingAutoCast = null; if (this.client.fight) { /* releases on next step */ } } },
    onClick(e) {
      const el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!el || !this.root.contains(el)) return;
      const act = el.dataset.act;
      if (!act) return;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') { e.preventDefault(); return; }
      if (act === 'primary') { return; } // handled by pointer/keyboard
      this.runAction(act, el, e);
    },
    runAction(act, el, e) {
      const fn = this.actions[act];
      if (!fn) return;
      try { fn(this, el, e); } catch (err) { console.error('action failed', act, err); }
      if (this.screen === 'world') this.invalidate('action:' + act);
    },
    onInput(e) {
      const t = e.target;
      if (!t || !t.dataset) return;
      if (t.dataset.field === 'radio') {
        this.ui.radioDraft = t.value; this.ui.radioErr = '';
        const bytes = new TextEncoder().encode(t.value).length;
        const over = bytes > 120;
        const counter = this.root.querySelector('[data-counter="radio"]');
        if (counter) { counter.textContent = `${bytes}/120 bytes`; counter.classList.toggle('is-over', over); }
        const err = this.root.querySelector('[data-err="radio"]'); if (err) err.remove();
        t.setAttribute('aria-invalid', over ? 'true' : 'false');
        const send = this.root.querySelector('[data-act="radio-send"]');
        if (send) send.disabled = over || !t.value.trim() || Math.ceil(((this.view.chatReadyTick || 0) - this.view.tick) / 20) > 0 || (this.client && this.client.chat && this.client.chat.length >= 120) || !!this.ui.radioPending;
      } else if (t.dataset.field === 'callsign') {
        this.ui.callDraft = t.value;
        if (this.ui.callErr) {
          this.ui.callErr = '';
          t.setAttribute('aria-invalid', 'false');
          const err = t.closest('.call-edit') && t.closest('.call-edit').querySelector('.field-err');
          if (err) err.remove();
        }
      }
    },
    onGlobalKeyDown(e) {
      // Tab trap first
      if (e.key === 'Tab') {
        const host = this.dialog ? this.dialogRoot : (this.sheet ? this.overlayRoot : null);
        if (host) { if (trapTab(e, host)) return; }
      }
      if (e.key === 'Escape') {
        if (this.dialog) {
          if (this.dialog.kind === 'catch') { e.preventDefault(); this.closeDialog(false); }
          else if (this.dialog.kind === 'radioDiscard') { e.preventDefault(); this.closeDialog(true); }
          return;
        }
        if (this.sheet) {
          e.preventDefault();
          if (this.sheet.kind === 'settings' && this.screen !== 'world') { this.closeSheet(); return; }
          this.closeSheet(); return;
        }
        return;
      }
      // Enter in radio input (a sheet) or callsign input must work before modal guards.
      const t = e.target;
      if (t && t.dataset && t.dataset.field === 'callsign' && e.key === 'Enter') { e.preventDefault(); if (!e.repeat) this.runAction('join-use', t, e); return; }
      if (t && t.dataset && t.dataset.field === 'radio' && e.key === 'Enter') { e.preventDefault(); if (!e.repeat) this.runAction('radio-send', t, e); return; }
      if (this.dialog || this.sheet) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (this.input) this.input.onKeyDown(e);
    },
    // ── debug-friendly invalidate & pulse ──────────────────────────────
    invalidate(reason) {
      if (!this.client) return;
      this.view = this.client.view;
      if (this.screen === 'boot') return;
      if (this.screen === 'join') {
        const html = join.render(this);
        if (this.joinLayer.__html !== html) { this.joinLayer.innerHTML = html; this.joinLayer.__html = html; }
        join.afterRender(this, this.joinLayer);
        this.renderSheet();
        this.applyInert();
        return;
      }
      if (this.screen !== 'world') return;
      this.refreshHint(performance.now()); hud.update(this);
      this.renderSheet();
      this.renderDialog();
      this.updateHudOverlays();
      this.applyInert();
      this.updateSheetClock();
      this.updateScrollCues(this.overlayRoot);
      this.updateScrollCues(this.dialogRoot);
      if (reason === 'enter-world') { this._lastHudAt = performance.now(); }
    },
    onLocalEvent(ev) {
      if (ev.type === 'L_COURSE_DONE') this.toast(`Course complete — ${ev.course.label}.`);
      if (ev.type === 'L_COURSE_CANCELLED') this.invalidate('course-cancel');
    },
    pulse(now = performance.now()) {
      if (!this.client) return;
      this.view = this.client.view;
      if (this.screen !== 'world') { this.tickToast(now); return; }
      let overlayDirty = false;
      if (this.ribbon && now >= this.ribbon.until) { this.ribbon = null; overlayDirty = true; }
      if (this.tagCard && now >= this.tagCard.until) { this.tagReceipt = { data: this.tagCard.data, until: now + 4000 }; this.tagCard = null; overlayDirty = true; }
      if (this.tagReceipt && now >= this.tagReceipt.until) { this.tagReceipt = null; overlayDirty = true; }
      if (this.settleRibbon && now >= this.settleRibbon.until) { this.settleRibbon = null; overlayDirty = true; }
      if (this.caption && now >= this.caption.until) { this.caption = null; overlayDirty = true; }
      if (this.turnBanner && now >= this.turnBanner.until) { this.turnBanner = null; overlayDirty = true; }
      if (this.pendingTurnAnnounce && now >= this.pendingTurnAnnounce.due) { const p = this.pendingTurnAnnounce; this.pendingTurnAnnounce = null; announce(p.text); }
      if (this.toastCurrent || this.toasts.length) this.tickToast(now);
      this.checkProximity();
      if (now - this._lastHintAt > 70) { this._lastHintAt = now; if (this.refreshHint(now)) overlayDirty = true; }
      if (now - this._lastHudAt > 100) { this._lastHudAt = now; hud.update(this); }
      if (now - (this._lastSheetAt || 0) >= 1000) { this._lastSheetAt = now; this.updateSheetClock(); this.updateScrollCues(this.overlayRoot); }
      const fv = this.client.getFightView();
      syncTideCues(this, fv);
      hud.updateFightUi(this, fv);
      if (this.pendingCards.length) this.flushPendingCards();
      if (overlayDirty) this.updateHudOverlays();
      if (this.fx.length && now - this.fx[0].at > 1600) {
        while (this.fx.length && now - this.fx[0].at > 1600) this.fx.shift();
      }
    },
  };
}