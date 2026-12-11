import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, unlink, rmdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { imageModels, resolveImageRequest, resolveGenerationModels } from './image-models.mjs';
import { buildPrompt } from './prompts.mjs';

const env = {
  OPENAI_API_KEY: 'test-legacy-key', OPENAI_BASE_URL: 'https://legacy.example/v1',
  CHATSHARE_IMAGE_25_API_KEY: 'test-25-key'
};
test('each model uses its own credentials and ratio sizes; stale client size cannot override 4K', () => {
  for (const model of Object.keys(imageModels)) {
    for (const [aspectRatio, size] of Object.entries(imageModels[model].sizes)) {
      const request = resolveImageRequest({ model, aspectRatio,
        layout: ['16:9', '1:2'].includes(aspectRatio) ? 'landscape' : 'portrait',
        size: '1024x1024', apiKey: 'client-key', apiBaseUrl: 'https://client.example/v1'
      }, env);
      assert.equal(request.size, size);
      assert.equal(request.apiKey, model === 'gpt-image-2.5' ? env.CHATSHARE_IMAGE_25_API_KEY : 'client-key');
      if (model === 'gpt-image-2.5') assert.equal(request.apiBaseUrl, 'https://api.chatshare.hk/v1');
    }
  }
  assert.equal(resolveImageRequest({}, env).model, 'gpt-image-2-1K');
  assert.equal(resolveImageRequest({}, env).modelLabel, 'image2 1k');
  const renamed = resolveImageRequest({ model: 'gpt-image-2.5', layout: 'portrait', aspectRatio: '3:4' }, env);
  assert.equal(renamed.modelLabel, 'image2.5 2k');
  assert.equal(renamed.model, 'gpt-image-2.5');
  assert.equal(renamed.size, '3072x4096');
});
test('missing 2.5 key cannot fall back to legacy; invalid model and ratio are rejected', () => {
  assert.deepEqual(resolveGenerationModels({ imageCount: 2, models: ['gpt-image-2-1K', 'gpt-image-2.5'] }), ['gpt-image-2-1K', 'gpt-image-2.5']);
  assert.throws(() => resolveGenerationModels({ imageCount: 3 }), /1 张或 2 张/);
  assert.throws(() => resolveGenerationModels({ imageCount: 2, models: ['gpt-image-2-1K'] }), /请选择/);
  assert.throws(() => resolveImageRequest({ model: 'gpt-image-2.5' }, { OPENAI_API_KEY: 'legacy-only' }), /密钥尚未配置/);
  assert.throws(() => resolveImageRequest({ model: 'unknown' }, env), /请选择/);
  assert.throws(() => resolveImageRequest({ model: '__proto__' }, env), /请选择/);
  assert.throws(() => resolveImageRequest({ model: 'gpt-image-2.5', aspectRatio: '16:9' }, env), /方向不匹配/);
});
test('all eight optional-field combinations produce explicit instructions in both layouts', () => {
  for (const layout of ['portrait', 'landscape']) {
    for (let mask = 0; mask < 8; mask++) {
      const fields = {
        layout, mainTone: '绿色', titleColor: '白色', environmentScene: '春日露营',
        mainTitle: mask & 1 ? ' 春夏换新季 ' : '  ',
        subTitle: mask & 2 ? ' 好物分享 ' : '',
        floatingElement: mask & 4 ? ' 花瓣 ' : null
      };
      const prompt = buildPrompt(fields);
      if (mask & 1) assert.match(prompt, /主标题文字为「春夏换新季」/);
      else {
        assert.match(prompt, /没有主标题/);
        assert.doesNotMatch(prompt, /主标题文字为/);
      }
      if (mask & 2) assert.match(prompt, /副标题文字为「好物分享」/);
      else {
        assert.match(prompt, /没有副标题/);
        assert.doesNotMatch(prompt, /副标题文字为/);
      }
      if (mask & 4) assert.match(prompt, /空中漂浮着粉色的简约小「花瓣」/);
      else {
        assert.match(prompt, /没有额外悬浮装饰元素/);
        assert.doesNotMatch(prompt, /空中漂浮着粉色/);
      }
      if (!(mask & 3)) assert.doesNotMatch(prompt, /保证标题突出|标题文字位于|标题颜色为/);
      if (!(mask & 1) && (mask & 2)) assert.match(prompt, /作为唯一文案独立排版/);
      assert.doesNotMatch(prompt, /「」|「undefined」|「null」/);
    }
  }
});
test('removing the mascot removes all mascot prompt clauses in either layout', () => {
  for (const layout of ['portrait', 'landscape']) {
    const fields = { layout, mainTone: '绿色', environmentScene: '露营',
      mainTitle: '换新季', subTitle: '小度智能好物', titleColor: '白色', floatingElement: '花瓣' };
    assert.match(buildPrompt(fields), /小度机器人吉祥物/);
    const prompt = buildPrompt({ ...fields, removeRobot: true });
    assert.doesNotMatch(prompt, /机器人|吉祥物|白色机器角色|脸部屏幕|蓝色尾焰/);
    assert.match(prompt, /副标题文字为「小度智能好物」/);
    assert.match(prompt, /主标题文字为「换新季」/);
    assert.match(prompt, /空中漂浮着粉色的简约小「花瓣」/);
  }
});
test('generation sends only selected references for either model and layout', async t => {
  const output = await mkdtemp(path.join(os.tmpdir(), 'gtm-model-test-'));
  const savedEnv = { ...process.env };
  Object.assign(process.env, env, { NODE_ENV: 'test', OUTPUT_DIR: output, COMBINED_WORKBENCH: '1' });
  const { runGenerate, server } = await import('./server.js');
  const originalFetch = globalThis.fetch;
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  try {
    const variants = Object.keys(imageModels).flatMap(model =>
      ['portrait', 'landscape'].flatMap(layout =>
        [false, true].map(removeRobot => ({ model, layout, removeRobot }))));
    for (const { model, layout, removeRobot } of variants) {
      const calls = [];
      globalThis.fetch = async (url, options) => {
        calls.push({ url, options });
        return new Response(JSON.stringify({ data: [{ b64_json: png }] }), { status: 200 });
      };
      const aspectRatio = layout === 'landscape' ? '16:9' : '3:4';
      const result = await runGenerate({ model, layout, aspectRatio, removeRobot, fields: {} });
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, model === 'gpt-image-2.5' ? 'https://api.chatshare.hk/v1/images/edits' : 'https://legacy.example/v1/images/edits');
      assert.equal(calls[0].options.headers.Authorization, `Bearer ${model === 'gpt-image-2.5' ? env.CHATSHARE_IMAGE_25_API_KEY : env.OPENAI_API_KEY}`);
      const form = calls[0].options.body;
      assert.equal(form.get('model'), model);
      assert.equal(form.get('size'), imageModels[model].sizes[aspectRatio]);
      assert.equal(form.get('n'), '1');
      assert.match(form.get('prompt'), /没有主标题，没有副标题/);
      assert.match(form.get('prompt'), /没有额外悬浮装饰元素/);
      const cameraRule = '图1产品白底图是整张画面唯一的相机视角依据，保持产品在图1中的朝向、俯仰关系，以及顶部、侧面等可见面的比例；场景、展台、接触阴影和机器人均适配产品的现有机位，其他参考图仅提供角色造型，不参与决定相机视角；白底图为俯拍时，整个场景保持相应俯拍，为仰拍时，整个场景保持相应低机位仰拍，不为展示展台顶面而改变机位；仅当图1中多个产品自身的透视明显不一致时，不采用本条机位约束。';
      assert.ok(form.get('prompt').endsWith(removeRobot ? cameraRule.replace('和机器人', '').replace('，其他参考图仅提供角色造型，不参与决定相机视角', '') : cameraRule));
      assert.equal(form.getAll('image[]').length, removeRobot ? 1 : 2);
      assert.equal(form.getAll('image[]')[0].name, 'product-reference.png');
      if (removeRobot) assert.doesNotMatch(form.get('prompt'), /机器人|吉祥物|白色机器角色|脸部屏幕|蓝色尾焰/);
      else {
        assert.equal(form.getAll('image[]')[1].name, 'robot-reference.png');
        assert.match(form.get('prompt'), /小度机器人吉祥物/);
      }
      assert.ok(form.getAll('image[]').every(file => file.size > 1000));
      assert.equal(form.has('quality'), model !== 'gpt-image-2.5');
      assert.equal(result.image, `data:image/png;base64,${png}`);
      assert.equal(result.modelLabel, imageModels[model].label);
      assert.equal(result.requestedSize, form.get('size'));
    }
    const batchCalls = [];
    globalThis.fetch = async (url, options) => { batchCalls.push(options.body); return new Response(JSON.stringify({ data: [{ b64_json: png }] }), { status: 200 }); };
    const batch = { imageCount: 2, models: ['gpt-image-2-1K', 'gpt-image-2.5'], layout: 'portrait', aspectRatio: '3:4', removeRobot: true, fields: { mainTitle: '', subTitle: '', floatingElement: '' } };
    const complete = await runGenerate(batch);
    assert.equal(complete.images.length, 2);
    assert.equal(complete.requestedCount, 2);
    assert.notEqual(complete.images[0].downloadUrl, complete.images[1].downloadUrl);
    assert.deepEqual(batchCalls.map(form => form.get('model')), batch.models);
    assert.equal(batchCalls[0].get('prompt'), batchCalls[1].get('prompt'));
    assert.deepEqual(batchCalls.map(form => form.get('n')), ['1', '1']);
    let partialCalls = 0;
    globalThis.fetch = async (url, options) => {
      partialCalls++;
      return options.body.get('model') === 'gpt-image-2.5' ? new Response(JSON.stringify({ error: { message: 'test provider failure' } }), { status: 400 }) : new Response(JSON.stringify({ data: [{ b64_json: png }] }), { status: 200 });
    };
    const partial = await runGenerate(batch);
    assert.equal(partial.images.length, 1);
    assert.equal(partial.errors[0].index, 2);
    assert.equal(partialCalls, 2);
    let failedCalls = 0;
    globalThis.fetch = async () => { failedCalls++; return new Response(JSON.stringify({ error: { message: 'unsupported 4K size' } }), { status: 400 }); };
    await assert.rejects(runGenerate({ model: 'gpt-image-2.5', fields: {} }), /unsupported 4K size/);
    assert.equal(failedCalls, 1);
    globalThis.fetch = originalFetch;
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const response = await originalFetch(`http://127.0.0.1:${server.address().port}/api/generate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'unknown' })
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /请选择/);
  } finally {
    globalThis.fetch = originalFetch;
    if (server.listening) await new Promise(resolve => server.close(resolve));
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    for (const file of await readdir(output)) await unlink(path.join(output, file));
    await rmdir(output);
  }
});
