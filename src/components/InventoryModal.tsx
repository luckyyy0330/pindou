import React, { useMemo, useState } from 'react';
import {
  Download,
  Minus,
  Plus,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { BeadColor, InventoryMap, PaletteId } from '../types/bead';
import { getPalette, GROUP_LABELS, MARD_221 } from '../data/palettes';

interface InventoryViewProps {
  paletteId: PaletteId;
  inventory: InventoryMap;
  onUpdateStock: (code: string, amount: number) => void;
  onBatchSetStock: (nextInventory: InventoryMap) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onToast: (msg: string) => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  paletteId,
  inventory,
  onUpdateStock,
  onBatchSetStock,
  onExportBackup,
  onImportBackup,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [activeGroup, setActiveGroup] = useState('ALL');
  const [onlyStocked, setOnlyStocked] = useState(false);

  // 点击色卡弹出底部优雅调库存面板（彻底告别满屏难点的输入框）
  const [editingColor, setEditingColor] = useState<BeadColor | null>(null);
  const [editAmount, setEditAmount] = useState(0);

  // 整套批量入库弹窗
  const [batchSheetOpen, setBatchSheetOpen] = useState(false);
  const [batchEach, setBatchEach] = useState(200);

  const palette = useMemo(() => getPalette(paletteId), [paletteId]);

  const groups = useMemo(() => {
    const s = new Set<string>();
    palette.forEach((c) => s.add(c.group));
    return ['ALL', ...Array.from(s)];
  }, [palette]);

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    return palette.filter((c) => {
      if (activeGroup !== 'ALL' && c.group !== activeGroup) return false;
      if (onlyStocked && (inventory[c.code] ?? 0) <= 0) return false;
      if (q && !c.code.toUpperCase().includes(q)) return false;
      return true;
    });
  }, [palette, activeGroup, onlyStocked, inventory, search]);

  const totalStockBeads = useMemo(
    () => Object.values(inventory).reduce((s, v) => s + Math.max(0, v || 0), 0),
    [inventory]
  );
  const stockedCount = useMemo(
    () => Object.values(inventory).filter((v) => v > 0).length,
    [inventory]
  );

  const openEditor = (color: BeadColor) => {
    setEditingColor(color);
    setEditAmount(inventory[color.code] ?? 0);
  };

  const commitEditor = () => {
    if (!editingColor) return;
    onUpdateStock(editingColor.code, Math.max(0, editAmount));
    setEditingColor(null);
  };

  const handleBatchInit = () => {
    const next = { ...inventory };
    MARD_221.forEach((c) => {
      next[c.code] = (next[c.code] ?? 0) + batchEach;
    });
    onBatchSetStock(next);
    setBatchSheetOpen(false);
    onToast(`已为 MARD 221 全色各入库 +${batchEach} 颗`);
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[#f4f5f7]">
      <div className="mx-auto w-full max-w-4xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-8 space-y-4">
        {/* 顶栏 */}
        <div className="flex items-center justify-between pt-1">
          <h1 className="text-[22px] font-extrabold tracking-tight text-slate-900">我的豆仓</h1>
          <div className="flex items-center gap-1.5">
            <button
              onClick={onExportBackup}
              title="导出 JSON 备份"
              className="flex h-9 items-center gap-1 rounded-full bg-white px-3 text-xs font-semibold text-slate-600 shadow-xs active:scale-95"
            >
              <Download className="h-3.5 w-3.5" />
              备份
            </button>
            <label
              title="导入 JSON 备份恢复"
              className="flex h-9 cursor-pointer items-center gap-1 rounded-full bg-white px-3 text-xs font-semibold text-slate-600 shadow-xs active:scale-95"
            >
              <Upload className="h-3.5 w-3.5" />
              恢复
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportBackup(file);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        {/* 总库存概览大卡 */}
        <div className="soft-card flex items-center justify-between rounded-[26px] p-5">
          <div>
            <div className="text-xs text-slate-400">豆仓现有总量</div>
            <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
              <span className="text-3xl font-black tracking-tight text-slate-900">
                {totalStockBeads.toLocaleString()}
              </span>
              <span className="text-xs text-slate-400">颗 · {stockedCount} 色有货</span>
            </div>
          </div>

          <button
            onClick={() => setBatchSheetOpen(true)}
            className="flex items-center gap-1.5 rounded-full bg-slate-900 px-3.5 py-2 text-xs font-bold text-white shadow-xs active:scale-95"
          >
            <Sparkles className="h-3.5 w-3.5" />
            整套入库
          </button>
        </div>

        {/* 搜索 & 胶囊筛选 */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜色号，如 H7、A9..."
                className="w-full rounded-2xl bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 shadow-xs placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
            <button
              onClick={() => setOnlyStocked((v) => !v)}
              className={`shrink-0 rounded-2xl px-3.5 py-2.5 text-xs font-semibold shadow-xs transition ${
                onlyStocked ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'
              }`}
            >
              仅看有货
            </button>
          </div>

          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
            {groups.map((g) => (
              <button
                key={g}
                onClick={() => setActiveGroup(g)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  activeGroup === g
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-500 shadow-2xs'
                }`}
              >
                {g === 'ALL' ? '全部色系' : (GROUP_LABELS[g] ?? g).replace(/^[A-Z]+\s*/, `${g} `)}
              </button>
            ))}
          </div>
        </div>

        {/* 干净优雅的四列实体色卡网格（点击调库存） */}
        <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-6">
          {filtered.map((color) => {
            const stock = inventory[color.code] ?? 0;
            return (
              <button
                key={color.code}
                onClick={() => openEditor(color)}
                className="soft-card flex flex-col items-center rounded-2xl px-2 py-3 text-center transition active:scale-95"
              >
                <span
                  className="h-9 w-9 rounded-full ring-1 ring-black/10 shadow-inner"
                  style={{ backgroundColor: color.hex }}
                />
                <span className="mt-2 font-mono text-xs font-extrabold text-slate-900">
                  {color.code}
                </span>
                <span
                  className={`mt-0.5 font-mono text-[11px] tabular-nums ${
                    stock > 0 ? 'font-bold text-slate-700' : 'text-slate-300'
                  }`}
                >
                  {stock}
                </span>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="col-span-full py-12 text-center text-sm text-slate-400">
              没有找到匹配的色号
            </div>
          )}
        </div>
      </div>

      {/* 点击色卡弹出的底部数字调节面板 */}
      {editingColor && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setEditingColor(null)}
        >
          <div
            className="w-full rounded-t-[28px] bg-white p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-sm sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-200 sm:hidden" />

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span
                  className="h-10 w-10 rounded-full ring-1 ring-black/10"
                  style={{ backgroundColor: editingColor.hex }}
                />
                <div>
                  <div className="font-mono text-lg font-black text-slate-900">
                    {editingColor.code}
                  </div>
                  <div className="text-xs text-slate-400">调整豆仓库存颗数</div>
                </div>
              </div>
              <button
                onClick={() => setEditingColor(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 大号步进器 */}
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                onClick={() => setEditAmount((v) => Math.max(0, v - 100))}
                className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 active:scale-95"
              >
                <Minus className="h-5 w-5" />
              </button>
              <input
                type="number"
                min={0}
                value={editAmount}
                onChange={(e) => setEditAmount(Math.max(0, Number(e.target.value) || 0))}
                className="w-32 rounded-2xl bg-slate-100 py-2.5 text-center font-mono text-2xl font-black text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
              <button
                onClick={() => setEditAmount((v) => v + 100)}
                className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 active:scale-95"
              >
                <Plus className="h-5 w-5" />
              </button>
            </div>

            {/* 快捷加豆胶囊 */}
            <div className="mt-4 grid grid-cols-4 gap-2">
              {[200, 500, 1000].map((add) => (
                <button
                  key={add}
                  onClick={() => setEditAmount((v) => v + add)}
                  className="rounded-xl bg-slate-100 py-2 font-mono text-xs font-bold text-slate-700 active:bg-slate-200"
                >
                  +{add}
                </button>
              ))}
              <button
                onClick={() => setEditAmount(0)}
                className="rounded-xl bg-rose-50 py-2 text-xs font-bold text-rose-600 active:bg-rose-100"
              >
                清零
              </button>
            </div>

            <button
              onClick={commitEditor}
              className="mt-5 w-full rounded-2xl bg-slate-900 py-3 text-sm font-bold text-white active:scale-[0.99]"
            >
              保存库存
            </button>
          </div>
        </div>
      )}

      {/* 整套快捷入库抽屉 */}
      {batchSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setBatchSheetOpen(false)}
        >
          <div
            className="w-full rounded-t-[28px] bg-white p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-sm sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-200 sm:hidden" />
            <h3 className="text-base font-bold text-slate-900">新买整套豆子？一键批量入库</h3>
            <p className="mt-1 text-xs text-slate-400">
              将为 MARD 221 全部颜色同时增加指定颗数，省去逐个录入的麻烦。
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[200, 500, 1000].map((v) => (
                <button
                  key={v}
                  onClick={() => setBatchEach(v)}
                  className={`rounded-2xl py-2.5 font-mono text-sm font-bold ${
                    batchEach === v ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  +{v} 颗/色
                </button>
              ))}
            </div>
            <button
              onClick={handleBatchInit}
              className="mt-4 w-full rounded-2xl bg-slate-900 py-3 text-sm font-bold text-white active:scale-[0.99]"
            >
              确认入库（MARD 221 全色）
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
