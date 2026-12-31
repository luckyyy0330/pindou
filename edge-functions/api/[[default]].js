/**
 * 腾讯云 EdgeOne Pages 边缘函数：/api/*
 * 适配 EdgeOne KV 存储（绑定变量名：PINDOU_KV）与免费视觉识图（VISION_API_KEY）
 * 支持国内 5G / Wi-Fi 免梯子直连：
 * - POST /api/auth/register
 * - POST /api/auth/login
 * - GET  /api/auth/me
 * - POST /api/auth/logout
 * - GET  /api/sync
 * - PUT  /api/sync
 * - POST /api/recognize
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=UTF-8' },
  });
}

function getEnvVar(context, name) {
  const fromEnv = context && context.env ? context.env[name] : undefined;
  if (fromEnv !== undefined && fromEnv !== null && fromEnv !== '') return String(fromEnv);
  const fromGlobal = typeof globalThis !== 'undefined' ? globalThis[name] : undefined;
  if (fromGlobal !== undefined && fromGlobal !== null && fromGlobal !== '') return String(fromGlobal);
  return '';
}

function getKv(context) {
  if (context && context.env && context.env.PINDOU_KV) return context.env.PINDOU_KV;
  if (typeof globalThis !== 'undefined' && globalThis.PINDOU_KV) return globalThis.PINDOU_KV;
  if (context && context.env && context.env.DB_KV) return context.env.DB_KV;
  if (typeof globalThis !== 'undefined' && globalThis.DB_KV) return globalThis.DB_KV;
  return null;
}

async function kvGetText(kv, key) {
  try {
    const val = await kv.get(key, { consistency: 'strong' });
    return val ?? null;
  } catch {
    const val = await kv.get(key);
    return val ?? null;
  }
}

async function kvGetJson(kv, key) {
  const raw = await kvGetText(kv, key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function kvPutJson(kv, key, data) {
  await kv.put(key, JSON.stringify(data));
}

function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex) {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function randomHex(byteLen) {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

async function hashPassword(password, saltHex) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

function timingSafeEqualStr(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function authenticate(request, kv) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;

  const sess = await kvGetJson(kv, `sess:${token}`);
  if (!sess || !sess.userId || sess.expiresAt < Date.now()) {
    return null;
  }
  return { id: sess.userId, username: sess.username, token };
}

/* ============================================================================
 * 1. 认证接口：注册 / 登录 / 查询当前用户 / 退出
 * ============================================================================ */
async function handleAuth(pathname, request, kv) {
  if (!kv) {
    return jsonResponse(
      {
        error: 'KV_NOT_BOUND',
        message: '请在 EdgeOne Pages 项目设置中绑定 KV 存储，变量名填 PINDOU_KV',
      },
      503
    );
  }

  if (pathname === '/api/auth/me' && request.method === 'GET') {
    const user = await authenticate(request, kv);
    if (!user) return jsonResponse({ error: 'UNAUTHORIZED', message: '登录已过期' }, 401);
    return jsonResponse({ user: { id: user.id, username: user.username } });
  }

  if (pathname === '/api/auth/logout' && request.method === 'POST') {
    const user = await authenticate(request, kv);
    if (user && typeof kv.delete === 'function') {
      await kv.delete(`sess:${user.token}`).catch(() => {});
    }
    return jsonResponse({ ok: true });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'INVALID_BODY', message: '请求格式错误' }, 400);
  }

  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  const userKey = `user:name:${username.toLowerCase()}`;

  if (username.length < 2 || username.length > 24) {
    return jsonResponse({ error: 'INVALID_USERNAME', message: '用户名长度需在 2~24 个字符之间' }, 400);
  }
  if (password.length < 6 || password.length > 64) {
    return jsonResponse({ error: 'INVALID_PASSWORD', message: '密码长度需至少 6 位' }, 400);
  }

  if (pathname === '/api/auth/register') {
    const existing = await kvGetJson(kv, userKey);
    if (existing) {
      return jsonResponse({ error: 'USERNAME_TAKEN', message: '该用户名已被注册，请直接登录或换一个' }, 409);
    }

    const userId = `u_${randomHex(12)}`;
    const salt = randomHex(16);
    const passwordHash = await hashPassword(password, salt);
    const now = Date.now();
    const token = randomHex(32);

    await Promise.all([
      kvPutJson(kv, userKey, { id: userId, username, passwordHash, salt, createdAt: now }),
      kvPutJson(kv, `sess:${token}`, {
        userId,
        username,
        expiresAt: now + SESSION_TTL_MS,
        createdAt: now,
      }),
    ]);

    return jsonResponse({ token, user: { id: userId, username } }, 201);
  }

  if (pathname === '/api/auth/login') {
    const record = await kvGetJson(kv, userKey);
    if (!record || !record.passwordHash || !record.salt) {
      return jsonResponse({ error: 'INVALID_CREDENTIALS', message: '用户名或密码错误' }, 401);
    }

    const candidate = await hashPassword(password, record.salt);
    if (!timingSafeEqualStr(candidate, record.passwordHash)) {
      return jsonResponse({ error: 'INVALID_CREDENTIALS', message: '用户名或密码错误' }, 401);
    }

    const now = Date.now();
    const token = randomHex(32);
    await kvPutJson(kv, `sess:${token}`, {
      userId: record.id,
      username: record.username,
      expiresAt: now + SESSION_TTL_MS,
      createdAt: now,
    });

    return jsonResponse({ token, user: { id: record.id, username: record.username } });
  }

  return jsonResponse({ error: 'NOT_FOUND' }, 404);
}

/* ============================================================================
 * 2. 多端云同步（每张图纸独立 KV 键，突破单值大小限制）
 * ============================================================================ */
async function handleSync(request, kv) {
  if (!kv) {
    return jsonResponse(
      { error: 'KV_NOT_BOUND', message: '请在 EdgeOne Pages 项目设置中绑定 PINDOU_KV' },
      503
    );
  }

  const user = await authenticate(request, kv);
  if (!user) {
    return jsonResponse({ error: 'UNAUTHORIZED', message: '请先登录' }, 401);
  }

  const stateKey = `state:${user.id}`;

  if (request.method === 'GET') {
    const state = await kvGetJson(kv, stateKey);
    if (!state) {
      return jsonResponse({ empty: true, patterns: [], inventory: {}, records: [], updatedAt: 0 });
    }

    const ids = Array.isArray(state.patternIds) ? state.patternIds : [];
    const loaded = await Promise.all(ids.map((id) => kvGetJson(kv, `pat:${user.id}:${id}`)));
    const patterns = loaded.filter(Boolean);

    return jsonResponse({
      empty: false,
      patterns,
      inventory: state.inventory || {},
      records: Array.isArray(state.records) ? state.records : [],
      updatedAt: state.updatedAt || Date.now(),
    });
  }

  if (request.method === 'PUT') {
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'INVALID_BODY', message: '同步数据格式错误' }, 400);
    }

    const patterns = Array.isArray(body.patterns) ? body.patterns : [];
    const inventory = body.inventory || {};
    const records = Array.isArray(body.records) ? body.records : [];
    const now = Date.now();

    const prevState = await kvGetJson(kv, stateKey);
    const prevIds = new Set(Array.isArray(prevState?.patternIds) ? prevState.patternIds : []);
    const nextIds = patterns.map((p) => p && p.id).filter(Boolean);
    const nextIdSet = new Set(nextIds);

    const ops = [];

    // 写入每张图纸
    for (const pat of patterns) {
      if (!pat || !pat.id) continue;
      ops.push(kvPutJson(kv, `pat:${user.id}:${pat.id}`, pat));
    }

    // 清理已删除图纸
    if (typeof kv.delete === 'function') {
      for (const oldId of prevIds) {
        if (!nextIdSet.has(oldId)) {
          ops.push(kv.delete(`pat:${user.id}:${oldId}`).catch(() => {}));
        }
      }
    }

    // 更新状态索引
    ops.push(
      kvPutJson(kv, stateKey, {
        patternIds: nextIds,
        inventory,
        records,
        updatedAt: now,
      })
    );

    await Promise.all(ops);
    return jsonResponse({ ok: true, updatedAt: now });
  }

  return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405);
}

/* ============================================================================
 * 3. AI 视觉识图转发（智谱 glm-4v-flash 国内直连秒通）
 * ============================================================================ */
const PROMPT = `你是一位专业的拼豆图纸识别助手。请仔细查看这张拼豆图纸（通常是 MARD 拼豆色号体系，如 A1-A26、B1-B32、C1-C29、D1-D26、E1-E24、F1-F25、G1-G21、H1-H23、M1-M15、P/Q/R/T/Y/ZG 等）。
任务：
1. 优先读取图纸底部、顶部或侧边自带的「色号与数量统计表」（例如 H7:55、A9×99 或色块下方标着数字）。
2. 如果图片中没有现成的色号统计表，请尽量根据网格内标注的色号文字统计每个色号的颗数。
3. 严格只返回 JSON，不要输出任何多余解释或 Markdown 标记，格式如下：
{"title":"给这个图案起一个2-8字简短中文名","items":[{"code":"H7","count":55},{"code":"A9","count":99}]}
注意：code 必须是大写标准色号，count 必须是正整数，不要把尺寸标尺数字或总计数字当成单个色号数量。`;

async function handleRecognize(request, context, kv) {
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', message: '仅支持 POST 请求' }, 405);
  }

  if (kv) {
    const user = await authenticate(request, kv);
    if (!user) {
      return jsonResponse(
        { error: 'AUTH_REQUIRED', message: '请先登录账号后再使用云端免费 AI 识图' },
        401
      );
    }
  }

  const apiKey = getEnvVar(context, 'VISION_API_KEY').trim();
  if (!apiKey) {
    return jsonResponse(
      {
        error: 'NOT_CONFIGURED',
        message: '请在 EdgeOne Pages 项目环境变量中配置 VISION_API_KEY',
      },
      503
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'INVALID_BODY', message: '请求体格式错误' }, 400);
  }

  if (!body.imageDataUrl || !String(body.imageDataUrl).startsWith('data:image/')) {
    return jsonResponse({ error: 'MISSING_IMAGE', message: '缺少有效图片数据' }, 400);
  }

  const endpoint =
    getEnvVar(context, 'VISION_API_URL').trim() ||
    'https://open.bigmodel.cn/api/paas/v4/chat/completions';
  const model = getEnvVar(context, 'VISION_MODEL').trim() || 'glm-4v-flash';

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
      return jsonResponse(
        {
          error: 'UPSTREAM_ERROR',
          message: `视觉模型返回错误 (${upstream.status}): ${detail.slice(0, 160)}`,
        },
        502
      );
    }

    const data = await upstream.json();
    const content = data?.choices?.[0]?.message?.content ?? '';
    return jsonResponse({ content }, 200);
  } catch (err) {
    return jsonResponse(
      {
        error: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : '云端请求视觉模型失败',
      },
      500
    );
  }
}

const DEFAULT_UPSTREAM_BASE = 'https://pindou.paristsutsuiusem.workers.dev';

/** 未绑定 EdgeOne KV 时，自动通过云端高速转发到已就绪的 Cloudflare Worker + D1 后端 */
async function proxyToCloudflareBackend(request, context, url) {
  const upstreamBase = (getEnvVar(context, 'UPSTREAM_API_BASE').trim() || DEFAULT_UPSTREAM_BASE).replace(
    /\/+$/,
    ''
  );
  const targetUrl = `${upstreamBase}${url.pathname}${url.search}`;

  const headers = new Headers();
  const contentType = request.headers.get('Content-Type');
  if (contentType) headers.set('Content-Type', contentType);
  const auth = request.headers.get('Authorization');
  if (auth) headers.set('Authorization', auth);

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const upstreamRes = await fetch(targetUrl, {
    method: request.method,
    headers,
    body,
  });

  const respHeaders = new Headers(CORS_HEADERS);
  const respContentType = upstreamRes.headers.get('Content-Type');
  respHeaders.set('Content-Type', respContentType || 'application/json; charset=UTF-8');

  const respBody = await upstreamRes.arrayBuffer();
  return new Response(respBody, {
    status: upstreamRes.status,
    headers: respHeaders,
  });
}

export async function onRequest(context) {
  const { request } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const kv = getKv(context);

  try {
    // 若 EdgeOne KV 尚未审批/绑定：
    // 1. /api/recognize 若在 EdgeOne 环境变量配了 VISION_API_KEY，直接由国内边缘节点请求视觉模型（免绕路）
    // 2. 其余请求（以及未在 EdgeOne 配 Key 时的识图）自动透传至 Cloudflare Worker + D1 后端
    if (!kv) {
      if (url.pathname === '/api/recognize' && getEnvVar(context, 'VISION_API_KEY').trim()) {
        return await handleRecognize(request, context, null);
      }
      return await proxyToCloudflareBackend(request, context, url);
    }

    if (url.pathname.startsWith('/api/auth/')) {
      return await handleAuth(url.pathname, request, kv);
    }
    if (url.pathname === '/api/sync') {
      return await handleSync(request, kv);
    }
    if (url.pathname === '/api/recognize') {
      return await handleRecognize(request, context, kv);
    }
    return jsonResponse({ error: 'NOT_FOUND', path: url.pathname }, 404);
  } catch (err) {
    return jsonResponse(
      {
        error: 'INTERNAL_ERROR',
        message: err instanceof Error ? err.message : '服务端处理异常',
      },
      500
    );
  }
}

export default onRequest;
