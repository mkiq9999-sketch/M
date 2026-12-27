import { useEffect, useState, type FormEvent } from 'react';
import {
  Sun,
  Moon,
  Palette,
  Cpu,
  Lock,
  Unlock,
  UserPlus,
  Trash2,
  Database,
  Download,
  Upload,
  ShieldCheck,
  RotateCcw,
  Type,
  Maximize2,
  Check,
} from 'lucide-react';
import type {
  AuthStatus,
  CustomThemeConfig,
  MemoryStore,
  ProcessingMode,
  PublicUser,
} from '../types';
import {
  ACCENT_PRESETS,
  BG_PRESETS,
  CARD_RADIUS_OPTIONS,
  FONT_OPTIONS,
  FONT_SIZE_OPTIONS,
  LINE_HEIGHT_OPTIONS,
  TEXT_PRESETS,
} from '../lib/theme';

interface SettingsViewProps {
  isDark: boolean;
  onToggleTheme: () => void;
  themeConfig: CustomThemeConfig;
  onChangeTheme: (next: CustomThemeConfig) => void;
  onResetThemeDefaults: () => void;
  processingMode: ProcessingMode;
  onChangeProcessingMode: (mode: ProcessingMode) => void;
  memory: MemoryStore;
  onImportMemory: (incoming: Partial<MemoryStore>) => { addedCorrections: number; addedRules: number };
  authStatus: AuthStatus | null;
  sessionToken: string | null;
  onRefreshAuth: () => Promise<void>;
  onAuthenticated: (token: string, user: { id: string; username: string; role: 'owner' | 'standard' }) => void;
}

export function SettingsView({
  isDark,
  onToggleTheme,
  themeConfig,
  onChangeTheme,
  onResetThemeDefaults,
  processingMode,
  onChangeProcessingMode,
  memory,
  onImportMemory,
  authStatus,
  sessionToken,
  onRefreshAuth,
  onAuthenticated,
}: SettingsViewProps) {
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [importJson, setImportJson] = useState('');
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'standard' | 'owner'>('standard');
  const [ownerEmailInput, setOwnerEmailInput] = useState('');
  const [syncEmailsText, setSyncEmailsText] = useState('');

  const canManageAuth =
    authStatus &&
    (!authStatus.hasOwner ||
      (authStatus.authenticated && authStatus.user?.role === 'owner'));

  function authHeaders(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (sessionToken) h.Authorization = `Bearer ${sessionToken}`;
    return h;
  }

  useEffect(() => {
    if (authStatus?.allowedSyncEmails) {
      setSyncEmailsText(authStatus.allowedSyncEmails.join('\n'));
    }
  }, [authStatus?.allowedSyncEmails]);

  useEffect(() => {
    if (!canManageAuth || !authStatus?.hasOwner || !sessionToken) return;
    fetch('/api/auth/users', { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { users?: PublicUser[] } | null) => {
        if (d?.users) setUsers(d.users);
      })
      .catch(() => undefined);
  }, [canManageAuth, authStatus?.hasOwner, sessionToken]);

  function handleExport() {
    const jsonStr = JSON.stringify(memory, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sadeed-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatusMsg('تم تصدير النسخة الاحتياطية بنجاح.');
    setErrorMsg('');
  }

  function handleImport() {
    if (!importJson.trim()) {
      setErrorMsg('الصق بيانات النسخة الاحتياطية أولاً.');
      return;
    }
    try {
      const parsed = JSON.parse(importJson) as Partial<MemoryStore>;
      const res = onImportMemory(parsed);
      setStatusMsg(`تم الاستيراد بنجاح: ${res.addedCorrections} تصحيح، ${res.addedRules} قاعدة.`);
      setErrorMsg('');
      setImportJson('');
    } catch {
      setErrorMsg('تنسيق الملف غير صالح.');
    }
  }

  async function handleToggleLock() {
    if (!authStatus) return;
    setErrorMsg('');
    setStatusMsg('');
    const res = await fetch('/api/auth/settings', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ lockEnabled: !authStatus.lockEnabled }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error || 'تعذّر تحديث حالة القفل.');
      return;
    }
    await onRefreshAuth();
    setStatusMsg(
      !authStatus.lockEnabled ? 'تم تفعيل قفل التطبيق.' : 'تم إلغاء قفل التطبيق.',
    );
  }

  async function handleSaveSyncEmails() {
    setErrorMsg('');
    setStatusMsg('');
    const list = syncEmailsText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const res = await fetch('/api/auth/settings', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ allowedSyncEmails: list }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error || 'تعذّر حفظ القائمة.');
      return;
    }
    await onRefreshAuth();
    setStatusMsg('تم حفظ قائمة البريد المصرح به للمزامنة.');
  }

  async function handleCreateOwnerOrUser(e: FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    if (!authStatus) return;

    if (!authStatus.hasOwner) {
      const res = await fetch('/api/auth/setup-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: newUsername.trim(),
          password: newPassword,
          ownerEmail: ownerEmailInput.trim(),
          enableLock: false,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: { id: string; username: string; role: 'owner' | 'standard' };
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setErrorMsg(data.error || 'تعذّر إنشاء حساب المالك.');
        return;
      }
      onAuthenticated(data.token, data.user);
      setNewUsername('');
      setNewPassword('');
      setOwnerEmailInput('');
      setStatusMsg('تم إنشاء حساب المالك الأولي وتشفير كلمة المرور.');
      return;
    }

    const res = await fetch('/api/auth/users', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        username: newUsername.trim(),
        password: newPassword,
        role: newRole,
      }),
    });
    const data = (await res.json()) as { user?: PublicUser; error?: string };
    if (!res.ok || !data.user) {
      setErrorMsg(data.error || 'تعذّر إضافة المستخدم.');
      return;
    }
    setUsers((prev) => [...prev, data.user!]);
    setNewUsername('');
    setNewPassword('');
    setStatusMsg('تمت إضافة المستخدم بنجاح.');
  }

  async function handleDeleteUser(id: string) {
    setErrorMsg('');
    const res = await fetch(`/api/auth/users/${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error || 'تعذّر حذف المستخدم.');
      return;
    }
    setUsers((prev) => prev.filter((u) => u.id !== id));
    setStatusMsg('تم حذف المستخدم.');
  }

  function patchTheme(partial: Partial<CustomThemeConfig>) {
    onChangeTheme({ ...themeConfig, ...partial });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-bold text-ink">الإعدادات وتخصيص المظهر</h1>
        <p className="mt-1 text-[14.5px] text-ink-muted">
          إدارة إعدادات النظام، وتخصيص المظهر، ونمط المعالجة، والدخول والحماية، والنسخ الاحتياطي.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-accent/35 bg-accent-soft px-4 py-3 text-[14px] font-semibold text-accent">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-danger-ink/35 bg-danger-surface px-4 py-3 text-[14px] font-semibold text-danger-ink"
        >
          {errorMsg}
        </div>
      )}

      {/* 1. Theme Customization Section */}
      <section className="card-surface space-y-6 p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
          <div className="flex items-center gap-3">
            <span className="icon-badge flex h-12 w-12 items-center justify-center rounded-2xl">
              <Palette className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-[19px] font-bold text-ink">تخصيص المظهر والألوان</h2>
              <span className="text-[13px] text-ink-muted">
                تطبق التغييرات فوراً على كامل التطبيق
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onResetThemeDefaults}
            className="btn-secondary flex h-11 items-center gap-2 px-4 text-[14px] font-bold"
          >
            <RotateCcw className="h-4.5 w-4.5" />
            <span>استعادة المظهر الافتراضي</span>
          </button>
        </div>

        {/* Display Mode */}
        <div>
          <h3 className="mb-3 text-[16px] font-bold text-ink">وضع العرض (نهاري / ليلي)</h3>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => patchTheme({ isDark: false })}
              className={`flex h-11 items-center gap-2 px-5 text-[15px] font-bold ${
                !themeConfig.isDark ? 'primary-action' : 'btn-secondary'
              }`}
            >
              <Sun className="h-5 w-5" />
              <span>نهاري</span>
            </button>
            <button
              type="button"
              onClick={() => patchTheme({ isDark: true })}
              className={`flex h-11 items-center gap-2 px-5 text-[15px] font-bold ${
                themeConfig.isDark ? 'primary-action' : 'btn-secondary'
              }`}
            >
              <Moon className="h-5 w-5" />
              <span>ليلي</span>
            </button>
          </div>
        </div>

        {/* Accent Color */}
        <div>
          <h3 className="mb-3 text-[16px] font-bold text-ink">لون الهوية الرئيسي</h3>
          <div className="flex flex-wrap items-center gap-3">
            {ACCENT_PRESETS.map((preset) => {
              const active =
                themeConfig.accentColor.toLowerCase() === preset.hex.toLowerCase();
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => patchTheme({ accentColor: preset.hex })}
                  className={`icon-btn-tactile flex h-11 items-center gap-2.5 rounded-xl border px-3.5 text-[14px] font-semibold ${
                    active
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface text-ink'
                  }`}
                >
                  <span
                    className="flex h-5 w-5 items-center justify-center rounded-lg border border-black/10 text-white"
                    style={{ backgroundColor: preset.hex }}
                  >
                    {active && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                  </span>
                  <span>{preset.label}</span>
                </button>
              );
            })}
            <label className="btn-secondary flex h-11 cursor-pointer items-center gap-2 px-3.5 text-[14px] font-semibold">
              <input
                type="color"
                value={themeConfig.accentColor}
                onChange={(e) => patchTheme({ accentColor: e.target.value })}
                className="h-5 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <span>لون مخصص</span>
            </label>
          </div>
        </div>

        {/* Typography & Radius */}
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-3">
            <label htmlFor="theme-font-family" className="block text-[15px] font-bold text-ink">
              نوع الخط
            </label>
            <select
              id="theme-font-family"
              value={themeConfig.fontFamily}
              onChange={(e) => patchTheme({ fontFamily: e.target.value })}
              className="h-11 w-full rounded-xl border border-line bg-surface px-4 text-ink"
            >
              {FONT_OPTIONS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-3">
            <div className="text-[15px] font-bold text-ink">حجم الخط الأساسي</div>
            <div className="flex flex-wrap gap-2">
              {FONT_SIZE_OPTIONS.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => patchTheme({ fontSize: sz })}
                  className={`h-10 min-w-[60px] font-mono text-[13.5px] font-bold ${
                    themeConfig.fontSize === sz ? 'primary-action' : 'btn-secondary'
                  }`}
                >
                  {sz}px
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Processing Mode */}
      <section className="card-surface p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-3">
          <span className="icon-badge flex h-12 w-12 items-center justify-center rounded-2xl">
            <Cpu className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-[18px] font-bold text-ink">نمط المعالجة</h2>
            <span className="text-[13px] text-ink-muted">
              يُحفظ اختيارك تلقائياً بين الجلسات
            </span>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              onChangeProcessingMode('auto');
              setStatusMsg('تم اختيار نمط «ذكي مباشر».');
            }}
            className={`flex flex-col items-start gap-1 p-4 text-right ${
              processingMode === 'auto' ? 'primary-action' : 'btn-secondary'
            }`}
          >
            <span className="text-[16px] font-bold">ذكي مباشر (افتراضي)</span>
            <span className="text-[13px] opacity-90">
              يرسل الطلب للخادم ويعالجه بالذكاء الاصطناعي مع التحويل الاحتياطي التلقائي.
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeProcessingMode('manual');
              setStatusMsg('تم اختيار نمط «نسخ يدوي».');
            }}
            className={`flex flex-col items-start gap-1 p-4 text-right ${
              processingMode === 'manual' ? 'primary-action' : 'btn-secondary'
            }`}
          >
            <span className="text-[16px] font-bold">نسخ يدوي (احتياطي)</span>
            <span className="text-[13px] opacity-90">
              يبني برومبت جاهزاً للنسخ واللصق في تطبيق ذكاء اصطناعي خارجي عند نفاد الحصة.
            </span>
          </button>
        </div>
      </section>

      {/* 3. Access & Security */}
      <section className="card-surface space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="icon-badge flex h-12 w-12 items-center justify-center rounded-2xl">
              {authStatus?.lockEnabled ? <Lock className="h-6 w-6" /> : <Unlock className="h-6 w-6" />}
            </span>
            <div>
              <h2 className="text-[18px] font-bold text-ink">الدخول والحماية</h2>
              <span className="text-[13px] text-ink-muted">
                القفل الاختياري، أدوار المالك والمستخدم، وتشفير كلمات المرور مع salt
              </span>
            </div>
          </div>

          {authStatus?.hasOwner && canManageAuth && (
            <button
              type="button"
              onClick={handleToggleLock}
              className={`flex h-11 items-center gap-2 px-5 text-[14.5px] font-bold ${
                authStatus.lockEnabled ? 'btn-secondary' : 'primary-action'
              }`}
            >
              {authStatus.lockEnabled ? <Unlock className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
              <span>{authStatus.lockEnabled ? 'تعطيل القفل' : 'تفعيل القفل'}</span>
            </button>
          )}
        </div>

        {canManageAuth && authStatus && (
          <form onSubmit={handleCreateOwnerOrUser} className="space-y-3 border-t border-line pt-4">
            <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
              {authStatus.hasOwner ? <UserPlus className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
              <span>
                {authStatus.hasOwner
                  ? 'إضافة مستخدم جديد'
                  : `إعداد حساب المالك الأولي (كلمة مرور لا تقل عن ${authStatus.limits.minOwnerInitialPasswordLen} حرفاً)`}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="اسم المستخدم (بدون مسافات)"
                className="h-11 rounded-xl border border-line bg-surface px-3.5 text-ink"
                required
              />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={
                  !authStatus.hasOwner
                    ? `${authStatus.limits.minOwnerInitialPasswordLen} حرفاً على الأقل`
                    : newRole === 'owner'
                      ? `${authStatus.limits.minOwnerPinLen} أحرف/أرقام على الأقل`
                      : `${authStatus.limits.minStandardPasswordLen} أحرف على الأقل`
                }
                className="h-11 rounded-xl border border-line bg-surface px-3.5 text-ink"
                required
              />
              {authStatus.hasOwner ? (
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as 'standard' | 'owner')}
                  className="h-11 rounded-xl border border-line bg-surface px-3.5 text-ink"
                >
                  <option value="standard">مستخدم عادي</option>
                  <option value="owner">مالك</option>
                </select>
              ) : (
                <input
                  type="email"
                  dir="ltr"
                  value={ownerEmailInput}
                  onChange={(e) => setOwnerEmailInput(e.target.value)}
                  placeholder="owner@example.com"
                  className="h-11 rounded-xl border border-line bg-surface px-3.5 text-ink"
                />
              )}
            </div>

            <button type="submit" className="primary-action h-11 px-5 text-[14.5px] font-bold">
              {authStatus.hasOwner ? 'إضافة المستخدم' : 'إنشاء حساب المالك'}
            </button>
          </form>
        )}

        {users.length > 0 && (
          <div className="divide-y divide-line rounded-xl border border-line">
            {users.map((u) => (
              <div key={u.id} className="flex items-center justify-between px-4 py-3 text-[14.5px]">
                <div>
                  <span className="font-bold text-ink">{u.username}</span>{' '}
                  <span className="text-[12.5px] text-ink-muted">
                    ({u.role === 'owner' ? 'مالك' : 'مستخدم عادي'})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteUser(u.id)}
                  aria-label="حذف المستخدم"
                  className="icon-btn-tactile flex h-9 w-9 items-center justify-center rounded-lg hover:bg-danger-surface hover:text-danger-ink"
                >
                  <Trash2 className="h-4.5 w-4.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {authStatus?.hasOwner && canManageAuth && (
          <div className="space-y-2 border-t border-line pt-4">
            <label htmlFor="sync-emails" className="block text-[14px] font-semibold text-ink">
              البريد المصرح به للمزامنة السحابية (سطر لكل بريد)
            </label>
            <textarea
              id="sync-emails"
              dir="ltr"
              rows={2}
              value={syncEmailsText}
              onChange={(e) => setSyncEmailsText(e.target.value)}
              placeholder="owner@example.com"
              className="w-full rounded-xl border border-line bg-surface p-3 font-mono text-[13px] text-ink"
            />
            <button
              type="button"
              onClick={handleSaveSyncEmails}
              className="btn-secondary h-10 px-4 text-[14px] font-semibold"
            >
              حفظ قائمة البريد
            </button>
          </div>
        )}
      </section>

      {/* 4. Data & Backup */}
      <section className="card-surface space-y-4 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="icon-badge flex h-12 w-12 items-center justify-center rounded-2xl">
            <Database className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-[18px] font-bold text-ink">النسخ الاحتياطي والبيانات</h2>
            <span className="text-[13px] text-ink-muted">تصدير واستيراد بيانات الذاكرة المحلية</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExport}
          className="primary-action flex h-11 items-center gap-2 px-5 text-[15px] font-bold"
        >
          <Download className="h-5 w-5" />
          <span>تصدير نسخة احتياطية (JSON)</span>
        </button>

        <div className="space-y-2 border-t border-line pt-4">
          <textarea
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
            rows={3}
            dir="ltr"
            placeholder="الصق محتوى ملف النسخة الاحتياطية هنا..."
            className="w-full rounded-xl border border-line bg-surface p-3 font-mono text-[12.5px] text-ink"
          />
          <button
            type="button"
            onClick={handleImport}
            disabled={!importJson.trim()}
            className="btn-secondary flex h-10 items-center gap-2 px-4 text-[14px] font-semibold disabled:opacity-50"
          >
            <Upload className="h-5 w-5" />
            <span>استيراد الدمج</span>
          </button>
        </div>
      </section>
    </div>
  );
}
