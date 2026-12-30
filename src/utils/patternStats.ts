import { BeadPattern, BeadUsageItem, InventoryMap, PaletteId } from '../types/bead';
import { getColorMap, lookupColor } from '../data/palettes';
import { findClosestAlternative } from './colorMath';

export interface PatternSummary {
  totalBeads: number;
  colorCount: number;
  completedBeads: number;
  completedColors: number;
  shortageColorCount: number;
  totalShortageBeads: number;
  items: BeadUsageItem[];
}

/** 提取单张图纸的色号 -> 数量映射（兼容网格图纸 & 原图保真图纸） */
export function getPatternCountsMap(pattern: BeadPattern): Map<string, number> {
  const counts = new Map<string, number>();

  if (pattern.kind === 'image') {
    const manual = pattern.manualUsage ?? {};
    for (const [code, cnt] of Object.entries(manual)) {
      if (cnt > 0) counts.set(code, cnt);
    }
    return counts;
  }

  for (const code of pattern.cells) {
    if (!code) continue;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return counts;
}

/** 统计单张图纸各色号用量、总豆数、以及与豆仓的缺口 */
export function computePatternStats(
  pattern: BeadPattern,
  inventory: InventoryMap,
  sortBy: 'count' | 'code' = 'count'
): PatternSummary {
  const counts = getPatternCountsMap(pattern);
  let totalBeads = 0;
  for (const cnt of counts.values()) totalBeads += cnt;

  const completedSet = new Set(pattern.completedCodes);
  const items: BeadUsageItem[] = [];
  let completedBeads = 0;
  let completedColors = 0;
  let shortageColorCount = 0;
  let totalShortageBeads = 0;

  for (const [code, count] of counts.entries()) {
    const color = lookupColor(code, pattern.paletteId);
    const completed = completedSet.has(code);
    const stock = inventory[code] ?? 0;
    const shortage = Math.max(0, count - stock);

    if (completed) {
      completedBeads += count;
      completedColors++;
    }
    if (shortage > 0) {
      shortageColorCount++;
      totalShortageBeads += shortage;
    }

    items.push({
      code,
      hex: color?.hex ?? '#cccccc',
      group: color?.group ?? code.replace(/\d+$/, ''),
      count,
      percentage: totalBeads > 0 ? (count / totalBeads) * 100 : 0,
      completed,
      stock,
      shortage,
    });
  }

  if (sortBy === 'code') {
    items.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  } else {
    items.sort((a, b) => b.count - a.count || a.code.localeCompare(b.code, undefined, { numeric: true }));
  }

  return {
    totalBeads,
    colorCount: items.length,
    completedBeads,
    completedColors,
    shortageColorCount,
    totalShortageBeads,
    items,
  };
}

/** 合并统计多张图纸（同时支持网格图纸与原图保真图纸） */
export function computeMultiPatternStats(
  patterns: { pattern: BeadPattern; multiplier: number }[],
  inventory: InventoryMap
): {
  totalBeads: number;
  colorCount: number;
  shortageColorCount: number;
  totalShortageBeads: number;
  items: BeadUsageItem[];
} {
  const counts = new Map<string, number>();
  let totalBeads = 0;

  for (const { pattern, multiplier } of patterns) {
    if (multiplier <= 0) continue;
    const map = getPatternCountsMap(pattern);
    for (const [code, cnt] of map.entries()) {
      const add = cnt * multiplier;
      counts.set(code, (counts.get(code) ?? 0) + add);
      totalBeads += add;
    }
  }

  const items: BeadUsageItem[] = [];
  let shortageColorCount = 0;
  let totalShortageBeads = 0;

  for (const [code, count] of counts.entries()) {
    const color = lookupColor(code, 'mard291');
    const stock = inventory[code] ?? 0;
    const shortage = Math.max(0, count - stock);
    if (shortage > 0) {
      shortageColorCount++;
      totalShortageBeads += shortage;
    }
    items.push({
      code,
      hex: color?.hex ?? '#cccccc',
      group: color?.group ?? code.replace(/\d+$/, ''),
      count,
      percentage: totalBeads > 0 ? (count / totalBeads) * 100 : 0,
      completed: false,
      stock,
      shortage,
    });
  }

  items.sort((a, b) => b.count - a.count || a.code.localeCompare(b.code, undefined, { numeric: true }));

  return {
    totalBeads,
    colorCount: items.length,
    shortageColorCount,
    totalShortageBeads,
    items,
  };
}

/** 将某颜色全部替换为另一个颜色（或清空为 null） */
export function replaceColorInCells(
  cells: (string | null)[],
  fromCode: string,
  toCode: string | null
): (string | null)[] {
  return cells.map((c) => (c === fromCode ? toCode : c));
}

/** 一键把数量 <= maxCount 的杂色自动合并到当前图纸中最接近的主色 */
export function mergeRareColors(
  cells: (string | null)[],
  paletteId: PaletteId,
  maxCount: number
): { cells: (string | null)[]; mergedCount: number } {
  const counts = new Map<string, number>();
  for (const c of cells) {
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  }

  const majorCodes = [...counts.entries()]
    .filter(([, cnt]) => cnt > maxCount)
    .map(([code]) => code);

  if (majorCodes.length === 0) return { cells, mergedCount: 0 };

  const colorMap = getColorMap(paletteId);
  const remap = new Map<string, string>();
  for (const [code, cnt] of counts.entries()) {
    if (cnt <= maxCount) {
      const closest = findClosestAlternative(code, majorCodes, colorMap);
      if (closest) remap.set(code, closest.code);
    }
  }

  if (remap.size === 0) return { cells, mergedCount: 0 };

  const nextCells = cells.map((c) => (c && remap.has(c) ? remap.get(c)! : c));
  return { cells: nextCells, mergedCount: remap.size };
}

/** 油漆桶连通区域填色 */
export function floodFillCells(
  cells: (string | null)[],
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillCode: string | null
): (string | null)[] {
  const startIdx = startY * width + startX;
  const target = cells[startIdx];
  if (target === fillCode) return cells;

  const next = [...cells];
  const queue: number[] = [startIdx];
  const visited = new Uint8Array(width * height);
  visited[startIdx] = 1;

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    next[idx] = fillCode;
    const x = idx % width;
    const y = Math.floor(idx / width);

    const neighbors = [
      x > 0 ? idx - 1 : -1,
      x < width - 1 ? idx + 1 : -1,
      y > 0 ? idx - width : -1,
      y < height - 1 ? idx + width : -1,
    ];
    for (const n of neighbors) {
      if (n >= 0 && !visited[n] && next[n] === target) {
        visited[n] = 1;
        queue.push(n);
      }
    }
  }

  return next;
}
