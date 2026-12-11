import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, unlink, rmdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { resolveDemoImageRequest } from './image-models.mjs';
import { buildV15Prompt } from './preserve-original.mjs';

const config = { OPENAI_API_KEY: 'test-copy-legacy-key', OPENAI_BASE_URL: 'https://legacy.example/v1', CHATSHARE_IMAGE_25_API_KEY: 'test-copy-25-key' };
test('DEMO models keep independent providers and default to image2 1k', () => {
  assert.equal(resolveDemoImageRequest({}, config).modelLabel, 'image2 1k');
  assert.equal(resolveDemoImageRequest({}, config).size, 'auto');
  const next = resolveDemoImageRequest({ model: 'gpt-image-2.5', ratio: '3:4' }, config);
  assert.equal(next.apiKey, config.CHATSHARE_IMAGE_25_API_KEY);
  assert.equal(next.apiBaseUrl, 'https://api.chatshare.hk/v1');
  assert.equal(next.size, '3072x4096');
  assert.equal(resolveDemoImageRequest({ ratio: '3:4' }, config).size, '1024x1360');
  for (const model of ['gpt-image-2-1K', 'gpt-image-2.5']) assert.equal(resolveDemoImageRequest({ model, mode: 'v1.5', ratio: '16:9' }, config).size, 'auto');
  assert.throws(() => resolveDemoImageRequest({ model: 'gpt-image-2.5' }, { OPENAI_API_KEY: 'legacy-only' }), /密钥尚未配置/);
  assert.throws(() => resolveDemoImageRequest({ model: 'invalid' }, config), /请选择/);
  assert.throws(() => resolveDemoImageRequest({ ratio: '5:7' }, config), /输出尺寸/);
});

test('all DEMO versions route every image stage to the chosen model and archive URL results', async () => {
  const output = await mkdtemp(path.join(os.tmpdir(), 'demo-models-'));
  const savedEnv = { ...process.env }, originalFetch = globalThis.fetch;
  Object.assign(process.env, config, { NODE_ENV: 'test', COMBINED_WORKBENCH: '1', OUTPUT_DIR: output });
  const { runGenerateJob, server } = await import('./server.js');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+ioAAAAASUVORK5CYII=', 'base64');
  const dataUrl = 'data:image/png;base64,' + png.toString('base64');
  try {
    for (const model of ['gpt-image-2-1K', 'gpt-image-2.5']) for (const mode of ['v1', 'v1.5', 'v2']) {
      const calls = [];
      globalThis.fetch = async (url, options = {}) => {
        calls.push({ url: String(url), options });
        if (String(url).endsWith('/chat/completions')) return new Response(JSON.stringify({ choices: [{ message: { content: 'Precise scene and product slot analysis.' } }] }), { status: 200 });
        if (String(url).startsWith('https://files.example/')) return new Response(png, { status: 200, headers: { 'content-type': 'image/png' } });
        return new Response(JSON.stringify({ data: [{ url: 'https://files.example/generated.png' }] }), { status: 200 });
      };
      const job = {};
      await runGenerateJob(job, { model, mode, ratio: '3:4', referenceImage: dataUrl, productImage: dataUrl, mainTitle: '主标题', subTitle: '副标题', adjustments: '暖色调' });
      assert.equal(job.status, 'done', job.error);
      assert.equal(job.model, model);
      assert.ok(job.downloadUrl.startsWith('/outputs/'));
      assert.deepEqual(await readFile(path.join(output, path.basename(job.downloadUrl))), png);
      const profile = resolveDemoImageRequest({ model, mode, ratio: '3:4' }, config);
      const imageCalls = calls.filter(call => /\/images\/(edits|generations)$/.test(call.url));
      assert.equal(imageCalls.length, mode === 'v2' ? 2 : 1);
      for (const call of imageCalls) {
        assert.ok(call.url.startsWith(profile.apiBaseUrl));
        assert.equal(call.options.headers.Authorization, 'Bearer ' + profile.apiKey);
        const body = call.options.body;
        if (body instanceof FormData) {
          assert.equal(body.get('model'), model); assert.equal(body.get('size'), profile.size);
          assert.equal(body.getAll('image[]').length, 2);
          if (mode === 'v1.5') {
            assert.equal(call.url.endsWith('/images/edits'), true);
            assert.deepEqual(body.getAll('image[]').map(image => image.name), ['reference-kv.png', 'product-reference.png']);
            assert.match(body.get('prompt'), /禁止重新生成整张海报/);
            assert.match(body.get('prompt'), /原图锁定约束优先于补充要求/);
          }
          assert.equal(body.has('quality'), !profile.is25);
          assert.equal(body.has('output_format'), !profile.is25);
        } else {
          const payload = JSON.parse(body); assert.equal(payload.model, model); assert.equal(payload.size, profile.size);
          assert.equal(Object.hasOwn(payload, 'quality'), !profile.is25);
        }
      }
      const vision = calls.filter(call => call.url.endsWith('/chat/completions'));
      assert.equal(vision.length, mode === 'v2' ? 2 : 0);
      assert.ok(vision.every(call => call.url.startsWith(config.OPENAI_BASE_URL) && call.options.headers.Authorization === 'Bearer ' + config.OPENAI_API_KEY));
    }
    let failedCalls = 0;
    globalThis.fetch = async () => { failedCalls++; return new Response(JSON.stringify({ error: { message: 'provider unavailable' } }), { status: 503 }); };
    const failed = {};
    await runGenerateJob(failed, { model: 'gpt-image-2.5', mode: 'v1', referenceImage: dataUrl, productImage: dataUrl });
    assert.equal(failed.status, 'error'); assert.equal(failedCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (server.listening) await new Promise(resolve => server.close(resolve));
    for (const name of await readdir(output)) await unlink(path.join(output, name));
    await rmdir(output);
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
  }
});

test('1.5 keeps untouched titles and limits edits even when adjustments request a new scene', () => {
  for (const mainTitle of ['', '   ', '新品发布']) for (const subTitle of ['', '智能好物']) {
    const prompt = buildV15Prompt({ mainTitle, subTitle, adjustments: '更换背景和全局色调' });
    assert.match(prompt, /仅在需要替换的原产品轮廓内/);
    assert.match(prompt, /不裁切、不扩图、不拉伸/);
    assert.match(prompt, /忽略这些冲突要求，保留原图/);
    if (!mainTitle.trim()) assert.match(prompt, /主标题：未填写，逐字保留/);
    else assert.match(prompt, /仅替换原有主标题区域的文字为 "新品发布"/);
    if (!subTitle) assert.match(prompt, /副标题：未填写，逐字保留/);
    else assert.match(prompt, /仅替换原有副标题区域的文字为 "智能好物"/);
  }
});
