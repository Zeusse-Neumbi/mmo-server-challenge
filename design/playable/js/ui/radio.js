// S11 Radio & chat — deterministic Bureau feed plus local Warden chat.
import { icon } from './icons.js';
import { esc, utf8Bytes, fmtClock, fmtTide } from './dom.js';
import { surface, scrim, sheetClock } from './surface.js';

const KIND_LABEL = { bureau: 'Bureau dispatch', pool: 'The Pool', trade: 'Quartermaster', weather: 'Gale Harbor Light', overheard: 'Overheard', show: 'Interval Club', system: 'Station One' };
export const MAX_MESSAGES = 120;

function linesFor(app, filter) {
  const v = app.view;
  const all = [];
  for (const f of app.client.feed) all.push({ ...f, ch: 'bureau' });
  for (const c of app.client.chat) all.push({ voice: c.voice || v.player.callSign, text: c.text, tick: c.tick, kind: 'chat', ch: 'wardens' });
  all.sort((a, b) => (a.tick || 0) - (b.tick || 0));
  if (filter === 'bureau') return all.filter((l) => l.ch === 'bureau');
  if (filter === 'wardens') return all.filter((l) => l.ch === 'wardens');
  return all;
}

function lineHtml(l) {
  const isChat = l.ch === 'wardens';
  const voice = l.voice || (l.kind === 'chat' ? 'Warden' : 'Station One');
  const chan = isChat ? 'Warden chat' : (KIND_LABEL[l.kind] || 'Bureau dispatch');
  const tide = fmtTide(Math.floor((l.tick || 0) / 1200));
  return `<article class="radio-line ${isChat ? 'is-w' : ''}"><div class="rl-head"><span class="rl-voice">${esc(voice)}</span><span class="rl-ch">${chan}</span><span class="rl-time">Tide ${tide}</span></div><p>${esc(l.text)}</p></article>`;
}

export function appendLive(app, entry) {
  const host = app.overlayRoot; if (!host || !app.sheet || app.sheet.kind !== 'radio' || !app.client) return;
  const filter = ['all', 'bureau', 'wardens'].includes(app.sheet.filter) ? app.sheet.filter : 'all';
  if (filter !== 'all' && filter !== entry.ch) return;
  const feed = host.querySelector('.radio-feed');
  if (feed) feed.insertAdjacentHTML('beforeend', lineHtml(entry));
  else { const empty = host.querySelector('.radio-empty'); if (empty) empty.outerHTML = `<div class="radio-feed" role="log" aria-live="polite" aria-relevant="additions text" aria-label="Radio feed">${lineHtml(entry)}</div>`; }
  app.ui._radioSeen = app.client.feed.length + app.client.chat.length; app.ui._radioFresh = false;
}

export function render(app, sheet) {
  const device = app.layout === 'desktop' ? 'desktop' : 'phone';
  const v = app.view;
  const filter = ['all', 'bureau', 'wardens'].includes(sheet.filter) ? sheet.filter : 'all';
  const lines = linesFor(app, filter);
  const draft = app.ui.radioDraft || '';
  const bytes = utf8Bytes(draft);
  const over = bytes > 120;
  const full = app.client.chat.length >= MAX_MESSAGES;
  const cool = Math.max(0, Math.ceil(((v.chatReadyTick || 0) - v.tick) / 20));
  const sendDisabled = over || !draft.trim() || cool > 0 || full;
  const rows = lines.map(lineHtml).join('');
  const empty = !lines.length;
  const feed = empty
    ? `<div class="empty-state radio-empty"><span class="empty-glyph">${icon('radio', 'ic ic--xl')}</span><h3>${filter === 'wardens' ? 'No Warden chat yet. Say hello when you are ready.' : 'The radio is quiet. Bureau dispatches arrive on the tide.'}</h3><p>${filter === 'wardens' ? 'Messages you send appear here for the rest of this watch.' : 'Try All, or wait for the next Turn bell.'}</p>${filter !== 'all' ? '<button type="button" class="btn btn--secondary btn--sm" data-act="radio-filter" data-fkey="radio-f-all" data-filter="all">Show all traffic</button>' : ''}</div>`
    : `<div class="radio-feed" role="log" aria-live="polite" aria-relevant="additions text" aria-label="Radio feed">${rows}</div>`;
  const body = `<div class="radio-meta"><span class="small muted">Bureau dispatches, Pool notices and nearby Wardens. ${Number(v.fleetSize || 1001).toLocaleString('en-US')} Wardens on this watch.</span></div>
    <div class="radio-filters" role="group" aria-label="Filter radio feed">${[['all', 'All'], ['bureau', 'Bureau'], ['wardens', 'Wardens']].map(([k, l]) => `<button type="button" class="chip-btn" data-act="radio-filter" data-fkey="radio-f-${k}" data-filter="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}</div>
    ${feed}
    <p class="radio-safety">${icon('info', 'ic ic--xs')} Nearby Wardens see this for a few seconds. Keep it kind. No trading, parties or private messages.</p>`;
  const composer = `<div class="composer">
      <label class="field-label" for="radio-input">Message</label>
      <div class="composer-row">
        <input id="radio-input" data-field="radio" data-fkey="radio-input" class="field composer-input" type="text" name="message" placeholder="Message nearby Wardens" autocomplete="off" enterkeyhint="send" value="${esc(draft)}" aria-describedby="radio-count radio-err" ${over ? 'aria-invalid="true"' : ''}>
        <button type="button" class="btn btn--primary composer-send" data-act="radio-send" data-fkey="radio-send" ${sendDisabled ? 'disabled' : ''}>${cool > 0 ? `Wait ${cool} s` : full ? 'Full' : 'Send'}</button>
      </div>
      <div class="composer-help"><span id="radio-count" data-counter="radio" class="mono ${over ? 'is-over' : ''}">${bytes}/120 bytes</span><span data-radio-cool>${cool > 0 ? `Send again in ${cool} s.` : full ? 'Radio log full · 120 messages max' : 'Enter sends · 120 bytes max'}</span></div>
      ${over || app.ui.radioErr ? `<p class="field-err" id="radio-err" data-err="radio" role="alert">${icon('alert', 'ic ic--sm')}<span>${esc(app.ui.radioErr || 'Too long. Messages can be 120 bytes.')}</span></p>` : ''}
    </div>`;
  return scrim() + surface(device, {
    label: 'Radio', kicker: 'Form D-1 · Radio', title: 'Radio', chip: sheetClock(app), cls: 'sheet--page', body, foot: composer,
  });
}

export function afterRender(app, host) {
  const feed = host.querySelector('.radio-feed');
  if (!feed) return;
  const n = (app.client.feed.length + app.client.chat.length);
  if (app.ui._radioSeen !== n || app.ui._radioFresh) { feed.scrollTop = feed.scrollHeight; app.ui._radioSeen = n; app.ui._radioFresh = false; }
}

export const actions = {
  'radio-filter': (app, el) => { if (app.sheet) { app.sheet.filter = el.dataset.filter; app.ui._radioFresh = true; } },
  'radio-send': (app) => {
    const cool = Math.max(0, Math.ceil(((app.view.chatReadyTick || 0) - app.view.tick) / 20));
    if (cool > 0) { app.ui.radioErr = `Send again in ${cool} s.`; return; }
    if (app.client.chat.length >= MAX_MESSAGES) { app.ui.radioErr = 'Radio log full. 120 messages max this watch.'; return; }
    const text = (app.ui.radioDraft || '').trim();
    if (!text) { app.ui.radioErr = 'Type a message first.'; return; }
    if (utf8Bytes(text) > 120) { app.ui.radioErr = 'Too long. Messages can be 120 bytes.'; return; }
    const before = app.client.chat.length;
    app.client.sendChat(text);
    if (app.client.chat.length > before) { app.ui.radioDraft = ''; app.ui.radioErr = ''; app.ui._radioFresh = true; }
    else app.ui.radioErr = 'Message not sent. Try again in a moment.';
  },
  'radio-keep': (app) => { app.closeDialog(true); },
  'radio-discard': (app) => { app.ui.radioDraft = ''; app.ui.radioErr = ''; app.closeDialog(true); app.closeSheet(true); },
};
