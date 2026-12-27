// Input: keyboard, pointer, floating/fixed stick, tap-vs-hold, pinch and
// pointer-cancel semantics. It only translates intent into client commands.
import { nearestStation } from './hud.js';
import { clamp } from './dom.js';

const KEY_DIRS = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

export function createInput(app) {
  const keys = new Set();
  let stick = null; // {pointerId, originX, originY, vecX, vecY, lastSent}
  let stickVec = { x: 0, y: 0 };
  let primary = null; // {pointerId, x, y, t, held}
  let reelPointer = null;
  let worldTap = null; // {id, x, y, t, moved}
  const worldPtrs = new Map();
  let pinch = null;
  let sheetDrag = null;
  let chartPan = null;
  let lastPrimaryAt = 0;
  const capture = (el, id) => { try { el.setPointerCapture(id); } catch (err) { /* noop */ } };
  const release = (el, id) => { try { if (el.hasPointerCapture && el.hasPointerCapture(id)) el.releasePointerCapture(id); } catch (err) { /* noop */ } };
  function endPinch() {
    const canvas = world(), ids = Array.from(worldPtrs.keys()); worldPtrs.clear(); pinch = null; worldTap = null;
    if (canvas) for (const id of ids) release(canvas, id);
  }

  const world = () => document.getElementById('world');
  const blocked = () => app.screen !== 'world' || !!app.sheet || !!app.dialog;
  const fight = () => app.client.getFightView();

  function keysVec() {
    let dx = 0, dy = 0;
    for (const k of keys) { const v = KEY_DIRS[k]; if (v) { dx += v[0]; dy += v[1]; } }
    const l = Math.hypot(dx, dy);
    return l > 0 ? { x: dx / l, y: dy / l } : { x: 0, y: 0 };
  }
  function applyMove() {
    if (!app.client) return;
    if (blocked() || fight()) return; // movement is inert while a surface or fight owns input
    const k = keysVec();
    const sv = stickVec;
    const useStick = Math.hypot(sv.x, sv.y) > 0.02;
    let x = useStick ? sv.x : k.x, y = useStick ? sv.y : k.y;
    if (useStick && Math.hypot(k.x, k.y) > 0) { x = clamp(x + k.x, -1, 1); y = clamp(y + k.y, -1, 1); }
    const l = Math.hypot(x, y);
    if (l > 0.02) {
      x /= l; y /= l;
      app.aimX = x; app.aimY = y;
      app.client.setMove(x, y);
    } else {
      app.client.setMove(0, 0);
    }
  }

  function updateStickVisual(active) {
    const zone = app.hudRoot && app.hudRoot.querySelector('[data-hud="stick-zone"]');
    if (!zone) return;
    const base = zone.querySelector('[data-hud="stick-base"]');
    const knob = zone.querySelector('[data-hud="stick-knob"]');
    if (!base || !knob) return;
    if (active) {
      base.classList.add('is-on');
      base.style.left = stick.originX + 'px';
      base.style.top = stick.originY + 'px';
      knob.style.transform = `translate(${stick.vecX * 48}px, ${stick.vecY * 48}px)`;
    } else {
      base.classList.remove('is-on');
      base.style.left = ''; base.style.top = '';
      knob.style.transform = 'translate(0px, 0px)';
    }
  }

  function stickStart(e, zone) {
    const rect = zone.getBoundingClientRect();
    const fixed = app.prefs.stick === 'fixed';
    let originX, originY, originClientX, originClientY;
    if (fixed) {
      const base = zone.querySelector('[data-hud="stick-base"]');
      const br = base && base.getBoundingClientRect ? base.getBoundingClientRect() : null;
      originClientX = br && br.width ? br.left + br.width / 2 : rect.left + (app.prefs.leftHanded ? rect.width - 64 : 64);
      originClientY = br && br.height ? br.top + br.height / 2 : rect.top + rect.height - 72;
      originX = originClientX - rect.left; originY = originClientY - rect.top;
      if (Math.hypot(e.clientX - originClientX, e.clientY - originClientY) > 86) return false;
    } else {
      originX = clamp(e.clientX - rect.left, 56, rect.width - 56);
      originY = clamp(e.clientY - rect.top, 56, rect.height - 56);
      originClientX = e.clientX; originClientY = e.clientY;
    }
    stick = { pointerId: e.pointerId, originX, originY, originClientX, originClientY, vecX: 0, vecY: 0, lastSent: 0 };
    capture(zone, e.pointerId);
    updateStickVisual(true);
    return true;
  }
  function stickMove(e) {
    if (!stick || e.pointerId !== stick.pointerId) return;
    const dx = e.clientX - stick.originClientX, dy = e.clientY - stick.originClientY;
    const dist = Math.hypot(dx, dy);
    const dead = 10, travel = 48;
    let nx = 0, ny = 0, mag = 0;
    if (dist > dead) {
      mag = clamp((dist - dead) / (travel - dead), 0, 1);
      // snap direction only within 10 degrees of an 8-way axis
      let ang = Math.atan2(dy, dx);
      const snap = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
      if (Math.abs(ang - snap) < 0.175) ang = snap;
      nx = Math.cos(ang); ny = Math.sin(ang);
    }
    stick.vecX = nx * mag; stick.vecY = ny * mag;
    stickVec = { x: stick.vecX, y: stick.vecY };
    const now = performance.now();
    const prev = stick.lastSentVec || { x: 0, y: 0 };
    const delta = Math.hypot(stickVec.x - prev.x, stickVec.y - prev.y);
    if (mag === 0 || now - stick.lastSent > 50 || delta > 0.1) {
      stick.lastSent = now; stick.lastSentVec = { ...stickVec };
      applyMove();
    }
    updateStickVisual(true);
  }
  function stickEnd(e) {
    if (!stick || (e && e.pointerId !== stick.pointerId)) return;
    stick = null; stickVec = { x: 0, y: 0 };
    updateStickVisual(false);
    applyMove();
  }

  function onPointerDown(e) {
    // Chart pan (drag the map; atoll buttons inside remain tappable).
    if (app.sheet && !app.dialog && app.sheet.kind === 'chart') {
      const wrap = e.target && e.target.closest ? e.target.closest('.chart-map-wrap') : null;
      const onControl = e.target && e.target.closest && e.target.closest('button, a, input, select, textarea');
      if (wrap && !onControl && (e.pointerType !== 'mouse' || e.button === 0)) {
        chartPan = { id: e.pointerId, x: e.clientX, y: e.clientY, px: app.sheet.panX || 0, py: app.sheet.panY || 0, wrap };
        capture(wrap, e.pointerId);
        e.preventDefault();
        return;
      }
    }
    // Sheet handle / header drag (pointer capture on the header, dismiss at 30% or a quick flick).
    if (app.sheet && !app.dialog) {
      const grab = e.target && e.target.closest ? e.target.closest('.sheet-grab, .sheet-head') : null;
      if (grab && !(e.target.closest('button, input, select, textarea, a, summary')) && e.button === 0) {
        const sheet = grab.closest('.sheet');
        if (sheet) {
          sheetDrag = { id: e.pointerId, startY: e.clientY, t0: performance.now(), dy: 0, sheet, el: grab };
          try { grab.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
          sheet.classList.add('is-dragging');
          e.preventDefault();
          return;
        }
      }
    }
    if (blocked()) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    const target = e.target;
    if (!target || !target.closest) return;
    // stick zone first (left thumb)
    const zone = target.closest('[data-hud="stick-zone"]');
    if (zone && !fight() && (e.pointerType !== 'mouse' || app.prefs.onscreen)) {
      if (!stick && stickStart(e, zone)) { e.preventDefault(); return; }
      return;
    }
    // primary button
    const pbtn = target.closest('[data-hud="primary"]');
    if (pbtn) {
      if (e.button !== 0) return;
      e.preventDefault();
      const now = performance.now();
      const fv = fight();
      const holdReel = fv && app.prefs.reelMode !== 'toggle' && !fv.tagReady && !fv.localDone;
      if (!holdReel) {
        if (now - lastPrimaryAt < 120) return;
        lastPrimaryAt = now;
      }
      if (fv) {
        if (fv.tagReady) { app.client.tag(); return; }
        if (fv.localDone) return;
        if (app.prefs.reelMode === 'toggle') { app.client.setReelDown(!app.client.reelDown); pbtn.classList.toggle('is-down', app.client.reelDown); return; }
        app.client.setReelDown(true); pbtn.classList.add('is-down');
        primary = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, t: now, held: true, el: pbtn };
        try { pbtn.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
        return;
      }
      const cast = app.view.cast;
      if (cast && cast.biting) { app.client.hook(); return; }
      primary = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, t: now, held: false, el: pbtn };
      try { pbtn.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      return;
    }
    // free water canvas
    if (target.id === 'world') {
      if (e.button === 2) {
        const w = toWorld(e.clientX, e.clientY);
        app.client.setPin(w.x, w.y); app.invalidate('pin'); e.preventDefault(); return;
      }
      if (e.button !== 0) return;
      const fv = fight();
      if (fv) {
        if (fv.tagReady) { app.client.tag(); return; }
        if (fv.localDone) return;
        if (app.prefs.reelMode === 'toggle') { app.client.setReelDown(!app.client.reelDown); return; }
        if (app.prefs.stick === 'fixed' && false) return;
        app.client.setReelDown(true);
        reelPointer = e.pointerId;
        try { target.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
        e.preventDefault();
        return;
      }
      const cast = app.view.cast;
      if (cast && cast.biting) { app.client.hook(); e.preventDefault(); return; }
      if (cast) return;
      if (e.pointerType === 'touch') {
        if (worldPtrs.size >= 2) return;
        worldPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
        capture(target, e.pointerId);
        if (worldPtrs.size === 2 && !app.client.fight && !app.view.cast) {
          worldTap = null;
          const pts = Array.from(worldPtrs.values());
          pinch = { d0: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1, z0: app.renderer ? app.renderer.getZoom() : 1 };
          e.preventDefault();
          return;
        }
      } else {
        worldTap = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
        capture(target, e.pointerId);
      }
    }
  }

  function toWorld(clientX, clientY) {
    const canvas = world();
    const rect = canvas.getBoundingClientRect();
    if (app.renderer && app.renderer.screenToWorld) return app.renderer.screenToWorld(clientX - rect.left, clientY - rect.top);
    return { x: app.view.player.x, y: app.view.player.y };
  }

  function cancelSheetDrag() {
    if (!sheetDrag) return;
    const d = sheetDrag; sheetDrag = null;
    d.sheet.classList.remove('is-dragging');
    if (d.sheet.isConnected) d.sheet.style.transform = '';
  }

  function onPointerMove(e) {
    if (chartPan && e.pointerId === chartPan.id) {
      const s = app.sheet, rect = chartPan.wrap.getBoundingClientRect(), lim = Math.max(0, (((s.zoom || 1) - 1) / 2) * 100);
      const dx = ((e.clientX - chartPan.x) / Math.max(1, rect.width)) * 100, dy = ((e.clientY - chartPan.y) / Math.max(1, rect.height)) * 100;
      s.panX = clamp(chartPan.px + dx, -lim, lim); s.panY = clamp(chartPan.py + dy, -lim, lim);
      const layer = chartPan.wrap.querySelector('.chart-zoom-layer');
      if (layer) { layer.style.setProperty('--px', s.panX + '%'); layer.style.setProperty('--py', s.panY + '%'); }
      e.preventDefault(); return;
    }
    if (sheetDrag && !sheetDrag.sheet.isConnected) cancelSheetDrag();
    if (sheetDrag && e.pointerId === sheetDrag.id) {
      sheetDrag.dy = Math.max(0, e.clientY - sheetDrag.startY);
      sheetDrag.sheet.style.transform = `translateY(${sheetDrag.dy}px)`;
      e.preventDefault();
      return;
    }
    if (stick && e.pointerId === stick.pointerId) { stickMove(e); return; }
    if (worldTap && e.pointerId === worldTap.id) {
      if (Math.hypot(e.clientX - worldTap.x, e.clientY - worldTap.y) > 10) worldTap.moved = true;
    }
    if (worldPtrs.has(e.pointerId)) {
      worldPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && worldPtrs.size >= 2) {
        const pts = Array.from(worldPtrs.values());
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const z = clamp(pinch.z0 * (d / pinch.d0), 1.2, 6.0);
        if (app.renderer && app.renderer.setZoom) app.renderer.setZoom(z);
        e.preventDefault();
      }
    }
  }

  function releasePrimary(commit, e) {
    if (!primary || (e && e.pointerId !== primary.pointerId)) return;
    const pr = primary; primary = null;
    if (pr.held) {
      app.client.setReelDown(false);
      if (pr.el) pr.el.classList.remove('is-down');
      return;
    }
    if (!commit) return;
    const moved = Math.hypot((e ? e.clientX : pr.x) - pr.x, (e ? e.clientY : pr.y) - pr.y);
    if (moved <= 10) app.primaryTap();
  }

  function onPointerUp(e) {
    if (chartPan && e.pointerId === chartPan.id) { release(chartPan.wrap, e.pointerId); chartPan = null; return; }
    if (sheetDrag && e.pointerId === sheetDrag.id) {
      const d = sheetDrag; sheetDrag = null;
      d.sheet.classList.remove('is-dragging');
      if (!d.sheet.isConnected) return;
      const dt = Math.max(1, performance.now() - d.t0), v = d.dy / dt;
      const dismiss = e.type === 'pointerup' && (d.dy >= d.sheet.offsetHeight * 0.3 || (d.dy > 44 && v > 0.55));
      if (dismiss) { app.closeSheet(); return; }
      d.sheet.style.transform = '';
      if (d.dy > 0) app.invalidate('sheet-snap');
      return;
    }
    if (stick && stick.pointerId === e.pointerId) { stickEnd(e); return; }
    if (primary && primary.pointerId === e.pointerId) { releasePrimary(e.type === 'pointerup', e); return; }
    if (reelPointer === e.pointerId) {
      reelPointer = null; app.client.setReelDown(false);
      if (e.type === 'pointercancel') e.preventDefault();
    }
    if (worldPtrs.has(e.pointerId)) {
      if (pinch) { endPinch(); return; }
      worldPtrs.delete(e.pointerId); release(e.target, e.pointerId);
    }
    if (worldTap && e.pointerId === worldTap.id) {
      const tap = worldTap; worldTap = null;
      if (e.type !== 'pointerup' || tap.moved) return;
      const w = toWorld(e.clientX, e.clientY);
      app.tapWater(w.x, w.y);
    }
  }

  function onPointerCancel(e) {
    if (chartPan && e.pointerId === chartPan.id) { release(chartPan.wrap, e.pointerId); chartPan = null; }
    if (sheetDrag && e.pointerId === sheetDrag.id) { cancelSheetDrag(); app.invalidate('sheet-snap'); }
    if (stick && stick.pointerId === e.pointerId) stickEnd(e);
    if (primary && primary.pointerId === e.pointerId) {
      const pr = primary; primary = null;
      if (pr.held) { app.client.setReelDown(false); if (pr.el) pr.el.classList.remove('is-down'); }
    }
    if (reelPointer === e.pointerId) { reelPointer = null; app.client.setReelDown(false); }
    if (worldPtrs.has(e.pointerId)) { if (pinch) endPinch(); else worldPtrs.delete(e.pointerId); }
    if (worldTap && e.pointerId === worldTap.id) worldTap = null;
  }

  function onWheel(e) {
    if (blocked() || !world()) return;
    if (!e.target || e.target.id !== 'world') return;
    if (app.client.fight) return;
    e.preventDefault();
    const z = clamp((app.renderer ? app.renderer.getZoom() : 3.2) * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 1.2, 6.0);
    if (app.renderer && app.renderer.setZoom) app.renderer.setZoom(z);
  }

  app.root.addEventListener('pointerdown', onPointerDown, { passive: false });
  app.root.addEventListener('pointermove', onPointerMove, { passive: false });
  app.root.addEventListener('pointerup', onPointerUp, { passive: false });
  app.root.addEventListener('pointercancel', onPointerCancel, { passive: false });
  app.root.addEventListener('lostpointercapture', (e) => {
    if (chartPan && chartPan.id === e.pointerId) chartPan = null;
    if (sheetDrag && sheetDrag.id === e.pointerId) { cancelSheetDrag(); app.invalidate('sheet-snap'); }
    if (primary && primary.pointerId === e.pointerId) releasePrimary(false, e);
    if (reelPointer === e.pointerId) { reelPointer = null; app.client.setReelDown(false); }
    if (stick && stick.pointerId === e.pointerId) stickEnd(e);
    if (worldPtrs.has(e.pointerId)) { if (pinch) endPinch(); else { worldPtrs.delete(e.pointerId); if (worldTap && worldTap.id === e.pointerId) worldTap = null; } }
  }, true);
  app.root.addEventListener('wheel', onWheel, { passive: false });

  function isPrimaryContext(t) {
    return !t || t === document.body || t.id === 'world' || (t.closest && !!t.closest('[data-hud="primary"]'));
  }

  function onKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (blocked() || app.screen !== 'world') return;
    const t = e.target;
    const tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    const interactive = t && t.closest && t.closest('button, a[href], summary, [role="tab"], [role="switch"], [role="radio"]');
    const primaryCtx = isPrimaryContext(t);
    if (interactive && !primaryCtx && (e.code === 'Space' || e.code === 'Enter')) return;

    if (KEY_DIRS[e.code]) {
      e.preventDefault();
      if (keys.has(e.code)) return;
      keys.add(e.code);
      applyMove();
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter') {
      if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
      e.preventDefault();
      const fv = fight();
      if (fv) {
        if (fv.tagReady) { app.client.tag(); return; }
        if (fv.localDone) return;
        if (app.prefs.reelMode === 'toggle') { app.client.setReelDown(!app.client.reelDown); return; }
        app.client.setReelDown(true);
        const pbtn = app.hudRoot.querySelector('[data-hud="primary"]'); if (pbtn) pbtn.classList.add('is-down');
        return;
      }
      const cast = app.view.cast;
      if (cast && cast.biting) {
        app.client.hook();
        if (e.code === 'Space' && app.prefs.reelMode === 'hold' && app.client.fight) { app.client.setReelDown(true); const pbtn = app.hudRoot.querySelector('[data-hud="primary"]'); if (pbtn) pbtn.classList.add('is-down'); }
        return;
      }
      app.primaryTap();
      return;
    }
    if (e.repeat) return;
    const v = app.view;
    switch (e.code) {
      case 'KeyT': if (!fight()) { e.preventDefault(); app.client.dredge(); } break;
      case 'KeyE': {
        if (fight()) break;
        const near = nearestStation(v, app.data.atolls);
        if (near.dist <= app.data.gameplay.world.dockRadius) { e.preventDefault(); app.openSheet('quartermaster', { tab: 'sell' }); }
        break;
      }
      case 'KeyM': e.preventDefault(); app.openSheet('chart', {}); break;
      case 'KeyL': e.preventDefault(); app.openSheet('log', {}); break;
      case 'KeyB': e.preventDefault(); app.openSheet('tidebook', {}); break;
      case 'KeyV': e.preventDefault(); app.openSheet('forecast', {}); break;
      case 'KeyR': e.preventDefault(); app.openSheet('radio', {}); break;
      case 'KeyO': e.preventDefault(); app.openSheet('quartermaster', { tab: 'sell' }); break;
      case 'KeyI': e.preventDefault(); app.describe(); break;
      case 'Slash': if (e.shiftKey) { e.preventDefault(); app.openSheet('settings', { help: true }); } break;
      default: break;
    }
  }

  function onKeyUp(e) {
    if (KEY_DIRS[e.code]) {
      if (keys.delete(e.code)) applyMove();
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter') {
      if (fight() && app.prefs.reelMode === 'hold') {
        app.client.setReelDown(false);
        const pbtn = app.hudRoot && app.hudRoot.querySelector('[data-hud="primary"]'); if (pbtn) pbtn.classList.remove('is-down');
      }
    }
  }

  function clearAll() {
    const had = keys.size || stick || primary || reelPointer != null || worldTap || worldPtrs.size;
    keys.clear();
    if (stick) { stick = null; stickVec = { x: 0, y: 0 }; updateStickVisual(false); }
    if (primary) { if (primary.held && app.client) app.client.setReelDown(false); const el = primary.el; if (el) el.classList.remove('is-down'); primary = null; }
    reelPointer = null;
    endPinch();
    if (chartPan) { release(chartPan.wrap, chartPan.id); chartPan = null; }
    if (sheetDrag) { sheetDrag.sheet.classList.remove('is-dragging'); sheetDrag.sheet.style.transform = ''; sheetDrag = null; }
    if (app.client) { app.client.setReelDown(false); if (had && app.screen === 'world' && !app.sheet && !app.dialog) { try { app.client.setMove(0, 0); } catch (e) { /* noop */ } } }
  }

  return { onKeyDown, onKeyUp, clearAll };
}
