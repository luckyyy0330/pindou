import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ImagePlus,
  Minus,
  PackageMinus,
  Plus,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { BeadPattern, ConsumptionRecord, InventoryMap, PaletteId } from '../types/bead';
import { BOARD_PRESETS, lookupColor } from '../data/palettes';
import { computeMultiPatternStats, computePatternStats } from '../utils/patternStats';
import { buildUsageText } from '../utils/exportHelper';

/** 高清圆润像素预览图（用于画廊卡片与汇总列表） */
export const PatternThumb: React.FC<{
  pattern: BeadPattern;
  size?: number;
  className?: string;
}> = ({ pattern, size = 240, className = '' }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (pattern.kind === 'image' && pattern.sourceImage) return;
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, size, size);

    const pad = Math.round(size * 0.08);
    const avail = size - pad * 2;
    const cell = Math.min(avail / pattern.width, avail / pattern.height);
    const ox = (size - pattern.width * cell) / 2;
    const oy = (size - pattern.height * cell) / 2;
    const useBeadDots = cell >= 5.5;

    for (let y = 0; y < pattern.height; y++) {
      for (let x = 0; x < pattern.width; x++) {
        const code = pattern.cells[y * pattern.width + x];
        if (!code) continue;
        const hex = lookupColor(code, pattern.paletteId)?.hex ?? '#cbd5e1';
        ctx.fillStyle = hex;
        if (useBeadDots) {
          const cx = ox + (x + 0.5) * cell;
          const cy = oy + (y + 0.5) * cell;
          ctx.beginPath();
          ctx.arc(cx, cy, cell * 0.45, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(
            ox + x * cell,
            oy + y * cell,
            Math.ceil(cell),
            Math.ceil(cell)
          );
        }
      }
    }
  }, [pattern, size]);

  if (pattern.kind === 'image' && pattern.sourceImage) {
    return (
      <img
        src={pattern.sourceImage}
        alt={pattern.name}
        className={`object-contain ${className}`}
      />
    );
  }

  return <canvas ref={ref} className={className} />;
};

/* ============================================================================
 * Tab 1: 作品画廊首页（参考拼豆大王 / Perlypop 两列清爽画廊）
 * ============================================================================ */
interface PatternGalleryViewProps {
  patterns: BeadPattern[];
  inventory: InventoryMap;
  username?: string | null;
  synced?: boolean;
  onOpenAccount: () => void;
  onOpenPattern: (id: string) => void;
  onPickImageFile: (file: File) => void;
  onCreateBlank: (name: string, width: number, height: number, paletteId: PaletteId) => void;
}

export const PatternGalleryView: React.FC<PatternGalleryViewProps> = ({
  patterns,
  inventory,
  username,
  synced,
  onOpenAccount,
  onOpenPattern,
  onPickImageFile,
  onCreateBlank,
}) => {
  const [filter, setFilter] = useState<'all' | 'ready' | 'shortage'>('all');
  const [blankSheetOpen, setBlankSheetOpen] = useState(false);
  const [blankName, setBlankName] = useState('空白图纸');
  const [blankW, setBlankW] = useState(29);
  const [blankH, setBlankH] = useState(29);
  const [blankPalette, setBlankPalette] = useState<PaletteId>('mard221');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const enriched = useMemo(() => {
    return patterns.map((pattern) => {
      const stats = computePatternStats(pattern, inventory);
      return {
        pattern,
        totalBeads: stats.totalBeads,
        colorCount: stats.colorCount,
        shortageColorCount: stats.shortageColorCount,
        ready: stats.totalBeads > 0 && stats.shortageColorCount === 0,
      };
    });
  }, [patterns, inventory]);

  const filtered = useMemo(() => {
    if (filter === 'ready') return enriched.filter((e) => e.ready);
    if (filter === 'shortage') return enriched.filter((e) => e.shortageColorCount > 0);
    return enriched;
  }, [enriched, filter]);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[#f4f5f7]">
      {/* 隐藏的直达相册选择器：点“导入图纸”直接弹出手机相册 */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPickImageFile(file);
          e.target.value = '';
        }}
      />

      <div className="mx-auto w-full max-w-5xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-6">
        {/* 顶部极简大标题栏 */}
        <div className="flex items-center justify-between gap-3 pt-1">
          <div>
            <h1 className="text-[22px] font-extrabold tracking-tight text-slate-900">
              我的图纸
            </h1>
            <p className="mt-0.5 text-xs text-slate-400">
              共 {patterns.length} 张 · MARD 色系
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onOpenAccount}
              title={username ? `当前账号：${username}` : '登录云同步账号'}
              className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-700 shadow-xs active:scale-95"
            >
              {username ? (
                <span className="text-xs font-black uppercase text-slate-900">
                  {username.slice(0, 1)}
                </span>
              ) : (
                <User className="h-4 w-4 text-slate-500" />
              )}
              {username && (
                <span
                  className={`absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
                    synced ? 'bg-emerald-500' : 'bg-amber-400'
                  }`}
                />
              )}
            </button>

            <button
              onClick={() => setBlankSheetOpen(true)}
              title="新建空白画布"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-700 shadow-xs active:scale-95"
            >
              <Plus className="h-5 w-5" />
            </button>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex h-10 items-center gap-1.5 rounded-full bg-slate-900 px-4 text-xs font-bold text-white shadow-sm active:scale-95"
            >
              <ImagePlus className="h-4 w-4" />
              导入图纸
            </button>
          </div>
        </div>

        {/* 极简状态胶囊筛选 */}
        <div className="mt-4 flex items-center gap-2">
          {(
            [
              ['all', `全部 ${enriched.length}`],
              ['ready', `可开拼 ${enriched.filter((e) => e.ready).length}`],
              ['shortage', `缺豆 ${enriched.filter((e) => e.shortageColorCount > 0).length}`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                filter === id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-500'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* 两列（桌面多列）高颜值作品画廊 */}
        <div className="mt-4 grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
          {filtered.map(({ pattern, totalBeads, colorCount, shortageColorCount, ready }) => (
            <button
              key={pattern.id}
              onClick={() => onOpenPattern(pattern.id)}
              className="soft-card group flex flex-col overflow-hidden rounded-[22px] text-left transition active:scale-[0.98]"
            >
              {/* 上半部分：正方形纯净像素展示窗 */}
              <div className="relative aspect-square w-full bg-[#f8f9fb] p-2">
                <PatternThumb
                  pattern={pattern}
                  size={240}
                  className="h-full w-full object-contain"
                />

                {/* 右上角极轻状态标签 */}
                {totalBeads > 0 && (
                  <span
                    className={`absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold backdrop-blur-md ${
                      ready
                        ? 'bg-emerald-500/12 text-emerald-700'
                        : 'bg-rose-500/12 text-rose-600'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        ready ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                    />
                    {ready ? '可拼' : `缺${shortageColorCount}色`}
                  </span>
                )}
              </div>

              {/* 下半部分：克制干净的文字与总量信息 */}
              <div className="px-3.5 py-3">
                <div className="truncate text-sm font-bold text-slate-900">
                  {pattern.name}
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>
                    <strong className="font-bold text-slate-700">{totalBeads}</strong> 颗 · {colorCount}色
                  </span>
                  <span className="font-mono text-[10px]">
                    {pattern.kind === 'image' ? '原图' : `${pattern.width}×${pattern.height}`}
                  </span>
                </div>
              </div>
            </button>
          ))}

          {/* 末尾快捷导入卡片 */}
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex aspect-[4/5] flex-col items-center justify-center gap-2 rounded-[22px] border-2 border-dashed border-slate-200/90 bg-white/60 text-slate-400 transition hover:border-slate-300 hover:text-slate-600 active:scale-[0.98]"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <ImagePlus className="h-5 w-5" />
            </div>
            <span className="text-xs font-semibold">导入新图纸</span>
          </button>
        </div>
      </div>

      {/* 新建空白画布底部抽屉 */}
      {blankSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setBlankSheetOpen(false)}
        >
          <div
            className="w-full rounded-t-[28px] bg-white p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-md sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-200 sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">新建空白图纸</h3>
              <button
                onClick={() => setBlankSheetOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-500">图纸名称</label>
                <input
                  type="text"
                  value={blankName}
                  onChange={(e) => setBlankName(e.target.value)}
                  className="mt-1.5 w-full rounded-2xl bg-slate-100 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-semibold text-slate-500">宽度（列）</label>
                  <input
                    type="number"
                    min={4}
                    max={100}
                    value={blankW}
                    onChange={(e) => setBlankW(Math.max(4, Math.min(100, Number(e.target.value) || 4)))}
                    className="mt-1.5 w-full rounded-2xl bg-slate-100 px-3.5 py-2.5 font-mono text-sm font-bold text-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-500">高度（行）</label>
                  <input
                    type="number"
                    min={4}
                    max={100}
                    value={blankH}
                    onChange={(e) => setBlankH(Math.max(4, Math.min(100, Number(e.target.value) || 4)))}
                    className="mt-1.5 w-full rounded-2xl bg-slate-100 px-3.5 py-2.5 font-mono text-sm font-bold text-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {BOARD_PRESETS.slice(0, 4).map((p) => (
                  <button
                    key={p.label}
                    onClick={() => {
                      setBlankW(p.width);
                      setBlankH(p.height);
                    }}
                    className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 active:bg-slate-200"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(['mard221', 'mard291'] as PaletteId[]).map((pid) => (
                  <button
                    key={pid}
                    onClick={() => setBlankPalette(pid)}
                    className={`rounded-2xl py-2.5 text-xs font-bold transition ${
                      blankPalette === pid
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {pid === 'mard221' ? 'MARD 221色' : 'MARD 291色'}
                  </button>
                ))}
              </div>

              <button
                onClick={() => {
                  onCreateBlank(blankName.trim() || '空白图纸', blankW, blankH, blankPalette);
                  setBlankSheetOpen(false);
                }}
                className="w-full rounded-2xl bg-slate-900 py-3 text-sm font-bold text-white active:scale-[0.99]"
              >
                创建并开始画图
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * Tab 2: 算豆汇总 & 消耗账本（多张图纸合并统计用量 + 历史记录）
 * ============================================================================ */
interface SummaryCalculatorViewProps {
  patterns: BeadPattern[];
  inventory: InventoryMap;
  records: ConsumptionRecord[];
  onBatchDeduct: (items: { code: string; count: number }[], title: string, totalBeads: number) => void;
  onToast: (msg: string) => void;
}

export const SummaryCalculatorView: React.FC<SummaryCalculatorViewProps> = ({
  patterns,
  inventory,
  records,
  onBatchDeduct,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<'calc' | 'ledger'>('calc');
  const [multipliers, setMultipliers] = useState<Record<string, number>>(() =>
    patterns[0] ? { [patterns[0].id]: 1 } : {}
  );

  const multiStats = useMemo(() => {
    const entries = patterns
      .filter((p) => (multipliers[p.id] ?? 0) > 0)
      .map((pattern) => ({ pattern, multiplier: multipliers[pattern.id] }));
    return {
      selectedCount: entries.length,
      totalCopies: entries.reduce((s, e) => s + e.multiplier, 0),
      ...computeMultiPatternStats(entries, inventory),
    };
  }, [patterns, multipliers, inventory]);

  const totalHistoryBeads = useMemo(
    () => records.reduce((s, r) => s + r.totalBeads, 0),
    [records]
  );

  const toggleSelect = (id: string) => {
    setMultipliers((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = 1;
      return next;
    });
  };

  const stepMultiplier = (id: string, delta: number) => {
    setMultipliers((prev) => {
      const val = Math.max(0, (prev[id] ?? 0) + delta);
      const next = { ...prev };
      if (val === 0) delete next[id];
      else next[id] = val;
      return next;
    });
  };

  const handleCopy = async (onlyShortage: boolean) => {
    const title = `合并算豆（${multiStats.selectedCount}张图 / 共${multiStats.totalCopies}份）`;
    const text = buildUsageText(title, multiStats.totalBeads, multiStats.items, onlyShortage);
    try {
      await navigator.clipboard.writeText(text);
      onToast(onlyShortage ? '已复制缺口补货清单' : '已复制合并用量清单');
    } catch {
      onToast('复制失败，请检查剪贴板权限');
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[#f4f5f7]">
      <div className="mx-auto w-full max-w-3xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-8 space-y-4">
        {/* 顶栏 + 苹果风分段器 */}
        <div className="flex items-center justify-between pt-1">
          <h1 className="text-[22px] font-extrabold tracking-tight text-slate-900">算豆账本</h1>
          <div className="flex rounded-full bg-slate-200/75 p-1">
            <button
              onClick={() => setSubTab('calc')}
              className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
                subTab === 'calc' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              多图合算
            </button>
            <button
              onClick={() => setSubTab('ledger')}
              className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
                subTab === 'ledger' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              消耗记录
            </button>
          </div>
        </div>

        {subTab === 'calc' ? (
          <>
            {/* 墨黑高级汇总大卡 */}
            <div className="rounded-[26px] bg-slate-900 p-5 text-white shadow-lg">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-xs text-slate-400">
                    已选 {multiStats.selectedCount} 张图纸 · 共 {multiStats.totalCopies} 份
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-4xl font-black tracking-tight">
                      {multiStats.totalBeads.toLocaleString()}
                    </span>
                    <span className="text-sm text-slate-400">颗</span>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-xs text-slate-400">涉及色号</div>
                  <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums">
                    {multiStats.colorCount}
                    <span className="ml-0.5 text-xs font-normal text-slate-400">色</span>
                  </div>
                </div>
              </div>

              {/* 缺口提示行 */}
              <div className="mt-3.5 flex items-center gap-1.5 text-xs">
                {multiStats.totalBeads === 0 ? (
                  <span className="text-slate-400">在下方勾选图纸即可实时算出总消耗</span>
                ) : multiStats.shortageColorCount > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2.5 py-1 font-semibold text-rose-300">
                    <AlertCircle className="h-3.5 w-3.5" />
                    豆仓缺 {multiStats.shortageColorCount} 色（共缺 {multiStats.totalShortageBeads} 颗）
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    当前豆仓库存充足，直接开工
                  </span>
                )}
              </div>

              {/* 动作按钮 */}
              <div className="mt-4 flex gap-2">
                <button
                  onClick={() => handleCopy(false)}
                  disabled={multiStats.totalBeads === 0}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-white py-2.5 text-xs font-bold text-slate-900 active:scale-[0.98] disabled:opacity-40"
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制总清单
                </button>
                {multiStats.shortageColorCount > 0 ? (
                  <button
                    onClick={() => handleCopy(true)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-rose-500 py-2.5 text-xs font-bold text-white active:scale-[0.98]"
                  >
                    复制补货单
                  </button>
                ) : (
                  <button
                    disabled={multiStats.totalBeads === 0}
                    onClick={() =>
                      onBatchDeduct(
                        multiStats.items.map((i) => ({ code: i.code, count: i.count })),
                        `批量制作（${multiStats.selectedCount}张/${multiStats.totalCopies}份）`,
                        multiStats.totalBeads
                      )
                    }
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-white/15 py-2.5 text-xs font-bold text-white active:scale-[0.98] disabled:opacity-40"
                  >
                    <PackageMinus className="h-3.5 w-3.5" />
                    一键扣豆仓
                  </button>
                )}
              </div>
            </div>

            {/* 勾选图纸列表 */}
            <div>
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-xs font-bold text-slate-500">选择要合算的图纸</span>
                <button
                  onClick={() => {
                    const all: Record<string, number> = {};
                    patterns.forEach((p) => (all[p.id] = 1));
                    setMultipliers(all);
                  }}
                  className="text-xs font-semibold text-slate-900"
                >
                  全选
                </button>
              </div>

              <div className="space-y-2">
                {patterns.map((p) => {
                  const qty = multipliers[p.id] ?? 0;
                  const checked = qty > 0;
                  const beads =
                    p.kind === 'image'
                      ? Object.values(p.manualUsage ?? {}).reduce((s, v) => s + (v > 0 ? v : 0), 0)
                      : p.cells.reduce((s, c) => (c ? s + 1 : s), 0);

                  return (
                    <div
                      key={p.id}
                      className={`soft-card flex items-center gap-3 rounded-2xl p-2.5 transition ${
                        checked ? 'ring-2 ring-slate-900' : ''
                      }`}
                    >
                      <button
                        onClick={() => toggleSelect(p.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <div
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
                            checked ? 'bg-slate-900 text-white' : 'border-2 border-slate-300'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3" strokeWidth={3} />}
                        </div>
                        <PatternThumb
                          pattern={p}
                          size={88}
                          className="h-11 w-11 shrink-0 rounded-xl bg-[#f8f9fb]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold text-slate-900">{p.name}</div>
                          <div className="text-xs text-slate-400 tabular-nums">{beads} 颗 / 份</div>
                        </div>
                      </button>

                      {checked && (
                        <div className="flex shrink-0 items-center gap-1 rounded-full bg-slate-100 p-1">
                          <button
                            onClick={() => stepMultiplier(p.id, -1)}
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-slate-700 shadow-xs"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-6 text-center font-mono text-xs font-extrabold tabular-nums">
                            {qty}
                          </span>
                          <button
                            onClick={() => stepMultiplier(p.id, 1)}
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-slate-700 shadow-xs"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 合并色号明细网格 */}
            {multiStats.items.length > 0 && (
              <div>
                <div className="mb-2 px-1 text-xs font-bold text-slate-500">
                  各色号总消耗明细
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {multiStats.items.map((item) => (
                    <div
                      key={item.code}
                      className="soft-card flex flex-col items-center rounded-2xl px-2 py-3 text-center"
                    >
                      <span
                        className="h-8 w-8 rounded-full ring-1 ring-black/10"
                        style={{ backgroundColor: item.hex }}
                      />
                      <span className="mt-1.5 font-mono text-xs font-extrabold text-slate-900">
                        {item.code}
                      </span>
                      <span className="mt-0.5 font-mono text-sm font-black text-slate-900 tabular-nums">
                        {item.count}
                        <span className="ml-0.5 text-[10px] font-normal text-slate-400">颗</span>
                      </span>
                      {item.shortage > 0 ? (
                        <span className="mt-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-600">
                          缺 {item.shortage}
                        </span>
                      ) : (
                        <span className="mt-1 text-[10px] text-slate-400">余 {item.stock}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          /* 消耗账本 */
          <>
            <div className="soft-card flex items-center justify-between rounded-[26px] p-5">
              <div>
                <div className="text-xs text-slate-400">历史累计拼豆消耗</div>
                <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-3xl font-black text-slate-900">
                    {totalHistoryBeads.toLocaleString()}
                  </span>
                  <span className="text-xs text-slate-400">颗</span>
                </div>
              </div>
              <div className="rounded-2xl bg-slate-100 px-3.5 py-2 text-right">
                <div className="text-[11px] text-slate-400">完成次数</div>
                <div className="font-mono text-lg font-extrabold text-slate-900">
                  {records.length}
                </div>
              </div>
            </div>

            {records.length === 0 ? (
              <div className="soft-card flex flex-col items-center justify-center rounded-3xl py-16 text-center">
                <Sparkles className="h-8 w-8 text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-slate-500">还没有消耗记录</p>
                <p className="mt-1 text-xs text-slate-400">
                  在图纸详情点击「完成并扣减豆仓」就会自动记账
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {records.map((rec) => (
                  <div key={rec.id} className="soft-card rounded-2xl p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-slate-900">
                          {rec.patternName}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {new Date(rec.createdAt).toLocaleString('zh-CN')}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-900 px-3 py-1 font-mono text-xs font-bold text-white tabular-nums">
                        -{rec.totalBeads} 颗
                      </span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {rec.items.slice(0, 12).map((i) => (
                        <span
                          key={i.code}
                          className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-600"
                        >
                          {i.code}×{i.count}
                        </span>
                      ))}
                      {rec.items.length > 12 && (
                        <span className="px-1 text-[11px] text-slate-400">
                          等 {rec.items.length} 色
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
