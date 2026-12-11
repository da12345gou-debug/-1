import { imageModels } from '../aggregate/image-models.mjs';

const sizes = {
  'gpt-image-2-1K': { '16:9': '1536x864', '9:16': '864x1536', '3:4': '1024x1360', '4:3': '1360x1024', '1:1': '1024x1024', '4:5': '1024x1280', '5:4': '1280x1024' },
  'gpt-image-2.5': { '16:9': '4096x2304', '9:16': '2304x4096', '3:4': '3072x4096', '4:3': '4096x3072', '1:1': '4096x4096', '4:5': '3277x4096', '5:4': '4096x3277' }
};

export function resolveDemoImageRequest(body = {}, env = process.env) {
  const model = body.model || 'gpt-image-2-1K';
  if (!Object.hasOwn(imageModels, model)) throw Object.assign(new Error('请选择 image2 1k 或 image2.5 2k。'), { status: 400 });
  const is25 = model === 'gpt-image-2.5';
  const apiKey = String(is25 ? env.CHATSHARE_IMAGE_25_API_KEY || '' : env.OPENAI_API_KEY || '').trim();
  if (!apiKey) throw Object.assign(new Error(`${imageModels[model].label} 的服务端密钥尚未配置。`), { status: 400 });
  const ratio = String(body.mode === 'v1.5' ? 'original' : body.ratio || 'original').trim().replace('：', ':');
  if (!['original', 'keep-original', ...Object.keys(sizes[model])].includes(ratio)) throw Object.assign(new Error('请选择有效的输出尺寸。'), { status: 400 });
  return { model, modelLabel: imageModels[model].label, is25, apiKey,
    apiBaseUrl: is25 ? 'https://api.chatshare.hk/v1' : String(env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/+$/, ''),
    size: sizes[model][ratio] || 'auto' };
}
