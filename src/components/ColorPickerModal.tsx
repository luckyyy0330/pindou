import React, { useMemo, useState } from 'react';
import { Search, Trash2, X } from 'lucide-react';
import { BeadColor, InventoryMap, PaletteId } from '../types/bead';
import { getPalette, GROUP_LABELS } from '../data/palettes';
import { getContrastTextColor } from '../utils/colorMath';

interface ColorPickerModalProps {
  open: boolean;
  title?: string;
  paletteId: PaletteId;
  selectedCode: string | null;
  inventory: InventoryMap;
  allowClear?: boolean;
  onSelect: (code: string | null) => void;
  onClose: () => void;
}

export const ColorPickerModal: React.FC<ColorPickerModalProps> = ({
  open,
  title = '选择 MARD 色号',
  paletteId,
  selectedCode,
  inventory,
  allowClear = false,
  onSelect,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [activeGroup, setActiveGroup] = useState<string>('ALL');
  const [onlyInStock, setOnlyInStock] = useState(false);

  const palette = useMemo(() => getPalette(paletteId), [paletteId]);

  const groups = useMemo(() => {
    const set = new Set<string>();
    palette.forEach((c) => set.add(c.group));
    return ['ALL', ...Array.from(set)];
  }, [palette]);

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    return palette.filter((c: BeadColor) => {
      if (activeGroup !== 'ALL' && c.group !== activeGroup) return false;
      if (onlyInStock && (inventory[c.code] ?? 0) <= 0) return false;
      if (q && !c.code.toUpperCase().includes(q)) return false;
      return true;
    });
  }, [palette, activeGroup, onlyInStock, inventory, search]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      {/* 手机端底部滑出抽屉，桌面端居中卡片 */}
      <div
        className="flex h-[82vh] w-full flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl sm:h-auto sm:max-h-[82vh] sm:max-w-xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 拖拽指示条 */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-slate-200" />
        </div>

        <div className="flex items-center justify-between px-5 py-3">
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 active:scale-95"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 px-5 pb-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜色号，如 H7、A9..."
              className="w-full rounded-2xl bg-slate-100 py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <button
            onClick={() => setOnlyInStock((v) => !v)}
            className={`shrink-0 rounded-2xl px-3.5 py-2.5 text-xs font-semibold transition ${
              onlyInStock
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            仅看有货
          </button>
        </div>

        {allowClear && (
          <div className="px-5 pb-2.5">
            <button
              onClick={() => {
                onSelect(null);
                onClose();
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-rose-50 py-2.5 text-xs font-bold text-rose-600 active:scale-[0.99]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清除该颜色（改为空格不拼豆）
            </button>
          </div>
        )}

        {/* 色系胶囊 */}
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-5 pb-3">
          {groups.map((g) => (
            <button
              key={g}
              onClick={() => setActiveGroup(g)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                activeGroup === g
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {g === 'ALL' ? `全部` : (GROUP_LABELS[g] ?? g).replace(/^[A-Z]+\s*/, `${g} `)}
            </button>
          ))}
        </div>

        {/* 圆润色卡网格 */}
        <div className="grid flex-1 grid-cols-4 gap-2.5 overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:grid-cols-5 content-start">
          {filtered.map((color) => {
            const stock = inventory[color.code] ?? 0;
            const isSelected = selectedCode === color.code;
            const textColor = getContrastTextColor(color.hex);
            return (
              <button
                key={color.code}
                onClick={() => {
                  onSelect(color.code);
                  onClose();
                }}
                className={`flex flex-col items-center justify-center rounded-2xl py-3 px-1 transition active:scale-95 ${
                  isSelected
                    ? 'ring-2 ring-slate-900 ring-offset-2'
                    : 'ring-1 ring-black/8'
                }`}
                style={{ backgroundColor: color.hex }}
              >
                <span
                  className="font-mono text-sm font-extrabold tracking-tight"
                  style={{ color: textColor }}
                >
                  {color.code}
                </span>
                <span
                  className="mt-0.5 text-[10px] font-medium opacity-80 tabular-nums"
                  style={{ color: textColor }}
                >
                  {stock > 0 ? `存 ${stock}` : '无库存'}
                </span>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="col-span-full py-14 text-center text-sm text-slate-400">
              没有找到匹配的色号
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
