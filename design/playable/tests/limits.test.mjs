// Repo hygiene gates for the playable slice: source size, the UI/sim seam, no external runtime URLs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'fonts' || e.name === 'tests') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const files = walk(ROOT);
const rel = (p) => path.relative(ROOT, p);

test('every JS/CSS file is at most 500 lines', () => {
  const big = files.filter((f) => /\.(js|css)$/.test(f)).map((f) => [rel(f), fs.readFileSync(f, 'utf8').split('\n').length]).filter(([, n]) => n > 501);
  assert.deepEqual(big, []);
});

test('UI modules never import simulation internals (engine seam)', () => {
  const ui = files.filter((f) => rel(f).startsWith('js/ui/') && f.endsWith('.js'));
  // client.js (the UI facade) and the shared deterministic fight rule are the only allowed bridge.
  for (const f of ui) {
    if (rel(f) === 'js/ui/app-lifecycle.js') continue; // boot mixes in the adapter factory; screens never do
    const src = fs.readFileSync(f, 'utf8');
    assert.ok(!/from\s+['"][^'"]*\/sim\//.test(src), `${rel(f)} imports sim internals`);
    assert.ok(!/from\s+['"][^'"]*engine\//.test(src), `${rel(f)} imports engine internals`);
  }
});

test('no external runtime URLs in player-facing runtime files', () => {
  const runtime = files.filter((f) => /\.(js|html)$/.test(f) && !rel(f).startsWith('art/fish/'));
  for (const f of runtime) {
    const src = fs.readFileSync(f, 'utf8');
    const urls = (src.match(/https?:\/\/[^\s'"`)]+/g) || []).filter((u) => !u.startsWith('http://www.w3.org/'));
    assert.deepEqual(urls, [], `${rel(f)} contains external URL(s)`);
  }
});

test('retired prototype copy stays out of the playable UI', () => {
  const ui = files.filter((f) => rel(f).startsWith('js/ui/') && f.endsWith('.js')).map((f) => [rel(f), fs.readFileSync(f, 'utf8')]);
  for (const phrase of ['Left-handed layout', 'Tide-find', 'Sail here', 'Not auto-sailing', 'Crate Pick-One', 'No chits left', 'allowance is spent', 'Tide Warden’s briefing', 'Supply Crate Pick-One']) {
    assert.ok(!ui.some(([, src]) => src.includes(phrase)), `retired phrase: ${phrase}`);
  }
});
