import { useEffect, useRef, useState } from 'react';
import { proofreadArabicOutput } from '../lib/arabicProofreader';
import type { BaghdadNow } from '../lib/baghdadTime';
import { runCentralVerificationGate } from '../lib/verificationGate';
import type {
  ActiveView,
  HistoryMessage,
  HistoryRecord,
  QuickActionId,
} from '../types';

export function useWorkspaceAssistant({
  rawNames,
  sessionToken,
  setSessionToken,
  refreshAuthStatus,
  recordHistoryEntry,
  setActiveView,
}: {
  rawNames: string;
  sessionToken: string | null;
  setSessionToken: (token: string | null) => void;
  refreshAuthStatus: (tokenOverride?: string | null) => Promise<void>;
  recordHistoryEntry: (entry: Omit<HistoryRecord, 'id' | 'timestamp'>) => void;
  setActiveView: (view: ActiveView) => void;
}) {
  const [originalText, setOriginalText] = useState('');
  const [correctedText, setCorrectedText] = useState('');
  const [summaryText, setSummaryText] = useState('');
  const [isGeneralQuestion, setIsGeneralQuestion] = useState(false);
  const [chatHistory, setChatHistory] = useState<HistoryMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [assistantWarnings, setAssistantWarnings] = useState<string[]>([]);
  const activeAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
    };
  }, []);

  function abortActiveRequest() {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
  }

  function resetAssistantForLogout() {
    abortActiveRequest();
    setChatHistory([]);
    setOriginalText('');
    setCorrectedText('');
    setSummaryText('');
    setIsGeneralQuestion(false);
    setError('');
  }

  function handleClearRectangles() {
    abortActiveRequest();
    requestSeqRef.current += 1;
    setLoading(false);
    setOriginalText('');
    setCorrectedText('');
    setSummaryText('');
    setIsGeneralQuestion(false);
    setError('');
    setAssistantWarnings([]);
  }

  function handleReopenHistoryRecord(record: HistoryRecord) {
    setOriginalText(record.sourceText || '');
    setCorrectedText(record.resultText || '');
    setSummaryText(record.summaryText || '');
    setIsGeneralQuestion(false);
    setError('');
    setAssistantWarnings([]);
    setActiveView('compose');
  }

  function handleUseTemplatePrompt(promptText: string) {
    setOriginalText(promptText);
    setCorrectedText('');
    setSummaryText('');
    setIsGeneralQuestion(false);
    setActiveView('compose');
  }

  function handleManualApply(body: string, summary: string) {
    const rawBody = body.trim();
    const rawSummary = summary.trim();
    if (!rawBody) {
      setCorrectedText('');
      setSummaryText('');
      setIsGeneralQuestion(false);
      setError('النص الناتج فارغ؛ يرجى إدخال أو لصق نص صالح أولاً.');
      setAssistantWarnings([]);
      return;
    }

    const gateCheck = runCentralVerificationGate({
      source: 'manual',
      intent: 'refine',
      text: rawBody,
      userRequest: originalText.trim() || rawBody,
      rawNames,
    });

    const trimmedSummary = rawSummary
      ? proofreadArabicOutput(rawSummary, {
          mode: 'general',
          addTerminalPunctuation: false,
        }).text
      : '';

    if (!gateCheck.passed) {
      setError(
        gateCheck.issues.join(' • ') ||
          'رُفض اعتماد النص اليدوي لوجود أخطاء جوهرية تمنع التحقق.',
      );
      setAssistantWarnings(gateCheck.warnings);
      return;
    }

    const trimmedBody = gateCheck.finalText;
    setCorrectedText(trimmedBody);
    setSummaryText(trimmedSummary);
    setIsGeneralQuestion(false);
    setError('');
    setAssistantWarnings(gateCheck.warnings);
    if (trimmedBody) {
      recordHistoryEntry({
        operationType: 'نسخ يدوي',
        sourceText: originalText.trim(),
        resultText: trimmedBody,
        summaryText: trimmedSummary || undefined,
        mode: 'manual',
      });
    }
  }

  async function handleSubmit(overrideText?: string, quickAction?: QuickActionId) {
    const trimmed = (
      typeof overrideText === 'string' ? overrideText : originalText
    ).trim();
    if (!trimmed) {
      setError('اكتب طلبك الإداري أو الصق نصاً للتصحيح التلقائي أولاً.');
      return;
    }

    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;
    const reqSeq = ++requestSeqRef.current;

    const CLIENT_TIMEOUT_MS = 85_000;
    let didTimeout = false;
    const timeoutId = window.setTimeout(() => {
      didTimeout = true;
      controller.abort();
    }, CLIENT_TIMEOUT_MS);

    setError('');
    setLoading(true);

    const previousLetter =
      !isGeneralQuestion && correctedText.trim().length > 20
        ? correctedText.trim()
        : '';

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (sessionToken) {
        headers.Authorization = `Bearer ${sessionToken}`;
      }

      const res = await fetch('/api/generate', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          userRequest: trimmed,
          history: chatHistory,
          previousLetter,
          quickAction,
        }),
      });

      if (res.status === 401) {
        setSessionToken(null);
        await refreshAuthStatus(null);
        throw new Error('انتهت جلسة الدخول أو التطبيق مقفل. يرجى تسجيل الدخول أولاً.');
      }

      const rawText = await res.text();
      if (!rawText || !rawText.trim()) {
        throw new Error(
          res.ok
            ? 'أعاد الخادم استجابة فارغة. يرجى إعادة المحاولة.'
            : `تعذّر إتمام الطلب (رمز الحالة ${res.status}). يرجى إعادة المحاولة.`,
        );
      }

      let data: {
        reply?: unknown;
        summary?: unknown;
        isGeneralQuestion?: unknown;
        intent?: 'write' | 'fix' | 'refine' | 'followup' | 'question';
        detectedCategory?: string | null;
        detectedType?: string;
        modelUsed?: string;
        error?: unknown;
        verification?: {
          warnings?: unknown;
        };
        dateInfo?: {
          now?: BaghdadNow;
        };
      } | null = null;
      try {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === 'object') {
          data = parsed;
        }
      } catch (parseErr) {
        console.error('[handleSubmit] Invalid JSON from /api/generate:', {
          status: res.status,
          bodyPreview: rawText.slice(0, 300),
          parseErr,
        });
        throw new Error(
          res.ok
            ? 'تعذّر قراءة رد الخدمة (تنسيق غير صالح).'
            : `حدث خطأ في الاتصال بالخادم (${res.status}). يرجى المحاولة مرة أخرى.`,
        );
      }

      if (!data) {
        throw new Error('وصلت استجابة غير صالحة من الخادم. يرجى إعادة المحاولة.');
      }

      if (!res.ok) {
        const serverErr =
          typeof data.error === 'string' && data.error.trim()
            ? data.error.trim()
            : `تعذّر إتمام الطلب (رمز الحالة ${res.status}).`;
        throw new Error(serverErr);
      }

      const reply = typeof data.reply === 'string' ? data.reply.trim() : '';
      if (!reply) {
        throw new Error('وصلت استجابة فارغة من الخدمة دون نص ناتج. يرجى إعادة المحاولة.');
      }

      if (reqSeq !== requestSeqRef.current) {
        return;
      }

      const summary = typeof data.summary === 'string' ? data.summary.trim() : '';
      const general = Boolean(data.isGeneralQuestion);
      const serverWarnings = Array.isArray(data.verification?.warnings)
        ? data.verification.warnings.filter(
            (w): w is string => typeof w === 'string' && w.trim().length > 0,
          )
        : [];

      setOriginalText(trimmed);
      setCorrectedText(reply);
      setSummaryText(summary);
      setIsGeneralQuestion(general);
      setAssistantWarnings(serverWarnings);

      setChatHistory((prev) => [
        ...prev,
        { role: 'user', content: trimmed },
        { role: 'assistant', content: reply },
      ]);

      const opLabel =
        data.intent === 'fix'
          ? 'تصحيح تلقائي'
          : data.intent === 'refine'
            ? 'تحسين صياغة'
            : data.intent === 'followup'
              ? 'تعديل كتاب سابق'
              : data.intent === 'question'
                ? 'استفسار عام'
                : 'إعداد كتاب';

      recordHistoryEntry({
        operationType: opLabel,
        letterType: data.detectedType || undefined,
        detectedCategory: data.detectedCategory || undefined,
        sourceText: trimmed,
        resultText: reply,
        summaryText: summary || undefined,
        mode: 'auto',
      });
    } catch (err: unknown) {
      if (reqSeq !== requestSeqRef.current) {
        return;
      }
      const isAbort =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      if (isAbort && !didTimeout) {
        return;
      }

      let message: string;
      if (didTimeout) {
        message =
          'انتهت مهلة انتظار الاستجابة من الخادم. يرجى التحقق من الاتصال وإعادة المحاولة.';
      } else if (
        err instanceof TypeError &&
        /fetch|network|failed/i.test(err.message)
      ) {
        message =
          'تعذّر الاتصال بالخادم حالياً. يرجى التحقق من الاتصال بالإنترنت وإعادة المحاولة.';
      } else if (err instanceof Error && err.message.trim()) {
        message = err.message;
      } else {
        message = 'تعذّر إتمام الطلب حالياً. يرجى المحاولة مرة أخرى.';
      }

      console.error('[handleSubmit] Request failed:', {
        didTimeout,
        isAbort,
        error: err,
        message,
      });
      setError(message);
    } finally {
      window.clearTimeout(timeoutId);
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      if (reqSeq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }

  return {
    originalText,
    setOriginalText,
    correctedText,
    setCorrectedText,
    summaryText,
    setSummaryText,
    loading,
    error,
    setError,
    assistantWarnings,
    resetAssistantForLogout,
    handleClearRectangles,
    handleReopenHistoryRecord,
    handleUseTemplatePrompt,
    handleManualApply,
    handleSubmit,
  };
}
