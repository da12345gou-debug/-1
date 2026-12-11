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
  const demo = await generate(user, 'gpt-image-2-1K', { mode: 'v2' }, 'copy');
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
  const mixed = await generate(other, 'gpt-image-2-1K', { imageCount: 2, models: ['gpt-image-2-1K', 'gpt-image-2.5'] });
  assert.equal(mixed.status, 202);
  assert.equal(mixed.body.budget.remainingFen, 460);
  const demo25 = await generate(other, 'gpt-image-2.5', { mode: 'v1' }, 'copy');
  assert.equal(demo25.body.budget.remainingFen, 430);
  const demo25Fusion = await generate(other, 'gpt-image-2.5', { mode: 'v2' }, 'copy');
  assert.equal(demo25Fusion.body.budget.remainingFen, 370);
  const preserve = await generate(other, 'gpt-image-2.5', { mode: 'v1.5' }, 'copy');
  assert.equal(preserve.status, 202);
  assert.equal(preserve.body.budget.remainingFen, 340);
  assert.equal((await generate(other, 'invalid-demo-model', { mode: 'v1' }, 'copy')).status, 400);
  assert.ok(mixed.receipts.some(cookie => /\.40\./.test(cookie)));
  assert.equal((await generate(other, 'gpt-image-2-1K', { imageCount: 3 })).status, 400);
  assert.equal((await generate(other, 'gpt-image-2-1K', { imageCount: 2, models: ['gpt-image-2.5'] })).status, 400);
  const grant = async cookie => fetch(base + '/api/admin/unlimited-device-grant', { method: 'POST', headers: { cookie } });
  assert.equal((await grant(user)).status, 403);
  const authorization = await (await grant(owner)).json();
  const claimed = await fetch(base + '/api/device-unlimited/claim', { method: 'POST', headers: { cookie: user, 'Content-Type': 'application/json' }, body: JSON.stringify({ token: authorization.token }) });
  assert.equal(claimed.status, 200);
  const deviceCookie = claimed.headers.getSetCookie()[0].split(';')[0];
  const trusted = user + '; ' + deviceCookie;
  assert.equal((await balance(trusted)).unlimited, true);
  assert.equal((await balance(trusted)).remainingFen, null);
  const unlimited = await Promise.all(Array.from({ length: 20 }, () => generate(trusted, 'gpt-image-2.5')));
  assert.ok(unlimited.every(result => result.status === 202));
  assert.equal((await balance(other + '; ' + deviceCookie)).unlimited, false);
  assert.equal((await generate(user, 'gpt-image-2-1K')).status, 429);
  const record = await readFile(path.join(dir, '_usage', 'daily-budget.json'), 'utf8');
  const id = /gtm_workbench_user=([^;]+)/.exec(user)[1];
  assert.equal(record.includes(id), false);
});
