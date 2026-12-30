import { BeadColor, ImportMode, PaletteId } from '../types/bead';
import { getPalette } from '../data/palettes';
import { deltaE2000, findNearestBeadColorByLab, rgbToLab } from './colorMath';

export interface CropRect {
  /** 0 ~ 1 归一化坐标 */
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 对标拼豆岛 / 我嘞个豆 / 豆拼的 3 种清晰直观转换模式：
 * - faithful: 高清还原（默认，面积加权+轻双边去噪+全色卡CIEDE2000直映，五官最准）
 * - flat:     纯净平涂（卡通/动漫/Q版，中度双边平滑+主导色无灰边+温和合色）
 * - dither:   细腻照片（人像/宠物/风景，高清重采样+通透Atkinson抖动）
 */
export type PhotoEngineStyle = 'faithful' | 'flat' | 'dither';

export interface ImportOptions {
  mode: ImportMode;
  paletteId: PaletteId;
  cols: number;
  rows: number;
  crop: CropRect;
  photoStyle: PhotoEngineStyle;
  /** 边缘保留平滑去噪强度：0(关闭) ~ 3(强) */
  smoothLevel: number;
  /** 亮度 (-30 ~ +30) */
  brightness: number;
  /** 对比度 (-20 ~ +30) */
  contrast: number;
  /** 饱和度 (-20 ~ +35) */
  saturation: number;
  /** 自动去除四周纯色背景（仅在边缘高度统一时生效） */
  removeOuterBg: boolean;
  /** 去背容差 (ΔE00) */
  bgTolerance: number;
  /** 限制最大颜色数（0 = 全色卡直映，推荐默认 0） */
  maxColors: number;
  /** 温和清理过渡杂色（仅合并与主色接近且颗数 <= N 的颜色，保护高对比五官/高光） */
  mergeThreshold: number;
}

export interface ImportResult {
  width: number;
  height: number;
  cells: (string | null)[];
  colorCount: number;
  totalBeads: number;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** RGB 像素级亮度/对比度/饱和度微调 */
function applyColorAdjustments(
  data: Uint8ClampedArray,
  brightness: number,
  contrast: number,
  saturation: number
): void {
  if (brightness === 0 && contrast === 0 && saturation === 0) return;

  const bOff = brightness * 2.0;
  const cFactor = (259 * (contrast * 2.0 + 255)) / (255 * (259 - contrast * 2.0));
  const sFactor = 1 + saturation / 50;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 16) continue;
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    r = cFactor * (r - 128) + 128 + bOff;
    g = cFactor * (g - 128) + 128 + bOff;
    b = cFactor * (b - 128) + 128 + bOff;

    if (saturation !== 0) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = gray + (r - gray) * sFactor;
      g = gray + (g - gray) * sFactor;
      b = gray + (b - gray) * sFactor;
    }

    data[i] = clamp255(r);
    data[i + 1] = clamp255(g);
    data[i + 2] = clamp255(b);
  }
}

/**
 * 快速边缘保留双边滤波（Bilateral Filter）：
 * 抹平色块内部的噪点与压缩斑块，同时 100% 保护五官与轮廓锐利边界。
 * 在 2x 目标网格尺度运行，手机端耗时 < 4ms。
 */
function bilateralSmooth(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  level: number
): Uint8ClampedArray {
  if (level <= 0) return src;

  const radius = level >= 3 ? 2 : 1;
  const sigmaColor = level === 1 ? 26 : level === 2 ? 40 : 54;
  const invTwoSigmaC2 = 1 / (2 * sigmaColor * sigmaColor);
  const invTwoSigmaS2 = 1 / (2 * (radius + 0.6) * (radius + 0.6));

  const out = new Uint8ClampedArray(src.length);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ci = (y * w + x) * 4;
      const ca = src[ci + 3];
      if (ca < 24) {
        out[ci] = src[ci];
        out[ci + 1] = src[ci + 1];
        out[ci + 2] = src[ci + 2];
        out[ci + 3] = ca;
        continue;
      }

      const cr = src[ci];
      const cg = src[ci + 1];
      const cb = src[ci + 2];

      let wSum = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;

      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const ni = (ny * w + nx) * 4;
          if (src[ni + 3] < 128) continue;

          const dr = src[ni] - cr;
          const dg = src[ni + 1] - cg;
          const db = src[ni + 2] - cb;
          const colorDist2 = dr * dr + dg * dg + db * db;
          const spaceDist2 = dx * dx + dy * dy;

          const weight = Math.exp(-spaceDist2 * invTwoSigmaS2 - colorDist2 * invTwoSigmaC2);
          wSum += weight;
          rSum += src[ni] * weight;
          gSum += src[ni + 1] * weight;
          bSum += src[ni + 2] * weight;
        }
      }

      if (wSum > 0) {
        out[ci] = clamp255(rSum / wSum);
        out[ci + 1] = clamp255(gSum / wSum);
        out[ci + 2] = clamp255(bSum / wSum);
        out[ci + 3] = ca;
      } else {
        out[ci] = cr;
        out[ci + 1] = cg;
        out[ci + 2] = cb;
        out[ci + 3] = ca;
      }
    }
  }
  return out;
}

/** 区域面积精确平均采样（忠实还原五官与色彩，绝不产生奇怪黑斑） */
function sampleAreaAverage(
  data: Uint8ClampedArray,
  imgW: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { r: number; g: number; b: number; alpha: number } {
  const sx = Math.max(0, Math.floor(x0));
  const sy = Math.max(0, Math.floor(y0));
  const ex = Math.min(imgW, Math.max(sx + 1, Math.ceil(x1)));
  const ey = Math.max(sy + 1, Math.ceil(y1));

  let total = 0;
  let opaque = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;

  for (let py = sy; py < ey; py++) {
    for (let px = sx; px < ex; px++) {
      const idx = (py * imgW + px) * 4;
      total++;
      if (data[idx + 3] < 128) continue;
      opaque++;
      rSum += data[idx];
      gSum += data[idx + 1];
      bSum += data[idx + 2];
    }
  }

  if (opaque === 0 || opaque / Math.max(1, total) < 0.4) {
    return { r: 255, g: 255, b: 255, alpha: 0 };
  }
  return {
    r: Math.round(rSum / opaque),
    g: Math.round(gSum / opaque),
    b: Math.round(bSum / opaque),
    alpha: 255,
  };
}

/** 纯净主导色采样（平涂卡通专用：选格内占比最大的主色桶，消除抗锯齿灰边，绝不强行刷黑） */
function sampleDominantClean(
  data: Uint8ClampedArray,
  imgW: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { r: number; g: number; b: number; alpha: number } {
  const sx = Math.max(0, Math.floor(x0));
  const sy = Math.max(0, Math.floor(y0));
  const ex = Math.min(imgW, Math.max(sx + 1, Math.ceil(x1)));
  const ey = Math.max(sy + 1, Math.ceil(y1));

  const buckets = new Map<number, { count: number; rSum: number; gSum: number; bSum: number }>();
  let total = 0;
  let opaque = 0;

  for (let py = sy; py < ey; py++) {
    for (let px = sx; px < ex; px++) {
      const idx = (py * imgW + px) * 4;
      total++;
      if (data[idx + 3] < 128) continue;
      opaque++;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      // 4-bit 桶聚类，让相近色归为一类，选出格内占面积最大的纯净主色
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bkt = buckets.get(key);
      if (bkt) {
        bkt.count++;
        bkt.rSum += r;
        bkt.gSum += g;
        bkt.bSum += b;
      } else {
        buckets.set(key, { count: 1, rSum: r, gSum: g, bSum: b });
      }
    }
  }

  if (opaque === 0 || opaque / Math.max(1, total) < 0.4) {
    return { r: 255, g: 255, b: 255, alpha: 0 };
  }

  let best: { count: number; rSum: number; gSum: number; bSum: number } | null = null;
  for (const bkt of buckets.values()) {
    if (!best || bkt.count > best.count) best = bkt;
  }
  if (!best) return { r: 255, g: 255, b: 255, alpha: 0 };

  return {
    r: Math.round(best.rSum / best.count),
    g: Math.round(best.gSum / best.count),
    b: Math.round(best.bSum / best.count),
    alpha: 255,
  };
}

/** 稳健的四边 BFS 纯色去背（要求边缘至少 35% 为同一背景色才执行，避免把实景照片抠成狗啃状） */
function floodRemoveBackground(
  rawRgbs: ({ r: number; g: number; b: number; alpha: number } | null)[],
  cols: number,
  rows: number,
  tolerance: number
): void {
  const borderSamples: [number, number, number][] = [];
  const collect = (idx: number) => {
    const item = rawRgbs[idx];
    if (item && item.alpha > 0) borderSamples.push(rgbToLab(item.r, item.g, item.b));
  };

  for (let x = 0; x < cols; x++) {
    collect(x);
    collect((rows - 1) * cols + x);
  }
  for (let y = 1; y < rows - 1; y++) {
    collect(y * cols);
    collect(y * cols + (cols - 1));
  }
  if (borderSamples.length === 0) return;

  let bgRef = borderSamples[0];
  let bestSupport = 0;
  const step = Math.max(1, Math.floor(borderSamples.length / 28));
  for (let i = 0; i < borderSamples.length; i += step) {
    const cand = borderSamples[i];
    let support = 0;
    for (let j = 0; j < borderSamples.length; j++) {
      if (deltaE2000(cand, borderSamples[j]) <= tolerance) support++;
    }
    if (support > bestSupport) {
      bestSupport = support;
      bgRef = cand;
    }
  }

  // 只有当四周背景足够统一（>= 35%），才判定为纯色背景并去除
  if (bestSupport / borderSamples.length < 0.35) return;

  const visited = new Uint8Array(cols * rows);
  const queue: number[] = [];

  const enqueue = (idx: number) => {
    if (visited[idx]) return;
    const item = rawRgbs[idx];
    if (!item || item.alpha === 0) {
      visited[idx] = 1;
      queue.push(idx);
      return;
    }
    if (deltaE2000(rgbToLab(item.r, item.g, item.b), bgRef) <= tolerance) {
      visited[idx] = 1;
      rawRgbs[idx] = null;
      queue.push(idx);
    }
  };

  for (let x = 0; x < cols; x++) {
    enqueue(x);
    enqueue((rows - 1) * cols + x);
  }
  for (let y = 1; y < rows - 1; y++) {
    enqueue(y * cols);
    enqueue(y * cols + (cols - 1));
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const cx = cur % cols;
    const cy = Math.floor(cur / cols);
    if (cx > 0) enqueue(cur - 1);
    if (cx < cols - 1) enqueue(cur + 1);
    if (cy > 0) enqueue(cur - cols);
    if (cy < rows - 1) enqueue(cur + cols);
  }
}

/** 温和的 Atkinson 误差扩散（强度 0.65，照片渐变自然通透不显脏） */
function mapWithAtkinsonDither(
  rawRgbs: ({ r: number; g: number; b: number; alpha: number } | null)[],
  cols: number,
  rows: number,
  palette: BeadColor[]
): (string | null)[] {
  const buf = rawRgbs.map((px) => (px ? [px.r, px.g, px.b] : null));
  const cells: (string | null)[] = new Array(cols * rows).fill(null);
  const strength = 0.65;

  const spread = (x: number, y: number, er: number, eg: number, eb: number) => {
    if (x < 0 || x >= cols || y < 0 || y >= rows) return;
    const p = buf[y * cols + x];
    if (!p) return;
    p[0] = Math.max(0, Math.min(255, p[0] + er * (1 / 8)));
    p[1] = Math.max(0, Math.min(255, p[1] + eg * (1 / 8)));
    p[2] = Math.max(0, Math.min(255, p[2] + eb * (1 / 8)));
  };

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const idx = y * cols + x;
      const p = buf[idx];
      if (!p) continue;
      const bead = findNearestBeadColorByLab(rgbToLab(p[0], p[1], p[2]), palette);
      cells[idx] = bead.code;

      const er = (p[0] - bead.rgb[0]) * strength;
      const eg = (p[1] - bead.rgb[1]) * strength;
      const eb = (p[2] - bead.rgb[2]) * strength;

      spread(x + 1, y, er, eg, eb);
      spread(x + 2, y, er, eg, eb);
      spread(x - 1, y + 1, er, eg, eb);
      spread(x, y + 1, er, eg, eb);
      spread(x + 1, y + 1, er, eg, eb);
      spread(x, y + 2, er, eg, eb);
    }
  }
  return cells;
}

/** 温和的 BFS 邻域极近色块合并（仅合并 ΔE00 <= threshold 的相邻近似色块，保护五官边界） */
function mergeAdjacentNearColors(
  cells: (string | null)[],
  cols: number,
  rows: number,
  colorMap: Map<string, BeadColor>,
  thresholdDeltaE: number
): (string | null)[] {
  const result = [...cells];
  const n = cols * rows;
  const compId = new Int32Array(n).fill(-1);
  const compColor: string[] = [];
  const compPixels: number[][] = [];

  for (let i = 0; i < n; i++) {
    const code = result[i];
    if (!code || compId[i] !== -1) continue;
    const id = compColor.length;
    compColor.push(code);
    const pixels: number[] = [];
    const queue = [i];
    compId[i] = id;
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      pixels.push(cur);
      const cx = cur % cols;
      const cy = Math.floor(cur / cols);
      const nbs = [
        cx > 0 ? cur - 1 : -1,
        cx < cols - 1 ? cur + 1 : -1,
        cy > 0 ? cur - cols : -1,
        cy < rows - 1 ? cur + cols : -1,
      ];
      for (const nb of nbs) {
        if (nb >= 0 && compId[nb] === -1 && result[nb] === code) {
          compId[nb] = id;
          queue.push(nb);
        }
      }
    }
    compPixels.push(pixels);
  }

  const adj = Array.from({ length: compColor.length }, () => new Set<number>());
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const idx = y * cols + x;
      const a = compId[idx];
      if (a === -1) continue;
      if (x + 1 < cols) {
        const b = compId[idx + 1];
        if (b !== -1 && b !== a) {
          adj[a].add(b);
          adj[b].add(a);
        }
      }
      if (y + 1 < rows) {
        const b = compId[idx + cols];
        if (b !== -1 && b !== a) {
          adj[a].add(b);
          adj[b].add(a);
        }
      }
    }
  }

  const order = compColor.map((_, i) => i).sort((a, b) => compPixels[a].length - compPixels[b].length);
  for (const id of order) {
    const src = colorMap.get(compColor[id]);
    if (!src) continue;
    let bestTarget: number | null = null;
    let bestDist = thresholdDeltaE;
    for (const nbId of adj[id]) {
      if (compPixels[nbId].length <= compPixels[id].length) continue;
      const dst = colorMap.get(compColor[nbId]);
      if (!dst) continue;
      const d = deltaE2000(src.lab, dst.lab);
      if (d <= bestDist) {
        bestDist = d;
        bestTarget = nbId;
      }
    }
    if (bestTarget !== null) {
      const nextCode = compColor[bestTarget];
      compColor[id] = nextCode;
      for (const px of compPixels[id]) result[px] = nextCode;
    }
  }
  return result;
}

/**
 * 重点色保护的温和合色（绝不吞掉眼睛黑、眼神光白、嘴唇红等高对比度关键特征点！）：
 * - mergeThreshold: 仅合并“颗数 <= N 且与某主色非常接近 (ΔE00 <= 14)”的过渡杂色。
 * - maxColors: 若用户主动限制色数，每次迭代合并“损失最小（颗数 × 色差最小）”的一对色号，
 *   远比暴力 K-Means 更能保住小面积的关键五官色！
 */
function simplifyColorsWithFeatureProtection(
  cells: (string | null)[],
  colorMap: Map<string, BeadColor>,
  maxColors: number,
  mergeThreshold: number
): (string | null)[] {
  const result = [...cells];
  const counts = new Map<string, number>();
  for (const c of result) {
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  if (counts.size <= 1) return result;

  // 第一步：温和清理过渡杂色（仅合并与已有大色非常相近 ΔE00 <= 14 的零星色）
  if (mergeThreshold > 0) {
    const majors = [...counts.entries()]
      .filter(([, cnt]) => cnt > mergeThreshold)
      .map(([code]) => colorMap.get(code)!)
      .filter(Boolean);

    if (majors.length > 0) {
      const remap = new Map<string, string>();
      for (const [code, cnt] of counts.entries()) {
        if (cnt > mergeThreshold) continue;
        const src = colorMap.get(code);
        if (!src) continue;
        let best: BeadColor | null = null;
        let bestD = Infinity;
        for (const m of majors) {
          const d = deltaE2000(src.lab, m.lab);
          if (d < bestD) {
            bestD = d;
            best = m;
          }
        }
        // 核心保护：只有色差 <= 14 的相近过渡色才合并；眼睛黑/高光白等高对比点直接保留！
        if (best && bestD <= 14) {
          remap.set(code, best.code);
        }
      }

      if (remap.size > 0) {
        for (let i = 0; i < result.length; i++) {
          const c = result[i];
          if (c && remap.has(c)) result[i] = remap.get(c)!;
        }
        counts.clear();
        for (const c of result) {
          if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
        }
      }
    }
  }

  // 第二步：若用户手动指定了最大色数，采用“最小感知误差贪心合并”（count * ΔE 最小优先）
  if (maxColors > 0 && counts.size > maxColors) {
    const active = new Map(counts);
    const parent = new Map<string, string>();
    const findRoot = (c: string): string => {
      let cur = c;
      while (parent.has(cur)) cur = parent.get(cur)!;
      return cur;
    };

    while (active.size > maxColors) {
      const entries = [...active.entries()];
      let bestFrom = '';
      let bestTo = '';
      let bestCost = Infinity;

      for (let i = 0; i < entries.length; i++) {
        const [c1, cnt1] = entries[i];
        const col1 = colorMap.get(c1);
        if (!col1) continue;
        for (let j = i + 1; j < entries.length; j++) {
          const [c2, cnt2] = entries[j];
          const col2 = colorMap.get(c2);
          if (!col2) continue;
          const d = deltaE2000(col1.lab, col2.lab);
          const minorCnt = Math.min(cnt1, cnt2);
          // 惩罚高对比度颜色的合并（d^2 权重），宁可先合大块相近过渡色也不删眼睛！
          const cost = Math.sqrt(minorCnt) * d * d;
          if (cost < bestCost) {
            bestCost = cost;
            if (cnt1 <= cnt2) {
              bestFrom = c1;
              bestTo = c2;
            } else {
              bestFrom = c2;
              bestTo = c1;
            }
          }
        }
      }

      if (!bestFrom || !bestTo) break;
      parent.set(bestFrom, bestTo);
      active.set(bestTo, (active.get(bestTo) ?? 0) + (active.get(bestFrom) ?? 0));
      active.delete(bestFrom);
    }

    for (let i = 0; i < result.length; i++) {
      const c = result[i];
      if (c) result[i] = findRoot(c);
    }
  }

  return result;
}

/**
 * 专业图片转拼豆图纸主引擎（对标拼豆岛 / 我嘞个豆 / 豆拼）
 */
export function convertImageToPattern(
  image: HTMLImageElement,
  options: ImportOptions
): ImportResult {
  const {
    cols,
    rows,
    crop,
    paletteId,
    photoStyle,
    smoothLevel,
    brightness,
    contrast,
    saturation,
    removeOuterBg,
    bgTolerance,
    maxColors,
    mergeThreshold,
  } = options;

  const fullPalette = getPalette(paletteId);
  const colorMap = new Map(fullPalette.map((c) => [c.code, c]));

  const srcX = Math.round(crop.x * image.naturalWidth);
  const srcY = Math.round(crop.y * image.naturalHeight);
  const srcW = Math.max(1, Math.round(crop.w * image.naturalWidth));
  const srcH = Math.max(1, Math.round(crop.h * image.naturalHeight));

  // 先高质量重采样到 2x 目标网格尺度（高清晰度 + 双边滤波仅耗时 2~4ms）
  const workW = Math.max(cols * 2, Math.min(480, cols * 4));
  const workH = Math.max(rows * 2, Math.min(480, rows * 4));

  const offscreen = document.createElement('canvas');
  offscreen.width = workW;
  offscreen.height = workH;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('浏览器不支持 Canvas 2D');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, srcX, srcY, srcW, srcH, 0, 0, workW, workH);

  const imgData = ctx.getImageData(0, 0, workW, workH);
  applyColorAdjustments(imgData.data, brightness, contrast, saturation);

  // 边缘保留双边平滑去噪（保留锐利五官轮廓，清理脏噪点）
  const smoothed = bilateralSmooth(imgData.data, workW, workH, smoothLevel);

  const stepW = workW / cols;
  const stepH = workH / rows;
  const rawRgbs: ({ r: number; g: number; b: number; alpha: number } | null)[] = new Array(
    cols * rows
  );

  for (let r = 0; r < rows; r++) {
    const y0 = r * stepH;
    const y1 = (r + 1) * stepH;
    for (let c = 0; c < cols; c++) {
      const x0 = c * stepW;
      const x1 = (c + 1) * stepW;
      const px =
        photoStyle === 'flat'
          ? sampleDominantClean(smoothed, workW, x0, y0, x1, y1)
          : sampleAreaAverage(smoothed, workW, x0, y0, x1, y1);
      rawRgbs[r * cols + c] = px.alpha > 0 ? px : null;
    }
  }

  if (removeOuterBg) {
    floodRemoveBackground(rawRgbs, cols, rows, bgTolerance);
  }

  let cells: (string | null)[];

  if (photoStyle === 'dither') {
    cells = mapWithAtkinsonDither(rawRgbs, cols, rows, fullPalette);
  } else {
    // 完整 MARD 色卡 + 标准 CIEDE2000 精准直映（绝不吞色！）
    const rgbCache = new Map<number, string>();
    cells = new Array(cols * rows);
    for (let i = 0; i < rawRgbs.length; i++) {
      const px = rawRgbs[i];
      if (!px) {
        cells[i] = null;
        continue;
      }
      const key = (px.r << 16) | (px.g << 8) | px.b;
      let code = rgbCache.get(key);
      if (!code) {
        code = findNearestBeadColorByLab(rgbToLab(px.r, px.g, px.b), fullPalette).code;
        rgbCache.set(key, code);
      }
      cells[i] = code;
    }
  }

  // 纯净平涂模式：仅合并 ΔE00 <= 5.5 的相邻极近色块
  if (photoStyle === 'flat') {
    cells = mergeAdjacentNearColors(cells, cols, rows, colorMap, 5.5);
  }

  // 重点色保护的温和杂色清理/限色
  if (maxColors > 0 || mergeThreshold > 0) {
    cells = simplifyColorsWithFeatureProtection(cells, colorMap, maxColors, mergeThreshold);
  }

  const used = new Set<string>();
  let totalBeads = 0;
  for (const c of cells) {
    if (c) {
      used.add(c);
      totalBeads++;
    }
  }

  return { width: cols, height: rows, cells, colorCount: used.size, totalBeads };
}

/** 原图保真压缩 DataURL */
export function compressReferenceImage(image: HTMLImageElement, maxSide = 1600): string {
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const w = Math.max(1, Math.round(image.naturalWidth * scale));
  const h = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(image, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.88);
}
