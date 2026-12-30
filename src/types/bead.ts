export type PaletteId = 'mard221' | 'mard291';

export interface BeadColor {
  code: string;
  hex: string;
  rgb: [number, number, number];
  lab: [number, number, number];
  group: string;
  name?: string;
}

export type PatternKind = 'grid' | 'image';

export interface BeadPattern {
  id: string;
  name: string;
  /** 'grid': 可交互像素网格图纸（默认）；'image': 原图保真图纸（保留原图不重画 + 色号用量清单） */
  kind?: PatternKind;
  paletteId: PaletteId;
  width: number;
  height: number;
  /** 网格模式：一维数组，长度 width * height，行优先，null 表示空格 */
  cells: (string | null)[];
  /** 原图保真模式：压缩优化后的高清原图 DataURL */
  sourceImage?: string;
  /** 原图保真模式：各 MARD 色号的消耗颗数清单（OCR 识别或快速录入） */
  manualUsage?: Record<string, number>;
  /** 已拼完打卡的色号 */
  completedCodes: string[];
  /** 已扣除库存次数 */
  deductedCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface BeadUsageItem {
  code: string;
  hex: string;
  group: string;
  count: number;
  percentage: number;
  completed: boolean;
  stock: number;
  shortage: number;
}

export type InventoryMap = Record<string, number>;

export interface ConsumptionRecord {
  id: string;
  patternId: string;
  patternName: string;
  totalBeads: number;
  colorCount: number;
  items: { code: string; count: number }[];
  createdAt: number;
}

export type CanvasTool = 'pan' | 'brush' | 'eraser' | 'eyedropper' | 'bucket';

export type ImportMode = 'import' | 'photo';
