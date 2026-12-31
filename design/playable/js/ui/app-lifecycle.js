// App lifecycle, boot flow, preferences and core actions (mixed into app.js).
import { createLocalAdapter } from '../sim/adapter.local.js';
import { createWsAdapter } from '../sim/adapter.ws.js';
import { createGameClient } from '../client.js';
import { savePrefs, loadCallSign, saveCallSign, loadOrientation, saveOrientation, sanitizeCallSign } from '../store.js';
import { announce, remifyFontSizes } from './dom.js';
import * as hud from './hud.js';
import { travelPillInfo } from './hud-travel.js';
import { renderBoot } from './boot.js';
import * as join from './join.js';
import { handleSimEvent } from './events.js';

const PREF_KEYS = ['sound', 'ambient', 'captions', 'haptics', 'reduceMotion', 'reducedVisuals', 'leftHanded', 'reelMode', 'stick', 'textSize', 'highContrast', 'quality', 'onscreen'];

export function coreActions() {
  return {
    open: (app, el) => app.openSheet(el.dataset.sheet, { ...el.dataset }),
    'close-sheet': (app) => app.closeSheet(),
    'close-dialog': (app) => app.closeDialog(false),
    'toggle-sound': (app) => app.togglePref('sound'),
    describe: (app) => app.describe(),
    dredge: (app) => { if (!app.client.fight) app.client.dredge(); },
    'skip-tips': (app) => app.skipTips(),
    'hint-open': (app, el) => app.openSheet(el.dataset.sheet, {}),
    'ribbon-expand': (app) => app.expandRibbon(),
    'dismiss-tag': (app) => { app.tagCard = null; app.invalidate(); },
    'open-tag-log': (app) => { app.tagCard = null; app.tagReceipt = null; app.openSheet('log', { tab: 'titans' }); },
    'sail-wake': (app) => {
      const hs = app.view.hotspot, world = app.data.gameplay.world;
      const wakeCastRadius = hs.wakeCastRadius ?? world.wakeCastRadius ?? hs.radius ?? 200;
      app.client.setCoursePoint(hs.x, hs.y, { stop: Math.max(80, wakeCastRadius - 20), label: 'the Wake' });
      app.toast('Course set — sailing to the Wake.');
    },
    'sail-dock': (app) => {
      const near = hud.nearestStation(app.view, app.data.atolls);
      app.client.setCourseAtoll(near.index);
      app.toast(`Course set — sailing to ${near.atoll.name}.`);
    },
    'sail-likely': (app) => {
      const info = travelPillInfo(app);
      if (info.dest == null) return;
      app.client.setCourseAtoll(info.dest);
      app.toast(`Course set — sailing to ${app.data.atolls[info.dest].name}.`);
    },
    'cancel-course': (app) => app.client.cancelCourse(),
    'replay-tips': (app) => app.replayTips(),
    'leave-watch': (app) => app.openDialog('session'),
    'session-fresh': (app) => app.startFreshWatch(),
    'session-cancel': (app) => app.closeDialog(true),
    'retry-boot': () => window.location.reload(),
    'reconnect-ws': (app) => app.reconnectWatch(),
  };
}

export function lifecycleMethods() {
  return {
async init() {
      this.callSign = loadCallSign(this.data.gameplay.callsign.default);
      this.orientation = loadOrientation();
      remifyFontSizes();
      this.applyPrefs();
      this.updateLayout(true);
      this.bindGlobal();
      this.input = (await import('./input.js')).createInput(this);
      this.showBoot();
      const started = performance.now();
      await Promise.race([
        (document.fonts && document.fonts.ready) || Promise.resolve(),
        new Promise((r) => setTimeout(r, 500)),
      ]);
      const wait = Math.max(0, 380 - (performance.now() - started));
      if (wait) await new Promise((r) => setTimeout(r, wait));
      if (this.screen === 'boot') { this.startWatch(this.pickSeed()); this.showJoin(); }
      this.sound.setPrefs(this.prefs);
    },
    pickSeed() {
      if (this.seedOverride != null) return this.seedOverride;
      return this.data.gameplay.demoSeed;
    },
    randomSeed() {
      try { const a = new Uint32Array(1); crypto.getRandomValues(a); return (a[0] % 900000000) + 1; } catch (e) { return (Date.now() % 900000000) + 1; }
    },
    startWatch(seed) {
      if (this.client) this.client.unsubscribe && this.client.unsubscribe();
      if (this.adapter && this.adapter.close) this.adapter.close();
      this.adapter = this.serverUrl
        ? createWsAdapter({ url: this.serverUrl, data: this.data, callSign: this.callSign })
        : createLocalAdapter({ seed, data: this.data, callSign: this.callSign, dev: !!this.debug });
      this.client = createGameClient({ adapter: this.adapter, data: this.data, callSign: this.callSign });
      this.view = this.client.view;
      this.client.reelMode = this.prefs.reelMode;
      this.client.subscribe((ev) => {
        if (ev && ev.type === 'S_REJECT' && ev.op === 'WS' && this.serverUrl) { this.showReconnect(); return; }
        if (ev && typeof ev.type === 'string' && ev.type.startsWith('L_')) this.onLocalEvent(ev);
        else handleSimEvent(this, ev);
      });
      this.orientation = loadOrientation();
      this.ui = { ...this.ui, radioDraft: '', radioPending: '', radioErr: '', tbDraft: null, tbReview: false, tbEdit: false, tbResult: null, crateSel: null, callEdit: false, callDraft: '', callErr: '', logFilter: 'all', chartSel: null, chartZoom: 1, _radioSeen: 0, _radioFresh: false };
      this.fx = []; this.toasts = []; this.toastCurrent = null; this.pendingCards = []; this.feed = [];
      if (this.toastLayer) { this.toastLayer.innerHTML = ''; this.toastLayer.__html = ''; }
      this.sheet = null; this.dialog = null; this.ribbon = null; this.tagCard = null; this.tagReceipt = null;
      this.turnBanner = null; this.settleRibbon = null; this.pendingTurnAnnounce = null; this.lastFeedLine = null;
      this.hint = null; this.hintKey = ''; this.hintAnnounceKey = ''; this.caption = null; this.lastSlip = null; this.lastSell = null; this.lastBought = null; this.lastKept = null; this.glance = null; this.tideResult = null;
      this._lastHudAt = 0; this._lastHintAt = 0; this._sheetFresh = false; this._dialogFresh = false;
    },
    showReconnect() {
      if (!this.bootLayer) return;
      this._watchToken = (this._watchToken || 0) + 1;
      this.screen = 'reconnect';
      this.sheet = null;
      this.dialog = null;
      if (this.dialogRoot) { this.dialogRoot.innerHTML = ''; this.dialogRoot.__html = ''; }
      if (this.overlayRoot) { this.overlayRoot.innerHTML = ''; this.overlayRoot.__html = ''; }
      const html = `<div class="scene scene--load" data-device="${this.device || 'phone'}">
        <div class="load-shade"></div>
        <div class="load-error-card almanac" role="alertdialog" aria-modal="true" aria-labelledby="reconnect-title">
          <div class="err-glyph">!</div>
          <div class="kicker">Station One · Tide desk</div>
          <h2 id="reconnect-title">Lost the line to Station One.</h2>
          <p>The tide link dropped. Reconnect to keep watching, or play offline.</p>
          <div class="load-error-actions">
            <button type="button" class="btn btn--primary btn--lg" data-act="reconnect-ws">Reconnect</button>
            <a class="btn btn--lg" href="?local=1">Play offline</a>
          </div>
        </div>
      </div>`;
      this.bootLayer.innerHTML = html; this.bootLayer.__html = html;
      if (this.applyInert) this.applyInert();
      if (this.hudRoot) this.hudRoot.inert = true;
      if (this.overlayRoot) this.overlayRoot.inert = true;
      if (this.dialogRoot) this.dialogRoot.inert = true;
      if (this.joinLayer) this.joinLayer.inert = true;
      this.bootLayer.inert = false;
      const btn = this.bootLayer.querySelector && this.bootLayer.querySelector('[data-act="reconnect-ws"]');
      if (btn && btn.focus) btn.focus();
    },
    showBoot() {
      this.screen = 'boot';
      this.joinLayer.innerHTML = ''; this.joinLayer.__html = '';
      this.bootLayer.innerHTML = renderBoot(); this.bootLayer.__html = renderBoot();
      this.hudRoot.innerHTML = ''; this.hudEls = null;
      this.overlayRoot.innerHTML = ''; this.overlayRoot.__html = '';
      this.dialogRoot.innerHTML = ''; this.dialogRoot.__html = '';
    },
    showJoin() {
      this.screen = 'join';
      this.bootLayer.innerHTML = ''; this.bootLayer.__html = '';
      this.sheet = null; this.dialog = null;
      this.hudRoot.innerHTML = ''; this.hudEls = null;
      this.overlayRoot.innerHTML = ''; this.overlayRoot.__html = '';
      this.dialogRoot.innerHTML = ''; this.dialogRoot.__html = '';
      const html = join.render(this);
      this.joinLayer.innerHTML = html; this.joinLayer.__html = html;
      join.afterRender(this, this.joinLayer);
      this.updateLayout(false);
    },
    startJoin() {
      this.sound.unlock();
      const v = sanitizeCallSign(this.callSign) || this.data.gameplay.callsign.default;
      this.callSign = v; saveCallSign(v);
      this.client.callSign = v;
      this.client.join();
      if (this.screen === 'join') this.enterWorld();
    },
    enterWorld() {
      if (this.screen === 'world') return;
      this.screen = 'world';
      this.bootLayer.innerHTML = ''; this.bootLayer.__html = '';
      this.joinLayer.innerHTML = ''; this.joinLayer.__html = '';
      this.closeTransientInput();
      this.updateLayout(true);
      this.lastFeedLine = this.client.lastFeedLine;
      this._lastHintAt = 0;
      this.invalidate('enter-world');
    },
    startFreshWatch() {
      this.dialog = null; this._dialogFresh = false;
      this.sound.unlock();
      this.screen = 'boot';
      this.overlayRoot.innerHTML = ''; this.overlayRoot.__html = '';
      this.dialogRoot.innerHTML = ''; this.dialogRoot.__html = '';
      this.hudRoot.innerHTML = ''; this.hudEls = null;
      this.bootLayer.innerHTML = renderBoot(); this.bootLayer.__html = this.bootLayer.innerHTML;
      this.joinLayer.innerHTML = ''; this.joinLayer.__html = '';
      const seed = this.seedOverride != null ? this.seedOverride : this.randomSeed();
      this.startWatch(seed);
      this.startJoin();
      const token = (this._watchToken = (this._watchToken || 0) + 1);
      window.setTimeout(() => { if (this._watchToken === token && this.screen === 'boot') this.enterWorld(); }, 320);
    },
    reconnectWatch() {
      if (this.bootLayer) { this.bootLayer.innerHTML = ''; this.bootLayer.__html = ''; this.bootLayer.inert = false; }
      if (this.dialogRoot) this.dialogRoot.inert = false;
      this.screen = 'join';
      this.startWatch(this.pickSeed());
      this.startJoin();
    },

    // ── layout, prefs, sound ───────────────────────────────────────────
    updateLayout(force) {
      const W = window.innerWidth, H = window.innerHeight;
      const layout = (W >= 1024 && H >= 600) ? 'desktop' : 'phone';
      const device = layout === 'desktop' ? 'desktop' : ((W < 720 || H < 500) ? 'phone' : 'tablet');
      const changed = layout !== this.layout || device !== this.device;
      this.layout = layout; this.device = device; this.width = W; this.height = H;
      this.root.dataset.device = device;
      this.root.classList.toggle('screen--narrow', W < 360);
      this.root.classList.toggle('screen--landscape', W > H && H < 560);
      this.root.classList.toggle('screen--short', H < 640 && W <= H);
      if (force || changed) {
        if (changed && this.screen === 'world' && this.client && this.input) this.closeTransientInput();
        if (this.screen === 'world' && this.client) this.mountHud();
        if (this.screen === 'join') { const html = join.render(this); if (this.joinLayer.__html !== html) { this.joinLayer.innerHTML = html; this.joinLayer.__html = html; } }
      }
    },
    mountHud() {
      if (!this.hudRoot) return;
      hud.mountHud(this, this.hudRoot);
      hud.update(this);
    },
    applyPrefs() {
      const p = this.prefs;
      this.root.dataset.text = p.textSize;
      document.documentElement.dataset.text = p.textSize;
      this.root.dataset.hand = p.leftHanded ? 'left' : 'right';
      this.root.dataset.contrast = p.highContrast ? 'high' : 'normal';
      this.root.dataset.quality = p.quality;
      this.root.dataset.captions = p.captions ? 'on' : 'off';
      this.root.dataset.onscreen = p.onscreen ? '1' : '0';
      if (!p.captions) this.caption = null;
      document.documentElement.dataset.motion = p.reduceMotion ? 'reduce' : 'normal';
      document.documentElement.dataset.visuals = p.reducedVisuals ? 'reduce' : 'normal';
      document.documentElement.dataset.hand = p.leftHanded ? 'left' : 'right';
      this.sound.setPrefs(p);
      if (this.client) { this.client.reelMode = p.reelMode; }
    },
    togglePref(key) {
      if (!PREF_KEYS.includes(key)) return;
      if (key === 'haptics' && !(typeof navigator !== 'undefined' && 'vibrate' in navigator)) return;
      this.prefs[key] = !this.prefs[key];
      this.commitPrefs(key);
    },
    setPref(key, value) {
      if (!PREF_KEYS.includes(key)) return;
      this.prefs[key] = value;
      this.commitPrefs(key);
    },
    commitPrefs(changed) {
      savePrefs(this.prefs);
      this.applyPrefs();
      if (changed) announce(`${labelOfPref(changed)}: ${prefLabel(this.prefs[changed])}.`);
      this.invalidate('prefs');
    },
    describe() {
      hud.updateWorldSummary(this);
      const sum = document.getElementById('world-summary');
      announce(sum ? sum.textContent : 'No description available.');
    },
    saveCallSign(v) { saveCallSign(v); },
  };
}

function labelOfPref(key) {
  return ({
    sound: 'Sound effects', ambient: 'Ambient', captions: 'Captions', haptics: 'Haptics', reduceMotion: 'Reduce motion',
    reducedVisuals: 'Reduced visuals', leftHanded: 'Left-handed', reelMode: 'Reel', stick: 'Stick', textSize: 'Text size',
    highContrast: 'High contrast', quality: 'Quality', onscreen: 'On-screen controls',
  })[key] || key;
}
function prefLabel(v) {
  if (v === true) return 'On';
  if (v === false) return 'Off';
  if (v === 'hold') return 'Hold';
  if (v === 'toggle') return 'Toggle';
  return String(v);
}
