import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, utimes, unlink, rmdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

test('public gallery lists all tools by Shanghai calendar day and permits anonymous image downloads', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'gtm-gallery-test-'));
  const env = { ...process.env };
  Object.assign(process.env, { NODE_ENV: 'test', GENERATED_OUTPUT_ROOT: root,
    WORKBENCH_ACCESS_PASSWORD: 'gallery-test-user', WORKBENCH_OWNER_PASSWORD: 'gallery-test-owner' });
  const records = [
    ['aggregate', 'before.png', '2030-01-01T15:59:59Z'],
    ['aggregate', 'today-a.png', '2030-01-01T16:00:01Z'],
    ['copy', 'today-b.png', '2030-01-02T15:59:59Z'],
    ['copy', 'after.png', '2030-01-02T16:00:01Z']
  ];
  for (const [tool, name, date] of records) {
    await mkdir(path.join(root, tool), { recursive: true });
    const file = path.join(root, tool, name);
    await writeFile(file, Buffer.from('test-image'));
    await utimes(file, new Date(date), new Date(date));
  }
  const { server } = await import('../server.js');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    for (const [tool, name] of records) await unlink(path.join(root, tool, name));
    for (const tool of ['aggregate', 'copy']) await rmdir(path.join(root, tool));
    await rmdir(root);
    for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
    Object.assign(process.env, env);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = async password => {
    const response = await fetch(`${base}/api/unlock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    return response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  };
  assert.equal((await fetch(`${base}/api/admin/generated-images?date=2030-01-02`)).status, 200);
  const ordinary = await login('gallery-test-user');
  assert.equal((await fetch(`${base}/api/generated-images?date=2030-01-02`, { headers: { cookie: ordinary } })).status, 200);
  const response = await fetch(`${base}/api/generated-images?date=2030-01-02`);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.timezone, 'Asia/Shanghai');
  assert.equal(data.total, 2);
  assert.deepEqual(data.images.map(x => x.filename).sort(), ['today-a.png', 'today-b.png']);
  assert.equal(data.generatedOutputRoot, undefined);
  const image = data.images[0].downloadUrl;
  assert.equal((await fetch(base + image)).status, 200);
  assert.equal((await fetch(base + image, { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(base + image.replace('/api/generated-images/','/api/admin/generated-images/'))).status, 200);
  assert.equal((await fetch(`${base}/api/generated-images/file?tool=aggregate&path=..%2Fserver.js`)).status, 404);
  assert.equal((await fetch(`${base}/tools/aggregate/`)).status, 401);
  const html = await (await fetch(`${base}/images`)).text();
  assert.match(html, /今日生图查询/);
  assert.doesNotMatch(html, /type="password"|api\/unlock|管理员密码/);
  assert.equal((await fetch(`${base}/admin/images`)).status, 200);
  assert.doesNotMatch(html, /today-a\.png|today-b\.png/);
});
