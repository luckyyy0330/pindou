import { BeadPattern, ConsumptionRecord, InventoryMap } from '../types/bead';
import { createSamplePattern } from '../data/palettes';

export interface AuthUser {
  id: string;
  username: string;
}

export interface AuthSession {
  token: string;
  user: AuthUser;
}

export interface AppBackupData {
  version: 1;
  exportedAt: number;
  patterns: BeadPattern[];
  inventory: InventoryMap;
  records: ConsumptionRecord[];
}

const AUTH_SESSION_KEY = 'pindou_studio_auth_session_v1';
const GUEST_SKIP_KEY = 'pindou_studio_guest_mode_v1';

/** 根据当前用户 ID 生成严格隔离的存储键（游客沿用原有键，无缝保留旧数据） */
function scopedKey(base: string, userId?: string | null): string {
  if (!userId) return `pindou_studio_${base}_v1`;
  return `pindou_studio_${userId}_${base}_v1`;
}

export function loadAuthSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (parsed?.token && parsed?.user?.id) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function saveAuthSession(session: AuthSession | null): void {
  try {
    if (!session) localStorage.removeItem(AUTH_SESSION_KEY);
    else localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

export function loadGuestMode(): boolean {
  try {
    return localStorage.getItem(GUEST_SKIP_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveGuestMode(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(GUEST_SKIP_KEY, '1');
    else localStorage.removeItem(GUEST_SKIP_KEY);
  } catch {
    // ignore
  }
}

export function loadPatterns(userId?: string | null): BeadPattern[] {
  try {
    const raw = localStorage.getItem(scopedKey('patterns', userId));
    if (!raw) return [createSamplePattern()];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return [createSamplePattern()];
  } catch {
    return [createSamplePattern()];
  }
}

export function hasLocalGuestData(): boolean {
  try {
    return localStorage.getItem(scopedKey('patterns', null)) !== null;
  } catch {
    return false;
  }
}

export function savePatterns(patterns: BeadPattern[], userId?: string | null): void {
  try {
    localStorage.setItem(scopedKey('patterns', userId), JSON.stringify(patterns));
  } catch (e) {
    console.warn('保存图纸失败（可能超过本地存储配额）:', e);
  }
}

export function loadActivePatternId(userId?: string | null): string | null {
  try {
    return localStorage.getItem(scopedKey('active_id', userId));
  } catch {
    return null;
  }
}

export function saveActivePatternId(id: string, userId?: string | null): void {
  try {
    localStorage.setItem(scopedKey('active_id', userId), id);
  } catch {
    // ignore
  }
}

export function loadInventory(userId?: string | null): InventoryMap {
  try {
    const raw = localStorage.getItem(scopedKey('inventory', userId));
    if (!raw) {
      return { H7: 500, H2: 500, A9: 300, A6: 300, E3: 200 };
    }
    return JSON.parse(raw) ?? {};
  } catch {
    return {};
  }
}

export function saveInventory(inventory: InventoryMap, userId?: string | null): void {
  try {
    localStorage.setItem(scopedKey('inventory', userId), JSON.stringify(inventory));
  } catch {
    // ignore
  }
}

export function loadRecords(userId?: string | null): ConsumptionRecord[] {
  try {
    const raw = localStorage.getItem(scopedKey('records', userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecords(records: ConsumptionRecord[], userId?: string | null): void {
  try {
    localStorage.setItem(scopedKey('records', userId), JSON.stringify(records));
  } catch {
    // ignore
  }
}
