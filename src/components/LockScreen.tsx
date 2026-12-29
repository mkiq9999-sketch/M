import { useState, type FormEvent } from 'react';
import { Lock, LogIn, ShieldCheck, Loader2 } from 'lucide-react';
import type { AuthStatus } from '../types';

interface LockScreenProps {
  authStatus: AuthStatus;
  onAuthenticated: (token: string, user: { id: string; username: string; role: 'owner' | 'standard' }) => void;
}

export function LockScreen({ authStatus, onAuthenticated }: LockScreenProps) {
  const needsOwnerEnv = !authStatus.hasOwner && !authStatus.ownerSetupAvailable;
  const isSetup = !authStatus.hasOwner && Boolean(authStatus.ownerSetupAvailable);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (needsOwnerEnv) return;
    setError('');
    setSubmitting(true);
    try {
      const endpoint = isSetup ? '/api/auth/setup-owner' : '/api/auth/login';
      const payload = isSetup
        ? { username: username.trim(), password, ownerEmail: ownerEmail.trim(), enableLock: true }
        : { username: username.trim(), password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: { id: string; username: string; role: 'owner' | 'standard' };
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'تعذّر تسجيل الدخول.');
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError('تعذّر الاتصال بالخادم حالياً.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div dir="rtl" className="flex min-h-screen items-center justify-center p-5">
      <div className="card-surface w-full max-w-md p-7 sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="logo-badge-3d mb-4 flex h-14 w-14 items-center justify-center rounded-2xl">
            {isSetup || needsOwnerEnv ? <ShieldCheck className="h-7 w-7" /> : <Lock className="h-7 w-7" />}
          </span>
          <h1 className="text-[22px] font-bold text-ink">
            {needsOwnerEnv
              ? 'يلزم إعداد متغير البيئة'
              : isSetup
                ? 'إعداد حساب المالك'
                : 'التطبيق مقفل'}
          </h1>
          <p className="mt-1.5 text-[14px] text-ink-muted">
            {needsOwnerEnv
              ? 'لم يتم ضبط حساب المالك بعد. يرجى تعيين متغير البيئة OWNER_INITIAL_PASSWORD (12 حرفاً على الأقل) على الخادم ثم إعادة تشغيل التطبيق.'
              : isSetup
                ? `أنشئ حساب المالك الأولي (كلمة مرور لا تقل عن ${authStatus.limits.minOwnerInitialPasswordLen} حرفاً).`
                : 'أدخل اسم المستخدم وكلمة المرور أو الرمز للمتابعة.'}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-danger-ink/30 bg-danger-surface px-4 py-3 text-[14px] font-semibold text-danger-ink"
          >
            {error}
          </div>
        )}

        {!needsOwnerEnv && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="auth-username" className="mb-1.5 block text-[14px] font-semibold text-ink">
              اسم المستخدم
            </label>
            <input
              id="auth-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="بدون مسافات (حرفان على الأقل)"
              className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-ink focus:border-accent focus:outline-none"
              required
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1.5 block text-[14px] font-semibold text-ink">
              {isSetup ? 'كلمة مرور المالك' : 'كلمة المرور أو الرمز'}
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isSetup ? '12 حرفاً على الأقل' : 'أدخل كلمة المرور'}
              className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-ink focus:border-accent focus:outline-none"
              required
            />
          </div>

          {isSetup && (
            <div>
              <label htmlFor="auth-email" className="mb-1.5 block text-[14px] font-semibold text-ink">
                بريد المالك للمزامنة (اختياري)
              </label>
              <input
                id="auth-email"
                type="email"
                dir="ltr"
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                placeholder="owner@example.com"
                className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-ink focus:border-accent focus:outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="primary-action flex h-12 w-full items-center justify-center gap-2 text-[16px] font-bold disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <LogIn className="h-5 w-5" />
            )}
            <span>{isSetup ? 'حفظ والدخول' : 'دخول'}</span>
          </button>
        </form>
        )}
      </div>
    </div>
  );
}
