/**
 * Cloudflare Pages Function: POST /api/recognize
 * 服务端安全代理视觉大模型，API Key 仅存于 Cloudflare 后台环境变量（VISION_API_KEY），
 * 让网页 PWA（iPhone/安卓/电脑）和打包后的原生安卓 APK 全部免填 Key 一键识图！
 */

interface Env {
  VISION_API_KEY?: string;
  VISION_API_URL?: string;
  VISION_MODEL?: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const PROMPT = `你是一位专业的拼豆图纸识别助手。请仔细查看这张拼豆图纸（通常是 MARD 拼豆色号体系，如 A1-A26、B1-B32、C1-C29、D1-D26、E1-E24、F1-F25、G1-G21、H1-H23、M1-M15、P/Q/R/T/Y/ZG 等）。
任务：
1. 优先读取图纸底部、顶部或侧边自带的「色号与数量统计表」（例如 H7:55、A9×99 或色块下方标着数字）。
2. 如果图片中没有现成的色号统计表，请尽量根据网格内标注的色号文字统计每个色号的颗数。
3. 严格只返回 JSON，不要输出任何多余解释或 Markdown 标记，格式如下：
{"title":"给这个图案起一个2-8字简短中文名","items":[{"code":"H7","count":55},{"code":"A9","count":99}]}
注意：code 必须是大写标准色号，count 必须是正整数，不要把尺寸标尺数字或总计数字当成单个色号数量。`;

export const onRequestOptions = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;

  const apiKey = env.VISION_API_KEY?.trim();
  if (!apiKey) {
    return new Response(
      JSON.stringify({
        error: 'NOT_CONFIGURED',
        message: '云端尚未配置 VISION_API_KEY 环境变量',
      }),
      {
        status: 503,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      }
    );
  }

  let body: { imageDataUrl?: string };
  try {
    body = (await request.json()) as { imageDataUrl?: string };
  } catch {
    return new Response(JSON.stringify({ error: 'INVALID_BODY', message: '请求体格式错误' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  if (!body.imageDataUrl || !body.imageDataUrl.startsWith('data:image/')) {
    return new Response(JSON.stringify({ error: 'MISSING_IMAGE', message: '缺少有效图片数据' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const endpoint =
    env.VISION_API_URL?.trim() || 'https://open.bigmodel.cn/api/paas/v4/chat/completions';
  const model = env.VISION_MODEL?.trim() || 'glm-4v-flash';

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: PROMPT },
              { type: 'image_url', image_url: { url: body.imageDataUrl } },
            ],
          },
        ],
      }),
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      return new Response(
        JSON.stringify({
          error: 'UPSTREAM_ERROR',
          message: `视觉模型返回错误 (${upstream.status}): ${detail.slice(0, 160)}`,
        }),
        {
          status: 502,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        }
      );
    }

    const data = (await upstream.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data?.choices?.[0]?.message?.content ?? '';

    return new Response(JSON.stringify({ content }), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : '云端请求视觉模型失败',
      }),
      {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      }
    );
  }
};
