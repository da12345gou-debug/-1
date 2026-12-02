import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, utimes, unlink, rmdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

test('administrator gallery lists all tools by Shanghai calendar day and protects image downloads', async t => {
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
  assert.equal((await fetch(`${base}/api/admin/generated-images?date=2030-01-02`)).status, 403);
  const ordinary = await login('gallery-test-user');
  assert.equal((await fetch(`${base}/api/admin/generated-images?date=2030-01-02`, { headers: { cookie: ordinary } })).status, 403);
  const owner = await login('gallery-test-owner');
  const response = await fetch(`${base}/api/admin/generated-images?date=2030-01-02`, { headers: { cookie: owner } });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.timezone, 'Asia/Shanghai');
  assert.equal(data.total, 2);
  assert.deepEqual(data.images.map(x => x.filename).sort(), ['today-a.png', 'today-b.png']);
  const image = data.images[0].downloadUrl;
  assert.equal((await fetch(base + image, { headers: { cookie: ordinary } })).status, 403);
  assert.equal((await fetch(base + image, { headers: { cookie: owner } })).status, 200);
  const html = await (await fetch(`${base}/admin/images`)).text();
  assert.match(html, /管理员查看/);
  assert.doesNotMatch(html, /today-a\.png|today-b\.png/);
});
