import {
  MessageSquare,
  ClipboardList,
  Database,
  Settings,
  X,
  ShieldCheck,
  LogOut,
} from 'lucide-react';
import type { ActiveView } from '../types';
import { AnalogClock } from './AnalogClock';
import { ElectronicBookButton } from './ElectronicBookButton';

interface SidebarProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  isOpen: boolean;
  onClose: () => void;
  memoryCount: number;
  reviewStaffCount: number;
  staffCount: number;
  logCount: number;
  clockOffsetMs?: number;
  currentUsername?: string | null;
  onLogout?: () => void;
}

const NAV_ITEMS: Array<{
  id: ActiveView;
  label: string;
  icon: typeof MessageSquare;
  badgeKey?: 'staff' | 'log';
}> = [
  { id: 'compose', label: 'مساحة العمل', icon: MessageSquare },
  { id: 'log', label: 'السجل', icon: ClipboardList, badgeKey: 'log' },
  { id: 'staff', label: 'إدارة البيانات', icon: Database, badgeKey: 'staff' },
  { id: 'settings', label: 'الإعدادات', icon: Settings },
];

export function Sidebar({
  activeView,
  onSelectView,
  isOpen,
  onClose,
  reviewStaffCount,
  staffCount,
  logCount,
  clockOffsetMs = 0,
  currentUsername,
  onLogout,
}: SidebarProps) {
  function getBadge(key?: 'staff' | 'log') {
    if (key === 'staff') {
      if (reviewStaffCount > 0) {
        return { text: `${staffCount} (${reviewStaffCount})`, warn: true };
      }
      return { text: staffCount, warn: false };
    }
    if (key === 'log' && logCount > 0) {
      return { text: logCount, warn: false };
    }
    return null;
  }

  return (
    <>
      {isOpen && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-xs md:hidden"
        />
      )}

      <aside
        className={`sidebar-3d fixed top-0 bottom-0 right-0 z-50 flex w-[336px] max-w-[88vw] flex-col transition-transform duration-200 ease-out md:static md:z-auto md:translate-x-0 ${
          isOpen ? 'translate-x-0 shadow-2xl md:shadow-none' : 'translate-x-full md:translate-x-0'
        }`}
      >
        {/* Header with 3D --pr logo badge */}
        <div className="flex h-[80px] shrink-0 items-center justify-between border-b border-line px-5">
          <div className="flex items-center gap-3.5">
            <span className="logo-badge-3d flex h-12 w-12 items-center justify-center rounded-2xl">
              <ShieldCheck className="h-7 w-7" strokeWidth={2.1} />
            </span>
            <div className="flex flex-col">
              <span className="text-[19px] font-bold text-rock">سَديد</span>
              <span className="text-[13px] font-medium text-ink-muted">
                المساعد الإداري الذكي
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="btn-secondary flex h-11 w-11 items-center justify-center md:hidden"
            aria-label="إغلاق القائمة"
          >
            <X className="h-6 w-6" strokeWidth={2.1} />
          </button>
        </div>

        {/* Classical Analog Clock */}
        <AnalogClock clockOffsetMs={clockOffsetMs} />

        {/* 3D Interactive Navigation List */}
        <nav aria-label="تنقل القائمة" className="flex-1 space-y-2.5 overflow-y-auto px-4 py-2">
          {NAV_ITEMS.map(({ id, label, icon: Icon, badgeKey }) => {
            const active = activeView === id;
            const badge = getBadge(badgeKey);
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onSelectView(id);
                  onClose();
                }}
                className={`group flex min-h-[56px] w-full items-center justify-between gap-2 px-4 py-2.5 text-right text-[16.5px] font-bold ${
                  active ? 'nav-item-3d-active' : 'nav-item-3d'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <span className="icon-badge flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-150 group-hover:scale-110">
                    <Icon className="h-6 w-6" strokeWidth={active ? 2.2 : 1.95} />
                  </span>
                  <span className="truncate">{label}</span>
                </div>

                {badge !== null && (
                  <span
                    className={`shrink-0 font-mono text-[13px] font-bold tabular-nums ${
                      badge.warn ? 'text-warn-ink' : 'text-ink-muted'
                    }`}
                  >
                    {badge.text}
                  </span>
                )}
              </button>
            );
          })}

          <div className="mt-2 border-t border-line/70 pt-2.5">
            <ElectronicBookButton variant="sidebar" onNavigateExternal={onClose} />
          </div>
        </nav>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-3.5 text-[13.5px] font-semibold text-ink-muted">
          <span className="truncate">
            {currentUsername ? `المستخدم: ${currentUsername}` : 'الوضع المحلي'}
          </span>
          {onLogout && currentUsername && (
            <button
              type="button"
              onClick={onLogout}
              title="تسجيل الخروج"
              aria-label="تسجيل الخروج"
              className="icon-btn-tactile flex h-9 w-9 items-center justify-center rounded-xl"
            >
              <LogOut className="h-5 w-5" />
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
