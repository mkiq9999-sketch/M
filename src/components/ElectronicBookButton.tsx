import { useEffect, useId, useRef, useState } from 'react';
import { ExternalLink, FilePlus2, Loader2 } from 'lucide-react';
import {
  ELECTRONIC_BOOK_URL,
  executeElectronicBookFlow,
  useElectronicBookContext,
  type ElectronicBookPayloadGetter,
} from './ElectronicBookContext';

export { ELECTRONIC_BOOK_URL };

interface ElectronicBookButtonProps {
  variant?: 'sectionFooter' | 'sidebar' | 'header';
  className?: string;
  onNavigateExternal?: () => void;
  onGetCopyPayload?: ElectronicBookPayloadGetter;
}

/**
 * زر موحد لنسخ النص النهائي تلقائياً ثم فتح صفحة «إنشاء كتاب إلكتروني» في تبويب أو متصفح جديد.
 * معزول تماماً: لا يرسل أو يقرأ أو يحفظ أي بيانات من أو إلى الموقع الخارجي.
 */
export function ElectronicBookButton({
  variant = 'sectionFooter',
  className = '',
  onNavigateExternal,
  onGetCopyPayload,
}: ElectronicBookButtonProps) {
  const ctx = useElectronicBookContext();
  const instanceId = useId();
  const [busy, setBusy] = useState(false);

  const getterRef = useRef<ElectronicBookPayloadGetter | undefined>(onGetCopyPayload);
  getterRef.current = onGetCopyPayload;

  useEffect(() => {
    if (!ctx || variant === 'sidebar' || !onGetCopyPayload) return;
    const stableGetter: ElectronicBookPayloadGetter = () => {
      if (!getterRef.current) {
        return {
          ok: false,
          reason: 'لا يوجد نص نهائي جاهز للنسخ حالياً.',
        };
      }
      return getterRef.current();
    };
    ctx.registerActiveGetter(instanceId, stableGetter);
    return () => {
      ctx.unregisterActiveGetter(instanceId);
    };
  }, [ctx, instanceId, variant, Boolean(onGetCopyPayload)]);

  async function handleClick() {
    if (busy) return;
    setBusy(true);
    try {
      const explicitGetter =
        variant === 'sidebar' ? undefined : onGetCopyPayload ?? getterRef.current;

      const outcome = ctx
        ? await ctx.triggerElectronicBook(explicitGetter)
        : await executeElectronicBookFlow(explicitGetter);

      if (outcome.status === 'success') {
        onNavigateExternal?.();
      }
    } finally {
      setBusy(false);
    }
  }

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={busy}
        data-testid="electronic-book-link-sidebar"
        aria-label="إنشاء كتاب إلكتروني — ينسخ النص النهائي ويفتح الموقع في تبويب جديد"
        className={`nav-item-3d group flex min-h-[54px] w-full items-center justify-between gap-2 px-4 py-2.5 text-right text-[16px] font-bold disabled:opacity-60 ${className}`}
      >
        <div className="flex min-w-0 items-center gap-3.5">
          <span className="icon-badge flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-150 group-hover:scale-110">
            {busy ? (
              <Loader2 className="h-5.5 w-5.5 animate-spin" strokeWidth={2.05} />
            ) : (
              <FilePlus2 className="h-5.5 w-5.5" strokeWidth={2.05} />
            )}
          </span>
          <span className="truncate">إنشاء كتاب إلكتروني</span>
        </div>
        <ExternalLink
          className="h-4 w-4 shrink-0 text-ink-muted transition-colors group-hover:text-accent"
          strokeWidth={2}
        />
      </button>
    );
  }

  if (variant === 'header') {
    return (
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={busy}
        data-testid="electronic-book-link-header"
        title="نسخ النص النهائي وفتح موقع إنشاء الكتب الإلكترونية"
        aria-label="إنشاء كتاب إلكتروني — ينسخ النص النهائي ويفتح الموقع في تبويب جديد"
        className={`primary-action flex h-10 shrink-0 items-center gap-2 px-3 text-[13.5px] font-bold disabled:opacity-60 sm:h-12 sm:px-4 sm:text-[15px] ${className}`}
      >
        {busy ? (
          <Loader2 className="h-4.5 w-4.5 shrink-0 animate-spin sm:h-5 sm:w-5" strokeWidth={2.15} />
        ) : (
          <FilePlus2 className="h-4.5 w-4.5 shrink-0 sm:h-5 sm:w-5" strokeWidth={2.15} />
        )}
        <span className="whitespace-nowrap">إنشاء كتاب إلكتروني</span>
        <ExternalLink className="hidden h-3.5 w-3.5 shrink-0 opacity-85 lg:inline" strokeWidth={2.2} />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={busy}
      data-testid="electronic-book-link-section"
      title="نسخ النص النهائي وفتح موقع إنشاء الكتب الإلكترونية"
      aria-label="إنشاء كتاب إلكتروني — ينسخ النص النهائي ويفتح الموقع في تبويب جديد"
      className={`btn-secondary flex h-12 w-full items-center justify-center gap-2.5 border-accent/45 bg-accent-soft/55 px-5 text-[16px] font-bold text-rock transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent disabled:opacity-60 ${className}`}
    >
      {busy ? (
        <Loader2 className="h-5 w-5 shrink-0 animate-spin text-accent" strokeWidth={2.15} />
      ) : (
        <FilePlus2 className="h-5 w-5 shrink-0 text-accent" strokeWidth={2.15} />
      )}
      <span>إنشاء كتاب إلكتروني</span>
      <ExternalLink className="h-4 w-4 shrink-0 opacity-75" strokeWidth={2.1} />
    </button>
  );
}
