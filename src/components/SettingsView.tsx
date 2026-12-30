import { useEffect, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  Cpu,
  Database,
  Download,
  Lock,
  Palette,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  UserPlus,
} from 'lucide-react';
import type {
  AuthStatus,
  CustomThemeConfig,
  MemoryStore,
  ProcessingMode,
  PublicUser,
} from '../types';

interface SettingsViewProps {
  isDark: boolean;
  onToggleTheme: () => void;
  themeConfig: CustomThemeConfig;
  onChangeTheme: (next: CustomThemeConfig) => void;
  onResetThemeDefaults: () => void;
  onOpenTheme?: () => void;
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
  themeConfig,
  onOpenTheme,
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
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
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
    const blob = new Blob([JSON.stringify(memory, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sadeed-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatusMsg('تم حفظ نسخة احتياطية من بيانات الذاكرة.');
    setErrorMsg('');
  }

  function handleImport() {
    if (!importText.trim()) {
      setErrorMsg('الصق محتوى النسخة الاحتياطية أولاً.');
      return;
    }
    try {
      const parsed = JSON.parse(importText) as Partial<MemoryStore>;
      const res = onImportMemory(parsed);
      setStatusMsg(`تمت الاستعادة: ${res.addedCorrections} تصحيح، ${res.addedRules} قاعدة.`);
      setErrorMsg('');
      setImportText('');
    } catch {
      setErrorMsg('المحتوى الملصق غير صالح للاستعادة.');
    }
  }

  async function handleToggleLock() {
    if (!authStatus || busyAction) return;
    setBusyAction('lock');
    setErrorMsg('');
    setStatusMsg('');
    try {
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
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveSyncEmails() {
    if (busyAction) return;
    setBusyAction('emails');
    setErrorMsg('');
    setStatusMsg('');
    try {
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
      setStatusMsg('تم حفظ قائمة البريد المسموح.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateOwnerOrUser(e: FormEvent) {
    e.preventDefault();
    if (!authStatus || busyAction) return;
    setBusyAction('create-user');
    setErrorMsg('');
    setStatusMsg('');

    try {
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
          setErrorMsg(data.error || 'تعذّر إنشاء حساب المدير.');
          return;
        }
        onAuthenticated(data.token, data.user);
        setNewUsername('');
        setNewPassword('');
        setOwnerEmailInput('');
        setStatusMsg('تم إنشاء حساب المدير بنجاح.');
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
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteUser(id: string) {
    if (confirmDeleteUserId !== id) {
      setConfirmDeleteUserId(id);
      return;
    }
    if (busyAction) return;
    setBusyAction(`del-${id}`);
    setErrorMsg('');
    setConfirmDeleteUserId(null);
    try {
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
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-bold text-rock">الإعدادات</h1>
        <p className="secondary-hint mt-1 text-[13.5px] text-ink-muted">
          إدارة المظهر، وطريقة المعالجة، والحسابات، والنسخ الاحتياطي.
        </p>
      </div>

      {statusMsg && (
        <div
          role="status"
          className="rounded-lg border border-accent/35 bg-accent-soft px-4 py-2.5 text-[13.5px] font-semibold text-accent"
        >
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-danger-ink/35 bg-danger-surface px-4 py-2.5 text-[13.5px] font-semibold text-danger-ink"
        >
          {errorMsg}
        </div>
      )}

      {/* 1. Shortcut Card to Dedicated Appearance Page */}
      <section className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-3">
          <span className="icon-badge flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
            <Palette className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-[16px] font-bold text-rock">تخصيص المظهر</h2>
            <p className="text-[13px] text-ink-muted">
              {themeConfig.isDark ? 'الوضع الليلي' : 'الوضع النهاري'} ·{' '}
              {themeConfig.colorStyle === 'vivid' ? 'ألوان واضحة' : 'ألوان هادئة'} ·{' '}
              {themeConfig.density === 'compact' ? 'كثافة مدمجة' : 'كثافة مريحة'}
            </p>
          </div>
        </div>

        {onOpenTheme && (
          <button
            type="button"
            onClick={onOpenTheme}
            className="btn-secondary flex h-10 items-center gap-1.5 px-4 text-[14px] font-semibold"
          >
            <span>فتح صفحة المظهر</span>
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
      </section>

      {/* 2. Processing Mode */}
      <section className="card-surface p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-2.5">
          <Cpu className="h-5 w-5 text-accent" />
          <h2 className="text-[16.5px] font-bold text-rock">طريقة إعداد النصوص</h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              onChangeProcessingMode('auto');
              setStatusMsg('تم اعتماد المعالجة التلقائية المباشرة.');
            }}
            className={`flex flex-col items-start gap-1 rounded-lg p-4 text-right ${
              processingMode === 'auto' ? 'primary-action' : 'btn-secondary'
            }`}
          >
            <span className="text-[15px] font-bold">مباشر تلقائي</span>
            <span className="text-[12.5px] opacity-90">
              ينجز التصحيح والصياغة مباشرة داخل مساحة العمل.
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeProcessingMode('manual');
              setStatusMsg('تم اعتماد الوضع اليدوي الاحتياطي.');
            }}
            className={`flex flex-col items-start gap-1 rounded-lg p-4 text-right ${
              processingMode === 'manual' ? 'primary-action' : 'btn-secondary'
            }`}
          >
            <span className="text-[15px] font-bold">يدوي احتياطي</span>
            <span className="text-[12.5px] opacity-90">
              يجهّز النص للنسخ والاستخدام في أداة خارجية عند الحاجة.
            </span>
          </button>
        </div>
      </section>

      {/* 3. Access & Users */}
      <section className="card-surface space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {authStatus?.lockEnabled ? (
              <Lock className="h-5 w-5 text-accent" />
            ) : (
              <Unlock className="h-5 w-5 text-accent" />
            )}
            <div>
              <h2 className="text-[16.5px] font-bold text-rock">الحسابات والحماية</h2>
              <p className="secondary-hint text-[12.5px] text-ink-muted">
                إدارة قفل التطبيق وحسابات المستخدمين والصلاحيات.
              </p>
            </div>
          </div>

          {authStatus?.hasOwner && canManageAuth && (
            <button
              type="button"
              disabled={busyAction === 'lock'}
              onClick={handleToggleLock}
              className={`flex h-10 items-center gap-2 px-4 text-[14px] font-semibold disabled:opacity-50 ${
                authStatus.lockEnabled ? 'btn-secondary' : 'primary-action'
              }`}
            >
              {authStatus.lockEnabled ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              <span>{authStatus.lockEnabled ? 'إيقاف القفل' : 'تفعيل القفل'}</span>
            </button>
          )}
        </div>

        {canManageAuth && authStatus && (
          <form onSubmit={handleCreateOwnerOrUser} className="space-y-3 border-t border-line pt-4">
            <div className="flex items-center gap-2 text-[14.5px] font-semibold text-rock">
              {authStatus.hasOwner ? <UserPlus className="h-4.5 w-4.5" /> : <ShieldCheck className="h-4.5 w-4.5" />}
              <span>
                {authStatus.hasOwner
                  ? 'إضافة مستخدم'
                  : 'إنشاء حساب المدير الأولي'}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="اسم المستخدم"
                className="h-10 rounded-lg border border-line bg-surface px-3 text-ink"
                required
              />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={
                  !authStatus.hasOwner
                    ? `كلمة مرور (${authStatus.limits.minOwnerInitialPasswordLen}+ حرفاً)`
                    : newRole === 'owner'
                      ? `كلمة مرور (${authStatus.limits.minOwnerPinLen}+ حرفاً)`
                      : `كلمة مرور (${authStatus.limits.minStandardPasswordLen}+ أحرف)`
                }
                className="h-10 rounded-lg border border-line bg-surface px-3 text-ink"
                required
              />
              {authStatus.hasOwner ? (
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as 'standard' | 'owner')}
                  className="h-10 rounded-lg border border-line bg-surface px-3 text-ink"
                >
                  <option value="standard">مستخدم</option>
                  <option value="owner">مدير</option>
                </select>
              ) : (
                <input
                  type="email"
                  dir="ltr"
                  value={ownerEmailInput}
                  onChange={(e) => setOwnerEmailInput(e.target.value)}
                  placeholder="name@example.com"
                  className="h-10 rounded-lg border border-line bg-surface px-3 text-ink"
                />
              )}
            </div>

            <button
              type="submit"
              disabled={busyAction === 'create-user'}
              className="primary-action h-10 px-5 text-[14px] font-semibold disabled:opacity-50"
            >
              {busyAction === 'create-user'
                ? 'جارٍ الحفظ...'
                : authStatus.hasOwner
                  ? 'إضافة المستخدم'
                  : 'إنشاء الحساب'}
            </button>
          </form>
        )}

        {users.length > 0 && (
          <div className="divide-y divide-line rounded-lg border border-line">
            {users.map((u) => {
              const confirming = confirmDeleteUserId === u.id;
              return (
                <div key={u.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[14px]">
                  <div className="min-w-0">
                    <span className="font-semibold text-rock">{u.username}</span>
                    <span className="mr-2 text-[12.5px] text-ink-muted">
                      {u.role === 'owner' ? 'مدير' : 'مستخدم'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction === `del-${u.id}`}
                    onClick={() => handleDeleteUser(u.id)}
                    onBlur={() => setConfirmDeleteUserId(null)}
                    aria-label={confirming ? 'تأكيد حذف المستخدم' : 'حذف المستخدم'}
                    className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-semibold transition-colors ${
                      confirming
                        ? 'border-danger-ink bg-danger-ink text-white'
                        : 'border-transparent text-ink-muted hover:bg-danger-surface hover:text-danger-ink'
                    }`}
                  >
                    <Trash2 className="h-4 w-4" />
                    {confirming && <span>تأكيد الحذف</span>}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {authStatus?.hasOwner && canManageAuth && (
          <div className="space-y-2 border-t border-line pt-4">
            <label htmlFor="sync-emails" className="block text-[13.5px] font-semibold text-rock">
              عناوين البريد المسموح بها (سطر لكل عنوان)
            </label>
            <textarea
              id="sync-emails"
              dir="ltr"
              rows={2}
              value={syncEmailsText}
              onChange={(e) => setSyncEmailsText(e.target.value)}
              placeholder="name@example.com"
              className="w-full rounded-lg border border-line bg-surface p-3 font-mono text-[13px] text-ink"
            />
            <button
              type="button"
              disabled={busyAction === 'emails'}
              onClick={handleSaveSyncEmails}
              className="btn-secondary h-9 px-4 text-[13.5px] font-semibold disabled:opacity-50"
            >
              {busyAction === 'emails' ? 'جارٍ الحفظ...' : 'حفظ القائمة'}
            </button>
          </div>
        )}
      </section>

      {/* 4. Data Backup */}
      <section className="card-surface space-y-4 p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <Database className="h-5 w-5 text-accent" />
          <div>
            <h2 className="text-[16.5px] font-bold text-rock">النسخ الاحتياطي</h2>
            <p className="secondary-hint text-[12.5px] text-ink-muted">
              حفظ واستعادة القواعد والتصحيحات المسجّلة.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExport}
          className="btn-secondary flex h-10 items-center gap-2 px-4 text-[14px] font-semibold"
        >
          <Download className="h-4 w-4" />
          <span>تنزيل نسخة احتياطية</span>
        </button>

        <div className="space-y-2 border-t border-line pt-4">
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={3}
            dir="ltr"
            placeholder="الصق محتوى النسخة الاحتياطية هنا لاستعادتها..."
            className="w-full rounded-lg border border-line bg-surface p-3 font-mono text-[12.5px] text-ink"
          />
          <button
            type="button"
            onClick={handleImport}
            disabled={!importText.trim()}
            className="btn-secondary flex h-9 items-center gap-2 px-4 text-[13.5px] font-semibold disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            <span>استعادة ودمج البيانات</span>
          </button>
        </div>
      </section>
    </div>
  );
}
