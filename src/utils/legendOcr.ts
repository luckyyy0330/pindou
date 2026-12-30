import { createWorker } from 'tesseract.js';
import { MARD_291 } from '../data/palettes';
import { CropRect } from './imageImporter';

/** 合法 MARD 291 色号精确白名单集合 */
const VALID_MARD_CODES = new Set(MARD_291.map((c) => c.code.toUpperCase()));

/**
 * 将自由文本（手打、复制自小红书评论区、或 OCR 原始输出）精准解析为 MARD 色号 + 颗数表。
 * 同时兼容两种主流格式：
 * 1) 成对紧邻格式：`H7 55` / `H7: 55` / `H7×55` / `H7(55)` / `H7-55颗`
 * 2) 两行上下对应格式（小红书/拼豆大王图纸底部色卡最常见！）：
 *    第一行：`A9  H7  H2  A6  E3`
 *    第二行：`99  55  31  4   4`
 */
export function parseUsageTextToMap(rawText: string): Record<string, number> {
  const result: Record<string, number> = {};
  if (!rawText.trim()) return result;

  // 常见 OCR 混淆修正（把全角符号、乘号等统一）
  const normalized = rawText
    .toUpperCase()
    .replace(/[×xX*：:（）()【】[\]，,、;；/]/g, ' ')
    .replace(/颗|粒|个/g, ' ');

  // 策略 A：先按行检测“上一行全是色号、下一行全是数字”的经典底部色卡表排版
  const lines = normalized
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const usedLineIdx = new Set<number>();

  for (let i = 0; i < lines.length - 1; i++) {
    if (usedLineIdx.has(i)) continue;
    const tokensA = lines[i].split(/\s+/).filter(Boolean);
    const tokensB = lines[i + 1].split(/\s+/).filter(Boolean);

    const codesA = tokensA.filter((t) => VALID_MARD_CODES.has(t));
    const numsB = tokensB
      .map((t) => (/^\d{1,5}$/.test(t) ? parseInt(t, 10) : NaN))
      .filter((n) => !Number.isNaN(n) && n > 0);

    // 若两行高度对应（色号数 ≥ 2 且和下一行纯数字个数相近）
    if (
      codesA.length >= 2 &&
      codesA.length === tokensA.length &&
      numsB.length >= Math.max(2, codesA.length - 1) &&
      numsB.length <= codesA.length + 1
    ) {
      const pairs = Math.min(codesA.length, numsB.length);
      for (let k = 0; k < pairs; k++) {
        result[codesA[k]] = (result[codesA[k]] ?? 0) + numsB[k];
      }
      usedLineIdx.add(i);
      usedLineIdx.add(i + 1);
    }
  }

  // 策略 B：对剩余文本按相邻 token 解析 `色号 + 数量`
  const remaining = lines
    .filter((_, idx) => !usedLineIdx.has(idx))
    .join(' ');

  const tokens = remaining.split(/\s+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (VALID_MARD_CODES.has(t)) {
      const next = tokens[i + 1];
      if (next && /^\d{1,5}$/.test(next)) {
        const count = parseInt(next, 10);
        if (count > 0) {
          result[t] = (result[t] ?? 0) + count;
          i++;
        }
      }
    }
  }

  return result;
}

/**
 * 本地离线 OCR 识别图纸底部的色号与颗数统计表（零后端、免 API Key）
 */
export async function ocrLegendRegion(
  image: HTMLImageElement,
  region: CropRect,
  onProgress?: (pct: number) => void
): Promise<{ usage: Record<string, number>; rawText: string }> {
  const sx = Math.round(region.x * image.naturalWidth);
  const sy = Math.round(region.y * image.naturalHeight);
  const sw = Math.max(20, Math.round(region.w * image.naturalWidth));
  const sh = Math.max(20, Math.round(region.h * image.naturalHeight));

  // 放大 2x + 灰度高对比度增强，大幅提升小号色号字（如 H7、A12）的 OCR 准确率
  const scale = Math.min(2.5, Math.max(1.5, 1600 / Math.max(sw, sh)));
  const cw = Math.round(sw * scale);
  const ch = Math.round(sh * scale);

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('浏览器不支持 Canvas');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cw, ch);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, cw, ch);

  // 对比度拉升（不暴力二值化，保留彩底白字/黑字可读性）
  const imgData = ctx.getImageData(0, 0, cw, ch);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const enhanced = Math.max(0, Math.min(255, (luma - 128) * 1.45 + 128));
    d[i] = enhanced;
    d[i + 1] = enhanced;
    d[i + 2] = enhanced;
  }
  ctx.putImageData(imgData, 0, 0);

  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && onProgress) {
        onProgress(Math.round((m.progress ?? 0) * 100));
      }
    },
  });

  try {
    await worker.setParameters({
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:xX*()- ',
    });
    const {
      data: { text },
    } = await worker.recognize(canvas);
    const usage = parseUsageTextToMap(text);
    return { usage, rawText: text };
  } finally {
    await worker.terminate();
  }
}
