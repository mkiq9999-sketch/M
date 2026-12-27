import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineBanner() {
  const [offline, setOffline] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine,
  );

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print flex items-center justify-center gap-2 border-b border-line bg-warn-surface px-4 py-2 text-[14px] font-semibold text-warn-ink"
    >
      <WifiOff className="h-5 w-5 shrink-0" />
      <span>أنت حالياً غير متصل بالإنترنت — ستعمل البيانات المحفوظة محلياً ووضع النسخ اليدوي.</span>
    </div>
  );
}
