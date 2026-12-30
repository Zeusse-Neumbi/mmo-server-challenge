// Canonical data-sync gate: data/titans/*.json must stay byte-identical to design/playable/data/*.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CANONICAL_DIR = path.join(ROOT, 'data', 'titans');
const PLAYABLE_DIR = path.join(ROOT, 'design', 'playable', 'data');
const CANONICAL_FILES = ['gameplay.json', 'species.json', 'atolls.json', 'titans.json', 'crates.json', 'feed.json'];

export function compareSyncedBuffers(canonical, playable) {
  return Buffer.compare(canonical, playable) === 0;
}

test('canonical data/titans files match design/playable/data byte-for-byte', () => {
  for (const file of CANONICAL_FILES) {
    const canonicalPath = path.join(CANONICAL_DIR, file);
    const playablePath = path.join(PLAYABLE_DIR, file);
    assert.ok(fs.existsSync(canonicalPath), `missing data/titans/${file}`);
    assert.ok(fs.existsSync(playablePath), `missing design/playable/data/${file}`);
    const canonical = fs.readFileSync(canonicalPath);
    const playable = fs.readFileSync(playablePath);
    assert.equal(compareSyncedBuffers(canonical, playable), true, `data/titans/${file} diverged from design/playable/data/${file}`);
  }
});

test('comparator detects a one-byte divergence', () => {
  const original = Buffer.from('{"version":1}\n');
  const mutated = Buffer.from(original);
  mutated[1] ^= 1;
  assert.equal(compareSyncedBuffers(original, Buffer.from(original)), true);
  assert.equal(compareSyncedBuffers(original, mutated), false);
});
