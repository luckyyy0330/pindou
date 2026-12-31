/**
 * Cloudflare Worker 全栈入口：
 * - /api/auth/*    : D1 账号注册、登录、会话校验、退出（Web Crypto PBKDF2 加盐加密）
 * - /api/sync      : 多端云同步（每张图纸独立行存储，支持大量高清原图图纸）
 * - /api/recognize : 带登录鉴权的云端免 Key 视觉识图转发
 * - 其余路径        : ASSETS 静态托管前端 PWA
 */

interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

interface Env {
  ASSETS: Fetcher;
  DB?: D1Database;
  VISION_API_KEY?: string;
  VISION_API_URL?: string;
  VISION_MODEL?: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 天免重复登录

let schemaInitialized = false;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function randomHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

/** PBKDF2-SHA256 (100,000 次迭代) 密码哈希 */
async function hashPassword(password: string, saltHex: string): Promise<string> {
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
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

/** 常量时间字符串比对，防止时序攻击 */
function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** 自动幂等建表（用户无需手动跑 SQL 迁移） */
async function ensureSchema(db: D1Database): Promise<void> {
  if (schemaInitialized) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS user_patterns (
        user_id TEXT NOT NULL,
        id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, id)
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS user_state (
        user_id TEXT PRIMARY KEY,
        inventory_json TEXT NOT NULL,
        records_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )`
    ),
  ]);
  schemaInitialized = true;
}

/** 从 Authorization: Bearer <token> 解析当前登录用户 */
async function authenticate(
  request: Request,
  db: D1Database
): Promise<{ id: string; username: string; token: string } | null> {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;

  await ensureSchema(db);
  const now = Date.now();
  const row = await db
    .prepare(
      `SELECT u.id AS id, u.username AS username, s.expires_at AS expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .bind(token)
    .first<{ id: string; username: string; expires_at: number }>();

  if (!row || row.expires_at < now) {
    return null;
  }
  return { id: row.id, username: row.username, token };
}

/* ============================================================================
 * 1. 账号注册 / 登录 / 会话校验 / 登出
 * ============================================================================ */
async function handleAuth(pathname: string, request: Request, env: Env): Promise<Response> {
  if (!env.DB) {
    return jsonResponse(
      {
        error: 'DB_NOT_BOUND',
        message: '云端数据库尚未绑定（请在 Cloudflare Worker Settings → Bindings 中绑定 D1 为 DB）',
      },
      503
    );
  }
  const db = env.DB;
  await ensureSchema(db);

  if (pathname === '/api/auth/me' && request.method === 'GET') {
    const user = await authenticate(request, db);
    if (!user) return jsonResponse({ error: 'UNAUTHORIZED', message: '登录已过期' }, 401);
    return jsonResponse({ user: { id: user.id, username: user.username } });
  }

  if (pathname === '/api/auth/logout' && request.method === 'POST') {
    const user = await authenticate(request, db);
    if (user) {
      await db.prepare('DELETE FROM sessions WHERE token = ?').bind(user.token).run();
    }
    return jsonResponse({ ok: true });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405);
  }

  let body: { username?: string; password?: string };
  try {
    body = (await request.json()) as { username?: string; password?: string };
  } catch {
    return jsonResponse({ error: 'INVALID_BODY', message: '请求格式错误' }, 400);
  }

  const username = (body.username ?? '').trim();
  const password = body.password ?? '';

  if (username.length < 2 || username.length > 24) {
    return jsonResponse({ error: 'INVALID_USERNAME', message: '用户名长度需在 2~24 个字符之间' }, 400);
  }
  if (password.length < 6 || password.length > 64) {
    return jsonResponse({ error: 'INVALID_PASSWORD', message: '密码长度需至少 6 位' }, 400);
  }

  if (pathname === '/api/auth/register') {
    const existing = await db
      .prepare('SELECT id FROM users WHERE username = ?')
      .bind(username)
      .first<{ id: string }>();
    if (existing) {
      return jsonResponse({ error: 'USERNAME_TAKEN', message: '该用户名已被注册，请直接登录或换一个' }, 409);
    }

    const userId = `u_${randomHex(12)}`;
    const salt = randomHex(16);
    const pwdHash = await hashPassword(password, salt);
    const now = Date.now();
    const token = randomHex(32);

    await db.batch([
      db
        .prepare(
          'INSERT INTO users (id, username, password_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .bind(userId, username, pwdHash, salt, now),
      db
        .prepare('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
        .bind(token, userId, now + SESSION_TTL_MS, now),
    ]);

    return jsonResponse({ token, user: { id: userId, username } }, 201);
  }

  if (pathname === '/api/auth/login') {
    const row = await db
      .prepare('SELECT id, username, password_hash, salt FROM users WHERE username = ?')
      .bind(username)
      .first<{ id: string; username: string; password_hash: string; salt: string }>();

    if (!row) {
      return jsonResponse({ error: 'INVALID_CREDENTIALS', message: '用户名或密码错误' }, 401);
    }

    const candidateHash = await hashPassword(password, row.salt);
    if (!timingSafeEqualStr(candidateHash, row.password_hash)) {
      return jsonResponse({ error: 'INVALID_CREDENTIALS', message: '用户名或密码错误' }, 401);
    }

    const now = Date.now();
    const token = randomHex(32);
    await db
      .prepare('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .bind(token, row.id, now + SESSION_TTL_MS, now)
      .run();

    return jsonResponse({ token, user: { id: row.id, username: row.username } });
  }

  return jsonResponse({ error: 'NOT_FOUND' }, 404);
}

/* ============================================================================
 * 2. 多端云同步（按用户严格隔离，每张图纸独立一行存储）
 * ============================================================================ */
async function handleSync(request: Request, env: Env): Promise<Response> {
  if (!env.DB) {
    return jsonResponse({ error: 'DB_NOT_BOUND', message: '云端数据库尚未绑定' }, 503);
  }
  const db = env.DB;
  const user = await authenticate(request, db);
  if (!user) {
    return jsonResponse({ error: 'UNAUTHORIZED', message: '请先登录' }, 401);
  }

  if (request.method === 'GET') {
    const [patRows, stateRow] = await Promise.all([
      db
        .prepare(
          'SELECT data_json FROM user_patterns WHERE user_id = ? ORDER BY updated_at DESC'
        )
        .bind(user.id)
        .all<{ data_json: string }>(),
      db
        .prepare('SELECT inventory_json, records_json, updated_at FROM user_state WHERE user_id = ?')
        .bind(user.id)
        .first<{ inventory_json: string; records_json: string; updated_at: number }>(),
    ]);

    const patterns = (patRows.results || [])
      .map((r) => {
        try {
          return JSON.parse(r.data_json);
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    if (patterns.length === 0 && !stateRow) {
      return jsonResponse({ empty: true, patterns: [], inventory: {}, records: [], updatedAt: 0 });
    }

    let inventory = {};
    let records = [];
    if (stateRow) {
      try {
        inventory = JSON.parse(stateRow.inventory_json) ?? {};
      } catch {
        inventory = {};
      }
      try {
        records = JSON.parse(stateRow.records_json) ?? [];
      } catch {
        records = [];
      }
    }

    return jsonResponse({
      empty: false,
      patterns,
      inventory,
      records,
      updatedAt: stateRow?.updated_at ?? Date.now(),
    });
  }

  if (request.method === 'PUT') {
    let body: {
      patterns?: Array<{ id: string; updatedAt?: number }>;
      inventory?: Record<string, number>;
      records?: unknown[];
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return jsonResponse({ error: 'INVALID_BODY', message: '同步数据格式错误' }, 400);
    }

    const patterns = Array.isArray(body.patterns) ? body.patterns : [];
    const inventory = body.inventory ?? {};
    const records = Array.isArray(body.records) ? body.records : [];
    const now = Date.now();

    const stmts: D1PreparedStatement[] = [];

    // 清理已被用户删除的图纸行
    if (patterns.length === 0) {
      stmts.push(db.prepare('DELETE FROM user_patterns WHERE user_id = ?').bind(user.id));
    } else {
      const existing = await db
        .prepare('SELECT id FROM user_patterns WHERE user_id = ?')
        .bind(user.id)
        .all<{ id: string }>();
      const keepIds = new Set(patterns.map((p) => p.id));
      for (const row of existing.results || []) {
        if (!keepIds.has(row.id)) {
          stmts.push(
            db
              .prepare('DELETE FROM user_patterns WHERE user_id = ? AND id = ?')
              .bind(user.id, row.id)
          );
        }
      }
    }

    // 逐张 Upsert 图纸（每张独立一行，避免超 D1 单行 1MB 上限）
    for (const pat of patterns) {
      if (!pat || typeof pat.id !== 'string') continue;
      stmts.push(
        db
          .prepare(
            `INSERT INTO user_patterns (user_id, id, data_json, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(user_id, id) DO UPDATE SET
               data_json = excluded.data_json,
               updated_at = excluded.updated_at`
          )
          .bind(user.id, pat.id, JSON.stringify(pat), pat.updatedAt ?? now)
      );
    }

    // Upsert 豆仓与消耗流水
    stmts.push(
      db
        .prepare(
          `INSERT INTO user_state (user_id, inventory_json, records_json, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             inventory_json = excluded.inventory_json,
             records_json = excluded.records_json,
             updated_at = excluded.updated_at`
        )
        .bind(user.id, JSON.stringify(inventory), JSON.stringify(records), now)
    );

    await db.batch(stmts);
    return jsonResponse({ ok: true, updatedAt: now });
  }

  return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405);
}

/* ============================================================================
 * 3. AI 视觉识图转发（登录后可用，保护免费 API Key 额度）
 * ============================================================================ */
const PROMPT = `你是一位专业的拼豆图纸识别助手。请仔细查看这张拼豆图纸（通常是 MARD 拼豆色号体系，如 A1-A26、B1-B32、C1-C29、D1-D26、E1-E24、F1-F25、G1-G21、H1-H23、M1-M15、P/Q/R/T/Y/ZG 等）。
任务：
1. 优先读取图纸底部、顶部或侧边自带的「色号与数量统计表」（例如 H7:55、A9×99 或色块下方标着数字）。
2. 如果图片中没有现成的色号统计表，请尽量根据网格内标注的色号文字统计每个色号的颗数。
3. 严格只返回 JSON，不要输出任何多余解释或 Markdown 标记，格式如下：
{"title":"给这个图案起一个2-8字简短中文名","items":[{"code":"H7","count":55},{"code":"A9","count":99}]}
注意：code 必须是大写标准色号，count 必须是正整数，不要把尺寸标尺数字或总计数字当成单个色号数量。`;

async function handleRecognize(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', message: '仅支持 POST 请求' }, 405);
  }

  // 当已绑定数据库时，要求已登录用户才能消耗云端 AI 识图额度
  if (env.DB) {
    const user = await authenticate(request, env.DB);
    if (!user) {
      return jsonResponse(
        { error: 'AUTH_REQUIRED', message: '请先登录账号后再使用云端免费 AI 识图' },
        401
      );
    }
  }

  const apiKey = env.VISION_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      {
        error: 'NOT_CONFIGURED',
        message: '请在 Cloudflare Worker Settings → Variables and Secrets 中配置 VISION_API_KEY',
      },
      503
    );
  }

  let body: { imageDataUrl?: string };
  try {
    body = (await request.json()) as { imageDataUrl?: string };
  } catch {
    return jsonResponse({ error: 'INVALID_BODY', message: '请求体格式错误' }, 400);
  }

  if (!body.imageDataUrl || !body.imageDataUrl.startsWith('data:image/')) {
    return jsonResponse({ error: 'MISSING_IMAGE', message: '缺少有效图片数据' }, 400);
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
      return jsonResponse(
        {
          error: 'UPSTREAM_ERROR',
          message: `视觉模型返回错误 (${upstream.status}): ${detail.slice(0, 160)}`,
        },
        502
      );
    }

    const data = (await upstream.json()) as {
      choices?: { message?: { content?: string } }[];
    };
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/auth/')) {
      return handleAuth(url.pathname, request, env);
    }
    if (url.pathname === '/api/sync') {
      return handleSync(request, env);
    }
    if (url.pathname === '/api/recognize') {
      return handleRecognize(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
