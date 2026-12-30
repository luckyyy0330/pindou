import { BeadColor } from '../types/bead';

/** 将十六进制色值转为 RGB 元组 */
export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const num = parseInt(
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean,
    16
  );
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/** sRGB (0-255) 转 CIELAB (D65 2° 标准观察者) */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  let sr = r / 255;
  let sg = g / 255;
  let sb = b / 255;

  sr = sr > 0.04045 ? Math.pow((sr + 0.055) / 1.055, 2.4) : sr / 12.92;
  sg = sg > 0.04045 ? Math.pow((sg + 0.055) / 1.055, 2.4) : sg / 12.92;
  sb = sb > 0.04045 ? Math.pow((sb + 0.055) / 1.055, 2.4) : sb / 12.92;

  let x = (sr * 0.4124564 + sg * 0.3575761 + sb * 0.1804375) / 0.95047;
  let y = (sr * 0.2126729 + sg * 0.7151522 + sb * 0.0721750) / 1.0;
  let z = (sr * 0.0193339 + sg * 0.1191920 + sb * 0.9503041) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x);
  y = f(y);
  z = f(z);

  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;
const POW25_7 = 6103515625; // 25^7

/**
 * 国际照明委员会完整标准 CIEDE2000 (ΔE00) 感知色差公式
 * 严格遵循 Sharma, Wu & Dalal (2005)，彻底修正肤色、蓝色与低饱和灰色的偏色问题
 */
export function deltaE2000(
  lab1: [number, number, number],
  lab2: [number, number, number]
): number {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;

  const C1 = Math.sqrt(a1 * a1 + b1 * b1);
  const C2 = Math.sqrt(a2 * a2 + b2 * b2);
  const Cbar = (C1 + C2) * 0.5;
  const Cbar7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + POW25_7)));

  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.sqrt(a1p * a1p + b1 * b1);
  const C2p = Math.sqrt(a2p * a2p + b2 * b2);

  const hp = (ap: number, b: number) => {
    if (ap === 0 && b === 0) return 0;
    const deg = Math.atan2(b, ap) * RAD2DEG;
    return deg >= 0 ? deg : deg + 360;
  };

  const h1p = hp(a1p, b1);
  const h2p = hp(a2p, b2);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;

  let dhp = 0;
  if (C1p * C2p !== 0) {
    const diff = h2p - h1p;
    if (Math.abs(diff) <= 180) dhp = diff;
    else if (diff > 180) dhp = diff - 360;
    else dhp = diff + 360;
  }

  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * 0.5) * DEG2RAD);

  const Lbarp = (L1 + L2) * 0.5;
  const Cbarp = (C1p + C2p) * 0.5;

  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) * 0.5;
    else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) * 0.5;
    else hbarp = (h1p + h2p - 360) * 0.5;
  }

  const T =
    1 -
    0.17 * Math.cos((hbarp - 30) * DEG2RAD) +
    0.24 * Math.cos(2 * hbarp * DEG2RAD) +
    0.32 * Math.cos((3 * hbarp + 6) * DEG2RAD) -
    0.2 * Math.cos((4 * hbarp - 63) * DEG2RAD);

  const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
  const Cbarp7 = Math.pow(Cbarp, 7);
  const RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + POW25_7));

  const LbarpMinus50Sq = (Lbarp - 50) * (Lbarp - 50);
  const SL = 1 + (0.015 * LbarpMinus50Sq) / Math.sqrt(20 + LbarpMinus50Sq);
  const SC = 1 + 0.045 * Cbarp;
  const SH = 1 + 0.015 * Cbarp * T;
  const RT = -Math.sin(2 * dTheta * DEG2RAD) * RC;

  const termL = dLp / SL;
  const termC = dCp / SC;
  const termH = dHp / SH;

  return Math.sqrt(termL * termL + termC * termC + termH * termH + RT * termC * termH);
}

/** 兼容导出名：统一使用标准 CIEDE2000 */
export const deltaE = deltaE2000;

/** 根据 LAB 寻找最近拼豆色 */
export function findNearestBeadColorByLab(
  lab: [number, number, number],
  palette: BeadColor[]
): BeadColor {
  let best = palette[0];
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const d = deltaE2000(lab, palette[i].lab);
    if (d < bestDist) {
      bestDist = d;
      best = palette[i];
    }
  }
  return best;
}

/** 根据 RGB 在指定色卡中找到人眼感知最接近的拼豆色（CIEDE2000） */
export function findNearestBeadColor(
  r: number,
  g: number,
  b: number,
  palette: BeadColor[]
): BeadColor {
  return findNearestBeadColorByLab(rgbToLab(r, g, b), palette);
}

/** 判断背景色偏亮还是偏暗，返回高对比度文字颜色 */
export function getContrastTextColor(hex: string): '#1c1917' | '#ffffff' {
  const [r, g, b] = hexToRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#1c1917' : '#ffffff';
}

/** 在已有候选色中寻找与目标色 CIEDE2000 最接近的替代色 */
export function findClosestAlternative(
  targetCode: string,
  candidateCodes: string[],
  colorMap: Map<string, BeadColor>
): BeadColor | null {
  const target = colorMap.get(targetCode);
  if (!target) return null;
  let best: BeadColor | null = null;
  let bestDist = Infinity;
  for (const code of candidateCodes) {
    if (code === targetCode) continue;
    const c = colorMap.get(code);
    if (!c) continue;
    const d = deltaE2000(target.lab, c.lab);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}
