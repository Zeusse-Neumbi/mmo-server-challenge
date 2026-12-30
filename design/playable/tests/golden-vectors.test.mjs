// Golden parity fixture gate: committed data/titans/golden_vectors.json must
// exist, parse cleanly, and match the current JS engine byte-for-byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateGoldenVectors } from './gen_golden_vectors.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.resolve(HERE, '../../../data/titans/golden_vectors.json');

function assertParity(fixture, generated) {
  assert.deepEqual(fixture, generated);
}

function loadFixture() {
  return JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
}

test('data/titans/golden_vectors.json exists and parses cleanly', () => {
  assert.ok(fs.existsSync(FIXTURE), `missing fixture: ${FIXTURE}`);
  const raw = fs.readFileSync(FIXTURE, 'utf8');
  const parsed = JSON.parse(raw);
  assert.ok(parsed && typeof parsed === 'object');
  assert.equal(raw, JSON.stringify(parsed, null, 2) + '\n', 'fixture must be 2-space formatted JSON with trailing newline');
});

test('committed golden vectors match generateGoldenVectors() identically', () => {
  const fixture = loadFixture();
  const generated = generateGoldenVectors();
  assertParity(fixture, generated);
  assert.equal(fs.readFileSync(FIXTURE, 'utf8'), JSON.stringify(generated, null, 2) + '\n');
});

test('parity comparison fails when a loaded fixture field drifts', () => {
  const fixture = loadFixture();
  const generated = generateGoldenVectors();
  assertParity(fixture, generated);
  const mutated = structuredClone(fixture);
  mutated.splitmix64.streams[0].steps[0].u64 = '0';
  assert.throws(() => assertParity(mutated, generated), assert.AssertionError);
  const mutatedNested = structuredClone(fixture);
  mutatedNested.rules.boxOdds[0].odds[0] += 0.0001;
  assert.throws(() => assertParity(mutatedNested, generated), assert.AssertionError);
});
