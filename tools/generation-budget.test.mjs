import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, unlink, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { GenerationBudget, MODEL_PRICE_FEN } from './generation-budget.mjs';

async function fixture(t, clock) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'gtm-budget-test-'));
  const file = path.join(dir, 'ledger.json');
  t.after(async () => { for (const name of await readdir(dir)) await unlink(path.join(dir, name)); await rmdir(dir); });
  return { file, ledger: new GenerationBudget(file, clock) };
}
test('prices use exact integer fen and concurrent mixed requests never exceed five yuan', async t => {
  assert.deepEqual(MODEL_PRICE_FEN, { 'gpt-image-2-1K': 10, 'gpt-image-2.5': 30 });
  const { ledger } = await fixture(t);
  const attempts = await Promise.all(Array.from({ length: 20 }, () => ledger.reserve('user-a', 'gpt-image-2.5')));
  assert.equal(attempts.filter(x => x.ok).length, 16);
  assert.equal((await ledger.status('user-a')).remainingFen, 20);
  assert.equal((await ledger.reserve('user-a', 'gpt-image-2-1K')).ok, true);
  assert.equal((await ledger.reserve('user-a', 'gpt-image-2-1K')).ok, true);
  const rejected = await ledger.reserve('user-a', 'gpt-image-2-1K');
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, 'DAILY_BUDGET_EXCEEDED');
  assert.equal((await ledger.status('user-a')).spentFen, 500);
  assert.equal((await ledger.status('user-b')).remainingFen, 500);
});
test('usage survives restarts and resets at midnight in Shanghai', async t => {
  let now = new Date('2026-12-02T15:59:59Z');
  const { file, ledger } = await fixture(t, () => now);
  await ledger.reserve('user-a', 'gpt-image-2.5');
  const restarted = new GenerationBudget(file, () => now);
  assert.equal((await restarted.status('user-a')).remainingFen, 470);
  now = new Date('2026-12-02T16:00:00Z');
  const next = await restarted.status('user-a');
  assert.equal(next.date, '2026-12-03');
  assert.equal(next.remainingFen, 500);
});
test('known rejected requests release exactly their own reservation, at most once', async t => {
  const { ledger } = await fixture(t);
  const first = await ledger.reserve('user-a', 'gpt-image-2.5');
  await ledger.reserve('user-a', 'gpt-image-2-1K', 2);
  assert.equal((await ledger.release(first)).spentFen, 20);
  assert.equal((await ledger.release(first)).spentFen, 20);
  const bad = await ledger.reserve('user-a', 'unknown-model');
  assert.equal(bad.status, 400);
  assert.equal((await ledger.status('user-a')).spentFen, 20);
});
test('corrupt usage records do not reset the spending limit', async t => {
  const { file } = await fixture(t);
  await writeFile(file, 'invalid json');
  await assert.rejects(new GenerationBudget(file).reserve('user-a', 'gpt-image-2-1K'));
});
