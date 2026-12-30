import { useEffect, useState } from 'react';
import { Menu, Moon, Palette, Settings, Sun } from 'lucide-react';
import type { ActiveView } from '../types';
import { HeaderShareInstallButton } from './HeaderShareInstallButton';

interface HeaderProps {
  activeView: ActiveView;
  onOpenSidebar: () => void;
  onSelectView: (view: ActiveView) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const VIEW_TITLES: Record<ActiveView, string> = {
  compose: 'مساحة العمل',
  leaves: 'الإجازات',
  outgoingAction: 'عمل صادر',
  bookTemplates: 'قوالب الكتب',
  staff: 'إدارة البيانات',
  memory: 'الذاكرة',
  templates: 'النماذج',
  knowledge: 'المراجع',
  log: 'السجل',
  theme: 'تخصيص المظهر',
  settings: 'الإعدادات',
};

export function Header({
  activeView,
  onOpenSidebar,
  onSelectView,
  isDark,
  onToggleTheme,
}: HeaderProps) {
  const [clockText, setClockText] = useState('');

  useEffect(() => {
    const update = () => {
      try {
        setClockText(
          new Date().toLocaleTimeString('ar-IQ', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'Asia/Baghdad',
          }),
        );
      } catch {
        setClockText('');
      }
    };
    update();
    const id = window.setInterval(update, 30000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <header className="no-print sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface/95 px-4 backdrop-blur-sm sm:px-6">
      {/* Right side: menu toggle + concise title */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="icon-btn-tactile flex h-10 w-10 shrink-0 items-center justify-center rounded-xl md:hidden"
          aria-label="فتح القائمة الجانبية"
        >
          <Menu className="h-[22px] w-[22px]" strokeWidth={2.4} />
        </button>

        <div className="flex min-w-0 items-baseline gap-2.5">
          <h2 className="truncate text-[18px] font-bold text-rock sm:text-[19.5px]">
            {VIEW_TITLES[activeView] || 'مساحة العمل'}
          </h2>
          {clockText && (
            <span className="secondary-hint hidden shrink-0 font-mono text-[12.5px] text-ink-muted tabular-nums sm:inline">
              {clockText}
            </span>
          )}
        </div>

        <HeaderShareInstallButton />
      </div>

      {/* Left side actions (kept at top) */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => onSelectView('theme')}
          title="تخصيص المظهر"
          aria-label="تخصيص المظهر"
          aria-current={activeView === 'theme' ? 'page' : undefined}
          className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all ${
            activeView === 'theme'
              ? 'nav-item-3d-active'
              : 'icon-btn-tactile'
          }`}
        >
          <Palette className="h-[21px] w-[21px]" strokeWidth={2.35} />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={isDark ? 'الوضع النهاري' : 'الوضع الليلي'}
          aria-label={isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
          className="icon-btn-tactile flex h-10 w-10 items-center justify-center rounded-xl"
        >
          {isDark ? (
            <Sun className="h-[21px] w-[21px]" strokeWidth={2.35} />
          ) : (
            <Moon className="h-[21px] w-[21px]" strokeWidth={2.35} />
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectView('settings')}
          title="الإعدادات"
          aria-label="الإعدادات"
          aria-current={activeView === 'settings' ? 'page' : undefined}
          className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all ${
            activeView === 'settings'
              ? 'nav-item-3d-active'
              : 'icon-btn-tactile'
          }`}
        >
          <Settings className="h-[21px] w-[21px]" strokeWidth={2.35} />
        </button>
      </div>
    </header>
  );
}
