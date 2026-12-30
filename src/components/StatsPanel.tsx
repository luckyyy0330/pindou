import React, { useState } from 'react';
import {
  ArrowDownWideNarrow,
  ArrowRightLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  PackageMinus,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { BeadPattern, BeadUsageItem } from '../types/bead';
import { PatternSummary } from '../utils/patternStats';
import { buildUsageText } from '../utils/exportHelper';

interface StatsPanelProps {
  pattern: BeadPattern;
  summary: PatternSummary;
  sortBy: 'count' | 'code';
  highlightCode: string | null;
  sheetExpanded: boolean;
  onSheetExpandedChange: (expanded: boolean) => void;
  onSortChange: (sort: 'count' | 'code') => void;
  onToggleHighlight: (code: string) => void;
  onClearHighlight: () => void;
  onToggleCompleted: (code: string) => void;
  onRequestReplaceColor: (fromCode: string) => void;
  onMergeRareColors: (threshold: number) => void;
  onUpdateManualCount?: (code: string, count: number) => void;
  onAddManualColor?: () => void;
  onDeductInventory: () => void;
  onToast: (msg: string) => void;
}

export const StatsPanel: React.FC<StatsPanelProps> = ({
  pattern,
  summary,
  sortBy,
  highlightCode,
  sheetExpanded,
  onSheetExpandedChange,
  onSortChange,
  onToggleHighlight,
  onClearHighlight,
  onToggleCompleted,
  onRequestReplaceColor,
  onMergeRareColors,
  onUpdateManualCount,
  onAddManualColor,
  onDeductInventory,
  onToast,
}) => {
  const [onlyUnfinished, setOnlyUnfinished] = useState(false);
  const isImagePattern = pattern.kind === 'image';

  const visibleItems = onlyUnfinished
    ? summary.items.filter((i) => !i.completed)
    : summary.items;

  const highlightedItem =
    !isImagePattern && highlightCode
      ? summary.items.find((i) => i.code === highlightCode) ?? null
      : null;

  const handleCopyList = async (onlyShortage: boolean) => {
    const text = buildUsageText(pattern.name, summary.totalBeads, summary.items, onlyShortage);
    try {
      await navigator.clipboard.writeText(text);
      onToast(onlyShortage ? '已复制缺豆补货清单' : '已复制配豆清单');
    } catch {
      onToast('复制失败，请允许剪贴板权限');
    }
  };

  const renderDetailedList = () => (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* 顶部三格极简指标 */}
      <div className="grid grid-cols-3 gap-2.5 px-4 pt-2 pb-3">
        <div className="rounded-2xl bg-slate-100/80 px-3 py-2.5">
          <div className="text-[11px] font-medium text-slate-400">总消耗</div>
          <div className="mt-0.5 font-mono text-xl font-black text-slate-900 tabular-nums">
            {summary.totalBeads.toLocaleString()}
            <span className="ml-0.5 text-[11px] font-normal text-slate-400">颗</span>
          </div>
        </div>
        <div className="rounded-2xl bg-slate-100/80 px-3 py-2.5">
          <div className="text-[11px] font-medium text-slate-400">颜色数</div>
          <div className="mt-0.5 font-mono text-xl font-black text-slate-900 tabular-nums">
            {summary.colorCount}
            <span className="ml-0.5 text-[11px] font-normal text-slate-400">色</span>
          </div>
        </div>
        <div
          className={`rounded-2xl px-3 py-2.5 ${
            summary.shortageColorCount > 0 ? 'bg-rose-50' : 'bg-emerald-50'
          }`}
        >
          <div
            className={`text-[11px] font-medium ${
              summary.shortageColorCount > 0 ? 'text-rose-500' : 'text-emerald-600'
            }`}
          >
            豆仓对比
          </div>
          <div
            className={`mt-1 font-mono text-sm font-extrabold ${
              summary.shortageColorCount > 0 ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            {summary.shortageColorCount > 0 ? `缺 ${summary.shortageColorCount} 色` : '全部充足'}
          </div>
        </div>
      </div>

      {/* 极简工具条 */}
      <div className="flex items-center justify-between px-4 pb-2.5">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onSortChange(sortBy === 'count' ? 'code' : 'count')}
            className="flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600"
          >
            <ArrowDownWideNarrow className="h-3.5 w-3.5" />
            {sortBy === 'count' ? '按颗数' : '按色号'}
          </button>

          {isImagePattern ? (
            onAddManualColor && (
              <button
                onClick={onAddManualColor}
                className="flex items-center gap-1 rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                添色号
              </button>
            )
          ) : (
            <button
              onClick={() => onMergeRareColors(2)}
              className="flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600"
            >
              <Sparkles className="h-3.5 w-3.5" />
              合杂色
            </button>
          )}
        </div>

        <button
          onClick={() => setOnlyUnfinished((v) => !v)}
          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
            onlyUnfinished ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500'
          }`}
        >
          只看未拼
        </button>
      </div>

      {/* 清爽色号明细列表 */}
      <div className="flex-1 overflow-y-auto px-4 pb-3 space-y-2">
        {visibleItems.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            {summary.items.length === 0
              ? isImagePattern
                ? '点上方「添色号」录入该图纸消耗的豆子数量'
                : '画布还是空的'
              : '全部颜色都已拼完'}
          </div>
        ) : (
          visibleItems.map((item: BeadUsageItem) => {
            const active = !isImagePattern && highlightCode === item.code;
            return (
              <div
                key={item.code}
                onClick={() => {
                  if (isImagePattern) return;
                  onToggleHighlight(item.code);
                  if (window.innerWidth < 1024) onSheetExpandedChange(false);
                }}
                className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 transition ${
                  !isImagePattern ? 'cursor-pointer active:scale-[0.99]' : ''
                } ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : item.completed
                    ? 'bg-slate-50 opacity-55'
                    : 'bg-slate-50/90 hover:bg-slate-100/80'
                }`}
              >
                <span
                  className="h-9 w-9 shrink-0 rounded-full ring-1 ring-black/15"
                  style={{ backgroundColor: item.hex }}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-base font-extrabold ${
                        active ? 'text-white' : 'text-slate-900'
                      }`}
                    >
                      {item.code}
                    </span>
                    {item.shortage > 0 ? (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          active ? 'bg-rose-500 text-white' : 'bg-rose-100 text-rose-600'
                        }`}
                      >
                        缺 {item.shortage}
                      </span>
                    ) : item.stock > 0 ? (
                      <span
                        className={`text-[11px] tabular-nums ${
                          active ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        余 {item.stock}
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* 颗数显示（原图模式可直接改数字） */}
                {isImagePattern && onUpdateManualCount ? (
                  <div
                    className="flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="number"
                      min={0}
                      value={item.count}
                      onChange={(e) =>
                        onUpdateManualCount(item.code, Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-16 rounded-xl bg-white py-1 text-center font-mono text-sm font-black text-slate-900 ring-1 ring-slate-200 focus:outline-none focus:ring-slate-900"
                    />
                    <span className="text-[11px] text-slate-400">颗</span>
                  </div>
                ) : (
                  <div
                    className={`font-mono text-base font-black tabular-nums ${
                      active ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    {item.count}
                    <span
                      className={`ml-0.5 text-[11px] font-normal ${
                        active ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      颗
                    </span>
                  </div>
                )}

                <div
                  className="flex shrink-0 items-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  {isImagePattern && onUpdateManualCount ? (
                    <button
                      onClick={() => onUpdateManualCount(item.code, 0)}
                      title={`移除 ${item.code}`}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      onClick={() => onRequestReplaceColor(item.code)}
                      title={`替换 ${item.code}`}
                      className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                        active
                          ? 'bg-white/15 text-white'
                          : 'bg-white text-slate-400 hover:text-slate-700'
                      }`}
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                    </button>
                  )}

                  <button
                    onClick={() => onToggleCompleted(item.code)}
                    title="标记已拼完"
                    className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                      item.completed
                        ? 'bg-emerald-500 text-white'
                        : active
                        ? 'bg-white/15 text-white'
                        : 'bg-white text-slate-300 hover:text-emerald-600'
                    }`}
                  >
                    <Check className="h-4 w-4" strokeWidth={2.6} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 底部饱满操作钮 */}
      <div className="flex gap-2.5 border-t border-slate-100 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button
          onClick={() => handleCopyList(false)}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-slate-100 py-3 text-xs font-bold text-slate-800 active:scale-[0.98]"
        >
          <Copy className="h-4 w-4" />
          复制清单
        </button>

        {summary.shortageColorCount > 0 && (
          <button
            onClick={() => handleCopyList(true)}
            className="flex items-center justify-center rounded-2xl bg-rose-50 px-3.5 py-3 text-xs font-bold text-rose-600 active:scale-[0.98]"
          >
            缺豆单
          </button>
        )}

        <button
          onClick={onDeductInventory}
          disabled={summary.totalBeads === 0}
          className="flex flex-[1.2] items-center justify-center gap-1.5 rounded-2xl bg-slate-900 py-3 text-xs font-bold text-white active:scale-[0.98] disabled:opacity-40"
        >
          <PackageMinus className="h-4 w-4" />
          完成并扣豆{pattern.deductedCount > 0 ? ` (${pattern.deductedCount})` : ''}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:flex lg:w-[360px] xl:w-[390px] lg:shrink-0 lg:flex-col border-l border-slate-200/80 bg-white">
        <div className="px-4 pt-4 pb-1">
          <h2 className="text-sm font-extrabold text-slate-900">豆子用量统计</h2>
        </div>
        {renderDetailedList()}
      </aside>

      <div className="lg:hidden">
        {sheetExpanded && (
          <div
            onClick={() => onSheetExpandedChange(false)}
            className="fixed inset-0 z-20 bg-slate-950/25 backdrop-blur-[1px]"
          />
        )}

        <div
          className={`fixed inset-x-0 bottom-0 z-30 flex flex-col rounded-t-[26px] bg-white shadow-[0_-8px_30px_rgba(15,23,42,0.1)] transition-[height] duration-300 ease-out ${
            sheetExpanded ? 'h-[74dvh]' : 'h-auto'
          }`}
        >
          <button
            onClick={() => onSheetExpandedChange(!sheetExpanded)}
            className="flex w-full flex-col items-center px-4 pt-2 pb-2 text-left"
          >
            <div className="h-1 w-10 rounded-full bg-slate-200" />
            <div className="mt-2 flex w-full items-center justify-between">
              <div className="flex items-baseline gap-2 tabular-nums">
                <span className="text-base font-black text-slate-900">
                  共 {summary.totalBeads.toLocaleString()} 颗
                </span>
                <span className="text-xs font-medium text-slate-400">
                  {summary.colorCount} 色 · 已拼 {summary.completedColors}/{summary.colorCount}
                </span>
              </div>

              <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700">
                {sheetExpanded ? (
                  <>
                    收起 <ChevronDown className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    用量明细 <ChevronUp className="h-3.5 w-3.5" />
                  </>
                )}
              </span>
            </div>
          </button>

          {sheetExpanded ? (
            renderDetailedList()
          ) : (
            <div className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              {highlightedItem ? (
                <div className="mx-3 mb-2 flex items-center justify-between rounded-2xl bg-slate-900 px-3.5 py-2 text-white">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-6 w-6 rounded-full ring-2 ring-white/40"
                      style={{ backgroundColor: highlightedItem.hex }}
                    />
                    <span className="font-mono text-sm font-black">{highlightedItem.code}</span>
                    <span className="font-mono text-sm font-bold text-slate-300 tabular-nums">
                      {highlightedItem.count} 颗
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => onToggleCompleted(highlightedItem.code)}
                      className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                        highlightedItem.completed
                          ? 'bg-emerald-500 text-white'
                          : 'bg-white/15 text-white'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      {highlightedItem.completed ? '已拼完' : '打卡'}
                    </button>
                    <button
                      onClick={onClearHighlight}
                      className="rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-900"
                    >
                      全部
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto px-3 pb-0.5">
                {summary.items.length === 0 ? (
                  <button
                    onClick={() => onSheetExpandedChange(true)}
                    className="rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-500"
                  >
                    点击展开录入色号与颗数 →
                  </button>
                ) : (
                  summary.items.map((item) => {
                    const active = !isImagePattern && highlightCode === item.code;
                    return (
                      <button
                        key={item.code}
                        onClick={() =>
                          isImagePattern
                            ? onToggleCompleted(item.code)
                            : onToggleHighlight(item.code)
                        }
                        className={`flex shrink-0 items-center gap-1.5 rounded-full py-1.5 pl-1.5 pr-3 text-xs transition active:scale-95 ${
                          active
                            ? 'bg-slate-900 text-white font-bold shadow-xs'
                            : item.completed
                            ? 'bg-slate-100 text-slate-400 line-through'
                            : 'bg-slate-100/90 text-slate-800 font-semibold'
                        }`}
                      >
                        <span
                          className="flex h-5 w-5 items-center justify-center rounded-full ring-1 ring-black/15"
                          style={{ backgroundColor: item.hex }}
                        >
                          {item.completed && (
                            <Check className="h-3 w-3 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]" />
                          )}
                        </span>
                        <span className="font-mono font-bold">{item.code}</span>
                        <span className="font-mono text-[11px] opacity-70 tabular-nums">
                          {item.count}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
