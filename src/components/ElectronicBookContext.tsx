import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, X } from 'lucide-react';
import { copyToClipboard } from '../lib/letterParser';

export const ELECTRONIC_BOOK_URL =
  'https://ebook.ih.iq/department/add/normal?utm_source=chatgpt.com';

export const ELECTRONIC_BOOK_SUCCESS_MESSAGE =
  'تم نسخ نص الكتاب بنجاح، ويمكنك الآن لصقه في موقع إنشاء الكتب الإلكترونية';

export const ELECTRONIC_BOOK_EMPTY_MESSAGE =
  'لا يوجد نص نهائي جاهز للنسخ حالياً. يرجى إنشاء النص النهائي أولاً ثم الضغط على «إنشاء كتاب إلكتروني».';

export const ELECTRONIC_BOOK_COPY_FAILED_MESSAGE =
  'تعذّر نسخ النص إلى الحافظة تلقائياً بسبب قيود المتصفح أو صلاحيات الحافظة. يرجى نسخ النص يدوياً من مربع النتيجة ثم فتح الموقع.';

export type ElectronicBookCopyResult =
  | {
      ok: true;
      text?: string;
      customCopy?: () => Promise<boolean>;
    }
  | {
      ok: false;
      reason: string;
    };

export type ElectronicBookPayloadGetter = () => ElectronicBookCopyResult;

export type ElectronicBookExecutionOutcome =
  | { status: 'no_text'; message: string }
  | { status: 'copy_failed'; message: string }
  | { status: 'success'; message: string; opened: boolean };

/**
 * فتح الرابط الخارجي عبر عنصر رابط آمن ومستقل تماماً دون أي تمرير للبيانات
 * ودون استخدام window.open أو Iframe أو API.
 */
export function openExternalElectronicBookTab(): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  try {
    const anchor = document.createElement('a');
    anchor.href = ELECTRONIC_BOOK_URL;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.referrerPolicy = 'no-referrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return true;
  } catch {
    return false;
  }
}

/**
 * ينفذ التسلسل الإلزامي عند الضغط على «إنشاء كتاب إلكتروني»:
 * 1. التحقق من جاهزية النص النهائي (وإيقاف العملية إذا لم يكن جاهزاً).
 * 2. نسخ النص النهائي إلى الحافظة والتحقق الفعلي من نجاح النسخ.
 * 3. فتح الرابط الخارجي بعد نجاح النسخ فقط.
 */
export async function executeElectronicBookFlow(
  getter: ElectronicBookPayloadGetter | null | undefined,
  deps?: {
    copyText?: (text: string) => Promise<boolean>;
    openExternal?: () => boolean;
  },
): Promise<ElectronicBookExecutionOutcome> {
  if (!getter) {
    return { status: 'no_text', message: ELECTRONIC_BOOK_EMPTY_MESSAGE };
  }

  const payload = getter();
  if (!payload.ok) {
    return {
      status: 'no_text',
      message: payload.reason?.trim() || ELECTRONIC_BOOK_EMPTY_MESSAGE,
    };
  }

  const copyFn = deps?.copyText ?? copyToClipboard;
  const openFn = deps?.openExternal ?? openExternalElectronicBookTab;

  let copiedOk = false;
  if (payload.customCopy) {
    try {
      copiedOk = await payload.customCopy();
    } catch {
      copiedOk = false;
    }
  } else {
    const cleanFinalText = (payload.text ?? '').trim();
    if (!cleanFinalText) {
      return { status: 'no_text', message: ELECTRONIC_BOOK_EMPTY_MESSAGE };
    }
    try {
      copiedOk = await copyFn(cleanFinalText);
    } catch {
      copiedOk = false;
    }
  }

  if (!copiedOk) {
    return { status: 'copy_failed', message: ELECTRONIC_BOOK_COPY_FAILED_MESSAGE };
  }

  const opened = openFn();
  return {
    status: 'success',
    message: ELECTRONIC_BOOK_SUCCESS_MESSAGE,
    opened,
  };
}

interface NoticeState {
  kind: 'success' | 'error';
  text: string;
}

interface ElectronicBookContextValue {
  registerActiveGetter: (instanceId: string, getter: ElectronicBookPayloadGetter) => void;
  unregisterActiveGetter: (instanceId: string) => void;
  triggerElectronicBook: (
    explicitGetter?: ElectronicBookPayloadGetter,
  ) => Promise<ElectronicBookExecutionOutcome>;
}

const ElectronicBookContext = createContext<ElectronicBookContextValue | null>(null);

export function ElectronicBookProvider({ children }: { children: ReactNode }) {
  const activeGetterRef = useRef<{
    id: string;
    getter: ElectronicBookPayloadGetter;
  } | null>(null);

  const [notice, setNotice] = useState<NoticeState | null>(null);
  const timerRef = useRef<number | null>(null);

  const showNotice = useCallback((next: NoticeState, durationMs: number) => {
    setNotice(next);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setNotice(null);
      timerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const registerActiveGetter = useCallback(
    (instanceId: string, getter: ElectronicBookPayloadGetter) => {
      activeGetterRef.current = { id: instanceId, getter };
    },
    [],
  );

  const unregisterActiveGetter = useCallback((instanceId: string) => {
    if (activeGetterRef.current?.id === instanceId) {
      activeGetterRef.current = null;
    }
  }, []);

  const triggerElectronicBook = useCallback(
    async (
      explicitGetter?: ElectronicBookPayloadGetter,
    ): Promise<ElectronicBookExecutionOutcome> => {
      const targetGetter = explicitGetter ?? activeGetterRef.current?.getter ?? null;
      const outcome = await executeElectronicBookFlow(targetGetter);
      if (outcome.status === 'success') {
        showNotice({ kind: 'success', text: outcome.message }, 7500);
      } else {
        showNotice({ kind: 'error', text: outcome.message }, 5500);
      }
      return outcome;
    },
    [showNotice],
  );

  return (
    <ElectronicBookContext.Provider
      value={{
        registerActiveGetter,
        unregisterActiveGetter,
        triggerElectronicBook,
      }}
    >
      {children}

      {notice && (
        <div
          dir="rtl"
          role={notice.kind === 'error' ? 'alert' : 'status'}
          aria-live={notice.kind === 'error' ? 'assertive' : 'polite'}
          data-testid={
            notice.kind === 'error'
              ? 'electronic-book-error-notice'
              : 'electronic-book-success-notice'
          }
          className="no-print toast-fade-in fixed right-4 bottom-5 left-4 z-50 mx-auto max-w-xl"
        >
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 shadow-xl ${
              notice.kind === 'success'
                ? 'border-accent/45 bg-surface text-rock'
                : 'border-danger-ink/40 bg-danger-surface text-danger-ink'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              {notice.kind === 'success' ? (
                <CheckCircle2
                  className="mt-0.5 h-5.5 w-5.5 shrink-0 text-accent"
                  strokeWidth={2.2}
                />
              ) : (
                <AlertTriangle className="mt-0.5 h-5.5 w-5.5 shrink-0" strokeWidth={2.2} />
              )}
              <span className="text-[14.5px] leading-relaxed font-bold">
                {notice.text}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {notice.kind === 'success' && (
                <a
                  href={ELECTRONIC_BOOK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-accent/40 bg-accent-soft px-3 text-[13px] font-bold text-accent transition-colors hover:bg-accent hover:text-on-primary"
                >
                  <span>فتح الموقع</span>
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={2.2} />
                </a>
              )}

              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="إغلاق الإشعار"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink"
              >
                <X className="h-4.5 w-4.5" strokeWidth={2.2} />
              </button>
            </div>
          </div>
        </div>
      )}
    </ElectronicBookContext.Provider>
  );
}

export function useElectronicBookContext(): ElectronicBookContextValue | null {
  return useContext(ElectronicBookContext);
}
