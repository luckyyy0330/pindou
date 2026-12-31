import React, { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Loader2,
  LogOut,
  RefreshCw,
  Server,
  User,
  X,
} from 'lucide-react';
import {
  getApiBase,
  getCustomApiBase,
  loginAccount,
  registerAccount,
  setCustomApiBase,
} from '../utils/cloudApi';
import { AuthSession, AuthUser } from '../utils/storage';

interface AuthScreenProps {
  onSuccess: (session: AuthSession, isNewUser: boolean) => void;
  onContinueGuest: () => void;
}

/**
 * 极简苹果/手作风登录与注册欢迎页（保留“先本地体验”入口，零压迫感）
 */
export const AuthScreen: React.FC<AuthScreenProps> = ({ onSuccess, onContinueGuest }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverOpen, setServerOpen] = useState(false);
  const [serverDraft, setServerDraft] = useState(() => getCustomApiBase() || getApiBase());
  const [serverSavedTip, setServerSavedTip] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);

    const u = username.trim();
    if (u.length < 2) {
      setError('请输入至少 2 个字符的用户名');
      return;
    }
    if (password.length < 6) {
      setError('密码请至少输入 6 位');
      return;
    }

    setLoading(true);
    try {
      const session =
        mode === 'register'
          ? await registerAccount(u, password)
          : await loginAccount(u, password);
      onSuccess(session, mode === 'register');
    } catch (err) {
      setError(err instanceof Error ? err.message : '网络请求失败，可先选择下方本地使用');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-[#f4f5f7] px-5 py-8">
      <div className="soft-card w-full max-w-sm rounded-[30px] p-7">
        {/* 品牌 Logo 与标题 */}
        <div className="flex flex-col items-center text-center">
          <img src="/icon.svg" alt="豆账本" className="h-14 w-14 rounded-2xl shadow-sm" />
          <h1 className="mt-3.5 text-xl font-extrabold tracking-tight text-slate-900">
            豆账本
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            极简拼豆图纸、用量统计与多端云豆仓
          </p>
        </div>

        {/* 登录 / 注册分段切换 */}
        <div className="mt-6 grid grid-cols-2 rounded-full bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`rounded-full py-2 text-xs font-bold transition ${
              mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
            }`}
          >
            登录账号
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`rounded-full py-2 text-xs font-bold transition ${
              mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
            }`}
          >
            注册新账号
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          <div>
            <input
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="用户名 / 昵称（2~24 位）"
              className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <div>
            <input
              type="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="登录密码（至少 6 位）"
              className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          {error && (
            <div className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-600">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="mt-1 flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 py-3.5 text-sm font-bold text-white shadow-sm transition active:scale-[0.99] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'login' ? '登录并同步数据' : '注册并开启云同步'}
          </button>
        </form>
      </div>

      {/* 底部：免登录离线入口 + 切换云端服务器地址 */}
      <div className="mt-5 flex flex-col items-center gap-2.5 w-full max-w-sm">
        <button
          type="button"
          onClick={onContinueGuest}
          className="text-xs font-semibold text-slate-500 hover:text-slate-800"
        >
          先不登录，仅在本机离线使用 →
        </button>

        <button
          type="button"
          onClick={() => {
            setServerOpen((v) => !v);
            setServerSavedTip(null);
          }}
          className="flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-600"
        >
          <Server className="h-3 w-3" />
          切换云端服务器地址
        </button>

        {serverOpen && (
          <div className="soft-card w-full rounded-2xl p-3.5 space-y-2 text-xs">
            <div className="text-[11px] font-semibold text-slate-500">
              云端服务器网址（如 EdgeOne Pages 国内直连域名，留空用默认）
            </div>
            <div className="flex gap-2">
              <input
                type="url"
                value={serverDraft}
                onChange={(e) => setServerDraft(e.target.value)}
                placeholder="https://xxx.edgeone.app"
                className="flex-1 rounded-xl bg-slate-100 px-3 py-2 font-mono text-xs text-slate-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setCustomApiBase(serverDraft);
                  setServerSavedTip('已保存新服务器地址，可直接登录或注册');
                  setError(null);
                }}
                className="shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white"
              >
                保存
              </button>
            </div>
            {serverSavedTip && (
              <div className="text-[11px] font-medium text-emerald-600">{serverSavedTip}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 首页右上角点击弹出的账号与云同步状态抽屉
 * ============================================================================ */
export type SyncState = 'idle' | 'syncing' | 'synced' | 'error';

interface AccountSheetProps {
  open: boolean;
  user: AuthUser | null;
  syncState: SyncState;
  lastSyncedAt: number | null;
  onSyncNow: () => void;
  onOpenLogin: () => void;
  onLogout: () => void;
  onClose: () => void;
}

export const AccountSheet: React.FC<AccountSheetProps> = ({
  open,
  user,
  syncState,
  lastSyncedAt,
  onSyncNow,
  onOpenLogin,
  onLogout,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full rounded-t-[28px] bg-white p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-sm sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">账号与云同步</h3>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {user ? (
          <div className="mt-4 space-y-4">
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-900 text-sm font-black text-white uppercase">
                {user.username.slice(0, 1)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-extrabold text-slate-900">
                  {user.username}
                </div>
                <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                  {syncState === 'syncing' ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin text-slate-500" />
                      <span>正在云端同步...</span>
                    </>
                  ) : syncState === 'error' ? (
                    <>
                      <CloudOff className="h-3 w-3 text-rose-500" />
                      <span className="text-rose-500">云端暂未连接，已保存在本机</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                      <span>
                        {lastSyncedAt
                          ? `已云同步 · ${new Date(lastSyncedAt).toLocaleTimeString('zh-CN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}`
                          : '多端云同步已开启'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <button
                onClick={onSyncNow}
                disabled={syncState === 'syncing'}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 py-3 text-xs font-bold text-white active:scale-[0.99] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncState === 'syncing' ? 'animate-spin' : ''}`}
                />
                立即同步云端数据
              </button>

              <button
                onClick={onLogout}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-rose-50 py-3 text-xs font-bold text-rose-600 active:scale-[0.99]"
              >
                <LogOut className="h-3.5 w-3.5" />
                退出当前账号
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-200 text-slate-500">
                <User className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900">当前为本机离线模式</div>
                <div className="mt-0.5 text-xs text-slate-400">
                  登录账号后可在手机、平板、电脑和 APK 间自动同步图纸与豆仓
                </div>
              </div>
            </div>

            <button
              onClick={onOpenLogin}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 py-3 text-xs font-bold text-white active:scale-[0.99]"
            >
              <Cloud className="h-4 w-4" />
              登录 / 注册云端账号
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
