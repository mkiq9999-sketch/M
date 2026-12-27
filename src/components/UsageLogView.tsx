import { useState } from 'react';
import { ArrowLeft, Trash2, FolderOpen, RotateCcw } from 'lucide-react';
import type { HistoryRecord } from '../types';
import { MAX_HISTORY_ITEMS } from '../lib/historyStore';

interface UsageLogViewProps {
  records: HistoryRecord[];
  onGoCompose: () => void;
  onReopenRecord: (record: HistoryRecord) => void;
  onDeleteRecord: (id: string) => void;
  onClearAll: () => void;
  onRestoreBackup: () => void;
  storageNotice?: string;
}

export function UsageLogView({
  records,
  onGoCompose,
  onReopenRecord,
  onDeleteRecord,
  onClearAll,
  onRestoreBackup,
  storageNotice,
}: UsageLogViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  function handleClearClick() {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    onClearAll();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-ink">السجل المحفوظ</h1>
          <p className="mt-1 text-[14.5px] text-ink-muted">
            الحد الأقصى {MAX_HISTORY_ITEMS} عنصراً لكل مستخدم — يُحذف الأقدم تلقائياً مع إبقاء النسخة الاحتياطية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRestoreBackup}
            className="btn-secondary flex h-11 items-center gap-2 px-4 text-[14.5px] font-semibold"
          >
            <RotateCcw className="h-5 w-5" />
            <span>استعادة النسخة الاحتياطية</span>
          </button>

          {records.length > 0 && (
            <button
              type="button"
              onClick={handleClearClick}
              onBlur={() => setConfirmClear(false)}
              className={`flex h-11 items-center gap-2 rounded-xl border px-4 text-[14.5px] font-bold transition-colors ${
                confirmClear
                  ? 'border-danger-ink bg-danger-ink text-white'
                  : 'border-danger-ink/40 bg-danger-surface text-danger-ink'
              }`}
            >
              <Trash2 className="h-5 w-5" />
              <span>{confirmClear ? 'تأكيد مسح كل السجل' : 'مسح الكل'}</span>
            </button>
          )}
        </div>
      </div>

      {storageNotice && (
        <div
          role="alert"
          className="rounded-xl border border-danger-ink/30 bg-danger-surface px-4 py-3 text-[14px] font-semibold text-danger-ink"
        >
          {storageNotice}
        </div>
      )}

      <section className="card-surface overflow-hidden">
        {records.length === 0 ? (
          <div className="flex flex-col items-center gap-4 px-6 py-14 text-center">
            <p className="text-[15.5px] text-ink-muted">
              لا توجد عمليات محفوظة في سجل هذا المستخدم بعد.
            </p>
            <button
              type="button"
              onClick={onGoCompose}
              className="primary-action flex h-12 items-center gap-2.5 px-6 text-[16px] font-bold"
            >
              <span>ابدأ بإعداد أول نص</span>
              <ArrowLeft className="h-5 w-5" />
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-[14px]">
              <thead className="border-b border-line bg-surface-muted/70 text-[13px] font-bold text-ink-muted">
                <tr>
                  <th className="w-12 px-4 py-3 text-center">#</th>
                  <th className="w-36 whitespace-nowrap px-4 py-3">التاريخ</th>
                  <th className="w-32 whitespace-nowrap px-4 py-3">نوع العملية</th>
                  <th className="px-4 py-3">النص الناتج</th>
                  <th className="w-32 px-4 py-3 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {records.map((item, idx) => (
                  <tr key={item.id} className="align-top transition-colors hover:bg-accent-soft/40">
                    <td className="px-4 py-3.5 text-center font-mono text-[13px] text-ink-muted tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[12.5px] text-ink-muted tabular-nums">
                      {new Date(item.timestamp).toLocaleString('ar-IQ', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <div className="font-semibold text-ink">{item.operationType}</div>
                      {item.letterType && (
                        <div className="text-[12px] text-ink-muted">{item.letterType}</div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 leading-relaxed text-ink">
                      <div className="line-clamp-2">{item.resultText}</div>
                      {item.sourceText && (
                        <div className="mt-1 line-clamp-1 text-[12.5px] text-ink-muted">
                          الأصل: {item.sourceText}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => onReopenRecord(item)}
                          title="إعادة فتح في مساحة العمل"
                          aria-label="إعادة فتح"
                          className="icon-btn-tactile flex h-10 w-10 items-center justify-center rounded-xl border border-line"
                        >
                          <FolderOpen className="h-5 w-5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRecord(item.id)}
                          title="حذف العنصر"
                          aria-label="حذف العنصر"
                          className="icon-btn-tactile flex h-10 w-10 items-center justify-center rounded-xl border border-line hover:border-danger-ink hover:bg-danger-surface hover:text-danger-ink"
                        >
                          <Trash2 className="h-5 w-5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
