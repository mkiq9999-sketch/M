import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  FlaskConical,
  Globe,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  EDIT_TYPE_LABELS,
  LEARNING_CATEGORY_LABELS,
  LEARNING_STATUS_LABELS,
  type LearnedRuleRecord,
  type LearnedTermRecord,
  type LearningCaseRecord,
  type LearningScope,
  type LearningSettingsRecord,
  type LearningStatus,
} from '../lib/learningEngine';

interface LearningOverviewResponse {
  cases: LearningCaseRecord[];
  rules: LearnedRuleRecord[];
  terms: LearnedTermRecord[];
  settings: LearningSettingsRecord;
  stats: {
    totalCases: number;
    activeRulesCount: number;
    pendingRulesCount: number;
    totalTerms: number;
    totalApplications: number;
    lastUpdatedAt: string | null;
  };
}

interface LearningViewProps {
  authHeaders?: Record<string, string> | ((withJson?: boolean) => Record<string, string>);
  isOwner: boolean;
}

type SubTab = 'cases' | 'rules' | 'terms' | 'backup';

function formatArDate(iso: string | null | undefined): string {
  if (!iso) return 'لا يوجد بعد';
  try {
    return new Date(iso).toLocaleDateString('ar-IQ', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function LearningView({ authHeaders, isOwner }: LearningViewProps) {
  const [subTab, setSubTab] = useState<SubTab>('rules');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [data, setData] = useState<LearningOverviewResponse>({
    cases: [],
    rules: [],
    terms: [],
    settings: { ownerId: '', autoLearnEnabled: true, updatedAt: '' },
    stats: {
      totalCases: 0,
      activeRulesCount: 0,
      pendingRulesCount: 0,
      totalTerms: 0,
      totalApplications: 0,
      lastUpdatedAt: null,
    },
  });

  // Case edit state
  const [editingCaseId, setEditingCaseId] = useState<string | null>(null);
  const [editCaseApproved, setEditCaseApproved] = useState('');
  const [editCaseNotes, setEditCaseNotes] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Term form state
  const [termSource, setTermSource] = useState('');
  const [termPreferred, setTermPreferred] = useState('');
  const [termDomain, setTermDomain] = useState('عام');
  const [termScope, setTermScope] = useState<LearningScope>('personal');
  const [termBusy, setTermBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resolveHeaders = useCallback(
    (withJson = false): Record<string, string> => {
      if (typeof authHeaders === 'function') return authHeaders(withJson);
      return withJson
        ? { 'Content-Type': 'application/json', ...(authHeaders ?? {}) }
        : { ...(authHeaders ?? {}) };
    },
    [authHeaders],
  );

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/learning/overview', {
        headers: resolveHeaders(false),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'تعذّر تحميل بيانات التعلم والتحسين.');
      }
      const json = (await res.json()) as LearningOverviewResponse;
      setData(json);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحميل بيانات التعلم.',
      });
    } finally {
      setLoading(false);
    }
  }, [resolveHeaders]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  async function handleToggleAutoLearn() {
    const nextVal = !data.settings.autoLearnEnabled;
    setBusyId('auto-learn');
    setFeedback(null);
    try {
      const res = await fetch('/api/learning/settings', {
        method: 'PUT',
        headers: resolveHeaders(true),
        body: JSON.stringify({ autoLearnEnabled: nextVal }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'تعذّر تحديث الإعداد.');
      }
      const json = await res.json();
      setData((prev) => ({ ...prev, settings: json.settings }));
      setFeedback({
        kind: 'success',
        text: nextVal
          ? 'تم تفعيل التعلم التلقائي من التعديلات المعتمدة.'
          : 'تم إيقاف التعلم التلقائي مؤقتاً.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحديث الإعداد.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleTestRule(ruleId: string) {
    setBusyId(ruleId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/learning/rules/${encodeURIComponent(ruleId)}/test`, {
        method: 'POST',
        headers: resolveHeaders(false),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'تعذّر إجراء فحص السلامة.');
      const updated = json.rule as LearnedRuleRecord;
      setData((prev) => ({
        ...prev,
        rules: prev.rules.map((r) => (r.id === ruleId ? updated : r)),
      }));
      setFeedback({
        kind: updated.testPassed ? 'success' : 'error',
        text: updated.testPassed
          ? 'اجتازت القاعدة فحص السلامة بنجاح وهي آمنة للتفعيل.'
          : `لم تجتز القاعدة الفحص: ${(updated.testReport?.reasons || []).join(' ')}`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذّر إجراء فحص السلامة.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRuleStatus(
    ruleId: string,
    status: LearningStatus,
    scope?: LearningScope,
  ) {
    setBusyId(ruleId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/learning/rules/${encodeURIComponent(ruleId)}/status`, {
        method: 'POST',
        headers: resolveHeaders(true),
        body: JSON.stringify({ status, ...(scope ? { scope } : {}) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'تعذّر تحديث حالة القاعدة.');
      await fetchOverview();
      setFeedback({
        kind: 'success',
        text:
          status === 'active'
            ? scope === 'global'
              ? 'تم اعتماد القاعدة كقاعدة عامة لجميع المستخدمين.'
              : 'تم تفعيل القاعدة بنجاح.'
            : status === 'rejected'
              ? 'تم رفض القاعدة.'
              : 'تم تعطيل القاعدة.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحديث حالة القاعدة.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteRule(ruleId: string) {
    setBusyId(ruleId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/learning/rules/${encodeURIComponent(ruleId)}`, {
        method: 'DELETE',
        headers: resolveHeaders(false),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'تعذّر حذف القاعدة.');
      setConfirmDeleteId(null);
      await fetchOverview();
      setFeedback({ kind: 'success', text: 'تم حذف القاعدة.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذّر حذف القاعدة.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveCaseEdit(caseId: string) {
    if (!editCaseApproved.trim()) return;
    setBusyId(caseId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/learning/cases/${encodeURIComponent(caseId)}`, {
        method: 'PUT',
        headers: resolveHeaders(true),
        body: JSON.stringify({
          approvedText: editCaseApproved.trim(),
          notes: editCaseNotes.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'تعذّر تحديث الحالة.');
      setEditingCaseId(null);
      await fetchOverview();
      setFeedback({ kind: 'success', text: 'تم تحديث الحالة المعتمدة.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحديث الحالة.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteCase(caseId: string) {
    setBusyId(caseId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/learning/cases/${encodeURIComponent(caseId)}`, {
        method: 'DELETE',
        headers: resolveHeaders(false),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || 'تعذّر حذف الحالة.');
      }
      setConfirmDeleteId(null);
      await fetchOverview();
      setFeedback({ kind: 'success', text: 'تم حذف الحالة من سجل التعلم.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذّر حذف الحالة.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddTerm(e: FormEvent) {
    e.preventDefault();
    if (!termSource.trim() || !termPreferred.trim()) return;
    setTermBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/learning/terms', {
        method: 'POST',
        headers: resolveHeaders(true),
        body: JSON.stringify({
          term: termSource.trim(),
          preferredForm: termPreferred.trim(),
          domain: termDomain.trim() || 'عام',
          scope: isOwner ? termScope : 'personal',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'تعذّر حفظ المصطلح.');
      setTermSource('');
      setTermPreferred('');
      await fetchOverview();
      setFeedback({ kind: 'success', text: 'تم حفظ المصطلح المعتمد وتفعيله.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذّر حفظ المصطلح.',
      });
    } finally {
      setTermBusy(false);
    }
  }

  async function handleDeleteTerm(termId: string) {
    setBusyId(termId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/learning/terms/${encodeURIComponent(termId)}`, {
        method: 'DELETE',
        headers: resolveHeaders(false),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'تعذّر حذف المصطلح.');
      setConfirmDeleteId(null);
      await fetchOverview();
      setFeedback({ kind: 'success', text: 'تم حذف المصطلح.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذّر حذف المصطلح.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleExportBackup() {
    setFeedback(null);
    try {
      const res = await fetch('/api/learning/export', { headers: resolveHeaders(false) });
      if (!res.ok) throw new Error('تعذّر تصدير النسخة الاحتياطية.');
      const json = await res.json();
      const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sadeed-learning-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback({ kind: 'success', text: 'تم تنزيل نسخة احتياطية من ذاكرة التعلم.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تصدير النسخة الاحتياطية.',
      });
    }
  }

  async function handleRestoreFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await fetch('/api/learning/restore', {
        method: 'POST',
        headers: resolveHeaders(true),
        body: JSON.stringify(parsed),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'تعذّرت استعادة النسخة الاحتياطية.');
      await fetchOverview();
      setFeedback({
        kind: 'success',
        text: `تمت الاستعادة بنجاح: ${json.restoredCases} حالة، ${json.restoredRules} قاعدة، ${json.restoredTerms} مصطلح.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'تعذّرت قراءة ملف النسخة الاحتياطية.',
      });
    }
  }

  return (
    <div className="space-y-5">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-ink">التعلم والتحسين المستمر</h1>
          <p className="mt-0.5 text-[13.5px] text-ink-muted">
            مراجعة التصحيحات المعتمدة، القواعد المستخلصة، والمصطلحات المفضلة مع فحص السلامة قبل التفعيل.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={busyId === 'auto-learn'}
            onClick={handleToggleAutoLearn}
            className={`flex h-10 items-center gap-2 rounded-lg border px-3.5 text-[13.5px] font-semibold transition-colors ${
              data.settings.autoLearnEnabled
                ? 'border-accent/40 bg-accent-soft text-accent'
                : 'border-line bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <Sparkles className="h-4 w-4" />
            <span>
              التعلم التلقائي: {data.settings.autoLearnEnabled ? 'مفعّل' : 'متوقف'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void fetchOverview()}
            className="btn-secondary flex h-10 w-10 items-center justify-center"
            title="تحديث البيانات"
            aria-label="تحديث البيانات"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card-surface p-4">
          <div className="text-[12.5px] font-medium text-ink-muted">الحالات المعتمدة</div>
          <div className="mt-1 text-[22px] font-bold tabular-nums text-ink">
            {data.stats.totalCases}
          </div>
        </div>
        <div className="card-surface p-4">
          <div className="text-[12.5px] font-medium text-ink-muted">القواعد النشطة</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[22px] font-bold tabular-nums text-accent">
              {data.stats.activeRulesCount}
            </span>
            {data.stats.pendingRulesCount > 0 && (
              <span className="text-[12px] font-medium text-ink-muted">
                ({data.stats.pendingRulesCount} بانتظار المراجعة)
              </span>
            )}
          </div>
        </div>
        <div className="card-surface p-4">
          <div className="text-[12.5px] font-medium text-ink-muted">مرات التطبيق الفعلي</div>
          <div className="mt-1 text-[22px] font-bold tabular-nums text-ink">
            {data.stats.totalApplications}
          </div>
        </div>
        <div className="card-surface p-4">
          <div className="text-[12.5px] font-medium text-ink-muted">آخر تحديث</div>
          <div className="mt-1.5 text-[15px] font-bold text-ink">
            {formatArDate(data.stats.lastUpdatedAt)}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[13.5px] font-semibold ${
            feedback.kind === 'error'
              ? 'border-danger-ink/40 bg-danger-surface text-danger-ink'
              : 'border-accent/35 bg-accent-soft text-accent'
          }`}
        >
          {feedback.kind === 'error' ? (
            <ShieldAlert className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-line pb-2.5">
        {(
          [
            ['rules', `القواعد المستخلصة (${data.rules.length})`],
            ['cases', `الحالات المعتمدة (${data.cases.length})`],
            ['terms', `المصطلحات والتفضيلات (${data.terms.length})`],
            ['backup', 'النسخ الاحتياطي'],
          ] as Array<[SubTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`rounded-lg px-3.5 py-2 text-[13.5px] font-semibold transition-colors ${
              subTab === id
                ? 'bg-accent text-on-primary'
                : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Sub-tab: Rules */}
      {subTab === 'rules' && (
        <section className="card-surface overflow-hidden">
          {data.rules.length === 0 ? (
            <div className="p-8 text-center text-[14px] text-ink-muted">
              لا توجد قواعد مستخلصة بعد. عند اعتماد تعديلات متكررة من مساحة العمل ستظهر هنا للفحص والاعتماد.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {data.rules.map((rule) => {
                const canModify =
                  rule.scope === 'personal' || (rule.scope === 'global' && isOwner);
                const isBusy = busyId === rule.id;
                return (
                  <div
                    key={rule.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[15px] font-bold text-ink">
                        <span className="text-ink-muted line-through decoration-danger-ink/50">
                          {rule.sourcePattern}
                        </span>
                        <span className="text-accent">←</span>
                        <span className="text-accent">{rule.targetReplacement}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-muted">
                        <span>{LEARNING_STATUS_LABELS[rule.status]}</span>
                        <span>•</span>
                        <span>{EDIT_TYPE_LABELS[rule.editType] || rule.editType}</span>
                        <span>•</span>
                        <span className="inline-flex items-center gap-1">
                          {rule.scope === 'global' ? (
                            <>
                              <Globe className="h-3.5 w-3.5" />
                              عام للنظام
                            </>
                          ) : (
                            <>
                              <Lock className="h-3.5 w-3.5" />
                              شخصي
                            </>
                          )}
                        </span>
                        <span>•</span>
                        <span className="tabular-nums">التكرار: {rule.evidenceCount}</span>
                        <span>•</span>
                        <span className="tabular-nums">الثقة: {rule.confidence}%</span>
                        <span>•</span>
                        <span className="tabular-nums">الاستخدام: {rule.usageCount}</span>
                        {rule.conflictFlag && (
                          <span className="font-semibold text-danger-ink">• تعارض يحتاج مراجعة</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleTestRule(rule.id)}
                        className="btn-secondary flex h-9 items-center gap-1.5 px-3 text-[12.5px] font-semibold"
                        title="اختبار سلامة القاعدة"
                      >
                        <FlaskConical className="h-3.5 w-3.5" />
                        <span>فحص</span>
                      </button>

                      {canModify && rule.status !== 'active' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRuleStatus(rule.id, 'active')}
                          className="primary-action flex h-9 items-center gap-1.5 px-3 text-[12.5px] font-semibold"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>اعتماد</span>
                        </button>
                      )}

                      {isOwner && rule.scope === 'personal' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRuleStatus(rule.id, 'active', 'global')}
                          className="btn-secondary flex h-9 items-center gap-1.5 px-3 text-[12.5px] font-semibold"
                          title="ترقية إلى قاعدة عامة لجميع المستخدمين"
                        >
                          <Globe className="h-3.5 w-3.5" />
                          <span>تعميم</span>
                        </button>
                      )}

                      {canModify && rule.status === 'active' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRuleStatus(rule.id, 'disabled')}
                          className="btn-secondary h-9 px-3 text-[12.5px] font-semibold"
                        >
                          تعطيل
                        </button>
                      )}

                      {canModify &&
                        (confirmDeleteId === rule.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteRule(rule.id)}
                              className="h-9 rounded-lg bg-danger-ink px-2.5 text-[12px] font-bold text-white"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="btn-secondary flex h-9 w-9 items-center justify-center"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rule.id)}
                            className="btn-secondary flex h-9 w-9 items-center justify-center text-danger-ink"
                            title="حذف القاعدة"
                            aria-label="حذف القاعدة"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Sub-tab: Cases */}
      {subTab === 'cases' && (
        <section className="card-surface overflow-hidden">
          {data.cases.length === 0 ? (
            <div className="p-8 text-center text-[14px] text-ink-muted">
              لا توجد حالات تعلم محفوظة بعد. استخدم زر «اعتماد للتعلم» أسفل النص المصحح في مساحة العمل لحفظ التعديلات المعتمدة.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {data.cases.map((c) => {
                const isEditing = editingCaseId === c.id;
                const isBusy = busyId === c.id;
                return (
                  <div key={c.id} className="space-y-2.5 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink-muted">
                          <span className="text-accent">
                            {EDIT_TYPE_LABELS[c.editType] || c.editType}
                          </span>
                          <span>•</span>
                          <span>{LEARNING_CATEGORY_LABELS[c.category] || c.category}</span>
                          <span>•</span>
                          <span>{formatArDate(c.createdAt)}</span>
                        </div>
                        <p className="text-[13.5px] font-semibold text-ink">{c.diffSummary}</p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCaseId(c.id);
                              setEditCaseApproved(c.approvedText);
                              setEditCaseNotes(c.notes);
                            }}
                            className="btn-secondary flex h-8 w-8 items-center justify-center"
                            title="تعديل الحالة"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {confirmDeleteId === c.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteCase(c.id)}
                              className="h-8 rounded-lg bg-danger-ink px-2.5 text-[12px] font-bold text-white"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="btn-secondary flex h-8 w-8 items-center justify-center"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(c.id)}
                            className="btn-secondary flex h-8 w-8 items-center justify-center text-danger-ink"
                            title="حذف الحالة"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2 rounded-lg border border-line bg-canvas p-3">
                        <textarea
                          value={editCaseApproved}
                          onChange={(e) => setEditCaseApproved(e.target.value)}
                          rows={3}
                          className="w-full rounded-lg border border-line bg-surface p-2.5 text-[13.5px] text-ink focus:border-accent focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editCaseNotes}
                          onChange={(e) => setEditCaseNotes(e.target.value)}
                          placeholder="ملاحظة اختيارية..."
                          className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-[13px] text-ink focus:border-accent focus:outline-none"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSaveCaseEdit(c.id)}
                            className="primary-action h-9 px-4 text-[13px] font-semibold"
                          >
                            حفظ التعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCaseId(null)}
                            className="btn-secondary h-9 px-4 text-[13px] font-semibold"
                          >
                            إلغاء
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 text-[13px] sm:grid-cols-2">
                        <div className="rounded-lg bg-surface-muted/50 p-2.5 text-ink-muted">
                          <div className="mb-0.5 text-[11.5px] font-bold">المقترح / الأصل:</div>
                          <div className="line-clamp-3">{c.suggestedText || c.originalText}</div>
                        </div>
                        <div className="rounded-lg bg-accent-soft/60 p-2.5 text-ink">
                          <div className="mb-0.5 text-[11.5px] font-bold text-accent">المعتمد:</div>
                          <div className="line-clamp-3">{c.approvedText}</div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Sub-tab: Terms */}
      {subTab === 'terms' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => void handleAddTerm(e)}
            className="card-surface grid grid-cols-1 gap-3 p-4 md:grid-cols-12 md:items-end"
          >
            <div className="md:col-span-3">
              <label className="mb-1 block text-[13px] font-semibold text-rock">
                المصطلح أو الصيغة السابقة
              </label>
              <input
                type="text"
                value={termSource}
                onChange={(e) => setTermSource(e.target.value)}
                placeholder="مثال: كتب رسميه"
                className="h-10 w-full rounded-lg border border-line bg-canvas px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <div className="md:col-span-4">
              <label className="mb-1 block text-[13px] font-semibold text-rock">
                الصيغة المعتمدة المفضلة
              </label>
              <input
                type="text"
                value={termPreferred}
                onChange={(e) => setTermPreferred(e.target.value)}
                placeholder="مثال: مخاطبات رسمية"
                className="h-10 w-full rounded-lg border border-line bg-canvas px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-[13px] font-semibold text-rock">المجال</label>
              <input
                type="text"
                value={termDomain}
                onChange={(e) => setTermDomain(e.target.value)}
                className="h-10 w-full rounded-lg border border-line bg-canvas px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
              />
            </div>
            {isOwner && (
              <div className="md:col-span-1">
                <label className="mb-1 block text-[13px] font-semibold text-rock">النطاق</label>
                <select
                  value={termScope}
                  onChange={(e) => setTermScope(e.target.value as LearningScope)}
                  className="h-10 w-full rounded-lg border border-line bg-canvas px-2 text-[13px] text-ink focus:border-accent focus:outline-none"
                >
                  <option value="personal">شخصي</option>
                  <option value="global">عام</option>
                </select>
              </div>
            )}
            <div className={isOwner ? 'md:col-span-2' : 'md:col-span-3'}>
              <button
                type="submit"
                disabled={termBusy || !termSource.trim() || !termPreferred.trim()}
                className="primary-action flex h-10 w-full items-center justify-center gap-1.5 text-[14px] font-semibold disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                <span>إضافة مصطلح</span>
              </button>
            </div>
          </form>

          <section className="card-surface overflow-hidden">
            {data.terms.length === 0 ? (
              <div className="p-8 text-center text-[14px] text-ink-muted">
                لا توجد مصطلحات مخصصة مضافة بعد.
              </div>
            ) : (
              <div className="divide-y divide-line">
                {data.terms.map((t) => {
                  const canDelete = t.scope === 'personal' || isOwner;
                  return (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3.5"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-[14px]">
                        <span className="text-ink-muted line-through">{t.term}</span>
                        <span className="text-accent">←</span>
                        <span className="font-bold text-ink">{t.preferredForm}</span>
                        <span className="text-[12px] text-ink-muted">
                          • {t.domain} • {t.scope === 'global' ? 'عام' : 'شخصي'}
                        </span>
                      </div>
                      {canDelete && (
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => void handleDeleteTerm(t.id)}
                          className="btn-secondary flex h-8 w-8 items-center justify-center text-danger-ink"
                          title="حذف المصطلح"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub-tab: Backup */}
      {subTab === 'backup' && (
        <section className="card-surface space-y-4 p-5">
          <div>
            <h2 className="text-[16px] font-bold text-ink">النسخ الاحتياطي لذاكرة التعلم</h2>
            <p className="mt-1 text-[13.5px] text-ink-muted">
              تُحفظ جميع الحالات والقواعد والمصطلحات بصورة دائمة في قاعدة بيانات البرنامج. يمكنك تنزيل نسخة احتياطية أو استعادتها بأمان دون التأثير على سجل المنتسبين أو العجلات.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleExportBackup()}
              className="primary-action flex h-10 items-center gap-2 px-4 text-[14px] font-semibold"
            >
              <Download className="h-4 w-4" />
              <span>تصدير نسخة احتياطية</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-secondary flex h-10 items-center gap-2 px-4 text-[14px] font-semibold"
            >
              <Upload className="h-4 w-4" />
              <span>استعادة من ملف</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleRestoreFile(e)}
              className="hidden"
            />
          </div>
        </section>
      )}
    </div>
  );
}
