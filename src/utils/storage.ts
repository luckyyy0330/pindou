import { BeadPattern, ConsumptionRecord, InventoryMap } from '../types/bead';
import { createSamplePattern } from '../data/palettes';

const KEYS = {
  PATTERNS: 'pindou_studio_patterns_v1',
  ACTIVE_ID: 'pindou_studio_active_id_v1',
  INVENTORY: 'pindou_studio_inventory_v1',
  RECORDS: 'pindou_studio_records_v1',
};

export interface AppBackupData {
  version: 1;
  exportedAt: number;
  patterns: BeadPattern[];
  inventory: InventoryMap;
  records: ConsumptionRecord[];
}

export function loadPatterns(): BeadPattern[] {
  try {
    const raw = localStorage.getItem(KEYS.PATTERNS);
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

export function savePatterns(patterns: BeadPattern[]): void {
  try {
    localStorage.setItem(KEYS.PATTERNS, JSON.stringify(patterns));
  } catch (e) {
    console.warn('保存图纸失败（可能超过本地存储配额）:', e);
  }
}

export function loadActivePatternId(): string | null {
  try {
    return localStorage.getItem(KEYS.ACTIVE_ID);
  } catch {
    return null;
  }
}

export function saveActivePatternId(id: string): void {
  try {
    localStorage.setItem(KEYS.ACTIVE_ID, id);
  } catch {
    // ignore
  }
}

export function loadInventory(): InventoryMap {
  try {
    const raw = localStorage.getItem(KEYS.INVENTORY);
    if (!raw) {
      // 给初次使用者预设几个常用基础色的示范库存，方便体验缺口提示
      return { H7: 500, H2: 500, A9: 300, A6: 300, E3: 200 };
    }
    return JSON.parse(raw) ?? {};
  } catch {
    return {};
  }
}

export function saveInventory(inventory: InventoryMap): void {
  try {
    localStorage.setItem(KEYS.INVENTORY, JSON.stringify(inventory));
  } catch {
    // ignore
  }
}

export function loadRecords(): ConsumptionRecord[] {
  try {
    const raw = localStorage.getItem(KEYS.RECORDS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecords(records: ConsumptionRecord[]): void {
  try {
    localStorage.setItem(KEYS.RECORDS, JSON.stringify(records));
  } catch {
    // ignore
  }
}
