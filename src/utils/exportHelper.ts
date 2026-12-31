import { Capacitor, registerPlugin } from '@capacitor/core';
import { BeadPattern, BeadUsageItem } from '../types/bead';
import { lookupColor, PALETTE_META } from '../data/palettes';
import { getContrastTextColor } from './colorMath';

interface NativeExportPluginApi {
  saveImage(options: {
    base64: string;
    filename: string;
    mimeType: string;
  }): Promise<{ location: string }>;
  saveTextFile(options: {
    content: string;
    filename: string;
    mimeType: string;
  }): Promise<{ location: string }>;
}

const NativeExport = registerPlugin<NativeExportPluginApi>('NativeExport');

/** 生成可直接复制到微信/淘宝配豆的纯文本清单 */
export function buildUsageText(
  title: string,
  totalBeads: number,
  items: BeadUsageItem[],
  onlyShortage = false
): string {
  const filtered = onlyShortage ? items.filter((i) => i.shortage > 0) : items;
  if (filtered.length === 0) {
    return onlyShortage ? `【${title}】库存充足，无需补豆！` : `【${title}】暂无豆子用量`;
  }

  const header = onlyShortage
    ? `【补豆清单】${title}\n共缺 ${filtered.length} 色，合计 ${filtered.reduce((s, i) => s + i.shortage, 0)} 颗`
    : `【拼豆用量】${title}\n共 ${filtered.length} 色，总计 ${totalBeads} 颗`;

  const lines = filtered.map((item) =>
    onlyShortage
      ? `${item.code}: 缺 ${item.shortage} 颗（需 ${item.count} / 存 ${item.stock}）`
      : `${item.code}: ${item.count} 颗`
  );

  return `${header}\n----------------\n${lines.join('\n')}`;
}

/** 导出高清带行列标尺、色号与底部用量统计表的 PNG 图纸 */
export async function exportPatternPng(
  pattern: BeadPattern,
  items: BeadUsageItem[],
  totalBeads: number
): Promise<string> {
  const safeName = pattern.name.replace(/[\\/:*?"<>|]/g, '_') || '拼豆图纸';

  // 原图保真模式：直接保存高清原图（不重画破坏清晰度）
  if (pattern.kind === 'image' && pattern.sourceImage) {
    const isPng = pattern.sourceImage.startsWith('data:image/png');
    const mimeType = isPng ? 'image/png' : 'image/jpeg';
    const ext = isPng ? 'png' : 'jpg';
    const filename = `${safeName}_${totalBeads}颗.${ext}`;

    if (Capacitor.isNativePlatform()) {
      const res = await NativeExport.saveImage({
        base64: pattern.sourceImage,
        filename,
        mimeType,
      });
      return `已保存到 ${res.location}`;
    }

    const link = document.createElement('a');
    link.download = filename;
    link.href = pattern.sourceImage;
    link.click();
    return '已下载高清原图（请到手机「下载」目录查看）';
  }

  const cellSize = pattern.width > 60 || pattern.height > 60 ? 28 : 36;
  const rulerSize = 32;
  const padding = 28;
  const headerHeight = 64;

  const gridW = pattern.width * cellSize;
  const gridH = pattern.height * cellSize;

  // 底部色卡统计表排版
  const legendCols = Math.max(3, Math.min(6, Math.floor((gridW + rulerSize * 2) / 150)));
  const legendRowH = 44;
  const legendRows = Math.ceil(items.length / legendCols);
  const legendSectionH = items.length > 0 ? 54 + legendRows * legendRowH + 20 : 0;

  const totalW = Math.max(580, gridW + rulerSize * 2 + padding * 2);
  const totalH = padding + headerHeight + rulerSize * 2 + gridH + legendSectionH + padding;

  const canvas = document.createElement('canvas');
  canvas.width = totalW;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法生成图纸画布');

  // 暖白纸张底色
  ctx.fillStyle = '#FFFBF7';
  ctx.fillRect(0, 0, totalW, totalH);

  // 标题区
  ctx.fillStyle = '#1C1917';
  ctx.font = 'bold 22px system-ui, -apple-system, "Microsoft YaHei", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(pattern.name, padding, padding + 18);

  ctx.fillStyle = '#78716C';
  ctx.font = '14px system-ui, -apple-system, "Microsoft YaHei", sans-serif';
  const metaText = `${PALETTE_META[pattern.paletteId].shortName}  ·  尺寸 ${pattern.width}×${pattern.height}  ·  共 ${items.length} 色  ·  总计 ${totalBeads} 颗`;
  ctx.fillText(metaText, padding, padding + 44);

  const originX = Math.floor((totalW - gridW) / 2);
  const originY = padding + headerHeight + rulerSize;

  // 网格外底
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(originX, originY, gridW, gridH);

  // 绘制每个格子与色号
  const fontSize = Math.max(9, Math.floor(cellSize * 0.31));
  ctx.font = `bold ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let y = 0; y < pattern.height; y++) {
    for (let x = 0; x < pattern.width; x++) {
      const code = pattern.cells[y * pattern.width + x];
      const cx = originX + x * cellSize;
      const cy = originY + y * cellSize;

      if (code) {
        const color = lookupColor(code, pattern.paletteId);
        const hex = color?.hex ?? '#cccccc';
        ctx.fillStyle = hex;
        ctx.fillRect(cx, cy, cellSize, cellSize);

        ctx.fillStyle = getContrastTextColor(hex);
        ctx.fillText(code, cx + cellSize / 2, cy + cellSize / 2 + 0.5);
      } else {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#FAFAF9' : '#F5F5F4';
        ctx.fillRect(cx, cy, cellSize, cellSize);
      }
    }
  }

  // 绘制细网格线 & 每 5/10 格加粗辅助线
  for (let x = 0; x <= pattern.width; x++) {
    const px = originX + x * cellSize;
    ctx.beginPath();
    ctx.moveTo(px, originY);
    ctx.lineTo(px, originY + gridH);
    if (x === 0 || x === pattern.width) {
      ctx.strokeStyle = '#44403C';
      ctx.lineWidth = 2;
    } else if (x % 10 === 0) {
      ctx.strokeStyle = '#EA580C';
      ctx.lineWidth = 1.6;
    } else if (x % 5 === 0) {
      ctx.strokeStyle = '#78716C';
      ctx.lineWidth = 1.1;
    } else {
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 0.7;
    }
    ctx.stroke();
  }

  for (let y = 0; y <= pattern.height; y++) {
    const py = originY + y * cellSize;
    ctx.beginPath();
    ctx.moveTo(originX, py);
    ctx.lineTo(originX + gridW, py);
    if (y === 0 || y === pattern.height) {
      ctx.strokeStyle = '#44403C';
      ctx.lineWidth = 2;
    } else if (y % 10 === 0) {
      ctx.strokeStyle = '#EA580C';
      ctx.lineWidth = 1.6;
    } else if (y % 5 === 0) {
      ctx.strokeStyle = '#78716C';
      ctx.lineWidth = 1.1;
    } else {
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 0.7;
    }
    ctx.stroke();
  }

  // 绘制四边行列数字标尺
  ctx.fillStyle = '#57534E';
  ctx.font = '11px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let x = 0; x < pattern.width; x++) {
    const num = String(x + 1);
    const cx = originX + x * cellSize + cellSize / 2;
    ctx.fillText(num, cx, originY - rulerSize / 2);
    ctx.fillText(num, cx, originY + gridH + rulerSize / 2);
  }
  for (let y = 0; y < pattern.height; y++) {
    const num = String(y + 1);
    const cy = originY + y * cellSize + cellSize / 2;
    ctx.fillText(num, originX - rulerSize / 2, cy);
    ctx.fillText(num, originX + gridW + rulerSize / 2, cy);
  }

  // 绘制底部色号消耗清单
  if (items.length > 0) {
    const legendTop = originY + gridH + rulerSize + 24;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1C1917';
    ctx.font = 'bold 16px system-ui, -apple-system, "Microsoft YaHei", sans-serif';
    ctx.fillText(`色号用量明细（共 ${items.length} 色 · 总计 ${totalBeads} 颗）`, padding, legendTop);

    const cardGap = 10;
    const availW = totalW - padding * 2;
    const cardW = (availW - cardGap * (legendCols - 1)) / legendCols;

    items.forEach((item, idx) => {
      const col = idx % legendCols;
      const row = Math.floor(idx / legendCols);
      const bx = padding + col * (cardW + cardGap);
      const by = legendTop + 20 + row * legendRowH;

      // 卡片底
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#E7E5E4';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, cardW, 34, 8);
      ctx.fill();
      ctx.stroke();

      // 色块圆点
      ctx.fillStyle = item.hex;
      ctx.beginPath();
      ctx.roundRect(bx + 7, by + 6, 22, 22, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.15)';
      ctx.stroke();

      // 色号
      ctx.fillStyle = '#1C1917';
      ctx.font = 'bold 13px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(item.code, bx + 36, by + 17);

      // 数量
      ctx.fillStyle = '#EA580C';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${item.count} 颗`, bx + cardW - 10, by + 17);
    });
  }

  const filename = `${safeName}_${totalBeads}颗.png`;
  const dataUrl = canvas.toDataURL('image/png');

  if (Capacitor.isNativePlatform()) {
    const res = await NativeExport.saveImage({
      base64: dataUrl,
      filename,
      mimeType: 'image/png',
    });
    return `已保存到 ${res.location}`;
  }

  const link = document.createElement('a');
  link.download = filename;
  link.href = dataUrl;
  link.click();
  return '已下载高清带用量表 PNG（请到「下载」目录查看）';
}

/** 触发 JSON 文件下载（完整数据备份） */
export async function downloadJsonBackup(data: unknown, filename: string): Promise<string> {
  const jsonText = JSON.stringify(data, null, 2);

  if (Capacitor.isNativePlatform()) {
    const res = await NativeExport.saveTextFile({
      content: jsonText,
      filename,
      mimeType: 'application/json',
    });
    return `已保存到 ${res.location}`;
  }

  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return '已导出备份文件（请到「下载」目录查看）';
}
