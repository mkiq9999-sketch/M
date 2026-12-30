import { useEffect, useState } from 'react';
import {
  BookOpen,
  BrainCircuit,
  CalendarDays,
  CalendarOff,
  Check,
  ChevronDown,
  ClipboardList,
  Database,
  FileCheck2,
  FileSearch,
  FileText,
  FolderOpen,
  LayoutTemplate,
  LogOut,
  MessageSquare,
  Palette,
  Settings,
  ShieldCheck,
  Sparkles,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import type { ActiveView, WorkspaceTask } from '../types';
import { AnalogClock } from './AnalogClock';
import { ElectronicBookButton } from './ElectronicBookButton';

interface SidebarProps {
  activeView: ActiveView;
  activeWorkspaceTask?: WorkspaceTask;
  onSelectView: (view: ActiveView) => void;
  onSelectWorkspaceTask?: (task: WorkspaceTask) => void;
  isOpen: boolean;
  onClose: () => void;
  memoryCount: number;
  reviewStaffCount: number;
  staffCount: number;
  logCount: number;
  clockOffsetMs?: number;
  currentUsername?: string | null;
  onLogout?: () => void;
  showSidebarClock?: boolean;
  showNavCounts?: boolean;
}

interface NavItemDef {
  id: ActiveView;
  label: string;
  icon: typeof MessageSquare;
  badgeKey?: 'staff' | 'log';
}

const PRIMARY_ITEMS: NavItemDef[] = [
  { id: 'compose', label: 'مساحة العمل', icon: MessageSquare },
  { id: 'log', label: 'السجل', icon: ClipboardList, badgeKey: 'log' },
];

const MANAGEMENT_ITEMS: NavItemDef[] = [
  { id: 'staff', label: 'إدارة البيانات', icon: Database, badgeKey: 'staff' },
  { id: 'theme', label: 'تخصيص المظهر', icon: Palette },
  { id: 'settings', label: 'الإعدادات', icon: Settings },
];

const TEMPLATE_VIEWS: ReadonlySet<ActiveView> = new Set([
  'bookTemplates',
  'templates',
  'knowledge',
  'memory',
]);

export function Sidebar({
  activeView,
  activeWorkspaceTask = 'assistant',
  onSelectView,
  onSelectWorkspaceTask,
  isOpen,
  onClose,
  reviewStaffCount,
  staffCount,
  logCount,
  clockOffsetMs = 0,
  currentUsername,
  onLogout,
  showSidebarClock = false,
  showNavCounts = true,
}: SidebarProps) {
  const [correspondenceOpen, setCorrespondenceOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(() =>
    TEMPLATE_VIEWS.has(activeView),
  );

  useEffect(() => {
    if (TEMPLATE_VIEWS.has(activeView)) {
      setTemplatesOpen(true);
    }
  }, [activeView]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  function getBadge(key?: 'staff' | 'log') {
    if (!showNavCounts) return null;
    if (key === 'staff') {
      if (reviewStaffCount > 0) {
        return { text: `${staffCount} · ${reviewStaffCount}`, warn: true };
      }
      return staffCount > 0 ? { text: String(staffCount), warn: false } : null;
    }
    if (key === 'log' && logCount > 0) {
      return { text: String(logCount), warn: false };
    }
    return null;
  }

  function handlePickWorkspaceTask(task: WorkspaceTask) {
    if (onSelectWorkspaceTask) {
      onSelectWorkspaceTask(task);
    } else {
      onSelectView('compose');
    }
    onClose();
  }

  const correspondenceItems: Array<{
    id: string;
    label: string;
    icon: typeof Sparkles;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'assistant',
      label: 'المساعد والكتابة',
      icon: Sparkles,
      active: activeView === 'compose' && activeWorkspaceTask === 'assistant',
      onClick: () => handlePickWorkspaceTask('assistant'),
    },
    {
      id: 'daily_position',
      label: 'الموقف اليومي',
      icon: CalendarDays,
      active: activeView === 'compose' && activeWorkspaceTask === 'daily_position',
      onClick: () => handlePickWorkspaceTask('daily_position'),
    },
    {
      id: 'leaves',
      label: 'الإجازات',
      icon: CalendarOff,
      active:
        activeView === 'leaves' ||
        (activeView === 'compose' && activeWorkspaceTask === 'leaves'),
      onClick: () => handlePickWorkspaceTask('leaves'),
    },
    {
      id: 'mobashara',
      label: 'المباشرة والانفكاك',
      icon: UserCheck,
      active: activeView === 'compose' && activeWorkspaceTask === 'mobashara',
      onClick: () => handlePickWorkspaceTask('mobashara'),
    },
    {
      id: 'dispatch',
      label: 'الإيفادات',
      icon: Truck,
      active: activeView === 'compose' && activeWorkspaceTask === 'dispatch',
      onClick: () => handlePickWorkspaceTask('dispatch'),
    },
    {
      id: 'outgoing_action',
      label: 'عمل صادر',
      icon: FileSearch,
      active:
        activeView === 'outgoingAction' ||
        (activeView === 'compose' && activeWorkspaceTask === 'outgoing_action'),
      onClick: () => handlePickWorkspaceTask('outgoing_action'),
    },
    {
      id: 'endorsements',
      label: 'التأييدات',
      icon: FileCheck2,
      active: activeView === 'compose' && activeWorkspaceTask === 'endorsements',
      onClick: () => handlePickWorkspaceTask('endorsements'),
    },
    {
      id: 'log',
      label: 'سجل المراسلات',
      icon: ClipboardList,
      active: activeView === 'log',
      onClick: () => {
        onSelectView('log');
        onClose();
      },
    },
  ];

  const templatesItems: Array<{
    id: ActiveView;
    label: string;
    icon: typeof LayoutTemplate;
  }> = [
    { id: 'bookTemplates', label: 'قوالب الكتب', icon: LayoutTemplate },
    { id: 'templates', label: 'النماذج الإدارية', icon: FolderOpen },
    { id: 'knowledge', label: 'المراجع والقواعد', icon: BookOpen },
    { id: 'memory', label: 'ذاكرة الصياغة', icon: BrainCircuit },
  ];

  return (
    <>
      {isOpen && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] md:hidden"
        />
      )}

      <aside
        aria-label="القائمة الرئيسية"
        className={`sidebar-3d fixed top-0 bottom-0 right-0 z-50 flex w-[280px] max-w-[85vw] flex-col transition-transform duration-200 ease-out md:static md:z-auto md:w-[var(--sidebar-width)] md:max-w-none md:translate-x-0 ${
          isOpen ? 'translate-x-0 shadow-xl md:shadow-none' : 'translate-x-full md:translate-x-0'
        }`}
      >
        {/* Brand Header (clickable home return) */}
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-4">
          <button
            type="button"
            onClick={() => {
              onSelectView('compose');
              onClose();
            }}
            className="flex min-w-0 items-center gap-3 rounded-lg py-1 text-right transition-opacity hover:opacity-85"
          >
            <span className="logo-badge-3d flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
              <ShieldCheck className="h-[22px] w-[22px]" strokeWidth={2.4} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[17px] font-bold leading-tight text-rock">
                سَديد
              </span>
              <span className="block truncate text-[12px] font-semibold text-ink-muted">
                دار القرآن الكريم
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="icon-btn-tactile flex h-10 w-10 items-center justify-center rounded-xl md:hidden"
            aria-label="إغلاق القائمة"
          >
            <X className="h-5 w-5" strokeWidth={2.4} />
          </button>
        </div>

        {/* Optional Baghdad Clock */}
        {showSidebarClock && <AnalogClock clockOffsetMs={clockOffsetMs} />}

        {/* Grouped Navigation */}
        <nav aria-label="تنقل القائمة" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {/* الأساسي */}
          <div className="space-y-1.5">
            <div className="px-3 pb-1 text-[12px] font-bold text-ink-muted/85">
              الأساسي
            </div>
            {PRIMARY_ITEMS.map(({ id, label, icon: Icon, badgeKey }) => {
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
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-right text-[14.5px] ${
                    active ? 'nav-item-3d-active' : 'nav-item-3d font-semibold'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-[21px] w-[21px] shrink-0 ${
                        active ? 'text-accent' : 'text-ink-muted'
                      }`}
                      strokeWidth={2.35}
                    />
                    <span className="truncate">{label}</span>
                  </span>

                  {badge !== null && (
                    <span
                      className={`shrink-0 font-mono text-[12.5px] tabular-nums ${
                        badge.warn ? 'font-bold text-warn-ink' : 'font-semibold text-ink-muted'
                      }`}
                    >
                      {badge.text}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* المراسلات والنماذج (Expandable Sidebar Dropdown Menus) */}
          <div className="space-y-2 border-t border-line/70 pt-3">
            <div className="px-3 pb-0.5 text-[12px] font-bold text-ink-muted/85">
              المراسلات والنماذج
            </div>

            {/* 1. المراسلات */}
            <div className="space-y-1">
              <button
                type="button"
                data-testid="sidebar-correspondence-menu-btn"
                aria-expanded={correspondenceOpen}
                onClick={() => setCorrespondenceOpen((prev) => !prev)}
                className={`flex min-h-11 w-full items-center justify-between gap-2 px-2.5 py-2 text-right text-[14.5px] font-bold ${
                  correspondenceOpen ? 'nav-item-3d-active' : 'nav-item-3d'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="icon-badge flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
                    <FileText className="h-[19px] w-[19px]" strokeWidth={2.35} />
                  </span>
                  <span className="truncate">المراسلات</span>
                </span>
                <ChevronDown
                  className={`h-[18px] w-[18px] shrink-0 transition-transform duration-150 ${
                    correspondenceOpen ? 'rotate-180 text-accent' : 'text-ink-muted'
                  }`}
                  strokeWidth={2.4}
                />
              </button>

              {correspondenceOpen && (
                <div
                  role="menu"
                  aria-label="قائمة المراسلات"
                  className="mr-3 space-y-1 border-r-2 border-line/75 pr-2.5 pt-1"
                >
                  {correspondenceItems.map((item) => {
                    const ItemIcon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        onClick={item.onClick}
                        className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-right text-[13.5px] transition-all ${
                          item.active
                            ? 'nav-item-3d-active'
                            : 'nav-item-3d font-semibold'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <ItemIcon
                            className={`h-[19px] w-[19px] shrink-0 ${
                              item.active ? 'text-accent' : 'text-ink-muted'
                            }`}
                            strokeWidth={2.35}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.active && (
                          <Check className="h-4 w-4 shrink-0 text-accent" strokeWidth={2.6} />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. النماذج */}
            <div className="space-y-1">
              <button
                type="button"
                data-testid="sidebar-templates-menu-btn"
                aria-expanded={templatesOpen}
                onClick={() => setTemplatesOpen((prev) => !prev)}
                className={`flex min-h-11 w-full items-center justify-between gap-2 px-2.5 py-2 text-right text-[14.5px] font-bold ${
                  templatesOpen || TEMPLATE_VIEWS.has(activeView)
                    ? 'nav-item-3d-active'
                    : 'nav-item-3d'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="icon-badge flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
                    <LayoutTemplate className="h-[19px] w-[19px]" strokeWidth={2.35} />
                  </span>
                  <span className="truncate">النماذج</span>
                </span>
                <ChevronDown
                  className={`h-[18px] w-[18px] shrink-0 transition-transform duration-150 ${
                    templatesOpen ? 'rotate-180 text-accent' : 'text-ink-muted'
                  }`}
                  strokeWidth={2.4}
                />
              </button>

              {templatesOpen && (
                <div
                  role="menu"
                  aria-label="قائمة النماذج والمراجع"
                  className="mr-3 space-y-1 border-r-2 border-line/75 pr-2.5 pt-1"
                >
                  {templatesItems.map((item) => {
                    const ItemIcon = item.icon;
                    const active = activeView === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onSelectView(item.id);
                          onClose();
                        }}
                        className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-right text-[13.5px] transition-all ${
                          active ? 'nav-item-3d-active' : 'nav-item-3d font-semibold'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <ItemIcon
                            className={`h-[19px] w-[19px] shrink-0 ${
                              active ? 'text-accent' : 'text-ink-muted'
                            }`}
                            strokeWidth={2.35}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {active && (
                          <Check className="h-4 w-4 shrink-0 text-accent" strokeWidth={2.6} />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* الإدارة والتخصيص */}
          <div className="space-y-1.5 border-t border-line/70 pt-3">
            <div className="px-3 pb-1 text-[12px] font-bold text-ink-muted/85">
              الإدارة والتخصيص
            </div>
            {MANAGEMENT_ITEMS.map(({ id, label, icon: Icon, badgeKey }) => {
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
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-right text-[14.5px] ${
                    active ? 'nav-item-3d-active' : 'nav-item-3d font-semibold'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-[21px] w-[21px] shrink-0 ${
                        active ? 'text-accent' : 'text-ink-muted'
                      }`}
                      strokeWidth={2.35}
                    />
                    <span className="truncate">{label}</span>
                  </span>

                  {badge !== null && (
                    <span
                      className={`shrink-0 font-mono text-[12.5px] tabular-nums ${
                        badge.warn ? 'font-bold text-warn-ink' : 'font-semibold text-ink-muted'
                      }`}
                    >
                      {badge.text}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* External electronic book tool */}
          <div className="border-t border-line pt-3">
            <ElectronicBookButton variant="sidebar" onNavigateExternal={onClose} />
          </div>
        </nav>

        {/* User Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line px-4 py-3 text-[13.5px] font-semibold text-ink-muted">
          <span className="truncate text-ink">
            {currentUsername || 'المستخدم المحلي'}
          </span>
          {onLogout && currentUsername && (
            <button
              type="button"
              onClick={onLogout}
              title="تسجيل الخروج"
              aria-label="تسجيل الخروج"
              className="icon-btn-tactile flex h-9 w-9 shrink-0 items-center justify-center rounded-xl hover:text-danger-ink"
            >
              <LogOut className="h-[19px] w-[19px]" strokeWidth={2.35} />
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
