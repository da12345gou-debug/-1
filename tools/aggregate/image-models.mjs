export const imageModels = {
  'gpt-image-2.5': {
    label: 'image2.5 2k',
    sizes: {
      '2:3': '2731x4096', '3:4': '3072x4096', '4:5': '3277x4096',
      '1:1': '4096x4096', '16:9': '4096x2304', '1:2': '4096x2048'
    }
  },
  'gpt-image-2-1K': {
    label: 'image2 1k',
    sizes: {
      '2:3': '1024x1536', '3:4': '1024x1365', '4:5': '1024x1280',
      '1:1': '1024x1024', '16:9': '1536x864', '1:2': '1536x768'
    }
  }
};

export function resolveGenerationModels(body = {}) {
  const count = body.imageCount === undefined ? 1 : body.imageCount;
  if (!Number.isInteger(count) || count < 1 || count > 2) throw Object.assign(new Error('请选择生成 1 张或 2 张。'), { status: 400 });
  const models = body.models === undefined ? Array(count).fill(body.model || 'gpt-image-2-1K') : body.models;
  if (!Array.isArray(models) || models.length !== count || models.some(model => !Object.hasOwn(imageModels, model))) {
    throw Object.assign(new Error('请选择有效的生图模型，并为每张图片设置模型。'), { status: 400 });
  }
  return models;
}

export function resolveImageRequest(body, env = process.env) {
  const model = body.model || env.OPENAI_IMAGE_MODEL || 'gpt-image-2-1K';
  if (!Object.hasOwn(imageModels, model)) {
    throw Object.assign(new Error('请选择 image2.5 2k 或 image2 1k。'), { status: 400 });
  }
  const profile = imageModels[model];
  const layout = body.layout || body.fields?.layout || 'portrait';
  const aspectRatio = body.aspectRatio || body.fields?.aspectRatio || (layout === 'landscape' ? '1:2' : '3:4');
  const allowedRatios = layout === 'landscape' ? ['16:9', '1:2'] : ['2:3', '3:4', '4:5', '1:1'];
  if (!allowedRatios.includes(aspectRatio)) {
    throw Object.assign(new Error('画面比例与当前方向不匹配，请重新选择。'), { status: 400 });
  }
  const is25 = model === 'gpt-image-2.5';
  const apiKey = String(is25 ? env.CHATSHARE_IMAGE_25_API_KEY || '' : body.apiKey || env.OPENAI_API_KEY || '').trim();
  if (!apiKey) {
    throw Object.assign(new Error(`${profile.label} 的服务端密钥尚未配置。`), { status: 400 });
  }
  const apiBaseUrl = is25
    ? 'https://api.chatshare.hk/v1'
    : String(body.apiBaseUrl || env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  return { model, modelLabel: profile.label, apiKey, apiBaseUrl, layout, aspectRatio, size: profile.sizes[aspectRatio] };
}
