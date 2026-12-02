import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, unlink, rmdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

test('workbench enforces persistent per-user money limits across model changes and tools', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'gtm-budget-proxy-'));
  let forwarded = 0;
  const mock = http.createServer(async (req, res) => {
    if (req.method !== 'POST') { res.end('mock tool'); return; }
    let raw = ''; for await (const chunk of req) raw += chunk;
    const payload = JSON.parse(raw);
    forwarded++;
    res.writeHead(payload.reject ? 400 : 202, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload.reject ? { error: 'invalid input' } : { jobId: `mock-${forwarded}` }));
  });
  await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
  const savedEnv = { ...process.env };
  Object.assign(process.env, { NODE_ENV: 'test', GENERATED_OUTPUT_ROOT: dir,
    WORKBENCH_ACCESS_PASSWORD: 'test-only-password', WORKBENCH_OWNER_PASSWORD: 'test-only-owner',
    AGGREGATE_COPY_PORT: String(mock.address().port), COPY_COPY_PORT: String(mock.address().port),
    OPENAI_IMAGE_MODEL: 'gpt-image-2-1K', SHARED_AGGREGATE_DAILY_LIMIT: '1', SHARED_DAILY_LIMIT: '1' });
  const { server } = await import('../server.js');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => mock.close(resolve));
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    try { await unlink(path.join(dir, '_usage', 'daily-budget.json')); await rmdir(path.join(dir, '_usage')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    await rmdir(dir);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = async (password = 'test-only-password') => {
    const res = await fetch(`${base}/api/unlock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    assert.equal(res.status, 200);
    return res.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  };
  const generate = async (cookie, model, other = {}, tool = 'aggregate') => {
    const res = await fetch(`${base}/tools/${tool}/api/generate`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ model, ...other }) });
    return { status: res.status, body: await res.json(), receipts: res.headers.getSetCookie() };
  };
  const balance = async cookie => (await fetch(`${base}/tools/aggregate/api/budget`, { headers: { cookie } })).json();
  const user = await login();
  assert.equal((await balance(user)).remainingFen, 500);
  assert.equal((await generate(user, 'gpt-image-2.5', { reject: true })).status, 400);
  assert.equal((await balance(user)).remainingFen, 500);
  const results = await Promise.all(Array.from({ length: 20 }, () => generate(user, 'gpt-image-2.5')));
  assert.equal(results.filter(x => x.status === 202).length, 16);
  assert.equal(results.filter(x => x.status === 202).every(x => x.receipts.some(cookie => cookie.startsWith('gtm_budget_'))), true);
  assert.equal(results.filter(x => x.status === 429).length, 4);
  assert.equal((await balance(user)).remainingFen, 20);
  const demo = await generate(user, 'ignored-client-model', { mode: 'v2' }, 'copy');
  assert.equal(demo.status, 202);
  assert.equal(demo.body.budget.remainingFen, 0);
  const exhausted = await generate(user, 'gpt-image-2-1K');
  assert.equal(exhausted.status, 429);
  assert.equal(exhausted.body.code, 'DAILY_BUDGET_EXCEEDED');
  assert.equal(forwarded, 18);
  const other = await login();
  assert.equal((await balance(other)).remainingFen, 500);
  const owner = await login('test-only-owner');
  assert.equal((await generate(owner, 'gpt-image-2-1K')).body.budget.remainingFen, 490);
  const record = await readFile(path.join(dir, '_usage', 'daily-budget.json'), 'utf8');
  const id = /gtm_workbench_user=([^;]+)/.exec(user)[1];
  assert.equal(record.includes(id), false);
});
