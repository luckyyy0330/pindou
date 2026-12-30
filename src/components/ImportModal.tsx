import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Crop,
  Eye,
  FileImage,
  ImagePlus,
  Loader2,
  Lock,
  Minus,
  Plus,
  ScanText,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { BeadPattern, ImportMode, PaletteId } from '../types/bead';
import { lookupColor, PALETTE_META } from '../data/palettes';
import {
  compressReferenceImage,
  convertImageToPattern,
  CropRect,
  ImportResult,
  PhotoEngineStyle,
} from '../utils/imageImporter';
import { ocrLegendRegion, parseUsageTextToMap } from '../utils/legendOcr';
import {
  AI_PROVIDER_PRESETS,
  AiVisionConfig,
  loadAiVisionConfig,
  recognizePatternWithAi,
  saveAiVisionConfig,
} from '../utils/aiVision';

interface ImportModalProps {
  open: boolean;
  initialFile: File | null;
  defaultPaletteId: PaletteId;
  onImport: (pattern: BeadPattern) => void;
  onClose: () => void;
}

type DragHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se' | null;

export const ImportModal: React.FC<ImportModalProps> = ({
  open,
  initialFile,
  defaultPaletteId,
  onImport,
  onClose,
}) => {
  const [mode, setMode] = useState<ImportMode>('import');
  const [stageView, setStageView] = useState<'crop' | 'preview'>('preview');
  const [comparingOriginal, setComparingOriginal] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [paletteId, setPaletteId] = useState<PaletteId>(defaultPaletteId);
  const [patternName, setPatternName] = useState('');
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  // 「导入图纸」状态
  const [manualUsage, setManualUsage] = useState<Record<string, number>>({});
  const [quickInput, setQuickInput] = useState('');
  const [aiConfig, setAiConfig] = useState<AiVisionConfig>(() => loadAiVisionConfig());
  const [aiConfigOpen, setAiConfigOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [showOcrCrop, setShowOcrCrop] = useState(false);
  const [legendCrop, setLegendCrop] = useState<CropRect>({ x: 0.03, y: 0.72, w: 0.94, h: 0.26 });
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [statusHint, setStatusHint] = useState<string | null>(null);

  // 「照片转图纸」：默认 52 格（标准大方板）、高清还原直映全色卡（绝不吞色/不涂黑！）
  const [crop, setCrop] = useState<CropRect>({ x: 0, y: 0, w: 1, h: 1 });
  const [cols, setCols] = useState(52);
  const [rows, setRows] = useState(52);
  const [lockRatio, setLockRatio] = useState(true);
  const [photoStyle, setPhotoStyle] = useState<PhotoEngineStyle>('faithful');
  const [smoothLevel, setSmoothLevel] = useState(1);
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(4);
  const [saturation, setSaturation] = useState(6);
  const [removeOuterBg, setRemoveOuterBg] = useState(false);
  const [bgTolerance, setBgTolerance] = useState(12);
  const [maxColors, setMaxColors] = useState(0); // 0 = 全色卡精准直映
  const [mergeThreshold, setMergeThreshold] = useState(1);

  const [previewResult, setPreviewResult] = useState<ImportResult | null>(null);

  const cropBoxRef = useRef<HTMLDivElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const dragStateRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    startCrop: CropRect;
    target: 'photo' | 'legend';
  } | null>(null);

  const syncRowsByRatio = useCallback(
    (nextCols: number, img: HTMLImageElement | null, rect: CropRect) => {
      if (!img) return;
      const cropW = Math.max(1, rect.w * img.naturalWidth);
      const cropH = Math.max(1, rect.h * img.naturalHeight);
      setRows(Math.max(8, Math.min(120, Math.round(nextCols * (cropH / cropW)))));
    },
    []
  );

  const loadImageFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setImageUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      setImageEl(img);
      const baseName = file.name.replace(/\.[^.]+$/, '') || '新图纸';
      setPatternName(baseName);
      setManualUsage({});
      setQuickInput('');
      setStatusHint(null);
      setShowOcrCrop(false);
      setLegendCrop({ x: 0.03, y: 0.72, w: 0.94, h: 0.26 });

      const fullCrop = { x: 0, y: 0, w: 1, h: 1 };
      setCrop(fullCrop);
      const aspect = img.naturalHeight / Math.max(1, img.naturalWidth);
      const defaultW = 52;
      setCols(defaultW);
      setRows(Math.max(8, Math.min(120, Math.round(defaultW * aspect))));
    };
    img.src = url;
  }, []);

  useEffect(() => {
    if (open && initialFile) {
      loadImageFile(initialFile);
    }
  }, [open, initialFile, loadImageFile]);

  useEffect(() => {
    if (!open) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            loadImageFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [open, loadImageFile]);

  const handleSwitchMode = (nextMode: ImportMode) => {
    setMode(nextMode);
    setStatusHint(null);
    if (nextMode === 'photo') {
      setStageView('preview');
      setLockRatio(true);
      if (imageEl) syncRowsByRatio(cols, imageEl, crop);
    }
  };

  const handleSwitchPhotoStyle = (style: PhotoEngineStyle) => {
    setPhotoStyle(style);
    if (style === 'faithful') {
      setSmoothLevel(1);
      setContrast(4);
      setSaturation(6);
      setMaxColors(0);
      setMergeThreshold(1);
    } else if (style === 'flat') {
      setSmoothLevel(2);
      setContrast(6);
      setSaturation(10);
      setMaxColors(0);
      setMergeThreshold(2);
    } else {
      setSmoothLevel(0);
      setContrast(4);
      setSaturation(6);
      setMaxColors(0);
      setMergeThreshold(0);
    }
  };

  // 「照片转图纸」实时计算
  useEffect(() => {
    if (!imageEl || !open || mode !== 'photo') {
      setPreviewResult(null);
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        const res = convertImageToPattern(imageEl, {
          mode: 'photo',
          paletteId,
          cols: Math.max(8, Math.min(120, cols)),
          rows: Math.max(8, Math.min(120, rows)),
          crop,
          photoStyle,
          smoothLevel,
          brightness,
          contrast,
          saturation,
          removeOuterBg,
          bgTolerance,
          maxColors,
          mergeThreshold,
        });
        setPreviewResult(res);
      } catch (err) {
        console.error(err);
      }
    }, 50);
    return () => window.clearTimeout(timer);
  }, [
    imageEl,
    open,
    mode,
    paletteId,
    cols,
    rows,
    crop,
    photoStyle,
    smoothLevel,
    brightness,
    contrast,
    saturation,
    removeOuterBg,
    bgTolerance,
    maxColors,
    mergeThreshold,
  ]);

  // 渲染照片转图预览 Canvas（清晰圆润拼豆视觉预览）
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !previewResult) return;
    const { width, height, cells } = previewResult;
    const maxPx = 460;
    const cellPx = Math.max(3, Math.floor(Math.min(maxPx / width, maxPx / height)));
    canvas.width = width * cellPx;
    canvas.height = height * cellPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const code = cells[y * width + x];
        ctx.fillStyle = !code
          ? (x + y) % 2 === 0
            ? '#f8f9fb'
            : '#eceef2'
          : lookupColor(code, paletteId)?.hex ?? '#cbd5e1';
        ctx.fillRect(x * cellPx, y * cellPx, cellPx, cellPx);
      }
    }

    if (cellPx >= 7) {
      ctx.strokeStyle = 'rgba(15,23,42,0.07)';
      ctx.lineWidth = 0.6;
      for (let x = 0; x <= width; x++) {
        ctx.beginPath();
        ctx.moveTo(x * cellPx, 0);
        ctx.lineTo(x * cellPx, height * cellPx);
        ctx.stroke();
      }
      for (let y = 0; y <= height; y++) {
        ctx.beginPath();
        ctx.moveTo(0, y * cellPx);
        ctx.lineTo(width * cellPx, y * cellPx);
        ctx.stroke();
      }
    }
  }, [previewResult, paletteId, stageView, comparingOriginal]);

  const startCropDrag = (
    target: 'photo' | 'legend',
    handle: DragHandle,
    e: React.PointerEvent
  ) => {
    e.stopPropagation();
    e.preventDefault();
    dragStateRef.current = {
      handle,
      target,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: target === 'legend' ? { ...legendCrop } : { ...crop },
    };

    const onMove = (ev: PointerEvent) => {
      const st = dragStateRef.current;
      const box = cropBoxRef.current;
      if (!st || !box) return;
      const rect = box.getBoundingClientRect();
      const dx = (ev.clientX - st.startX) / rect.width;
      const dy = (ev.clientY - st.startY) / rect.height;
      const minSize = 0.08;

      let { x, y, w, h } = st.startCrop;
      const right = x + w;
      const bottom = y + h;

      if (st.handle === 'move') {
        x = Math.max(0, Math.min(1 - w, x + dx));
        y = Math.max(0, Math.min(1 - h, y + dy));
      } else {
        if (st.handle?.includes('w')) {
          const nx = Math.max(0, Math.min(right - minSize, x + dx));
          w = right - nx;
          x = nx;
        }
        if (st.handle?.includes('e')) {
          w = Math.max(minSize, Math.min(1 - x, w + dx));
        }
        if (st.handle?.includes('n')) {
          const ny = Math.max(0, Math.min(bottom - minSize, y + dy));
          h = bottom - ny;
          y = ny;
        }
        if (st.handle?.includes('s')) {
          h = Math.max(minSize, Math.min(1 - y, h + dy));
        }
      }

      const nextRect = { x, y, w, h };
      if (st.target === 'legend') {
        setLegendCrop(nextRect);
      } else {
        setCrop(nextRect);
        if (lockRatio && imageEl) syncRowsByRatio(cols, imageEl, nextRect);
      }
    };

    const onUp = () => {
      dragStateRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleAiRecognize = async () => {
    if (!imageEl || aiLoading) return;
    setAiLoading(true);
    setStatusHint('AI 正在看图读取每个色号与颗数...');
    try {
      const { title, usage } = await recognizePatternWithAi(imageEl, aiConfig);
      const count = Object.keys(usage).length;
      if (title && (!patternName || patternName.startsWith('IMG') || patternName.startsWith('wx_'))) {
        setPatternName(title);
      }
      if (count > 0) {
        setManualUsage(usage);
        setStatusHint(`AI 识别完成：共读出 ${count} 种色号，请核对下方数字`);
      } else {
        setStatusHint('AI 未在图中找到明确的色号统计，可尝试下方快速录入');
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_CONFIG') {
        setAiConfigOpen(true);
        setStatusHint('当前为本地预览（未配云端环境变量），可点这里填免费 Key 测试，部署后免填');
      } else {
        setStatusHint(err instanceof Error ? err.message : 'AI 识图失败，请检查配置');
      }
    } finally {
      setAiLoading(false);
    }
  };

  const handleRunLocalOcr = async () => {
    if (!imageEl || ocrLoading) return;
    setOcrLoading(true);
    setOcrProgress(0);
    setStatusHint('正在运行本地离线 OCR 识别框内色号...');
    try {
      const { usage } = await ocrLegendRegion(imageEl, legendCrop, (pct) => {
        setOcrProgress(pct);
        setStatusHint(`离线识别中 ${pct}%`);
      });
      const count = Object.keys(usage).length;
      if (count > 0) {
        setManualUsage((prev) => ({ ...prev, ...usage }));
        setStatusHint(`识别到 ${count} 个色号，点数字即可快速修正`);
      } else {
        setStatusHint('离线 OCR 未看清（彩底小字较难识别），建议配免费 AI 识图或直接快录');
      }
    } catch {
      setStatusHint('离线 OCR 加载失败，建议使用 AI 识图或直接下方快录');
    } finally {
      setOcrLoading(false);
    }
  };

  const handleApplyQuickInput = () => {
    const parsed = parseUsageTextToMap(quickInput);
    const keys = Object.keys(parsed);
    if (keys.length === 0) {
      setStatusHint('格式示例：H7 55 A9 99 E3 4（空格或逗号隔开即可）');
      return;
    }
    setManualUsage((prev) => ({ ...prev, ...parsed }));
    setQuickInput('');
    setStatusHint(`已填入 ${keys.length} 个色号`);
  };

  const updateAiField = (patch: Partial<AiVisionConfig>) => {
    setAiConfig((prev) => {
      const next = { ...prev, ...patch };
      saveAiVisionConfig(next);
      return next;
    });
  };

  const manualEntries = useMemo(
    () =>
      Object.entries(manualUsage)
        .filter(([, cnt]) => cnt > 0)
        .sort((a, b) => b[1] - a[1]),
    [manualUsage]
  );

  const manualTotalBeads = useMemo(
    () => manualEntries.reduce((s, [, cnt]) => s + cnt, 0),
    [manualEntries]
  );

  const handleConfirm = () => {
    if (!imageEl) return;
    const now = Date.now();

    if (mode === 'import') {
      const sourceImage = compressReferenceImage(imageEl, 1600);
      const cleanUsage: Record<string, number> = {};
      manualEntries.forEach(([code, cnt]) => {
        cleanUsage[code] = cnt;
      });
      onImport({
        id: `pat-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name: patternName.trim() || '现成图纸',
        kind: 'image',
        paletteId,
        width: imageEl.naturalWidth,
        height: imageEl.naturalHeight,
        cells: [],
        sourceImage,
        manualUsage: cleanUsage,
        completedCodes: [],
        deductedCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      onClose();
      return;
    }

    if (!previewResult || previewResult.totalBeads === 0) return;
    onImport({
      id: `pat-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name: patternName.trim() || `图纸 ${previewResult.width}×${previewResult.height}`,
      kind: 'grid',
      paletteId,
      width: previewResult.width,
      height: previewResult.height,
      cells: previewResult.cells,
      completedCodes: [],
      deductedCount: 0,
      createdAt: now,
      updatedAt: now,
    });
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#f4f5f7] sm:h-auto sm:max-h-[92vh] sm:max-w-3xl sm:rounded-3xl sm:shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏：极简二选一 */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-white px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex flex-1 max-w-xs rounded-full bg-slate-100 p-0.5">
            <button
              onClick={() => handleSwitchMode('import')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-bold transition ${
                mode === 'import' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              <FileImage className="h-3.5 w-3.5" />
              导入图纸
            </button>
            <button
              onClick={() => handleSwitchMode('photo')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-bold transition ${
                mode === 'photo' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              <ImagePlus className="h-3.5 w-3.5" />
              照片转图纸
            </button>
          </div>

          <button
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 主内容区 */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {!imageUrl ? (
            <label className="soft-card flex min-h-[300px] cursor-pointer flex-col items-center justify-center rounded-3xl p-8 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-900 text-white">
                <Upload className="h-6 w-6" />
              </div>
              <p className="mt-4 text-base font-bold text-slate-900">
                {mode === 'import' ? '选择现成拼豆图纸' : '选择要转换的照片或动漫图'}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {mode === 'import'
                  ? '100% 保留你的高清原图不重画，自动识别或录入色号算豆'
                  : '对标拼豆岛/我嘞个豆：全色卡 CIEDE2000 精准直映，五官高光不丢失'}
              </p>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) loadImageFile(file);
                }}
              />
            </label>
          ) : mode === 'import' ? (
            /* ================================================================
             * 模式 1：「导入图纸」
             * ================================================================ */
            <>
              <div className="soft-card rounded-3xl p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-600">
                    原图保真导入（不重画、不变形）
                  </span>
                  <label className="cursor-pointer rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                    换一张图
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) loadImageFile(file);
                      }}
                    />
                  </label>
                </div>

                <div className="relative flex min-h-[200px] items-center justify-center overflow-hidden rounded-2xl bg-slate-900 p-2 touch-none">
                  <div ref={cropBoxRef} className="relative inline-block max-w-full select-none">
                    <img
                      src={imageUrl}
                      alt="现成图纸"
                      draggable={false}
                      className="block max-h-[34vh] max-w-full rounded-lg object-contain"
                    />
                    {showOcrCrop && (
                      <div
                        onPointerDown={(e) => startCropDrag('legend', 'move', e)}
                        className="absolute cursor-move border-2 border-emerald-400 bg-emerald-400/10 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
                        style={{
                          left: `${legendCrop.x * 100}%`,
                          top: `${legendCrop.y * 100}%`,
                          width: `${legendCrop.w * 100}%`,
                          height: `${legendCrop.h * 100}%`,
                        }}
                      >
                        <span className="pointer-events-none absolute -top-5 left-0 whitespace-nowrap rounded bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          圈住色号统计区
                        </span>
                        {(
                          [
                            ['nw', '-left-2 -top-2'],
                            ['ne', '-right-2 -top-2'],
                            ['sw', '-left-2 -bottom-2'],
                            ['se', '-right-2 -bottom-2'],
                          ] as const
                        ).map(([h, cls]) => (
                          <div
                            key={h}
                            onPointerDown={(e) => startCropDrag('legend', h, e)}
                            className={`absolute h-4 w-4 rounded-full border-2 border-emerald-600 bg-white shadow ${cls}`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={handleAiRecognize}
                    disabled={aiLoading}
                    className="flex flex-[1.5] items-center justify-center gap-1.5 rounded-2xl bg-slate-900 py-2.5 text-xs font-bold text-white active:scale-[0.98] disabled:opacity-60"
                  >
                    {aiLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        AI 正在读图...
                      </>
                    ) : (
                      <>
                        <Wand2 className="h-4 w-4" />
                        AI 一键识色号与颗数
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => setAiConfigOpen((v) => !v)}
                    title="配置视觉模型 API Key（仅存本机）"
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl transition ${
                      aiConfigOpen || aiConfig.apiKey
                        ? 'bg-slate-200 text-slate-900'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <Settings2 className="h-4 w-4" />
                  </button>

                  <button
                    onClick={() => {
                      if (!showOcrCrop) {
                        setShowOcrCrop(true);
                        setStatusHint('请拖动绿框圈住底部色号表，再点一次「开始识别」');
                      } else {
                        handleRunLocalOcr();
                      }
                    }}
                    disabled={ocrLoading}
                    className="flex flex-1 items-center justify-center gap-1 rounded-2xl bg-slate-100 py-2.5 text-xs font-bold text-slate-700 active:scale-[0.98] disabled:opacity-60"
                  >
                    {ocrLoading ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {ocrProgress}%
                      </>
                    ) : (
                      <>
                        <ScanText className="h-3.5 w-3.5" />
                        {showOcrCrop ? '开始识别' : '离线扫表'}
                      </>
                    )}
                  </button>
                </div>

                {aiConfigOpen && (
                  <div className="rounded-2xl bg-slate-50 p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800">
                        配置视觉模型（仅保存在你手机本地）
                      </span>
                      <button
                        onClick={() => setAiConfigOpen(false)}
                        className="text-slate-400 hover:text-slate-700"
                      >
                        收起
                      </button>
                    </div>

                    <select
                      value={aiConfig.providerId}
                      onChange={(e) => {
                        const preset = AI_PROVIDER_PRESETS.find((p) => p.id === e.target.value);
                        if (preset) {
                          updateAiField({
                            providerId: preset.id,
                            endpoint: preset.endpoint || aiConfig.endpoint,
                            model: preset.model || aiConfig.model,
                          });
                        }
                      }}
                      className="w-full rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-800 ring-1 ring-slate-200 focus:outline-none"
                    >
                      {AI_PROVIDER_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>

                    <div className="text-[11px] text-slate-400">
                      {AI_PROVIDER_PRESETS.find((p) => p.id === aiConfig.providerId)?.tip}
                    </div>

                    <input
                      type="password"
                      value={aiConfig.apiKey}
                      onChange={(e) => updateAiField({ apiKey: e.target.value })}
                      placeholder="粘贴你的 API Key（绝不上传第三方服务器）"
                      className="w-full rounded-xl bg-white px-3 py-2 font-mono text-xs text-slate-900 ring-1 ring-slate-200 focus:outline-none"
                    />

                    {aiConfig.providerId === 'custom' && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={aiConfig.endpoint}
                          onChange={(e) => updateAiField({ endpoint: e.target.value })}
                          placeholder="接口 URL (.../chat/completions)"
                          className="rounded-xl bg-white px-3 py-2 font-mono text-xs ring-1 ring-slate-200 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={aiConfig.model}
                          onChange={(e) => updateAiField({ model: e.target.value })}
                          placeholder="模型名，如 gpt-4o-mini"
                          className="rounded-xl bg-white px-3 py-2 font-mono text-xs ring-1 ring-slate-200 focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                )}

                {statusHint && (
                  <p className="text-center text-[11px] font-medium text-slate-500">{statusHint}</p>
                )}
              </div>

              <div className="soft-card rounded-3xl p-4 space-y-3">
                <input
                  type="text"
                  value={patternName}
                  onChange={(e) => setPatternName(e.target.value)}
                  placeholder="给这张图纸起个名字"
                  className="w-full rounded-2xl bg-slate-100 px-3.5 py-2 text-sm font-bold text-slate-900 focus:outline-none"
                />

                <div>
                  <div className="mb-1.5 text-xs font-bold text-slate-500">
                    极速录入 / 补充色号（如 H7 55 A9 99）
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={quickInput}
                      onChange={(e) => setQuickInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleApplyQuickInput();
                      }}
                      placeholder="H7 55 A9 99 H2 31..."
                      className="flex-1 rounded-2xl bg-slate-100 px-3.5 py-2 font-mono text-xs text-slate-900 focus:outline-none"
                    />
                    <button
                      onClick={handleApplyQuickInput}
                      className="shrink-0 rounded-2xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
                    >
                      填入
                    </button>
                  </div>
                </div>

                {manualEntries.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-3">
                    {manualEntries.map(([code, cnt]) => {
                      const hex = lookupColor(code, paletteId)?.hex ?? '#cbd5e1';
                      return (
                        <div
                          key={code}
                          className="flex items-center gap-2 rounded-2xl bg-slate-50 px-2.5 py-2"
                        >
                          <span
                            className="h-6 w-6 shrink-0 rounded-full ring-1 ring-black/15"
                            style={{ backgroundColor: hex }}
                          />
                          <span className="font-mono text-xs font-extrabold text-slate-900">
                            {code}
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={cnt}
                            onChange={(e) =>
                              setManualUsage((prev) => ({
                                ...prev,
                                [code]: Math.max(0, Number(e.target.value) || 0),
                              }))
                            }
                            className="ml-auto w-12 rounded-lg bg-white py-0.5 text-center font-mono text-xs font-black text-slate-900 ring-1 ring-slate-200"
                          />
                          <button
                            onClick={() =>
                              setManualUsage((prev) => {
                                const next = { ...prev };
                                delete next[code];
                                return next;
                              })
                            }
                            className="text-slate-300 hover:text-rose-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            /* ================================================================
             * 模式 2：「照片转图纸」（对标拼豆岛/我嘞个豆：3 档清晰模式 + 52 格默认）
             * ================================================================ */
            <>
              <div className="soft-card overflow-hidden rounded-3xl p-3">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="flex rounded-full bg-slate-100 p-0.5 text-xs">
                    <button
                      onClick={() => setStageView('preview')}
                      className={`flex items-center gap-1 rounded-full px-3 py-1 font-bold transition ${
                        stageView === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      拼豆效果
                    </button>
                    <button
                      onClick={() => setStageView('crop')}
                      className={`flex items-center gap-1 rounded-full px-3 py-1 font-bold transition ${
                        stageView === 'crop' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      <Crop className="h-3.5 w-3.5" />
                      裁切主体
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {stageView === 'preview' && (
                      <button
                        onPointerDown={() => setComparingOriginal(true)}
                        onPointerUp={() => setComparingOriginal(false)}
                        onPointerLeave={() => setComparingOriginal(false)}
                        className="select-none rounded-full bg-slate-900 px-3 py-1 text-[11px] font-bold text-white active:scale-95"
                      >
                        按住看原图
                      </button>
                    )}
                    <label className="cursor-pointer rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                      换图
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) loadImageFile(file);
                        }}
                      />
                    </label>
                  </div>
                </div>

                {stageView === 'preview' ? (
                  <div className="checker-bg flex min-h-[240px] items-center justify-center rounded-2xl p-3">
                    {comparingOriginal ? (
                      <img
                        src={imageUrl}
                        alt="原图对比"
                        className="max-h-[38vh] max-w-full rounded-lg object-contain"
                      />
                    ) : (
                      <canvas
                        ref={previewCanvasRef}
                        className="max-h-[38vh] max-w-full rounded-lg shadow-xs"
                      />
                    )}
                  </div>
                ) : (
                  <div className="relative flex min-h-[240px] items-center justify-center overflow-hidden rounded-2xl bg-slate-900 p-2 touch-none">
                    <div ref={cropBoxRef} className="relative inline-block max-w-full select-none">
                      <img
                        src={imageUrl}
                        alt="原图"
                        draggable={false}
                        className="block max-h-[38vh] max-w-full object-contain"
                      />
                      <div
                        onPointerDown={(e) => startCropDrag('photo', 'move', e)}
                        className="absolute cursor-move border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.52)]"
                        style={{
                          left: `${crop.x * 100}%`,
                          top: `${crop.y * 100}%`,
                          width: `${crop.w * 100}%`,
                          height: `${crop.h * 100}%`,
                        }}
                      >
                        {(
                          [
                            ['nw', '-left-2 -top-2'],
                            ['ne', '-right-2 -top-2'],
                            ['sw', '-left-2 -bottom-2'],
                            ['se', '-right-2 -bottom-2'],
                          ] as const
                        ).map(([h, cls]) => (
                          <div
                            key={h}
                            onPointerDown={(e) => startCropDrag('photo', h, e)}
                            className={`absolute h-4 w-4 rounded-full border-2 border-slate-900 bg-white shadow ${cls}`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="soft-card rounded-3xl p-4 space-y-3.5">
                {/* 三档专业转换模式（对标拼豆岛 / 我嘞个豆） */}
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'faithful', title: '高清还原', sub: '五官最准·推荐' },
                      { id: 'flat', title: '纯净平涂', sub: '动漫Q版无灰边' },
                      { id: 'dither', title: '细腻照片', sub: '人像宠物渐变' },
                    ] as const
                  ).map(({ id, title, sub }) => (
                    <button
                      key={id}
                      onClick={() => handleSwitchPhotoStyle(id)}
                      className={`rounded-2xl px-2 py-2.5 text-center transition ${
                        photoStyle === id
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      <div className="text-xs font-bold">{title}</div>
                      <div
                        className={`mt-0.5 text-[10px] ${
                          photoStyle === id ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {sub}
                      </div>
                    </button>
                  ))}
                </div>

                {/* 尺寸与快捷拼豆板宽度 */}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500">
                    尺寸（{cols} × {rows} 格）
                  </span>
                  <button
                    onClick={() => {
                      const next = !lockRatio;
                      setLockRatio(next);
                      if (next && imageEl) syncRowsByRatio(cols, imageEl, crop);
                    }}
                    className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                      lockRatio ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {lockRatio ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    {lockRatio ? '锁比例' : '自由'}
                  </button>
                </div>

                <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
                  {[29, 40, 52, 64, 80, 100].map((w) => (
                    <button
                      key={w}
                      onClick={() => {
                        setCols(w);
                        if (lockRatio && imageEl) syncRowsByRatio(w, imageEl, crop);
                      }}
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold tabular-nums ${
                        cols === w ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {w === 29 ? '29 小板' : w === 52 ? '52 大板' : `宽 ${w}`}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="flex items-center justify-between rounded-2xl bg-slate-100 p-1.5">
                    <button
                      onClick={() => {
                        const next = Math.max(8, cols - 2);
                        setCols(next);
                        if (lockRatio && imageEl) syncRowsByRatio(next, imageEl, crop);
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-slate-700 shadow-2xs"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <div className="text-center">
                      <div className="text-[10px] text-slate-400">宽(列)</div>
                      <input
                        type="number"
                        min={8}
                        max={120}
                        value={cols}
                        onChange={(e) => {
                          const v = Math.max(8, Math.min(120, Number(e.target.value) || 8));
                          setCols(v);
                          if (lockRatio && imageEl) syncRowsByRatio(v, imageEl, crop);
                        }}
                        className="w-12 bg-transparent text-center font-mono text-sm font-black text-slate-900 focus:outline-none"
                      />
                    </div>
                    <button
                      onClick={() => {
                        const next = Math.min(120, cols + 2);
                        setCols(next);
                        if (lockRatio && imageEl) syncRowsByRatio(next, imageEl, crop);
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-slate-700 shadow-2xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-2xl bg-slate-100 p-1.5">
                    <button
                      onClick={() => {
                        setLockRatio(false);
                        setRows((v) => Math.max(8, v - 2));
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-slate-700 shadow-2xs"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <div className="text-center">
                      <div className="text-[10px] text-slate-400">高(行)</div>
                      <input
                        type="number"
                        min={8}
                        max={120}
                        value={rows}
                        onChange={(e) => {
                          setLockRatio(false);
                          setRows(Math.max(8, Math.min(120, Number(e.target.value) || 8)));
                        }}
                        className="w-12 bg-transparent text-center font-mono text-sm font-black text-slate-900 focus:outline-none"
                      />
                    </div>
                    <button
                      onClick={() => {
                        setLockRatio(false);
                        setRows((v) => Math.min(120, v + 2));
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-slate-700 shadow-2xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* 纯白底自动去背开关 */}
                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-xs font-semibold text-slate-700">去除纯白/纯色外围背景</span>
                  <button
                    onClick={() => setRemoveOuterBg((v) => !v)}
                    className={`h-6 w-11 rounded-full p-0.5 transition ${
                      removeOuterBg ? 'bg-slate-900' : 'bg-slate-200'
                    }`}
                  >
                    <div
                      className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
                        removeOuterBg ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* 进阶精调折叠面板 */}
                <button
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="flex w-full items-center justify-between border-t border-slate-100 pt-2.5 text-xs font-semibold text-slate-400"
                >
                  <span className="flex items-center gap-1">
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    画质精调（色卡、去噪平滑、限色、亮度对比度）
                  </span>
                  {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>

                {showAdvanced && (
                  <div className="space-y-3 pt-1 text-xs">
                    <input
                      type="text"
                      value={patternName}
                      onChange={(e) => setPatternName(e.target.value)}
                      placeholder="图纸名称"
                      className="w-full rounded-xl bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-900 focus:outline-none"
                    />

                    <div className="grid grid-cols-2 gap-2">
                      {(['mard221', 'mard291'] as PaletteId[]).map((pid) => (
                        <button
                          key={pid}
                          onClick={() => setPaletteId(pid)}
                          className={`rounded-xl py-2 font-bold ${
                            paletteId === pid ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {PALETTE_META[pid].shortName}
                        </button>
                      ))}
                    </div>

                    <div>
                      <div className="flex justify-between text-slate-500">
                        <span>边缘保留平滑去噪</span>
                        <span className="font-mono">
                          {['关闭', '轻度', '中度', '强力'][smoothLevel]}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={3}
                        value={smoothLevel}
                        onChange={(e) => setSmoothLevel(Number(e.target.value))}
                        className="w-full accent-slate-900"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-slate-500">
                        <span>限制最大色数（保护眼睛/高光）</span>
                        <span className="font-mono">
                          {maxColors === 0 ? '全色卡直映' : `最多 ${maxColors} 色`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={48}
                        step={4}
                        value={maxColors}
                        onChange={(e) => setMaxColors(Number(e.target.value))}
                        className="w-full accent-slate-900"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-slate-500">
                        <span>温和清理极少过渡杂色</span>
                        <span className="font-mono">
                          {mergeThreshold === 0 ? '关闭' : `≤ ${mergeThreshold} 颗`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={5}
                        value={mergeThreshold}
                        onChange={(e) => setMergeThreshold(Number(e.target.value))}
                        className="w-full accent-slate-900"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-slate-500">
                        <span>亮度 / 对比度 / 饱和度</span>
                        <span className="font-mono">
                          {brightness} / {contrast} / {saturation}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="range"
                          min={-25}
                          max={25}
                          value={brightness}
                          onChange={(e) => setBrightness(Number(e.target.value))}
                          className="w-full accent-slate-900"
                        />
                        <input
                          type="range"
                          min={-20}
                          max={30}
                          value={contrast}
                          onChange={(e) => setContrast(Number(e.target.value))}
                          className="w-full accent-slate-900"
                        />
                        <input
                          type="range"
                          min={-20}
                          max={35}
                          value={saturation}
                          onChange={(e) => setSaturation(Number(e.target.value))}
                          className="w-full accent-slate-900"
                        />
                      </div>
                    </div>

                    {removeOuterBg && (
                      <div>
                        <div className="flex justify-between text-slate-500">
                          <span>去背容差</span>
                          <span className="font-mono">{bgTolerance}</span>
                        </div>
                        <input
                          type="range"
                          min={4}
                          max={32}
                          value={bgTolerance}
                          onChange={(e) => setBgTolerance(Number(e.target.value))}
                          className="w-full accent-slate-900"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-1.5 rounded-2xl bg-slate-50 px-3 py-2 text-[11px] text-slate-400">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  小技巧：先点「裁切主体」把主角放大填满画面，转换清晰度立涨一倍！
                </div>
              </div>
            </>
          )}
        </div>

        {/* 底部固定确认栏 */}
        {imageUrl && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="tabular-nums">
              <div className="text-[11px] text-slate-400">
                {mode === 'import' ? '总计用量（保留高清原图）' : '预计消耗'}
              </div>
              <div className="text-base font-black text-slate-900">
                {mode === 'import' ? manualTotalBeads : previewResult?.totalBeads ?? 0} 颗
                <span className="ml-1.5 text-xs font-semibold text-slate-400">
                  {mode === 'import' ? manualEntries.length : previewResult?.colorCount ?? 0} 色
                </span>
              </div>
            </div>

            <button
              onClick={handleConfirm}
              disabled={mode === 'photo' && (!previewResult || previewResult.totalBeads === 0)}
              className="rounded-full bg-slate-900 px-6 py-3 text-sm font-bold text-white shadow-sm active:scale-95 disabled:opacity-40"
            >
              {mode === 'import' ? '保存图纸' : '生成图纸'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
