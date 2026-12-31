import { BeadPattern, ConsumptionRecord, InventoryMap } from '../types/bead';
import { AuthSession } from './storage';

const CUSTOM_API_BASE_KEY = 'pindou_studio_api_base_v1';

/** 规范化用户输入的服务器地址（自动补全 https://，去掉末尾斜杠） */
export function normalizeApiBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function getCustomApiBase(): string {
  try {
    return localStorage.getItem(CUSTOM_API_BASE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setCustomApiBase(url: string): void {
  try {
    const clean = normalizeApiBase(url);
    if (!clean) localStorage.removeItem(CUSTOM_API_BASE_KEY);
    else localStorage.setItem(CUSTOM_API_BASE_KEY, clean);
  } catch {
    // ignore
  }
}

/**
 * 解析当前生效的云端接口基址：
 * 1. 用户在登录页手动填写的自定义服务器地址优先
 * 2. 其次为构建时注入的 VITE_API_BASE（APK 打包时使用）
 * 3. 网页/PWA 部署在同源域名下时为空字符串（直接走同源 /api/*）
 */
export function getApiBase(): string {
  const custom = getCustomApiBase();
  if (custom) return normalizeApiBase(custom);
  const envBase = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';
  return normalizeApiBase(envBase);
}

export function apiUrl(path: string): string {
  return `${getApiBase()}${path}`;
}

async function safeFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    const target = getApiBase() || window.location.origin;
    throw new Error(`无法连接服务器 (${target})，请检查网络或点击下方切换服务器地址`);
  }
}

export async function registerAccount(username: string, password: string): Promise<AuthSession> {
  const res = await safeFetch(apiUrl('/api/auth/register'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    user?: { id: string; username: string };
    message?: string;
  };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.message || `注册失败 (${res.status})`);
  }
  return { token: data.token, user: data.user };
}

export async function loginAccount(username: string, password: string): Promise<AuthSession> {
  const res = await safeFetch(apiUrl('/api/auth/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    user?: { id: string; username: string };
    message?: string;
  };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.message || `登录失败 (${res.status})`);
  }
  return { token: data.token, user: data.user };
}

export async function logoutAccount(token: string): Promise<void> {
  await fetch(apiUrl('/api/auth/logout'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => {});
}

export interface CloudSyncSnapshot {
  empty: boolean;
  patterns: BeadPattern[];
  inventory: InventoryMap;
  records: ConsumptionRecord[];
  updatedAt: number;
}

export async function pullCloudData(token: string): Promise<CloudSyncSnapshot> {
  const res = await safeFetch(apiUrl('/api/sync'), {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    throw new Error('AUTH_EXPIRED');
  }
  const data = (await res.json().catch(() => ({}))) as Partial<CloudSyncSnapshot> & {
    message?: string;
  };
  if (!res.ok) {
    throw new Error(data.message || `拉取云端数据失败 (${res.status})`);
  }
  return {
    empty: Boolean(data.empty),
    patterns: Array.isArray(data.patterns) ? data.patterns : [],
    inventory: data.inventory ?? {},
    records: Array.isArray(data.records) ? data.records : [],
    updatedAt: data.updatedAt ?? 0,
  };
}

export async function pushCloudData(
  token: string,
  payload: {
    patterns: BeadPattern[];
    inventory: InventoryMap;
    records: ConsumptionRecord[];
  }
): Promise<number> {
  const res = await safeFetch(apiUrl('/api/sync'), {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (res.status === 401) {
    throw new Error('AUTH_EXPIRED');
  }
  const data = (await res.json().catch(() => ({}))) as { updatedAt?: number; message?: string };
  if (!res.ok) {
    throw new Error(data.message || `同步到云端失败 (${res.status})`);
  }
  return data.updatedAt ?? Date.now();
}
