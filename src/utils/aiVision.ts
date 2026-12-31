import { MARD_291 } from '../data/palettes';
import { parseUsageTextToMap } from './legendOcr';
import { loadAuthSession } from './storage';
import { apiUrl, getApiBase } from './cloudApi';

const AI_CONFIG_KEY = 'pindou_studio_ai_vision_config_v1';
const VALID_MARD_SET = new Set(MARD_291.map((c) => c.code.toUpperCase()));

export interface AiVisionConfig {
  providerId: string;
  endpoint: string;
  model: string;
  apiKey: string;
}

export interface AiProviderPreset {
  id: string;
  name: string;
  tip: string;
  endpoint: string;
  model: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'zhipu',
    name: '智谱 GLM-4V-Flash（推荐·有免费额度）',
    tip: '去 open.bigmodel.cn 免费领取 API Key 即可使用',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4v-flash',
  },
  {
    id: 'qwen',
    name: '阿里通义千问 Qwen-VL',
    tip: '百炼平台 dashscope.aliyuncs.com 获取 Key',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen-vl-plus',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow',
    tip: '支持 Qwen2.5-VL 等开源视觉大模型',
    endpoint: 'https://api.siliconflow.cn/v1/chat/completions',
    model: 'Qwen/Qwen2.5-VL-72B-Instruct',
  },
  {
    id: 'custom',
    name: '自定义 OpenAI 兼容接口',
    tip: '兼容 Gemini / OpenAI / 豆包 / OneAPI 等',
    endpoint: '',
    model: '',
  },
];

export function loadAiVisionConfig(): AiVisionConfig {
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiVisionConfig>;
      return {
        providerId: parsed.providerId ?? 'zhipu',
        endpoint: parsed.endpoint ?? AI_PROVIDER_PRESETS[0].endpoint,
        model: parsed.model ?? AI_PROVIDER_PRESETS[0].model,
        apiKey: parsed.apiKey ?? '',
      };
    }
  } catch {
    // ignore
  }
  return {
    providerId: 'zhipu',
    endpoint: AI_PROVIDER_PRESETS[0].endpoint,
    model: AI_PROVIDER_PRESETS[0].model,
    apiKey: '',
  };
}

export function saveAiVisionConfig(config: AiVisionConfig): void {
  try {
    localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

function imageToVisionDataUrl(image: HTMLImageElement, maxSide = 1400): string {
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const w = Math.max(1, Math.round(image.naturalWidth * scale));
  const h = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法读取图片画布');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(image, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.9);
}

/** 统一解析模型返回的 JSON 或纯文本为 MARD 白名单用量表 */
function parseModelContent(content: string): { title?: string; usage: Record<string, number> } {
  const usage: Record<string, number> = {};
  let title: string | undefined;

  try {
    const cleaned = content
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as {
        title?: string;
        items?: { code?: string; count?: number }[];
      };
      if (parsed.title && typeof parsed.title === 'string') {
        title = parsed.title.trim();
      }
      if (Array.isArray(parsed.items)) {
        for (const item of parsed.items) {
          const code = String(item.code ?? '')
            .trim()
            .toUpperCase();
          const count = Math.round(Number(item.count));
          if (code && count > 0 && VALID_MARD_SET.has(code)) {
            usage[code] = (usage[code] ?? 0) + count;
          }
        }
      }
    }
  } catch {
    // 走文本正则兜底
  }

  if (Object.keys(usage).length === 0) {
    Object.assign(usage, parseUsageTextToMap(content));
  }

  return { title, usage };
}

/**
 * 智能识图入口：
 * 1. 优先免填 Key 请求云端同源 /api/recognize（或 APK 配置的 VITE_API_BASE + /api/recognize）
 * 2. 若云端未配置且用户本地填了 Key，自动走本地直连
 * 3. 都未配置时抛出 NEED_CONFIG 提示引导
 */
export async function recognizePatternWithAi(
  image: HTMLImageElement,
  localConfig: AiVisionConfig
): Promise<{ title?: string; usage: Record<string, number> }> {
  const dataUrl = imageToVisionDataUrl(image, 1400);

  // 1. 优先尝试云端免 Key 转发接口（自动携带登录 Token，兼容用户切换的服务器地址）
  const proxyUrl = apiUrl('/api/recognize');
  const session = loadAuthSession();
  const hasLocalKey = Boolean(localConfig.apiKey.trim());
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.token) {
    headers.Authorization = `Bearer ${session.token}`;
  }

  let cloudErrorMsg: string | null = null;

  try {
    const proxyRes = await fetch(proxyUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ imageDataUrl: dataUrl }),
    });

    if (proxyRes.ok) {
      const json = (await proxyRes.json()) as { content?: string };
      if (json.content) {
        return parseModelContent(json.content);
      }
      cloudErrorMsg = '云端识图返回为空，请重试';
    } else if (proxyRes.status === 401) {
      const errJson = (await proxyRes.json().catch(() => null)) as { message?: string } | null;
      cloudErrorMsg = errJson?.message || '请先登录账号后再使用云端免 Key 识图';
    } else if (proxyRes.status === 503) {
      const errJson = (await proxyRes.json().catch(() => null)) as { message?: string } | null;
      cloudErrorMsg =
        errJson?.message || '云端尚未配置 VISION_API_KEY（请先在云端后台添加，或点右侧齿轮填自己的 Key）';
    } else if (proxyRes.status !== 404 && proxyRes.status !== 405) {
      const errJson = (await proxyRes.json().catch(() => null)) as { message?: string } | null;
      cloudErrorMsg = errJson?.message || `云端识图失败 (${proxyRes.status})`;
    }
  } catch {
    const target = getApiBase() || window.location.origin;
    cloudErrorMsg = `无法连接云端服务器 (${target})，请检查网络或在登录页切换服务器地址`;
  }

  // 若云端明确返回错误且用户未填本地 Key，直接如实反馈，不再误导性地自动弹填 Key 框
  if (cloudErrorMsg && !hasLocalKey) {
    throw new Error(cloudErrorMsg);
  }

  // 2. 回退：仅本地开发无后端（404/405）或用户主动在本地填了 Key 时，走本地直连
  if (!hasLocalKey) {
    throw new Error('NEED_CONFIG');
  }
  if (!localConfig.endpoint.trim() || !localConfig.model.trim()) {
    throw new Error('请填写完整的接口地址和模型名称');
  }

  const prompt = `你是一位专业的拼豆图纸识别助手。请仔细查看这张拼豆图纸（MARD 色号体系）。
1. 优先读取图纸自带的「色号与数量统计表」（如 H7:55、A9×99）。
2. 如无统计表，请根据网格内色号统计每个色号的颗数。
3. 严格只返回 JSON：{"title":"2-8字中文名","items":[{"code":"H7","count":55}]}`;

  let response: Response;
  try {
    response = await fetch(localConfig.endpoint.trim(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localConfig.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: localConfig.model.trim(),
        temperature: 0.1,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });
  } catch {
    throw new Error(
      cloudErrorMsg
        ? `${cloudErrorMsg}；本地直连也失败（请检查网络或重新安装最新版 APK）`
        : '直连视觉模型失败（请检查网络、接口地址或重新安装最新版 APK）'
    );
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`接口请求失败 (${response.status})：${errText.slice(0, 120)}`);
  }

  const json = await response.json();
  const content: string = json?.choices?.[0]?.message?.content ?? '';
  if (!content) throw new Error('模型未返回有效内容');
  return parseModelContent(content);
}
