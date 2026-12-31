import { BeadPattern, ConsumptionRecord, InventoryMap } from '../types/bead';
import { AuthSession } from './storage';

const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export async function registerAccount(username: string, password: string): Promise<AuthSession> {
  const res = await fetch(apiUrl('/api/auth/register'), {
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
  const res = await fetch(apiUrl('/api/auth/login'), {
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
  const res = await fetch(apiUrl('/api/sync'), {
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
  const res = await fetch(apiUrl('/api/sync'), {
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
