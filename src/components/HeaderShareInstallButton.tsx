import React, { useState, useRef, useEffect } from 'react';
import { Share2, Download, Copy, Check, Smartphone, X, ExternalLink, Laptop } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const HeaderShareInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [installSuccess, setInstallSuccess] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Close when clicking outside or pressing Escape
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        open &&
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleShare = async () => {
    const url = window.location.href;
    const title = 'المساعد الإداري - دار القرآن الكريم';
    const text = 'نظام إدارة المخاطبات والكتب الرسمية والقوالب الإدارية';

    if (navigator.share) {
      try {
        await navigator.share({ title, text, url });
        setOpen(false);
        return;
      } catch (err: unknown) {
        // User aborted or canceled share, or not supported
        if ((err as Error)?.name === 'AbortError') return;
      }
    }

    // Fallback: copy link
    await handleCopyLink();
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback input copy
      const ta = document.createElement('textarea');
      ta.value = window.location.href;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleInstallClick = async () => {
    const success = await install();
    if (success) {
      setInstallSuccess(true);
      setTimeout(() => {
        setInstallSuccess(false);
        setOpen(false);
      }, 2500);
    }
  };

  return (
    <div className="relative inline-block text-right">
      {/* Small, elegant share button next to app title */}
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title="مشاركة التطبيق وتثبيته"
        aria-label="مشاركة التطبيق وتثبيته"
        aria-expanded={open}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-line/60 bg-surface/80 text-ink-muted shadow-xs transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent focus:outline-none focus:ring-2 focus:ring-accent/30 sm:h-9 sm:w-9"
      >
        <Share2 className="h-4 w-4 shrink-0 transition-transform hover:scale-105" strokeWidth={2.2} />
      </button>

      {/* Compact Popover Dropdown */}
      {open && (
        <div
          ref={menuRef}
          role="dialog"
          aria-label="خيارات مشاركة وتثبيت التطبيق"
          className="absolute start-0 top-full z-50 mt-2 w-80 max-w-[90vw] rounded-2xl border border-line bg-surface p-4 text-ink shadow-xl animate-in fade-in zoom-in-95"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-line pb-3">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <Share2 className="h-4 w-4" />
              </span>
              <span className="text-[14.5px] font-bold text-rock">مشاركة التطبيق وتثبيته</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="إغلاق"
              className="rounded-lg p-1 text-ink-muted hover:bg-canvas hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3.5 space-y-3.5">
            {/* Share section */}
            <div className="space-y-2">
              <span className="text-[12px] font-semibold text-ink-muted">مشاركة الرابط</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleShare}
                  className="primary-action flex h-10 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-[13.5px] font-bold"
                >
                  <Share2 className="h-4 w-4" />
                  <span>مشاركة عبر التطبيقات</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  title="نسخ الرابط"
                  className="btn-secondary flex h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-bold"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4 text-accent" />
                      <span className="text-accent text-[12px]">تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>نسخ</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* PWA Install section */}
            <div className="border-t border-line/70 pt-3">
              <span className="text-[12px] font-semibold text-ink-muted">تثبيت التطبيق (PWA)</span>

              {installSuccess ? (
                <div className="mt-2 flex items-center gap-2 rounded-xl bg-accent-soft p-3 text-[13px] font-bold text-accent">
                  <Check className="h-4 w-4 shrink-0" />
                  <span>تم تثبيت التطبيق بنجاح! يمكنك فتحه الآن من شاشتك الرئيسية.</span>
                </div>
              ) : isInstalled ? (
                <div className="mt-2 flex items-center gap-2 rounded-xl border border-line bg-canvas p-3 text-[13px] font-medium text-ink-muted">
                  <Laptop className="h-4 w-4 text-accent shrink-0" />
                  <span>التطبيق مثبت حالياً ويعمل كبرنامج ويب مستقل.</span>
                </div>
              ) : isInstallable ? (
                <div className="mt-2 space-y-2">
                  <button
                    type="button"
                    onClick={handleInstallClick}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-accent text-on-primary font-bold text-[13.5px] shadow-sm hover:opacity-95 transition-opacity"
                  >
                    <Download className="h-4 w-4" />
                    <span>تثبيت التطبيق على جهازك</span>
                  </button>
                  <p className="text-[11.5px] text-ink-muted leading-relaxed">
                    يعمل كتطبيق مستقل بدون شريط متصفح وبإمكانية وصول سريعة.
                  </p>
                </div>
              ) : isIOS ? (
                <div className="mt-2 space-y-1.5 rounded-xl border border-line bg-canvas p-3 text-[12.5px] leading-relaxed text-ink">
                  <div className="flex items-center gap-1.5 font-bold text-rock">
                    <Smartphone className="h-4 w-4 text-accent" />
                    <span>للتثبيت على iPhone / iPad:</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-ink-muted pr-1 text-[12px]">
                    <li>اضغط على أيقونة المشاركة في شريط Safari.</li>
                    <li>اختر <strong>«إضافة إلى الشاشة الرئيسية»</strong> (Add to Home Screen).</li>
                  </ol>
                </div>
              ) : (
                <div className="mt-2 space-y-1 rounded-xl border border-line bg-canvas p-3 text-[12px] leading-relaxed text-ink-muted">
                  <div className="flex items-center gap-1.5 font-bold text-rock text-[12.5px]">
                    <Laptop className="h-4 w-4 text-accent" />
                    <span>تثبيت عبر المتصفح:</span>
                  </div>
                  <p>
                    يمكنك الضغط على أيقونة التثبيت <ExternalLink className="inline h-3 w-3" /> في شريط عنوان المتصفح أو قائمة الخيارات لتثبيت التطبيق.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
