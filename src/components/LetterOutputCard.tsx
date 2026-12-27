import { useState } from 'react';
import {
  FileText,
  CheckCircle2,
  Sparkles,
  Copy,
  Check,
  PenLine,
  X,
  Save,
  Printer,
  BookOpen,
  ArrowUpRight,
  HelpCircle,
} from 'lucide-react';
import type { ThreadMessage, TurnContext } from '../types';
import { copyToClipboard, parseLetterOutput } from '../lib/letterParser';

interface LetterOutputCardProps {
  message: ThreadMessage;
  onSaveCorrection: (
    messageId: string,
    turn: TurnContext,
    right: string,
    note: string,
  ) => boolean;
  onLoadIntoWorkspace?: (original: string, corrected: string, summary: string) => void;
}

export function LetterOutputCard({
  message,
  onSaveCorrection,
  onLoadIntoWorkspace,
}: LetterOutputCardProps) {
  const parsed = parseLetterOutput(message.text);

  // Derive initial values
  const initialOriginal = message.originalText || message.turn?.request || '';
  const initialCorrected = message.correctedText || (parsed.isStructured && parsed.body ? parsed.body : message.text);
  const initialSummary = message.summaryText || parsed.summary || '';
  const isGeneral = Boolean(message.isGeneralQuestion);

  // Local card state
  const [original, setOriginal] = useState(initialOriginal);
  const [corrected, setCorrected] = useState(initialCorrected);
  const [summary, setSummary] = useState(initialSummary);

  // Edit states for each rectangle
  const [editingOriginal, setEditingOriginal] = useState(false);
  const [draftOriginal, setDraftOriginal] = useState('');

  const [editingCorrected, setEditingCorrected] = useState(false);
  const [draftCorrected, setDraftCorrected] = useState('');

  const [editingSummary, setEditingSummary] = useState(false);
  const [draftSummary, setDraftSummary] = useState('');

  // Copy target feedback
  const [copiedTarget, setCopiedTarget] = useState<'original' | 'corrected' | 'summary' | null>(null);

  // Printing state
  const [isPrintTarget, setIsPrintTarget] = useState(false);

  // Memory save state
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  async function handleCopy(target: 'original' | 'corrected' | 'summary', text: string) {
    if (!text.trim()) return;
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(null), 1600);
    }
  }

  function handlePrint() {
    setIsPrintTarget(true);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(() => setIsPrintTarget(false), 300);
    }, 50);
  }

  function handleSaveMemory() {
    if (!message.turn || !corrected.trim()) return;
    const persistent = onSaveCorrection(
      message.id,
      message.turn,
      corrected,
      'تم اعتماد تصحيح النتيجة',
    );
    setSaveFeedback(
      persistent
        ? 'تم حفظ التصحيح في الذاكرة وسيُطبّق في الطلبات القادمة.'
        : 'حُفظ في جلسة العمل الحالية.',
    );
    window.setTimeout(() => setSaveFeedback(null), 3500);
  }

  // If general question, render naturally without forcing the 3 rectangles
  if (isGeneral) {
    return (
      <article
        className="rounded-2xl border border-line bg-surface p-5 shadow-xs dark:border-[#222b38] dark:bg-[#171d26]"
      >
        <div className="mb-3 flex items-center justify-between border-b border-line pb-2.5 text-[12.5px] text-ink-muted dark:border-[#222b38] dark:text-[#94a3b8]">
          <div className="flex items-center gap-1.5 font-semibold text-royal dark:text-[#60a5fa]">
            <HelpCircle className="h-4 w-4" />
            <span>إجابة استفسار عام</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono tabular-nums">{message.timestamp}</span>
            <button
              type="button"
              onClick={() => handleCopy('corrected', corrected)}
              className="flex h-7 items-center gap-1 rounded-lg border border-line px-2 text-[11.5px] font-medium text-ink transition-colors hover:bg-canvas dark:border-[#2e3532] dark:text-[#dce2df] dark:hover:bg-[#0f1319]"
            >
              {copiedTarget === 'corrected' ? (
                <Check className="h-3 w-3 text-accent dark:text-[#5ec4a7]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedTarget === 'corrected' ? 'تم النسخ' : 'نسخ'}</span>
            </button>
          </div>
        </div>
        <div className="text-[15px] leading-relaxed text-ink whitespace-pre-wrap dark:text-[#f1f5f9]">
          {corrected}
        </div>
      </article>
    );
  }

  return (
    <article
      className={`rounded-2xl border border-line bg-surface p-4 shadow-xs sm:p-5 dark:border-[#222b38] dark:bg-[#171d26] ${
        isPrintTarget ? 'print-only-target' : 'no-print'
      }`}
    >
      {/* Top action / info bar */}
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3 text-[12.5px] text-ink-muted dark:border-[#222b38] dark:text-[#94a3b8]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-royal dark:text-[#60a5fa]">
            {message.mode === 'fix' ? 'تصحيح إملائي' : 'نتيجة طلب إداري'}
          </span>
          {message.effCat && (
            <>
              <span aria-hidden="true">·</span>
              <span>{message.effCat}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{message.timestamp}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onLoadIntoWorkspace && (
            <button
              type="button"
              onClick={() => onLoadIntoWorkspace(original, corrected, summary)}
              className="flex h-7 items-center gap-1 rounded-lg border border-line px-2 text-[11.5px] font-medium text-royal transition-colors hover:bg-royal/10 dark:border-[#2e3532] dark:text-[#60a5fa] dark:hover:bg-blue-950/30"
              title="تحميل هذا السجل إلى مساحة العمل الرئيسية بالأعلى"
            >
              <ArrowUpRight className="h-3 w-3" />
              <span>فتح في مساحة العمل</span>
            </button>
          )}

          <button
            type="button"
            onClick={handlePrint}
            title="طباعة النص المصحح"
            className="flex h-7 items-center gap-1 rounded-lg border border-line px-2 text-[11.5px] font-medium text-ink transition-colors hover:bg-canvas dark:border-[#2e3532] dark:text-[#dce2df] dark:hover:bg-[#0f1319]"
          >
            <Printer className="h-3 w-3" />
            <span className="hidden sm:inline">طباعة</span>
          </button>

          {message.turn && (
            <button
              type="button"
              onClick={handleSaveMemory}
              className="flex h-7 items-center gap-1 rounded-lg border border-line px-2 text-[11.5px] font-medium text-ink transition-colors hover:bg-canvas dark:border-[#2e3532] dark:text-[#dce2df] dark:hover:bg-[#0f1319]"
            >
              <Check className="h-3 w-3 text-accent dark:text-[#5ec4a7]" />
              <span>اعتماد في الذاكرة</span>
            </button>
          )}
        </div>
      </div>

      {saveFeedback && (
        <div className="no-print mb-3 text-[12.5px] font-medium text-accent dark:text-[#5ec4a7]">
          {saveFeedback}
        </div>
      )}

      {/* The 3 Rectangles Card Layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-4">
        {/* =========================================================
            Right Column on Desktop: Box 1 (النص الأصلي) + Box 3 (المختصر)
            ========================================================= */}
        <div className="flex flex-col gap-4 lg:col-span-5 lg:order-1">
          {/* 1. المستطيل الأول: النص الأصلي */}
          {Boolean(original.trim()) && (
            <div className="flex flex-col rounded-xl border border-line bg-canvas/70 p-3.5 shadow-2xs dark:border-[#222b38] dark:bg-[#0f1319]/70">
              <div className="no-print mb-2 flex items-center justify-between border-b border-line/70 pb-2 dark:border-[#222b38]">
                <div className="flex items-center gap-1.5 text-[13px] font-bold text-ink dark:text-white">
                  <FileText className="h-3.5 w-3.5 text-royal dark:text-[#60a5fa]" />
                  <span>النص الأصلي</span>
                </div>

                <div className="flex items-center gap-1">
                  {!editingOriginal ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleCopy('original', original)}
                        className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink-muted hover:bg-surface hover:text-ink dark:text-[#94a3b8] dark:hover:bg-[#171d26] dark:hover:text-white"
                      >
                        {copiedTarget === 'original' ? (
                          <Check className="h-3 w-3 text-accent dark:text-[#5ec4a7]" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedTarget === 'original' ? 'تم النسخ' : 'نسخ'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDraftOriginal(original);
                          setEditingOriginal(true);
                        }}
                        className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink-muted hover:bg-surface hover:text-ink dark:text-[#94a3b8] dark:hover:bg-[#171d26] dark:hover:text-white"
                      >
                        <PenLine className="h-3 w-3" />
                        <span>تعديل</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setOriginal(draftOriginal);
                          setEditingOriginal(false);
                        }}
                        className="flex h-6 items-center gap-1 rounded-md bg-royal px-2 text-[11px] text-white hover:bg-royal/90 dark:bg-[#2563eb]"
                      >
                        <Save className="h-3 w-3" />
                        <span>حفظ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingOriginal(false)}
                        className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink-muted hover:bg-surface dark:text-[#94a3b8] dark:hover:bg-[#171d26]"
                      >
                        <X className="h-3 w-3" />
                        <span>إلغاء</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {editingOriginal ? (
                <textarea
                  value={draftOriginal}
                  onChange={(e) => setDraftOriginal(e.target.value)}
                  rows={4}
                  className="w-full resize-y rounded-lg border border-royal bg-surface p-2.5 text-[13.5px] leading-relaxed text-ink focus:outline-none dark:border-[#2563eb] dark:bg-[#171d26] dark:text-white"
                />
              ) : (
                <div className="text-[13.5px] leading-relaxed text-ink whitespace-pre-wrap dark:text-[#cbd5e1]">
                  {original}
                </div>
              )}
            </div>
          )}

          {/* 3. المستطيل الثالث: المختصر */}
          {Boolean(summary.trim()) && (
            <div className="flex flex-col rounded-xl border border-accent/20 bg-accent-soft/40 p-3.5 shadow-2xs dark:border-[#2a866f]/30 dark:bg-[#14201c]">
              <div className="no-print mb-2 flex items-center justify-between border-b border-accent/20 pb-2 dark:border-[#2a866f]/30">
                <div className="flex items-center gap-1.5 text-[13px] font-bold text-ink dark:text-white">
                  <Sparkles className="h-3.5 w-3.5 text-accent dark:text-[#5ec4a7]" />
                  <span>المختصر</span>
                </div>

                <div className="flex items-center gap-1">
                  {!editingSummary ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleCopy('summary', summary)}
                        className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink-muted hover:bg-surface hover:text-ink dark:text-[#94a3b8] dark:hover:bg-[#171d26] dark:hover:text-white"
                      >
                        {copiedTarget === 'summary' ? (
                          <Check className="h-3 w-3 text-accent dark:text-[#5ec4a7]" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedTarget === 'summary' ? 'تم النسخ' : 'نسخ'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDraftSummary(summary);
                          setEditingSummary(true);
                        }}
                        className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink-muted hover:bg-surface hover:text-ink dark:text-[#94a3b8] dark:hover:bg-[#171d26] dark:hover:text-white"
                      >
                        <PenLine className="h-3 w-3" />
                        <span>تعديل</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setSummary(draftSummary);
                          setEditingSummary(false);
                        }}
                        className="flex h-6 items-center gap-1 rounded-md bg-royal px-2 text-[11px] text-white hover:bg-royal/90 dark:bg-[#2563eb]"
                      >
                        <Save className="h-3 w-3" />
                        <span>حفظ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingSummary(false)}
                        className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink-muted hover:bg-surface dark:text-[#94a3b8] dark:hover:bg-[#171d26]"
                      >
                        <X className="h-3 w-3" />
                        <span>إلغاء</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {editingSummary ? (
                <textarea
                  value={draftSummary}
                  onChange={(e) => setDraftSummary(e.target.value)}
                  rows={2}
                  className="w-full resize-y rounded-lg border border-royal bg-surface p-2.5 text-[13.5px] leading-relaxed text-ink focus:outline-none dark:border-[#2563eb] dark:bg-[#171d26] dark:text-white"
                />
              ) : (
                <div className="text-[13.5px] font-medium leading-relaxed text-ink dark:text-[#cbd5e1]">
                  {summary}
                </div>
              )}
            </div>
          )}
        </div>

        {/* =========================================================
            Left Column on Desktop: Box 2 (النص المصحح) - Prominent & Widest
            ========================================================= */}
        <div className="lg:col-span-7 lg:order-2">
          {/* 2. المستطيل الثاني: النص المصحح */}
          <div className="flex h-full flex-col rounded-xl border border-line bg-canvas p-4 shadow-2xs dark:border-[#222b38] dark:bg-[#0f1319]">
            <div className="no-print mb-2.5 flex items-center justify-between border-b border-line pb-2.5 dark:border-[#222b38]">
              <div className="flex items-center gap-1.5 text-[13.5px] font-bold text-ink dark:text-white">
                <CheckCircle2 className="h-4 w-4 text-accent dark:text-[#5ec4a7]" />
                <span>النص المصحح</span>
              </div>

              <div className="flex items-center gap-1.5">
                {!editingCorrected ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCopy('corrected', corrected)}
                      className="flex h-6 items-center gap-1 rounded-md bg-royal px-2 text-[11px] text-white hover:bg-royal/90 dark:bg-[#2563eb]"
                    >
                      {copiedTarget === 'corrected' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedTarget === 'corrected' ? 'تم النسخ' : 'نسخ النص'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDraftCorrected(corrected);
                        setEditingCorrected(true);
                      }}
                      className="flex h-6 items-center gap-1 rounded-md border border-line px-1.5 text-[11px] text-ink-muted hover:bg-surface hover:text-ink dark:border-[#2e3532] dark:text-[#94a3b8] dark:hover:bg-[#171d26] dark:hover:text-white"
                    >
                      <PenLine className="h-3 w-3" />
                      <span>تعديل</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setCorrected(draftCorrected);
                        setEditingCorrected(false);
                      }}
                      className="flex h-6 items-center gap-1 rounded-md bg-royal px-2 text-[11px] text-white hover:bg-royal/90 dark:bg-[#2563eb]"
                    >
                      <Save className="h-3 w-3" />
                      <span>حفظ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCorrected(false)}
                      className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink-muted hover:bg-surface dark:text-[#94a3b8] dark:hover:bg-[#171d26]"
                    >
                      <X className="h-3 w-3" />
                      <span>إلغاء</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {editingCorrected ? (
              <textarea
                value={draftCorrected}
                onChange={(e) => setDraftCorrected(e.target.value)}
                rows={8}
                className="w-full flex-1 resize-y rounded-lg border border-royal bg-surface p-3 text-[15px] leading-[2.1] text-ink focus:outline-none dark:border-[#2563eb] dark:bg-[#171d26] dark:text-white"
                style={{ fontFamily: 'var(--font-letter)' }}
              />
            ) : (
              <div
                className="flex-1 text-[17px] leading-[2.05] text-ink whitespace-pre-wrap dark:text-[#f8fafc] print:text-[18pt] print:leading-[2]"
                style={{ fontFamily: 'var(--font-letter)' }}
              >
                {corrected}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Card footer metadata */}
      <div className="no-print mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-line pt-2 text-[11.5px] text-ink-muted dark:border-[#222b38] dark:text-[#86918c]">
        <BookOpen className="h-3 w-3 opacity-70" />
        {message.usedIds && message.usedIds.length > 0 ? (
          <span>النماذج: {message.usedIds.join(' · ')}</span>
        ) : (
          <span>بدون نماذج خارجية</span>
        )}
        {message.memoryUsed && (
          <>
            <span aria-hidden="true">·</span>
            <span>استُخدمت الذاكرة</span>
          </>
        )}
        {message.dateSummary && (
          <>
            <span aria-hidden="true">·</span>
            <span>التاريخ: {message.dateSummary}</span>
          </>
        )}
      </div>
    </article>
  );
}
