import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  ChevronLeft,
  CircleDot,
  Copy,
  Download,
  FlipHorizontal2,
  Grid2X2,
  Maximize2,
  MoreHorizontal,
  Package,
  Pencil,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  BeadPattern,
  CanvasTool,
  ConsumptionRecord,
  InventoryMap,
  PaletteId,
} from './types/bead';
import {
  computePatternStats,
  floodFillCells,
  mergeRareColors,
  replaceColorInCells,
} from './utils/patternStats';
import { buildUsageText, downloadJsonBackup, exportPatternPng } from './utils/exportHelper';
import {
  AppBackupData,
  AuthSession,
  hasLocalGuestData,
  loadActivePatternId,
  loadAuthSession,
  loadGuestMode,
  loadInventory,
  loadPatterns,
  loadRecords,
  saveActivePatternId,
  saveAuthSession,
  saveGuestMode,
  saveInventory,
  savePatterns,
  saveRecords,
} from './utils/storage';
import { logoutAccount, pullCloudData, pushCloudData } from './utils/cloudApi';
import { BeadCanvas } from './components/BeadCanvas';
import { ReferenceViewer } from './components/ReferenceViewer';
import { StatsPanel } from './components/StatsPanel';
import { ImportModal } from './components/ImportModal';
import { ColorPickerModal } from './components/ColorPickerModal';
import { PatternGalleryView, SummaryCalculatorView } from './components/PatternLibraryModal';
import { InventoryView } from './components/InventoryModal';
import { AccountSheet, AuthScreen, SyncState } from './components/AuthView';

type HomeTab = 'gallery' | 'summary' | 'inventory';

export default function App() {
  // 账号会话与游客状态
  const [authSession, setAuthSession] = useState<AuthSession | null>(() => loadAuthSession());
  const [guestChosen, setGuestChosen] = useState<boolean>(() => loadGuestMode());
  const [showAuthScreen, setShowAuthScreen] = useState<boolean>(
    () => !loadAuthSession() && !loadGuestMode()
  );
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const currentUserId = authSession?.user.id ?? null;

  // 按当前登录用户隔离加载本地缓存
  const [patterns, setPatterns] = useState<BeadPattern[]>(() =>
    loadPatterns(loadAuthSession()?.user.id ?? null)
  );
  const [activeId, setActiveId] = useState<string>(() => {
    const uid = loadAuthSession()?.user.id ?? null;
    const saved = loadActivePatternId(uid);
    const list = loadPatterns(uid);
    return list.some((p) => p.id === saved) ? saved! : list[0].id;
  });
  const [inventory, setInventory] = useState<InventoryMap>(() =>
    loadInventory(loadAuthSession()?.user.id ?? null)
  );
  const [records, setRecords] = useState<ConsumptionRecord[]>(() =>
    loadRecords(loadAuthSession()?.user.id ?? null)
  );

  // 控制仅在初始云拉取完成后才允许自动防抖推送，避免覆盖云端已有数据
  const cloudHydratedRef = useRef(false);
  const skipNextPushRef = useRef(false);

  const [screen, setScreen] = useState<'home' | 'detail'>('home');
  const [homeTab, setHomeTab] = useState<HomeTab>('gallery');

  const [editMode, setEditMode] = useState(false);
  const [activeTool, setActiveTool] = useState<CanvasTool>('brush');
  const [brushCode, setBrushCode] = useState<string>('H7');
  const [highlightCode, setHighlightCode] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'count' | 'code'>('count');
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [showCodes, setShowCodes] = useState(true);
  const [beadStyle, setBeadStyle] = useState(false);
  const [mirrored, setMirrored] = useState(false);
  const [keepAwake, setKeepAwake] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [importState, setImportState] = useState<{ open: boolean; file: File | null }>({
    open: false,
    file: null,
  });
  const [colorPickerState, setColorPickerState] = useState<{
    open: boolean;
    mode: 'brush' | 'replace' | 'addManual';
    replaceFrom?: string;
  }>({ open: false, mode: 'brush' });

  const [undoStack, setUndoStack] = useState<(string | null)[][]>([]);
  const [redoStack, setRedoStack] = useState<(string | null)[][]>([]);
  const strokeSnapshotRef = useRef<(string | null)[] | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  // 按当前用户空间自动持久化到本地
  useEffect(() => savePatterns(patterns, currentUserId), [patterns, currentUserId]);
  useEffect(() => saveActivePatternId(activeId, currentUserId), [activeId, currentUserId]);
  useEffect(() => saveInventory(inventory, currentUserId), [inventory, currentUserId]);
  useEffect(() => saveRecords(records, currentUserId), [records, currentUserId]);

  /** 从云端拉取当前用户数据；若新账号云端为空则把本机数据首次上传 */
  const syncFromCloud = useCallback(
    async (session: AuthSession, migrateFromGuest = false) => {
      setSyncState('syncing');
      try {
        const snap = await pullCloudData(session.token);
        if (snap.empty) {
          // 云端尚无数据：若有本地游客数据则平滑迁移上云，否则上传该账号初始数据
          const seedPatterns =
            migrateFromGuest && hasLocalGuestData()
              ? loadPatterns(null)
              : loadPatterns(session.user.id);
          const seedInventory =
            migrateFromGuest && hasLocalGuestData()
              ? loadInventory(null)
              : loadInventory(session.user.id);
          const seedRecords =
            migrateFromGuest && hasLocalGuestData()
              ? loadRecords(null)
              : loadRecords(session.user.id);

          skipNextPushRef.current = true;
          setPatterns(seedPatterns);
          setActiveId(seedPatterns[0].id);
          setInventory(seedInventory);
          setRecords(seedRecords);

          const ts = await pushCloudData(session.token, {
            patterns: seedPatterns,
            inventory: seedInventory,
            records: seedRecords,
          });
          setLastSyncedAt(ts);
        } else {
          skipNextPushRef.current = true;
          if (snap.patterns.length > 0) {
            setPatterns(snap.patterns);
            setActiveId((prev) =>
              snap.patterns.some((p) => p.id === prev) ? prev : snap.patterns[0].id
            );
          }
          setInventory(snap.inventory);
          setRecords(snap.records);
          setLastSyncedAt(snap.updatedAt || Date.now());
        }
        cloudHydratedRef.current = true;
        setSyncState('synced');
      } catch (err) {
        if (err instanceof Error && err.message === 'AUTH_EXPIRED') {
          saveAuthSession(null);
          setAuthSession(null);
          setShowAuthScreen(true);
          showToast('登录已过期，请重新登录');
        } else {
          cloudHydratedRef.current = true;
          setSyncState('error');
        }
      }
    },
    [showToast]
  );

  // 已登录状态下打开应用时自动拉取一次最新云端数据
  useEffect(() => {
    if (authSession) {
      cloudHydratedRef.current = false;
      syncFromCloud(authSession, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authSession?.user.id]);

  // 数据变更后 1.2 秒防抖自动同步到云端
  useEffect(() => {
    if (!authSession || !cloudHydratedRef.current) return;
    if (skipNextPushRef.current) {
      skipNextPushRef.current = false;
      return;
    }

    const timer = window.setTimeout(async () => {
      setSyncState('syncing');
      try {
        const ts = await pushCloudData(authSession.token, {
          patterns,
          inventory,
          records,
        });
        setLastSyncedAt(ts);
        setSyncState('synced');
      } catch {
        setSyncState('error');
      }
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [patterns, inventory, records, authSession]);

  // 手动立即同步
  const handleManualSync = async () => {
    if (!authSession) return;
    setSyncState('syncing');
    try {
      const ts = await pushCloudData(authSession.token, {
        patterns,
        inventory,
        records,
      });
      setLastSyncedAt(ts);
      setSyncState('synced');
      showToast('已同步到云端');
    } catch (err) {
      setSyncState('error');
      showToast(err instanceof Error ? err.message : '云端同步失败');
    }
  };

  // 登录或注册成功回调
  const handleAuthSuccess = (session: AuthSession, isNewUser: boolean) => {
    saveAuthSession(session);
    saveGuestMode(false);
    setGuestChosen(false);
    setAuthSession(session);
    setShowAuthScreen(false);
    setScreen('home');
    // 先加载该账号本地缓存，随后由 useEffect 触发云端合并/拉取
    const localPats = loadPatterns(session.user.id);
    setPatterns(localPats);
    setActiveId(localPats[0].id);
    setInventory(loadInventory(session.user.id));
    setRecords(loadRecords(session.user.id));
    if (isNewUser) {
      syncFromCloud(session, true);
    }
    showToast(`欢迎，${session.user.username}`);
  };

  // 退出账号（切换到独立游客空间，绝不残留上一位用户的数据）
  const handleLogout = async () => {
    if (authSession) {
      logoutAccount(authSession.token);
    }
    cloudHydratedRef.current = false;
    saveAuthSession(null);
    setAuthSession(null);
    setAccountSheetOpen(false);
    setScreen('home');
    const guestPats = loadPatterns(null);
    setPatterns(guestPats);
    setActiveId(guestPats[0].id);
    setInventory(loadInventory(null));
    setRecords(loadRecords(null));
    setShowAuthScreen(true);
  };

  useEffect(() => {
    const toggleWakeLock = async () => {
      if (keepAwake && screen === 'detail' && 'wakeLock' in navigator) {
        try {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
        } catch {
          // ignore
        }
      } else if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {
          // ignore
        }
        wakeLockRef.current = null;
      }
    };
    toggleWakeLock();
    return () => {
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, [keepAwake, screen]);

  const activePattern = useMemo(
    () => patterns.find((p) => p.id === activeId) ?? patterns[0],
    [patterns, activeId]
  );

  const isImagePattern = activePattern.kind === 'image';

  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    setHighlightCode(null);
    setEditMode(false);
    setMirrored(false);
    setSheetExpanded(false);
  }, [activePattern.id]);

  const summary = useMemo(
    () => computePatternStats(activePattern, inventory, sortBy),
    [activePattern, inventory, sortBy]
  );

  const updateActivePattern = useCallback(
    (updater: (prev: BeadPattern) => BeadPattern) => {
      setPatterns((prev) =>
        prev.map((p) => (p.id === activePattern.id ? { ...updater(p), updatedAt: Date.now() } : p))
      );
    },
    [activePattern.id]
  );

  const commitCells = useCallback(
    (nextCells: (string | null)[]) => {
      setUndoStack((prev) => [...prev.slice(-39), activePattern.cells]);
      setRedoStack([]);
      updateActivePattern((p) => ({ ...p, cells: nextCells }));
    },
    [activePattern.cells, updateActivePattern]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const previousCells = prev[prev.length - 1];
      setRedoStack((r) => [...r, activePattern.cells]);
      updateActivePattern((p) => ({ ...p, cells: previousCells }));
      return prev.slice(0, -1);
    });
  }, [activePattern.cells, updateActivePattern]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const nextCells = prev[prev.length - 1];
      setUndoStack((u) => [...u, activePattern.cells]);
      updateActivePattern((p) => ({ ...p, cells: nextCells }));
      return prev.slice(0, -1);
    });
  }, [activePattern.cells, updateActivePattern]);

  const handlePaintCell = useCallback(
    (x: number, y: number, isStartOfStroke: boolean) => {
      const idx = y * activePattern.width + x;
      const nextValue = activeTool === 'eraser' ? null : brushCode;
      if (isStartOfStroke) {
        strokeSnapshotRef.current = [...activePattern.cells];
      }
      updateActivePattern((p) => {
        if (p.cells[idx] === nextValue) return p;
        const copy = [...p.cells];
        copy[idx] = nextValue;
        return { ...p, cells: copy };
      });
    },
    [activePattern.width, activePattern.cells, activeTool, brushCode, updateActivePattern]
  );

  const handleStrokeEnd = useCallback(() => {
    if (strokeSnapshotRef.current) {
      const snap = strokeSnapshotRef.current;
      strokeSnapshotRef.current = null;
      setUndoStack((prev) => [...prev.slice(-39), snap]);
      setRedoStack([]);
    }
  }, []);

  const handleBucketFill = useCallback(
    (x: number, y: number) => {
      const next = floodFillCells(
        activePattern.cells,
        activePattern.width,
        activePattern.height,
        x,
        y,
        brushCode
      );
      if (next !== activePattern.cells) commitCells(next);
    },
    [activePattern, brushCode, commitCells]
  );

  const handleEyedrop = useCallback(
    (code: string) => {
      setBrushCode(code);
      setActiveTool('brush');
      showToast(`已吸取色号 ${code}`);
    },
    [showToast]
  );

  const handleTapBead = useCallback((code: string | null) => {
    if (!code) {
      setHighlightCode(null);
      return;
    }
    setHighlightCode((prev) => (prev === code ? null : code));
  }, []);

  const handleToggleCompleted = (code: string) => {
    updateActivePattern((p) => {
      const exists = p.completedCodes.includes(code);
      const next = exists
        ? p.completedCodes.filter((c) => c !== code)
        : [...p.completedCodes, code];
      return { ...p, completedCodes: next };
    });
  };

  const handleUpdateManualCount = (code: string, count: number) => {
    updateActivePattern((p) => {
      const next = { ...(p.manualUsage ?? {}) };
      if (count <= 0) delete next[code];
      else next[code] = count;
      return { ...p, manualUsage: next };
    });
  };

  const handleMergeRareColors = (threshold: number) => {
    if (isImagePattern) return;
    const { cells, mergedCount } = mergeRareColors(
      activePattern.cells,
      activePattern.paletteId,
      threshold
    );
    if (mergedCount === 0) {
      showToast(`没有 ≤ ${threshold} 颗的杂色`);
      return;
    }
    commitCells(cells);
    showToast(`已合并 ${mergedCount} 个杂色`);
  };

  const handleDeductInventory = () => {
    if (summary.totalBeads === 0) return;
    const nextInv = { ...inventory };
    summary.items.forEach((item) => {
      nextInv[item.code] = Math.max(0, (nextInv[item.code] ?? 0) - item.count);
    });
    setInventory(nextInv);

    const record: ConsumptionRecord = {
      id: `rec-${Date.now()}`,
      patternId: activePattern.id,
      patternName: activePattern.name,
      totalBeads: summary.totalBeads,
      colorCount: summary.colorCount,
      items: summary.items.map((i) => ({ code: i.code, count: i.count })),
      createdAt: Date.now(),
    };
    setRecords((prev) => [record, ...prev]);
    updateActivePattern((p) => ({ ...p, deductedCount: p.deductedCount + 1 }));
    showToast(`已从豆仓扣除 ${summary.totalBeads} 颗并记账`);
  };

  const handleBatchDeduct = (
    items: { code: string; count: number }[],
    title: string,
    totalBeads: number
  ) => {
    const nextInv = { ...inventory };
    items.forEach((i) => {
      nextInv[i.code] = Math.max(0, (nextInv[i.code] ?? 0) - i.count);
    });
    setInventory(nextInv);
    const record: ConsumptionRecord = {
      id: `rec-${Date.now()}`,
      patternId: 'batch',
      patternName: title,
      totalBeads,
      colorCount: items.length,
      items,
      createdAt: Date.now(),
    };
    setRecords((prev) => [record, ...prev]);
    showToast(`批量扣减成功：-${totalBeads} 颗`);
  };

  const handleOpenPattern = (id: string) => {
    setActiveId(id);
    setScreen('detail');
  };

  const handleImportPattern = (newPat: BeadPattern) => {
    setPatterns((prev) => [newPat, ...prev]);
    setActiveId(newPat.id);
    setScreen('detail');
    showToast(`已保存「${newPat.name}」`);
  };

  const handleCreateBlank = (
    name: string,
    width: number,
    height: number,
    paletteId: PaletteId
  ) => {
    const now = Date.now();
    const blank: BeadPattern = {
      id: `pat-${now}`,
      name,
      kind: 'grid',
      paletteId,
      width,
      height,
      cells: new Array(width * height).fill(null),
      completedCodes: [],
      deductedCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    setPatterns((prev) => [blank, ...prev]);
    setActiveId(blank.id);
    setScreen('detail');
    setEditMode(true);
    setActiveTool('brush');
  };

  const handleDuplicateActive = () => {
    const now = Date.now();
    const copy: BeadPattern = {
      ...activePattern,
      id: `pat-${now}`,
      name: `${activePattern.name} 副本`,
      cells: [...activePattern.cells],
      manualUsage: activePattern.manualUsage ? { ...activePattern.manualUsage } : undefined,
      completedCodes: [],
      deductedCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    setPatterns((prev) => [copy, ...prev]);
    setMoreMenuOpen(false);
    showToast('已复制一份到图纸库');
  };

  const handleDeleteActive = () => {
    if (patterns.length <= 1) {
      showToast('至少保留一张图纸');
      return;
    }
    const next = patterns.filter((p) => p.id !== activePattern.id);
    setPatterns(next);
    setActiveId(next[0].id);
    setMoreMenuOpen(false);
    setConfirmDelete(false);
    setScreen('home');
    showToast('已删除图纸');
  };

  const handleExportBackup = async () => {
    const payload: AppBackupData = {
      version: 1,
      exportedAt: Date.now(),
      patterns,
      inventory,
      records,
    };
    try {
      const msg = await downloadJsonBackup(
        payload,
        `豆账本备份_${new Date().toISOString().slice(0, 10)}.json`
      );
      showToast(msg);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出备份失败');
    }
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text) as Partial<AppBackupData>;
      if (!Array.isArray(data.patterns) || data.patterns.length === 0) {
        showToast('备份文件格式无效');
        return;
      }
      setPatterns(data.patterns);
      setActiveId(data.patterns[0].id);
      if (data.inventory) setInventory(data.inventory);
      if (Array.isArray(data.records)) setRecords(data.records);
      showToast(`已恢复 ${data.patterns.length} 张图纸`);
    } catch {
      showToast('读取备份失败');
    }
  };

  // 未登录且未选择游客离线体验时，展示极简登录/注册页
  if (showAuthScreen && !authSession && !guestChosen) {
    return (
      <AuthScreen
        onSuccess={handleAuthSuccess}
        onContinueGuest={() => {
          saveGuestMode(true);
          setGuestChosen(true);
          setShowAuthScreen(false);
        }}
      />
    );
  }

  if (showAuthScreen && !authSession) {
    return (
      <AuthScreen
        onSuccess={handleAuthSuccess}
        onContinueGuest={() => setShowAuthScreen(false)}
      />
    );
  }

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#f4f5f7]">
      {screen === 'home' ? (
        <>
          <main className="min-h-0 flex-1 overflow-hidden">
            {homeTab === 'gallery' && (
              <PatternGalleryView
                patterns={patterns}
                inventory={inventory}
                username={authSession?.user.username ?? null}
                synced={syncState === 'synced'}
                onOpenAccount={() => setAccountSheetOpen(true)}
                onOpenPattern={handleOpenPattern}
                onPickImageFile={(file) => setImportState({ open: true, file })}
                onCreateBlank={handleCreateBlank}
              />
            )}

            {homeTab === 'summary' && (
              <SummaryCalculatorView
                patterns={patterns}
                inventory={inventory}
                records={records}
                onBatchDeduct={handleBatchDeduct}
                onToast={showToast}
              />
            )}

            {homeTab === 'inventory' && (
              <InventoryView
                paletteId={activePattern.paletteId}
                inventory={inventory}
                onUpdateStock={(code, amount) =>
                  setInventory((prev) => ({ ...prev, [code]: amount }))
                }
                onBatchSetStock={(nextInv) => setInventory(nextInv)}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
                onToast={showToast}
              />
            )}
          </main>

          <nav className="z-20 shrink-0 border-t border-slate-200/70 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
            <div className="mx-auto grid max-w-md grid-cols-3">
              {(
                [
                  { id: 'gallery', label: '图纸', icon: Grid2X2 },
                  { id: 'summary', label: '算豆', icon: Calculator },
                  { id: 'inventory', label: '豆仓', icon: Package },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = homeTab === id;
                return (
                  <button
                    key={id}
                    onClick={() => setHomeTab(id)}
                    className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-bold transition ${
                      active ? 'text-slate-900' : 'text-slate-400'
                    }`}
                  >
                    <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.8} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </>
      ) : (
        <div className="flex h-full flex-col overflow-hidden bg-[#eef0f4]">
          <header className="z-20 flex h-13 shrink-0 items-center justify-between gap-2 border-b border-slate-200/60 bg-white/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
            <button
              onClick={() => setScreen('home')}
              className="flex h-9 items-center gap-0.5 rounded-full pl-1.5 pr-3 text-sm font-bold text-slate-800 active:bg-slate-100"
            >
              <ChevronLeft className="h-5 w-5" />
              <span>返回</span>
            </button>

            <button
              onClick={() => {
                setRenameDraft(activePattern.name);
                setRenameModalOpen(true);
              }}
              className="min-w-0 flex-1 text-center"
            >
              <div className="truncate text-sm font-extrabold text-slate-900">
                {activePattern.name}
              </div>
              <div className="truncate whitespace-nowrap text-[10px] font-medium text-slate-400 tabular-nums">
                {isImagePattern
                  ? '原图保真模式 · 双指放大看清每格'
                  : `${activePattern.width}×${activePattern.height} · 轻点豆子高亮同色`}
              </div>
            </button>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setFitTrigger((n) => n + 1)}
                title="居中适配"
                className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 active:bg-slate-100"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
              <button
                onClick={() => {
                  setConfirmDelete(false);
                  setMoreMenuOpen(true);
                }}
                title="更多操作"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-800 active:scale-95"
              >
                <MoreHorizontal className="h-5 w-5" />
              </button>
            </div>
          </header>

          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <div className="min-w-0 flex-1 pb-[112px] lg:pb-0">
              {isImagePattern && activePattern.sourceImage ? (
                <ReferenceViewer
                  src={activePattern.sourceImage}
                  mirrored={mirrored}
                  fitTrigger={fitTrigger}
                />
              ) : (
                <BeadCanvas
                  pattern={activePattern}
                  editMode={editMode}
                  activeTool={activeTool}
                  brushCode={brushCode}
                  highlightCode={highlightCode}
                  completedCodes={activePattern.completedCodes}
                  showCodes={showCodes}
                  beadStyle={beadStyle}
                  mirrored={mirrored}
                  fitTrigger={fitTrigger}
                  canUndo={undoStack.length > 0}
                  canRedo={redoStack.length > 0}
                  onToolChange={setActiveTool}
                  onExitEditMode={() => setEditMode(false)}
                  onOpenBrushPicker={() => setColorPickerState({ open: true, mode: 'brush' })}
                  onPaintCell={handlePaintCell}
                  onStrokeEnd={handleStrokeEnd}
                  onBucketFill={handleBucketFill}
                  onEyedrop={handleEyedrop}
                  onTapBead={handleTapBead}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                />
              )}
            </div>

            <StatsPanel
              pattern={activePattern}
              summary={summary}
              sortBy={sortBy}
              highlightCode={highlightCode}
              sheetExpanded={sheetExpanded}
              onSheetExpandedChange={setSheetExpanded}
              onSortChange={setSortBy}
              onToggleHighlight={(code) =>
                setHighlightCode((prev) => (prev === code ? null : code))
              }
              onClearHighlight={() => setHighlightCode(null)}
              onToggleCompleted={handleToggleCompleted}
              onRequestReplaceColor={(fromCode) =>
                setColorPickerState({ open: true, mode: 'replace', replaceFrom: fromCode })
              }
              onMergeRareColors={handleMergeRareColors}
              onUpdateManualCount={isImagePattern ? handleUpdateManualCount : undefined}
              onAddManualColor={
                isImagePattern
                  ? () => setColorPickerState({ open: true, mode: 'addManual' })
                  : undefined
              }
              onDeductInventory={handleDeductInventory}
              onToast={showToast}
            />
          </div>
        </div>
      )}

      {/* 账号与云同步底部面板 */}
      <AccountSheet
        open={accountSheetOpen}
        user={authSession?.user ?? null}
        syncState={syncState}
        lastSyncedAt={lastSyncedAt}
        onSyncNow={handleManualSync}
        onOpenLogin={() => {
          setAccountSheetOpen(false);
          setShowAuthScreen(true);
        }}
        onLogout={handleLogout}
        onClose={() => setAccountSheetOpen(false)}
      />

      {/* 「··· 更多」底部操作面板 */}
      {moreMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setMoreMenuOpen(false)}
        >
          <div
            className="w-full rounded-t-[28px] bg-white p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-md sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-200 sm:hidden" />
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">图纸选项</h3>
              <button
                onClick={() => setMoreMenuOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className={`grid gap-2 ${isImagePattern ? 'grid-cols-2' : 'grid-cols-4'}`}>
              {!isImagePattern && (
                <>
                  <button
                    onClick={() => setShowCodes((v) => !v)}
                    className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3 text-[11px] font-bold transition ${
                      showCodes ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Tag className="h-5 w-5" />
                    <span>显示色号</span>
                  </button>
                  <button
                    onClick={() => setBeadStyle((v) => !v)}
                    className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3 text-[11px] font-bold transition ${
                      beadStyle ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <CircleDot className="h-5 w-5" />
                    <span>圆孔豆感</span>
                  </button>
                </>
              )}

              <button
                onClick={() => setMirrored((v) => !v)}
                className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3 text-[11px] font-bold transition ${
                  mirrored ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                <FlipHorizontal2 className="h-5 w-5" />
                <span>水平镜像</span>
              </button>

              <button
                onClick={() => {
                  setKeepAwake((v) => !v);
                  showToast(!keepAwake ? '已开启拼豆防熄屏' : '已关闭常亮');
                }}
                className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3 text-[11px] font-bold transition ${
                  keepAwake ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                <Sun className="h-5 w-5" />
                <span>屏幕常亮</span>
              </button>
            </div>

            <div className="mt-4 space-y-1.5">
              {!isImagePattern && (
                <button
                  onClick={() => {
                    setEditMode((v) => !v);
                    setActiveTool('brush');
                    setMoreMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 active:bg-slate-100"
                >
                  <Pencil className="h-4 w-4 text-slate-500" />
                  {editMode ? '退出像素微调模式' : '像素微调（画笔 / 橡皮 / 填充）'}
                </button>
              )}

              <button
                onClick={async () => {
                  setMoreMenuOpen(false);
                  try {
                    const msg = await exportPatternPng(
                      activePattern,
                      summary.items,
                      summary.totalBeads
                    );
                    showToast(msg);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : '导出图纸失败');
                  }
                }}
                className="flex w-full items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 active:bg-slate-100"
              >
                <Download className="h-4 w-4 text-slate-500" />
                {isImagePattern ? '保存高清原图' : '导出高清图纸（含色号与用量表）'}
              </button>

              <button
                onClick={async () => {
                  const txt = buildUsageText(activePattern.name, summary.totalBeads, summary.items);
                  await navigator.clipboard.writeText(txt).catch(() => {});
                  setMoreMenuOpen(false);
                  showToast('已复制纯文本配豆清单');
                }}
                className="flex w-full items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 active:bg-slate-100"
              >
                <Copy className="h-4 w-4 text-slate-500" />
                复制文本配豆清单
              </button>

              {!isImagePattern && (
                <button
                  onClick={() => {
                    handleMergeRareColors(2);
                    setMoreMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 active:bg-slate-100"
                >
                  <Sparkles className="h-4 w-4 text-slate-500" />
                  一键合并孤立杂色（≤2 颗）
                </button>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={handleDuplicateActive}
                  className="rounded-2xl bg-slate-100 py-3 text-xs font-bold text-slate-700"
                >
                  复制此图纸
                </button>
                {confirmDelete ? (
                  <button
                    onClick={handleDeleteActive}
                    className="rounded-2xl bg-rose-600 py-3 text-xs font-bold text-white"
                  >
                    再点一次确认删除
                  </button>
                ) : (
                  <button
                    onClick={() => setConfirmDelete(true)}
                    className="flex items-center justify-center gap-1 rounded-2xl bg-rose-50 py-3 text-xs font-bold text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除图纸
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 重命名轻弹窗 */}
      {renameModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
          onClick={() => setRenameModalOpen(false)}
        >
          <div
            className="w-full max-w-xs rounded-3xl bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-slate-900">修改图纸名称</h3>
            <input
              type="text"
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              className="mt-3 w-full rounded-2xl bg-slate-100 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setRenameModalOpen(false)}
                className="flex-1 rounded-2xl bg-slate-100 py-2.5 text-xs font-bold text-slate-600"
              >
                取消
              </button>
              <button
                onClick={() => {
                  if (renameDraft.trim()) {
                    updateActivePattern((p) => ({ ...p, name: renameDraft.trim() }));
                  }
                  setRenameModalOpen(false);
                }}
                className="flex-1 rounded-2xl bg-slate-900 py-2.5 text-xs font-bold text-white"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 两档导入页 */}
      <ImportModal
        open={importState.open}
        initialFile={importState.file}
        defaultPaletteId={activePattern.paletteId}
        onImport={handleImportPattern}
        onClose={() => setImportState({ open: false, file: null })}
      />

      {/* 色卡选择器 */}
      <ColorPickerModal
        open={colorPickerState.open}
        title={
          colorPickerState.mode === 'replace'
            ? `将所有 ${colorPickerState.replaceFrom} 替换为`
            : colorPickerState.mode === 'addManual'
            ? '添加色号到本图用量清单'
            : '选择画笔 MARD 色号'
        }
        paletteId={activePattern.paletteId}
        selectedCode={
          colorPickerState.mode === 'replace' ? colorPickerState.replaceFrom ?? null : brushCode
        }
        inventory={inventory}
        allowClear={colorPickerState.mode === 'replace'}
        onSelect={(code) => {
          if (colorPickerState.mode === 'brush') {
            if (code) {
              setBrushCode(code);
              setActiveTool('brush');
            }
          } else if (colorPickerState.mode === 'addManual') {
            if (code) {
              const cur = activePattern.manualUsage?.[code] ?? 0;
              handleUpdateManualCount(code, cur > 0 ? cur : 10);
              showToast(`已添加 ${code}，可直接修改颗数`);
            }
          } else if (colorPickerState.replaceFrom) {
            const next = replaceColorInCells(
              activePattern.cells,
              colorPickerState.replaceFrom,
              code
            );
            commitCells(next);
            if (highlightCode === colorPickerState.replaceFrom) setHighlightCode(code);
            showToast(
              code
                ? `已将 ${colorPickerState.replaceFrom} 替换为 ${code}`
                : `已清除 ${colorPickerState.replaceFrom}`
            );
          }
        }}
        onClose={() => setColorPickerState((prev) => ({ ...prev, open: false }))}
      />

      {toast && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-slate-900/90 px-4 py-2 text-xs font-semibold text-white shadow-lg backdrop-blur">
          {toast}
        </div>
      )}
    </div>
  );
}
