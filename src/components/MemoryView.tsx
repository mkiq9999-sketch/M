import { useRef, useState } from 'react';
import {
  Trash2,
  Plus,
  Download,
  Upload,
  Copy,
  Check,
  Power,
  AlertTriangle,
  CheckCircle2,
  X,
} from 'lucide-react';
import type { MemoryStore } from '../types';
import { ALL_CATEGORIES } from '../lib/retrieval';
import { MAX_RULES } from '../lib/memory';
import { copyToClipboard, downloadTextFile } from '../lib/letterParser';

type MemoryTab = 'active' | 'pending' | 'disabled' | 'conflicts';

interface MemoryViewProps {
  memory: MemoryStore;
  persistent: boolean;
  onProposeRule: (text: string, cat: string) => void;
  onApproveSuggestion: (suggestionId: string) => void;
  onRejectSuggestion: (suggestionId: string) => void;
  onToggleRuleStatus: (ruleId: string, status: 'active' | 'disabled') => void;
  onDeleteRule: (id: string) => void;
  onResolveConflict: (
    conflictId: string,
    resolution: 'keep_existing' | 'replace_with_new' | 'keep_both',
  ) => void;
  onDeleteCorrection: (id: string) => void;
  onImportMemory: (incoming: Partial<MemoryStore>) => { addedCorrections: number; addedRules: number };
  onClearMemory: () => void;
}

export function MemoryView({
  memory,
  persistent,
  onProposeRule,
  onApproveSuggestion,
  onRejectSuggestion,
  onToggleRuleStatus,
  onDeleteRule,
  onResolveConflict,
  onDeleteCorrection,
  onImportMemory,
  onClearMemory,
}: MemoryViewProps) {
  const [tab, setTab] = useState<MemoryTab>('active');
  const [ruleText, setRuleText] = useState('');
  const [ruleCat, setRuleCat] = useState('*');
  const [backupJson, setBackupJson] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [clearArmed, setClearArmed] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeRules = memory.rules.filter((r) => (r.status ?? 'active') === 'active');
  const disabledRules = memory.rules.filter(
    (r) => r.status === 'disabled' || r.status === 'superseded',
  );
  const pendingSuggestions = memory.pendingSuggestions ?? [];
  const conflicts = memory.conflicts ?? [];
  const unresolvedConflicts = conflicts.filter((c) => !c.resolved);

  function handlePropose() {
    if (!ruleText.trim()) return;
    if (memory.rules.length >= MAX_RULES) {
      setStatusMsg(`تم الوصول للحد الأقصى (${MAX_RULES} قاعدة). عطّل أو احذف قاعدة قديمة أولاً.`);
      return;
    }
    onProposeRule(ruleText.trim(), ruleCat);
    setRuleText('');
    setTab('pending');
    setStatusMsg('أُضيفت القاعدة كاقتراح معلّق بانتظار موافقتك قبل التفعيل.');
  }

  async function handleCopyJson() {
    const text = backupJson.trim() || JSON.stringify(memory, null, 2);
    if (!backupJson.trim()) setBackupJson(text);
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1500);
    }
  }

  function handleDownloadJson() {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `sadeed-memory-${stamp}.json`,
      JSON.stringify(memory, null, 2),
      'application/json;charset=utf-8',
    );
    setStatusMsg('تم تنزيل حزمة الذاكرة.');
  }

  function handleImportFromText() {
    if (!backupJson.trim()) {
      setStatusMsg('الصق بيانات JSON في الخانة أولاً.');
      return;
    }
    try {
      const parsed = JSON.parse(backupJson) as Partial<MemoryStore>;
      const res = onImportMemory(parsed);
      setStatusMsg(`تم الاستيراد: ${res.addedCorrections} تصحيح، ${res.addedRules} قاعدة.`);
    } catch {
      setStatusMsg('تنسيق JSON غير صالح.');
    }
  }

  function handleFileImport(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result ?? '');
        setBackupJson(text);
        const parsed = JSON.parse(text) as Partial<MemoryStore>;
        const res = onImportMemory(parsed);
        setStatusMsg(`تم استيراد الملف: ${res.addedCorrections} تصحيح، ${res.addedRules} قاعدة.`);
      } catch {
        setStatusMsg('تعذّر قراءة ملف JSON المحدد.');
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function handleClear() {
    if (!clearArmed) {
      setClearArmed(true);
      return;
    }
    setClearArmed(false);
    onClearMemory();
    setStatusMsg('تم مسح الذاكرة.');
  }

  const tabs: Array<{ id: MemoryTab; label: string; count: number }> = [
    { id: 'active', label: 'القواعد النشطة', count: activeRules.length },
    { id: 'pending', label: 'الاقتراحات المعلّقة', count: pendingSuggestions.length },
    { id: 'disabled', label: 'القواعد المعطّلة', count: disabledRules.length },
    { id: 'conflicts', label: 'سجل التعارضات', count: unresolvedConflicts.length },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold text-ink">الذاكرة الذكية والتعلم</h1>
          <p className="mt-1 text-[14.5px] text-ink-muted">
            {persistent ? 'محفوظة محلياً لكل مستخدم' : 'محفوظة في هذه الجلسة فقط'}
            {' · '}
            القواعد: <span className="font-mono tabular-nums">{memory.rules.length}/{MAX_RULES}</span>
            {' · '}
            التصحيحات: <span className="font-mono tabular-nums">{memory.corrections.length}</span>
          </p>
        </div>
        {statusMsg && (
          <span className="text-[14px] font-semibold text-accent">{statusMsg}</span>
        )}
      </div>

      {/* Propose new rule */}
      <section className="card-surface p-5 sm:p-6">
        <h2 className="mb-3 text-[17px] font-bold text-ink">
          اقتراح قاعدة جديدة (تنتظر موافقتك قبل التفعيل)
        </h2>
        <textarea
          value={ruleText}
          onChange={(e) => setRuleText(e.target.value)}
          rows={2}
          placeholder="اكتب القاعدة الجديدة؛ سيُفحص تعارضها تلقائياً قبل إضافتها..."
          className="w-full resize-y rounded-xl border border-line bg-surface px-4 py-3 text-ink focus:border-accent focus:outline-none"
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <select
            value={ruleCat}
            onChange={(e) => setRuleCat(e.target.value)}
            aria-label="تصنيف القاعدة"
            className="h-11 rounded-xl border border-line bg-surface px-3.5 text-ink"
          >
            <option value="*">كل التصنيفات</option>
            {ALL_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handlePropose}
            disabled={!ruleText.trim()}
            className="primary-action flex h-11 items-center gap-2 px-5 text-[15px] font-bold disabled:opacity-50"
          >
            <Plus className="h-5 w-5" />
            <span>إضافة كاقتراح</span>
          </button>
        </div>
      </section>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex h-11 items-center gap-2 px-4 text-[14.5px] font-bold ${
              tab === t.id ? 'primary-action' : 'btn-secondary'
            }`}
          >
            <span>{t.label}</span>
            <span className="font-mono text-[12.5px] tabular-nums opacity-85">
              ({t.count})
            </span>
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <section className="card-surface overflow-hidden">
        {tab === 'active' && (
          activeRules.length === 0 ? (
            <div className="px-6 py-10 text-center text-[15px] text-ink-muted">
              لا توجد قواعد نشطة حالياً. أضف قاعدة أعلاه ثم وافق عليها من تبويب الاقتراحات المعلّقة.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {activeRules.map((r) => (
                <div key={r.id} className="flex items-start justify-between gap-4 px-5 py-4">
                  <div>
                    <div className="text-[12.5px] font-semibold text-accent">
                      {r.cat === '*' ? 'كل التصنيفات' : r.cat} · <span className="font-mono">{r.id}</span>
                    </div>
                    <div className="mt-1 text-[15.5px] leading-relaxed text-ink">{r.text}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleRuleStatus(r.id, 'disabled')}
                      title="تعطيل القاعدة"
                      className="icon-btn-tactile flex h-10 w-10 items-center justify-center rounded-xl border border-line"
                    >
                      <Power className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRule(r.id)}
                      title="حذف القاعدة"
                      className="icon-btn-tactile flex h-10 w-10 items-center justify-center rounded-xl border border-line hover:border-danger-ink hover:bg-danger-surface hover:text-danger-ink"
                    >
                      <Trash2 className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {tab === 'pending' && (
          pendingSuggestions.length === 0 ? (
            <div className="px-6 py-10 text-center text-[15px] text-ink-muted">
              لا توجد اقتراحات معلّقة تنتظر الموافقة.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {pendingSuggestions.map((s) => (
                <div key={s.id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink-muted">
                      <span>{s.cat === '*' ? 'كل التصنيفات' : s.cat}</span>
                      {s.conflictWithId && (
                        <span className="inline-flex items-center gap-1 text-warn-ink">
                          <AlertTriangle className="h-4 w-4" />
                          <span>يوجد تعارض مع القاعدة {s.conflictWithId}</span>
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[15.5px] text-ink">{s.text}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onApproveSuggestion(s.id)}
                      className="primary-action flex h-10 items-center gap-1.5 px-4 text-[14px] font-bold"
                    >
                      <CheckCircle2 className="h-5 w-5" />
                      <span>اعتماد</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRejectSuggestion(s.id)}
                      className="btn-secondary flex h-10 items-center gap-1.5 px-4 text-[14px] font-semibold"
                    >
                      <X className="h-5 w-5" />
                      <span>رفض</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {tab === 'disabled' && (
          disabledRules.length === 0 ? (
            <div className="px-6 py-10 text-center text-[15px] text-ink-muted">
              لا توجد قواعد معطّلة أو مستبدلة.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {disabledRules.map((r) => (
                <div key={r.id} className="flex items-start justify-between gap-4 px-5 py-4 opacity-85">
                  <div>
                    <div className="text-[12.5px] font-semibold text-ink-muted">
                      {r.status === 'superseded'
                        ? `مُستبدَلة بالقاعدة ${r.supersededBy || ''}`
                        : 'معطّلة'}
                      {' · '}
                      {r.cat === '*' ? 'كل التصنيفات' : r.cat}
                    </div>
                    <div className="mt-1 text-[15.5px] text-ink line-through">{r.text}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleRuleStatus(r.id, 'active')}
                      title="إعادة تفعيل"
                      className="btn-secondary h-10 px-3 text-[13.5px] font-semibold"
                    >
                      تفعيل
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRule(r.id)}
                      title="حذف نهائي"
                      className="icon-btn-tactile flex h-10 w-10 items-center justify-center rounded-xl border border-line hover:border-danger-ink hover:bg-danger-surface hover:text-danger-ink"
                    >
                      <Trash2 className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {tab === 'conflicts' && (
          conflicts.length === 0 ? (
            <div className="px-6 py-10 text-center text-[15px] text-ink-muted">
              لا توجد تعارضات مسجلة بين القواعد.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {conflicts.map((cf) => (
                <div key={cf.id} className="space-y-3 px-5 py-4">
                  <div className="flex items-center gap-2 text-[13.5px] font-bold text-warn-ink">
                    <AlertTriangle className="h-5 w-5" />
                    <span>{cf.reason}</span>
                    {cf.resolved && <span className="text-accent">(محلول)</span>}
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-line bg-surface p-3.5 text-[14px]">
                      <div className="mb-1 text-[12px] font-bold text-ink-muted">القاعدة السابقة</div>
                      {cf.existingRuleText}
                    </div>
                    <div className="rounded-xl border border-accent/40 bg-accent-soft p-3.5 text-[14px]">
                      <div className="mb-1 text-[12px] font-bold text-accent">القاعدة الجديدة</div>
                      {cf.candidateText}
                    </div>
                  </div>
                  {!cf.resolved && (
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={() => onResolveConflict(cf.id, 'replace_with_new')}
                        className="primary-action h-10 px-4 text-[13.5px] font-bold"
                      >
                        اعتماد الجديدة واستبدال القديمة
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolveConflict(cf.id, 'keep_existing')}
                        className="btn-secondary h-10 px-4 text-[13.5px] font-semibold"
                      >
                        الإبقاء على القديمة
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolveConflict(cf.id, 'keep_both')}
                        className="btn-secondary h-10 px-4 text-[13.5px] font-semibold"
                      >
                        الإبقاء على الاثنتين
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        )}
      </section>

      {/* Saved corrections summary */}
      {memory.corrections.length > 0 && (
        <section className="card-surface overflow-hidden">
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="text-[16px] font-bold text-ink">
              التصحيحات المعتمدة ({memory.corrections.length})
            </h2>
          </div>
          <div className="divide-y divide-line">
            {memory.corrections.slice().reverse().map((c) => (
              <div key={c.id} className="flex items-start justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] text-ink-muted">{c.type} · {c.cat}</div>
                  <div className="truncate text-[14.5px] text-ink">{c.request}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteCorrection(c.id)}
                  aria-label="حذف التصحيح"
                  className="icon-btn-tactile flex h-10 w-10 items-center justify-center rounded-xl border border-line hover:border-danger-ink hover:bg-danger-surface hover:text-danger-ink"
                >
                  <Trash2 className="h-5 w-5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Export / Import */}
      <section className="card-surface p-5 sm:p-6">
        <h2 className="mb-2 text-[17px] font-bold text-ink">تصدير واستيراد حزمة الذاكرة</h2>
        <textarea
          value={backupJson}
          onChange={(e) => setBackupJson(e.target.value)}
          rows={3}
          dir="ltr"
          placeholder='{"corrections": [], "rules": []}'
          className="w-full resize-y rounded-xl border border-line bg-surface p-3 font-mono text-[12.5px] text-ink"
        />
        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          <button type="button" onClick={handleCopyJson} className="btn-secondary flex h-10 items-center gap-2 px-4 text-[14px] font-semibold">
            {copiedJson ? <Check className="h-5 w-5 text-accent" /> : <Copy className="h-5 w-5" />}
            <span>{copiedJson ? 'تم النسخ' : 'نسخ'}</span>
          </button>
          <button type="button" onClick={handleDownloadJson} className="btn-secondary flex h-10 items-center gap-2 px-4 text-[14px] font-semibold">
            <Download className="h-5 w-5" />
            <span>تنزيل ملف</span>
          </button>
          <button type="button" onClick={handleImportFromText} className="btn-secondary h-10 px-4 text-[14px] font-semibold">
            استيراد من النص
          </button>
          <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-secondary flex h-10 items-center gap-2 px-4 text-[14px] font-semibold">
            <Upload className="h-5 w-5" />
            <span>استيراد ملف</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              handleFileImport(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={handleClear}
            onBlur={() => setClearArmed(false)}
            className={`mr-auto h-10 rounded-xl border px-4 text-[14px] font-bold ${
              clearArmed
                ? 'border-danger-ink bg-danger-ink text-white'
                : 'border-danger-ink/40 text-danger-ink hover:bg-danger-surface'
            }`}
          >
            {clearArmed ? 'تأكيد مسح الذاكرة' : 'مسح الذاكرة'}
          </button>
        </div>
      </section>
    </div>
  );
}
