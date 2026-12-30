import mard221Raw from './mard221.json';
import mard291Raw from './mard291.json';
import { BeadColor, BeadPattern, PaletteId } from '../types/bead';
import { rgbToLab } from '../utils/colorMath';

interface RawColorEntry {
  code: string;
  hex: string;
  rgb: number[];
  group: string;
}

function hydratePalette(rawColors: RawColorEntry[]): BeadColor[] {
  return rawColors.map((item) => {
    const rgb: [number, number, number] = [item.rgb[0], item.rgb[1], item.rgb[2]];
    return {
      code: item.code,
      hex: item.hex.toUpperCase(),
      rgb,
      lab: rgbToLab(rgb[0], rgb[1], rgb[2]),
      group: item.group,
    };
  });
}

export const MARD_221: BeadColor[] = hydratePalette(mard221Raw.colors as RawColorEntry[]);
export const MARD_291: BeadColor[] = hydratePalette(mard291Raw.colors as RawColorEntry[]);

export const PALETTE_META: Record<
  PaletteId,
  { id: PaletteId; name: string; shortName: string; count: number; description: string }
> = {
  mard221: {
    id: 'mard221',
    name: 'MARD 221色（标准版）',
    shortName: 'MARD 221',
    count: MARD_221.length,
    description: '国内最通用标准色卡，绝大多数图纸默认色系',
  },
  mard291: {
    id: 'mard291',
    name: 'MARD 291色（全色版）',
    shortName: 'MARD 291',
    count: MARD_291.length,
    description: '包含 221 基础色 + 70 扩展过渡色（P/Q/R/T/Y/ZG）',
  },
};

const paletteMapCache: Record<PaletteId, Map<string, BeadColor>> = {
  mard221: new Map(MARD_221.map((c) => [c.code, c])),
  mard291: new Map(MARD_291.map((c) => [c.code, c])),
};

export function getPalette(paletteId: PaletteId): BeadColor[] {
  return paletteId === 'mard291' ? MARD_291 : MARD_221;
}

export function getColorMap(paletteId: PaletteId): Map<string, BeadColor> {
  return paletteMapCache[paletteId] ?? paletteMapCache.mard221;
}

/** 获取某个色号的颜色（跨 221/291 兜底查找） */
export function lookupColor(code: string, paletteId: PaletteId = 'mard291'): BeadColor | undefined {
  return (
    paletteMapCache[paletteId].get(code) ??
    paletteMapCache.mard291.get(code) ??
    paletteMapCache.mard221.get(code)
  );
}

/** 色系中文分组名称 */
export const GROUP_LABELS: Record<string, string> = {
  A: 'A 黄色系',
  B: 'B 绿色系',
  C: 'C 蓝色系',
  D: 'D 紫色系',
  E: 'E 粉红系',
  F: 'F 红橙系',
  G: 'G 肤棕系',
  H: 'H 黑白灰',
  M: 'M 莫兰迪',
  P: 'P 珠光色',
  Q: 'Q 温变/夜光',
  R: 'R 果冻透明',
  T: 'T 透明色',
  Y: 'Y 荧光色',
  ZG: 'ZG 扩展灰棕',
};

/** 常见拼豆板预设尺寸 */
export const BOARD_PRESETS = [
  { label: '小方板 29×29', width: 29, height: 29 },
  { label: '大方板 52×52', width: 52, height: 52 },
  { label: '迷你挂件 18×18', width: 18, height: 18 },
  { label: '双联板 58×29', width: 58, height: 29 },
  { label: '精绘 64×64', width: 64, height: 64 },
];

/**
 * 内置一个可爱的 17×17 示例小橘猫图纸，方便首次打开立即可体验统计、单色高亮与豆仓扣减
 */
export function createSamplePattern(): BeadPattern {
  const legend: Record<string, string | null> = {
    '.': null,
    K: 'H7',  // 黑色描边
    O: 'A9',  // 橘色毛发
    L: 'A6',  // 浅橘高光
    W: 'H2',  // 纯白肚子/脸颊
    P: 'E3',  // 粉色耳朵/腮红
    B: 'G7',  // 深橘斑纹
  };

  const rows = [
    '.................',
    '..KK.........KK..',
    '.KOOK.......KOOK.',
    '.KOPOKKKKKKKOPOK.',
    '.KOOOBOOBOOBOOOK.',
    '.KOOOOOOOOOOOOOK.',
    '.KOOLLOOOOOLLook.'.toUpperCase(),
    '.KOOKOOOOOOOKooK.'.replace(/o/g, 'O'),
    '.KOPOOOWWWOOOPOK.',
    '.KOOOOOWKWOoooOK.'.replace(/o/g, 'O'),
    '..KOOOWWWWWOOOK..',
    '...KKOOOOOOOKK...',
    '..KOOOWWWWWOOOK..',
    '..KOOWWWWWWWOOOK.',
    '..KOOOWWWWWOOOK..',
    '...KKKWWWWKKKK...',
    '......KKKK.......',
  ];

  const width = 17;
  const height = rows.length;
  const cells: (string | null)[] = [];
  for (let y = 0; y < height; y++) {
    const row = rows[y].padEnd(width, '.').slice(0, width);
    for (let x = 0; x < width; x++) {
      cells.push(legend[row[x]] ?? null);
    }
  }

  const now = Date.now();
  return {
    id: 'sample-orange-cat',
    name: '元气小橘猫',
    paletteId: 'mard221',
    width,
    height,
    cells,
    completedCodes: [],
    deductedCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}
