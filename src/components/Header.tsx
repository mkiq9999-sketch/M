import { useEffect, useState } from 'react';
import { Menu, Sun, Moon, User, Palette } from 'lucide-react';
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
  compose: 'مساحة العمل والمحادثة الإدارية',
  leaves: 'قسم الإجازات',
  outgoingAction: 'قسم عمل صادر',
  bookTemplates: 'قوالب الكتب الديناميكية',
  staff: 'إدارة البيانات (المنتسبون والمراجع وعجلات القسم)',
  memory: 'الذاكرة الذكية',
  templates: 'القوالب الإدارية',
  knowledge: 'قاعدة المعرفة',
  log: 'السجل المحفوظ',
  theme: 'تخصيص المظهر',
  settings: 'الإعدادات وتخصيص المظهر',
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
    <header className="no-print sticky top-0 z-30 flex h-[80px] shrink-0 items-center justify-between border-b-2 border-line bg-surface/95 px-5 backdrop-blur-md sm:px-8">
      {/* Right side: Hamburger toggle + View title + Share/PWA button */}
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="btn-secondary flex h-12 w-12 items-center justify-center md:hidden"
          aria-label="فتح القائمة الجانبية"
        >
          <Menu className="h-6 w-6" strokeWidth={2.1} />
        </button>

        <div className="flex flex-col">
          <div className="flex items-center gap-2.5">
            <span className="text-[19px] font-bold text-rock sm:text-[22px]">
              {VIEW_TITLES[activeView] || 'مساحة العمل'}
            </span>
            <HeaderShareInstallButton />
          </div>
          <span className="text-[13px] font-medium text-ink-muted">
            سَديد — المساعد الإداري الذكي
            {clockText ? ` · ${clockText}` : ''}
          </span>
        </div>
      </div>

      {/* Left side actions */}
      <div className="flex items-center gap-2.5 sm:gap-3">
        <button
          type="button"
          onClick={() => onSelectView('settings')}
          title="تخصيص المظهر والإعدادات"
          aria-label="تخصيص المظهر والإعدادات"
          className="btn-secondary flex h-12 w-12 items-center justify-center"
        >
          <Palette className="h-6 w-6" strokeWidth={2} />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={isDark ? 'الوضع النهاري' : 'الوضع الليلي'}
          aria-label={isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
          className="btn-secondary flex h-12 w-12 items-center justify-center"
        >
          {isDark ? (
            <Sun className="h-6 w-6" strokeWidth={2} />
          ) : (
            <Moon className="h-6 w-6" strokeWidth={2} />
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectView('settings')}
          title="الإعدادات"
          aria-label="الإعدادات"
          className="btn-secondary flex h-12 w-12 items-center justify-center"
        >
          <User className="h-6 w-6" strokeWidth={2} />
        </button>
      </div>
    </header>
  );
}
