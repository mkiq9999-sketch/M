import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseStaffList } from './lib/retrieval';
import { analyzeStaffDirectory } from './lib/staffParser';
import type { StaffConfirmResult } from './components/StaffDirectoryView';
import type { BaghdadNow } from './lib/baghdadTime';
import {
  createPendingSuggestion,
  createPreSqliteMigrationBackup,
  loadCustomNames,
  loadMemory,
  MAX_RULES,
  saveCustomNames,
  saveMemory,
} from './lib/memory';
import {
  appendHistoryItem,
  clearHistory,
  deleteHistoryItem,
  loadHistory,
  loadHistoryBackup,
  saveHistory,
} from './lib/historyStore';
import {
  extractPrivateStaffDelta,
  mergeHistoryRecordsSafe,
  mergeMemoryStoresSafe,
} from './lib/userSync';
import {
  applyCustomThemeToDocument,
  DEFAULT_THEME_CONFIG,
  loadCustomTheme,
  resetCustomThemeStorage,
  sanitizeThemeConfig,
  saveCustomTheme,
} from './lib/theme';
import { loadProcessingMode, saveProcessingMode } from './lib/manualPrompt';
import { proofreadArabicOutput } from './lib/arabicProofreader';
import { runCentralVerificationGate } from './lib/verificationGate';
import {
  BOOK_TEMPLATE_DEFAULT_CATEGORIES,
  type ActiveView,
  type AuthStatus,
  type CorrectionRecord,
  type CustomThemeConfig,
  type DynamicBookTemplate,
  type GeneratedLetterRecord,
  type HistoryMessage,
  type HistoryRecord,
  type StaffAuditEntry,
  type StaffEntry,
  type MemoryStore,
  type ProcessingMode,
  type QuickActionId,
  type RuleRecord,
  type TemplateFieldValue,
  type VehicleRecord,
  type WorkspaceTask,
} from './types';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { ThreeRectanglesWorkspace } from './components/ThreeRectanglesWorkspace';
import { BookTemplatesView } from './components/BookTemplatesView';
import { MemoryView } from './components/MemoryView';
import { StaffDirectoryView } from './components/StaffDirectoryView';
import { UsageLogView } from './components/UsageLogView';
import { TemplatesView } from './components/TemplatesView';
import { KnowledgeView } from './components/KnowledgeView';
import { SettingsView } from './components/SettingsView';
import { ThemeCustomizerView, type ThemeSyncStatus } from './components/ThemeCustomizerView';
import { LockScreen } from './components/LockScreen';
import { OfflineBanner } from './components/OfflineBanner';
import { LeavesView } from './components/LeavesView';
import { OutgoingActionView } from './components/OutgoingActionView';
import { ElectronicBookProvider } from './components/ElectronicBookContext';

const FALLBACK_AUTH_LIMITS = {
  minUsernameLen: 2,
  minOwnerPinLen: 12,
  minOwnerInitialPasswordLen: 12,
  minStandardPasswordLen: 8,
};

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('compose');
  const [workspaceTask, setWorkspaceTask] = useState<WorkspaceTask>('assistant');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Full customizable theme persisted per user in localStorage + SQLite
  const [themeConfig, setThemeConfig] = useState<CustomThemeConfig>(() =>
    loadCustomTheme(),
  );
  const [themeSyncStatus, setThemeSyncStatus] = useState<ThemeSyncStatus>('local');
  const [processingMode, setProcessingMode] = useState<ProcessingMode>(() =>
    loadProcessingMode(),
  );

  // Auth status & in-memory Bearer token (intentionally NOT stored in localStorage)
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);

  const userKey = authStatus?.user?.id || 'local';

  // Per-user memory & 30-item capped history
  const [memory, setMemory] = useState<MemoryStore>(() => loadMemory('local').memory);
  const [memoryPersistent, setMemoryPersistent] = useState<boolean>(
    () => loadMemory('local').persistent,
  );
  const [historyRecords, setHistoryRecords] = useState<HistoryRecord[]>(() =>
    loadHistory('local'),
  );
  const [storageNotice, setStorageNotice] = useState('');

  const [rawNames, setRawNames] = useState<string>(() =>
    loadCustomNames(''),
  );

  const [originalText, setOriginalText] = useState('');
  const [correctedText, setCorrectedText] = useState('');
  const [summaryText, setSummaryText] = useState('');
  const [isGeneralQuestion, setIsGeneralQuestion] = useState(false);
  const [chatHistory, setChatHistory] = useState<HistoryMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [assistantWarnings, setAssistantWarnings] = useState<string[]>([]);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const clockOffsetRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  // Dynamic Book Templates & Generated Letters Store state
  const [bookTemplates, setBookTemplates] = useState<DynamicBookTemplate[]>([]);
  const [bookCategories, setBookCategories] = useState<string[]>([
    ...BOOK_TEMPLATE_DEFAULT_CATEGORIES,
  ]);
  const [generatedLetters, setGeneratedLetters] = useState<GeneratedLetterRecord[]>([]);
  const [loadingBookTemplates, setLoadingBookTemplates] = useState(false);

  // Central Section Vehicles Registry state («عجلات القسم»)
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [vehicleCapabilities, setVehicleCapabilities] = useState<{
    canCreate: boolean;
    canUpdate: boolean;
    canDelete: boolean;
  }>({ canCreate: false, canUpdate: false, canDelete: false });
  const [staffSectionTarget, setStaffSectionTarget] = useState<'staff' | 'vehicles'>('staff');
  const [staffSectionNonce, setStaffSectionNonce] = useState(0);
  const [referenceStaffRawNames, setReferenceStaffRawNames] = useState('');
  const [staffUpdatedAt, setStaffUpdatedAt] = useState('');
  const [staffUpdatedByName, setStaffUpdatedByName] = useState('');
  const [staffAuditLog, setStaffAuditLog] = useState<StaffAuditEntry[]>([]);
  const [staffCapabilities, setStaffCapabilities] = useState<{
    canCreate: boolean;
    canUpdate: boolean;
    canDelete: boolean;
  }>({ canCreate: false, canUpdate: false, canDelete: false });
  const referenceStaffRef = useRef('');
  const staffSyncTimerRef = useRef<number | null>(null);
  const themeSyncTimerRef = useRef<number | null>(null);
  const memorySyncChainRef = useRef<Promise<void>>(Promise.resolve());

  // Abort any in-flight request or pending sync timers when the app unmounts
  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
      if (staffSyncTimerRef.current !== null) {
        window.clearTimeout(staffSyncTimerRef.current);
      }
      if (themeSyncTimerRef.current !== null) {
        window.clearTimeout(themeSyncTimerRef.current);
      }
    };
  }, []);

  // Apply custom theme CSS variables whenever themeConfig changes
  useEffect(() => {
    applyCustomThemeToDocument(themeConfig);
    saveCustomTheme(themeConfig, userKey);
  }, [themeConfig, userKey]);

  // Reload per-user memory, history & theme whenever active user changes
  useEffect(() => {
    const loaded = loadMemory(userKey);
    setMemory(loaded.memory);
    setMemoryPersistent(loaded.persistent);
    setHistoryRecords(loadHistory(userKey));
    setThemeConfig(loadCustomTheme(userKey));
    setThemeSyncStatus('local');
    setStorageNotice('');
  }, [userKey]);

  // Sync Baghdad clock from server
  useEffect(() => {
    let active = true;
    const syncClock = async () => {
      try {
        const res = await fetch('/api/time', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { serverEpochMs?: number };
        if (!active) return;
        if (typeof data.serverEpochMs === 'number') {
          const offset = data.serverEpochMs - Date.now();
          clockOffsetRef.current = offset;
          setClockOffsetMs(offset);
        }
      } catch {
        // Ignore transient clock sync failure
      }
    };

    void syncClock();
    const resync = window.setInterval(() => {
      void syncClock();
    }, 300000);

    return () => {
      active = false;
      window.clearInterval(resync);
    };
  }, []);

  // Fetch authentication status from server
  const refreshAuthStatus = useCallback(async (tokenOverride?: string | null) => {
    const activeToken = tokenOverride !== undefined ? tokenOverride : sessionToken;
    try {
      const headers: Record<string, string> = {};
      if (activeToken) {
        headers.Authorization = `Bearer ${activeToken}`;
      }
      const res = await fetch('/api/auth/status', {
        cache: 'no-store',
        headers,
      });
      if (!res.ok) return;
      const data = (await res.json()) as AuthStatus;
      setAuthStatus({
        ...data,
        limits: data.limits ?? FALLBACK_AUTH_LIMITS,
      });
    } catch {
      // Offline / unreachable: stay open in local mode
    }
  }, [sessionToken]);

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  const authHeaders = useCallback(
    (withJson = false): Record<string, string> => {
      const h: Record<string, string> = {};
      if (withJson) h['Content-Type'] = 'application/json';
      if (sessionToken) h.Authorization = `Bearer ${sessionToken}`;
      return h;
    },
    [sessionToken],
  );

  const loadBookTemplatesModule = useCallback(async () => {
    if (!authStatus?.authenticated || !authStatus.user?.id) return;
    const activeUserId = authStatus.user.id;
    setLoadingBookTemplates(true);
    try {
      const headers = authHeaders(false);
      const [tplRes, letRes, vehRes, staffRes, memRes, histRes, prefRes] = await Promise.all([
        fetch('/api/book-templates', { cache: 'no-store', headers }),
        fetch('/api/generated-letters', { cache: 'no-store', headers }),
        fetch('/api/vehicles', { cache: 'no-store', headers }),
        fetch('/api/staff', { cache: 'no-store', headers }),
        fetch('/api/memory', { cache: 'no-store', headers }),
        fetch('/api/history', { cache: 'no-store', headers }),
        fetch('/api/preferences', { cache: 'no-store', headers }),
      ]);
      if (
        tplRes.status === 401 ||
        letRes.status === 401 ||
        vehRes.status === 401 ||
        staffRes.status === 401 ||
        memRes.status === 401 ||
        histRes.status === 401
      ) {
        setSessionToken(null);
        await refreshAuthStatus(null);
        return;
      }
      if (tplRes.ok) {
        const data = (await tplRes.json()) as {
          categories?: string[];
          templates?: DynamicBookTemplate[];
        };
        if (Array.isArray(data.categories)) setBookCategories(data.categories);
        if (Array.isArray(data.templates)) setBookTemplates(data.templates);
      }
      if (letRes.ok) {
        const data = (await letRes.json()) as { letters?: GeneratedLetterRecord[] };
        if (Array.isArray(data.letters)) setGeneratedLetters(data.letters);
      }
      if (vehRes.ok) {
        const data = (await vehRes.json()) as {
          vehicles?: VehicleRecord[];
          canCreate?: boolean;
          canUpdate?: boolean;
          canDelete?: boolean;
        };
        if (Array.isArray(data.vehicles)) setVehicles(data.vehicles);
        setVehicleCapabilities({
          canCreate: Boolean(data.canCreate),
          canUpdate: Boolean(data.canUpdate),
          canDelete: Boolean(data.canDelete),
        });
      }

      // Snapshot localStorage BEFORE any merge/sync with SQLite
      const localMemUser = loadMemory(activeUserId).memory;
      const localMemGuest = loadMemory('local').memory;
      const localHistUser = loadHistory(activeUserId);
      const localHistGuest = loadHistory('local');
      const localCustomNames = loadCustomNames('');
      createPreSqliteMigrationBackup(activeUserId, {
        memoryUser: localMemUser,
        memoryLocal: localMemGuest,
        historyUser: localHistUser,
        historyLocal: localHistGuest,
        customNames: localCustomNames,
      });

      if (staffRes.ok) {
        const data = (await staffRes.json()) as {
          rawNames?: string;
          referenceRawNames?: string;
          referenceUpdatedAt?: string;
          referenceUpdatedByName?: string;
          auditLog?: StaffAuditEntry[];
          canCreateReference?: boolean;
          canUpdateReference?: boolean;
          canDeleteReference?: boolean;
          canEditReference?: boolean;
        };
        if (typeof data.referenceRawNames === 'string') {
          referenceStaffRef.current = data.referenceRawNames;
          setReferenceStaffRawNames(data.referenceRawNames);
        }
        if (typeof data.referenceUpdatedAt === 'string') {
          setStaffUpdatedAt(data.referenceUpdatedAt);
        }
        if (typeof data.referenceUpdatedByName === 'string') {
          setStaffUpdatedByName(data.referenceUpdatedByName);
        }
        if (Array.isArray(data.auditLog)) {
          setStaffAuditLog(data.auditLog);
        }
        setStaffCapabilities({
          canCreate: Boolean(data.canCreateReference ?? data.canEditReference),
          canUpdate: Boolean(data.canUpdateReference ?? data.canEditReference),
          canDelete: Boolean(data.canDeleteReference ?? data.canEditReference),
        });
        if (typeof data.rawNames === 'string') {
          setRawNames(data.rawNames);
          saveCustomNames(data.rawNames);
        }
      }

      if (memRes.ok) {
        const memData = (await memRes.json()) as { memory?: MemoryStore };
        const serverMem: MemoryStore = memData.memory ?? {
          corrections: [],
          rules: [],
          pendingSuggestions: [],
          conflicts: [],
        };
        const combinedLocalMem = mergeMemoryStoresSafe(localMemUser, localMemGuest).merged;
        const comparison = mergeMemoryStoresSafe(serverMem, combinedLocalMem, {
          maxRules: MAX_RULES,
        });

        let authoritativeMem = serverMem;
        if (comparison.changedFromServer) {
          const mergeRes = await fetch('/api/memory/merge', {
            method: 'POST',
            headers: authHeaders(true),
            body: JSON.stringify(combinedLocalMem),
          });
          if (mergeRes.ok) {
            const mergePayload = (await mergeRes.json()) as { memory?: MemoryStore };
            if (mergePayload.memory) authoritativeMem = mergePayload.memory;
          } else {
            authoritativeMem = comparison.merged;
          }
        }
        setMemory(authoritativeMem);
        setMemoryPersistent(saveMemory(authoritativeMem, activeUserId));
      }

      if (histRes.ok) {
        const histData = (await histRes.json()) as { records?: HistoryRecord[] };
        const serverHist = Array.isArray(histData.records) ? histData.records : [];
        const combinedLocalHist = mergeHistoryRecordsSafe(
          localHistUser,
          localHistGuest,
        ).merged;
        const comparison = mergeHistoryRecordsSafe(serverHist, combinedLocalHist);

        let authoritativeHist = serverHist;
        if (comparison.changedFromServer && combinedLocalHist.length > 0) {
          const mergeRes = await fetch('/api/history/merge', {
            method: 'POST',
            headers: authHeaders(true),
            body: JSON.stringify({ records: combinedLocalHist }),
          });
          if (mergeRes.ok) {
            const mergePayload = (await mergeRes.json()) as { records?: HistoryRecord[] };
            if (Array.isArray(mergePayload.records)) {
              authoritativeHist = mergePayload.records;
            }
          } else {
            authoritativeHist = comparison.merged;
          }
        }
        setHistoryRecords(authoritativeHist);
        saveHistory(activeUserId, authoritativeHist);
      }

      if (prefRes.ok) {
        const prefData = (await prefRes.json()) as { themeConfig?: unknown };
        if (prefData.themeConfig) {
          const clean = sanitizeThemeConfig(prefData.themeConfig);
          setThemeConfig(clean);
          saveCustomTheme(clean, activeUserId);
          setThemeSyncStatus('saved');
        }
      }
    } catch {
      // Keep UI responsive offline
    } finally {
      setLoadingBookTemplates(false);
    }
  }, [authHeaders, authStatus?.authenticated, authStatus?.user?.id, refreshAuthStatus]);

  useEffect(() => {
    void loadBookTemplatesModule();
  }, [loadBookTemplatesModule]);

  function handleAuthenticated(
    token: string,
    user: { id: string; username: string; role: 'owner' | 'standard' },
  ) {
    setSessionToken(token);
    setAuthStatus((prev) =>
      prev
        ? { ...prev, hasOwner: true, authenticated: true, user }
        : {
            lockEnabled: false,
            hasOwner: true,
            authenticated: true,
            user,
            allowedSyncEmails: [],
            limits: FALLBACK_AUTH_LIMITS,
          },
    );
    void refreshAuthStatus(token);
  }

  async function handleLogout() {
    try {
      if (sessionToken) {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
      }
    } catch {
      // ignore network error on logout
    }
    activeAbortRef.current?.abort();
    setSessionToken(null);
    setBookTemplates([]);
    setGeneratedLetters([]);
    setVehicles([]);
    setChatHistory([]);
    setOriginalText('');
    setCorrectedText('');
    setSummaryText('');
    setIsGeneralQuestion(false);
    setError('');
    await refreshAuthStatus(null);
  }

  const staffEntries = useMemo(() => parseStaffList(rawNames), [rawNames]);
  const reviewStaffCount = useMemo(
    () => staffEntries.filter((e) => e.needsReview).length,
    [staffEntries],
  );

  function persistMemory(next: MemoryStore): boolean {
    setMemory(next);
    const ok = saveMemory(next, userKey);
    setMemoryPersistent(ok);
    if (authStatus?.authenticated && sessionToken) {
      memorySyncChainRef.current = memorySyncChainRef.current.then(async () => {
        try {
          await fetch('/api/memory', {
            method: 'PUT',
            headers: authHeaders(true),
            body: JSON.stringify(next),
          });
        } catch {
          // Keep local copy safely when offline
        }
      });
    }
    return ok;
  }

  function persistThemeToServer(next: CustomThemeConfig) {
    if (!authStatus?.authenticated || !sessionToken) {
      setThemeSyncStatus('local');
      return;
    }
    setThemeSyncStatus('saving');
    if (themeSyncTimerRef.current !== null) {
      window.clearTimeout(themeSyncTimerRef.current);
    }
    themeSyncTimerRef.current = window.setTimeout(async () => {
      themeSyncTimerRef.current = null;
      try {
        const res = await fetch('/api/preferences', {
          method: 'PUT',
          headers: authHeaders(true),
          body: JSON.stringify({ themeConfig: next }),
        });
        setThemeSyncStatus(res.ok ? 'saved' : 'error');
      } catch {
        setThemeSyncStatus('error');
      }
    }, 450);
  }

  async function handleSaveThemeNow(next: CustomThemeConfig) {
    const clean = sanitizeThemeConfig(next);
    setThemeConfig(clean);
    saveCustomTheme(clean, userKey);
    if (themeSyncTimerRef.current !== null) {
      window.clearTimeout(themeSyncTimerRef.current);
      themeSyncTimerRef.current = null;
    }
    if (!authStatus?.authenticated || !sessionToken) {
      setThemeSyncStatus('local');
      return;
    }
    setThemeSyncStatus('saving');
    try {
      const res = await fetch('/api/preferences', {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify({ themeConfig: clean }),
      });
      setThemeSyncStatus(res.ok ? 'saved' : 'error');
    } catch {
      setThemeSyncStatus('error');
    }
  }

  function handleChangeTheme(next: CustomThemeConfig) {
    const clean = sanitizeThemeConfig(next);
    setThemeConfig(clean);
    persistThemeToServer(clean);
  }

  function handleToggleDarkMode() {
    const next: CustomThemeConfig = {
      ...themeConfig,
      isDark: !themeConfig.isDark,
      bgColor: '',
      textColor: '',
      fieldBgColor: '',
      fieldBorderColor: '',
      presetId: undefined,
    };
    setThemeConfig(next);
    persistThemeToServer(next);
  }

  function handleResetThemeDefaults() {
    resetCustomThemeStorage(userKey);
    const next = { ...DEFAULT_THEME_CONFIG };
    setThemeConfig(next);
    persistThemeToServer(next);
  }

  function handleChangeProcessingMode(mode: ProcessingMode) {
    setProcessingMode(mode);
    saveProcessingMode(mode);
  }

  function handleNamesChange(value: string) {
    setRawNames(value);
    saveCustomNames(value);

    if (!authStatus?.authenticated || !sessionToken) return;
    if (staffSyncTimerRef.current !== null) {
      window.clearTimeout(staffSyncTimerRef.current);
    }
    staffSyncTimerRef.current = window.setTimeout(async () => {
      staffSyncTimerRef.current = null;
      try {
        const isOwner = authStatus?.user?.role === 'owner';
        if (isOwner) {
          const cleanRefText = value.split(/\n# إضافات خاصة بالمستخدم\n/)[0].trim();
          if (!cleanRefText) return;
          const res = await fetch('/api/staff/reference', {
            method: 'PUT',
            headers: authHeaders(true),
            body: JSON.stringify({ rawNames: cleanRefText }),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              referenceRawNames?: string;
            };
            if (typeof data.referenceRawNames === 'string') {
              referenceStaffRef.current = data.referenceRawNames;
              setReferenceStaffRawNames(data.referenceRawNames);
            }
          }
        } else {
          const refText = referenceStaffRef.current || referenceStaffRawNames;
          const privateDelta = extractPrivateStaffDelta(value, refText);
          await fetch('/api/staff/private', {
            method: 'PUT',
            headers: authHeaders(true),
            body: JSON.stringify({ rawNames: privateDelta }),
          });
        }
      } catch {
        // Keep responsive offline
      }
    }, 650);
  }

  async function handleConfirmAndAdoptStaff(
    normalizedRaw: string,
  ): Promise<StaffConfirmResult> {
    if (staffSyncTimerRef.current !== null) {
      window.clearTimeout(staffSyncTimerRef.current);
      staffSyncTimerRef.current = null;
    }

    const stats = analyzeStaffDirectory(normalizedRaw);
    setRawNames(normalizedRaw);
    saveCustomNames(normalizedRaw);

    if (!authStatus?.authenticated || !sessionToken) {
      return {
        ok: true,
        confirmedCount: stats.confirmedCount,
        flaggedCount: stats.reviewCount,
        message: `تم توحيد واعتماد (${stats.confirmedCount}) منتسباً محلياً عبر جميع الأقسام. سجّل الدخول كمالك لمزامنتها في SQLite لجميع المستخدمين.${
          stats.reviewCount > 0 ? ` بقيت (${stats.reviewCount}) سجلات للمراجعة.` : ''
        }`,
      };
    }

    try {
      const isOwner = authStatus?.user?.role === 'owner';
      if (isOwner) {
        const cleanRefText = normalizedRaw
          .split(/\n# إضافات خاصة بالمستخدم\n/)[0]
          .trim();
        if (!cleanRefText) {
          return { ok: false, error: 'لا توجد بيانات منتسبين صالحة للاعتماد.' };
        }
        const res = await fetch('/api/staff/reference', {
          method: 'PUT',
          headers: authHeaders(true),
          body: JSON.stringify({ rawNames: cleanRefText }),
        });
        if (res.status === 401) {
          setSessionToken(null);
          await refreshAuthStatus(null);
          return { ok: false, error: 'انتهت جلسة الدخول؛ يرجى تسجيل الدخول مجدداً للاعتماد.' };
        }
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          return { ok: false, error: errData.error || 'تعذّر حفظ الدليل المرجعي في قاعدة البيانات.' };
        }
        const data = (await res.json()) as {
          rawNames?: string;
          referenceRawNames?: string;
          updatedAt?: string;
          updatedByName?: string;
          auditLog?: StaffAuditEntry[];
        };
        if (typeof data.referenceRawNames === 'string') {
          referenceStaffRef.current = data.referenceRawNames;
          setReferenceStaffRawNames(data.referenceRawNames);
        }
        if (typeof data.updatedAt === 'string') setStaffUpdatedAt(data.updatedAt);
        if (typeof data.updatedByName === 'string') setStaffUpdatedByName(data.updatedByName);
        if (Array.isArray(data.auditLog)) setStaffAuditLog(data.auditLog);
        if (typeof data.rawNames === 'string' && data.rawNames.trim()) {
          setRawNames(data.rawNames);
          saveCustomNames(data.rawNames);
        }
      } else {
        const refText = referenceStaffRef.current || referenceStaffRawNames;
        const privateDelta = extractPrivateStaffDelta(normalizedRaw, refText);
        const res = await fetch('/api/staff/private', {
          method: 'PUT',
          headers: authHeaders(true),
          body: JSON.stringify({ rawNames: privateDelta }),
        });
        if (res.status === 401) {
          setSessionToken(null);
          await refreshAuthStatus(null);
          return { ok: false, error: 'انتهت جلسة الدخول؛ يرجى تسجيل الدخول مجدداً.' };
        }
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          return { ok: false, error: errData.error || 'تعذّر حفظ الإضافات الخاصة في قاعدة البيانات.' };
        }
        const data = (await res.json()) as { rawNames?: string };
        if (typeof data.rawNames === 'string' && data.rawNames.trim()) {
          setRawNames(data.rawNames);
          saveCustomNames(data.rawNames);
        }
      }

      return {
        ok: true,
        confirmedCount: stats.confirmedCount,
        flaggedCount: stats.reviewCount,
      };
    } catch {
      return {
        ok: false,
        error: 'تعذّر الاتصال بالخادم؛ حُفظت التغييرات مؤقتاً على المتصفح فقط.',
      };
    }
  }

  function applyStaffMutationResponse(data: {
    rawNames?: string;
    referenceRawNames?: string;
    updatedAt?: string;
    updatedByName?: string;
    auditLog?: StaffAuditEntry[];
  }) {
    if (typeof data.referenceRawNames === 'string') {
      referenceStaffRef.current = data.referenceRawNames;
      setReferenceStaffRawNames(data.referenceRawNames);
    }
    if (typeof data.updatedAt === 'string') setStaffUpdatedAt(data.updatedAt);
    if (typeof data.updatedByName === 'string') setStaffUpdatedByName(data.updatedByName);
    if (Array.isArray(data.auditLog)) setStaffAuditLog(data.auditLog);
    if (typeof data.rawNames === 'string') {
      setRawNames(data.rawNames);
      saveCustomNames(data.rawNames);
    }
  }

  async function handleAddStaffMember(payload: {
    name: string;
    employeeId: string;
  }): Promise<{ ok: boolean; error?: string; member?: StaffEntry }> {
    if (!authStatus?.authenticated || !sessionToken) {
      return { ok: false, error: 'يجب تسجيل الدخول لحفظ التعديلات في قاعدة بيانات SQLite.' };
    }
    try {
      const res = await fetch('/api/staff/reference/members', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        setSessionToken(null);
        await refreshAuthStatus(null);
        return { ok: false, error: 'انتهت جلسة الدخول؛ يرجى تسجيل الدخول مجدداً.' };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        member?: StaffEntry;
        rawNames?: string;
        referenceRawNames?: string;
        updatedAt?: string;
        updatedByName?: string;
        auditLog?: StaffAuditEntry[];
      };
      if (!res.ok) {
        return { ok: false, error: data.error || 'تعذّرت إضافة المنتسب إلى الدليل المعتمد.' };
      }
      applyStaffMutationResponse(data);
      return { ok: true, member: data.member };
    } catch {
      return { ok: false, error: 'تعذّر الاتصال بالخادم لإضافة المنتسب.' };
    }
  }

  async function handleUpdateStaffMember(payload: {
    originalLineIndex: number;
    originalName: string;
    originalEmployeeId: string;
    name: string;
    employeeId: string;
  }): Promise<{ ok: boolean; error?: string; member?: StaffEntry }> {
    if (!authStatus?.authenticated || !sessionToken) {
      return { ok: false, error: 'يجب تسجيل الدخول لحفظ التعديلات في قاعدة بيانات SQLite.' };
    }
    try {
      const res = await fetch('/api/staff/reference/members', {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        setSessionToken(null);
        await refreshAuthStatus(null);
        return { ok: false, error: 'انتهت جلسة الدخول؛ يرجى تسجيل الدخول مجدداً.' };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        member?: StaffEntry;
        rawNames?: string;
        referenceRawNames?: string;
        updatedAt?: string;
        updatedByName?: string;
        auditLog?: StaffAuditEntry[];
      };
      if (!res.ok) {
        return { ok: false, error: data.error || 'تعذّر حفظ تعديل المنتسب في الدليل المعتمد.' };
      }
      applyStaffMutationResponse(data);
      return { ok: true, member: data.member };
    } catch {
      return { ok: false, error: 'تعذّر الاتصال بالخادم لتعديل المنتسب.' };
    }
  }

  async function handleDeleteStaffMember(payload: {
    lineIndex: number;
    name: string;
    employeeId: string;
  }): Promise<{ ok: boolean; error?: string }> {
    if (!authStatus?.authenticated || !sessionToken) {
      return { ok: false, error: 'يجب تسجيل الدخول لحذف السجل من قاعدة بيانات SQLite.' };
    }
    try {
      const res = await fetch('/api/staff/reference/members', {
        method: 'DELETE',
        headers: authHeaders(true),
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        setSessionToken(null);
        await refreshAuthStatus(null);
        return { ok: false, error: 'انتهت جلسة الدخول؛ يرجى تسجيل الدخول مجدداً.' };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        rawNames?: string;
        referenceRawNames?: string;
        updatedAt?: string;
        updatedByName?: string;
        auditLog?: StaffAuditEntry[];
      };
      if (!res.ok) {
        return { ok: false, error: data.error || 'تعذّر حذف السجل من الدليل المعتمد.' };
      }
      applyStaffMutationResponse(data);
      return { ok: true };
    } catch {
      return { ok: false, error: 'تعذّر الاتصال بالخادم لحذف المنتسب.' };
    }
  }

  async function handleResetDefaultNames() {
    if (staffSyncTimerRef.current !== null) {
      window.clearTimeout(staffSyncTimerRef.current);
      staffSyncTimerRef.current = null;
    }
    try {
      const res = await fetch('/api/staff', {
        cache: 'no-store',
        headers: authHeaders(false),
      });
      if (res.status === 401) {
        setSessionToken(null);
        await refreshAuthStatus(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        rawNames?: string;
        referenceRawNames?: string;
        referenceUpdatedAt?: string;
        referenceUpdatedByName?: string;
        auditLog?: StaffAuditEntry[];
      };
      if (typeof data.referenceRawNames === 'string') {
        referenceStaffRef.current = data.referenceRawNames;
        setReferenceStaffRawNames(data.referenceRawNames);
      }
      if (typeof data.referenceUpdatedAt === 'string') setStaffUpdatedAt(data.referenceUpdatedAt);
      if (typeof data.referenceUpdatedByName === 'string') {
        setStaffUpdatedByName(data.referenceUpdatedByName);
      }
      if (Array.isArray(data.auditLog)) setStaffAuditLog(data.auditLog);
      if (typeof data.rawNames === 'string' && data.rawNames.trim()) {
        setRawNames(data.rawNames);
        saveCustomNames(data.rawNames);
      }
    } catch {
      // Keep current list intact when offline
    }
  }

  // Dynamic Book Templates CRUD Handlers
  async function handleCreateBookTemplate(
    payload: Omit<
      DynamicBookTemplate,
      'id' | 'createdAt' | 'updatedAt' | 'lastUsedAt' | 'createdBy'
    >,
  ): Promise<DynamicBookTemplate | null> {
    try {
      const res = await fetch('/api/book-templates', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(payload),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        template?: DynamicBookTemplate;
        categories?: string[];
      };
      if (data.template) {
        setBookTemplates((prev) => [data.template!, ...prev]);
        if (Array.isArray(data.categories)) setBookCategories(data.categories);
        return data.template;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function handleUpdateBookTemplate(
    id: string,
    payload: Partial<DynamicBookTemplate>,
  ): Promise<DynamicBookTemplate | null> {
    try {
      const res = await fetch(`/api/book-templates/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify(payload),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        template?: DynamicBookTemplate;
        categories?: string[];
      };
      if (data.template) {
        setBookTemplates((prev) =>
          prev.map((t) => (t.id === id ? data.template! : t)),
        );
        if (Array.isArray(data.categories)) setBookCategories(data.categories);
        return data.template;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function handleDeleteBookTemplate(id: string): Promise<boolean> {
    try {
      const res = await fetch(`/api/book-templates/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(false),
      });
      if (!res.ok) return false;
      setBookTemplates((prev) => prev.filter((t) => t.id !== id));
      return true;
    } catch {
      return false;
    }
  }

  async function handleDuplicateBookTemplate(
    id: string,
  ): Promise<DynamicBookTemplate | null> {
    try {
      const res = await fetch(
        `/api/book-templates/${encodeURIComponent(id)}/duplicate`,
        {
          method: 'POST',
          headers: authHeaders(false),
        },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { template?: DynamicBookTemplate };
      if (data.template) {
        setBookTemplates((prev) => [data.template!, ...prev]);
        return data.template;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function handleToggleBookTemplate(
    id: string,
  ): Promise<DynamicBookTemplate | null> {
    try {
      const res = await fetch(
        `/api/book-templates/${encodeURIComponent(id)}/toggle`,
        {
          method: 'PATCH',
          headers: authHeaders(false),
        },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { template?: DynamicBookTemplate };
      if (data.template) {
        setBookTemplates((prev) =>
          prev.map((t) => (t.id === id ? data.template! : t)),
        );
        return data.template;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function handleToggleFavoriteBookTemplate(
    id: string,
  ): Promise<DynamicBookTemplate | null> {
    try {
      const res = await fetch(
        `/api/book-templates/${encodeURIComponent(id)}/favorite`,
        {
          method: 'PATCH',
          headers: authHeaders(false),
        },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { template?: DynamicBookTemplate };
      if (data.template) {
        setBookTemplates((prev) =>
          prev.map((t) => (t.id === id ? data.template! : t)),
        );
        return data.template;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function handleSaveGeneratedLetter(payload: {
    templateId: string;
    templateName: string;
    category: string;
    letterNumber?: string;
    staffNames: string[];
    finalText: string;
    values: Record<string, TemplateFieldValue>;
  }): Promise<GeneratedLetterRecord | null> {
    try {
      const res = await fetch('/api/generated-letters', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => null)) as { error?: string } | null;
        setStorageNotice(
          errPayload?.error || 'تعذّر حفظ الكتاب في السجل لوجود مخالفة في بوابة التحقق.',
        );
        return null;
      }
      const data = (await res.json()) as { letter?: GeneratedLetterRecord };
      if (data.letter) {
        setGeneratedLetters((prev) => [data.letter!, ...prev]);
        setBookTemplates((prev) =>
          prev.map((t) =>
            t.id === payload.templateId
              ? { ...t, lastUsedAt: data.letter!.createdAt }
              : t,
          ),
        );
        return data.letter;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function handleDeleteGeneratedLetter(id: string): Promise<boolean> {
    try {
      const res = await fetch(`/api/generated-letters/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(false),
      });
      if (!res.ok) return false;
      setGeneratedLetters((prev) => prev.filter((l) => l.id !== id));
      return true;
    } catch {
      return false;
    }
  }

  // Central Section Vehicles CRUD Handlers
  async function handleCreateVehicle(payload: {
    plateNumber: string;
    vehicleType: string;
    notes?: string;
  }): Promise<{ ok: boolean; error?: string; vehicle?: VehicleRecord }> {
    try {
      const res = await fetch('/api/vehicles', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { vehicle?: VehicleRecord; error?: string };
      if (!res.ok || !data.vehicle) {
        return { ok: false, error: data.error || 'تعذّر إضافة العجلة.' };
      }
      setVehicles((prev) => [data.vehicle!, ...prev]);
      return { ok: true, vehicle: data.vehicle };
    } catch {
      return { ok: false, error: 'تعذّر الاتصال بالخادم.' };
    }
  }

  async function handleUpdateVehicle(
    id: string,
    payload: { plateNumber: string; vehicleType: string; notes?: string },
  ): Promise<{ ok: boolean; error?: string; vehicle?: VehicleRecord }> {
    try {
      const res = await fetch(`/api/vehicles/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { vehicle?: VehicleRecord; error?: string };
      if (!res.ok || !data.vehicle) {
        return { ok: false, error: data.error || 'تعذّر تحديث العجلة.' };
      }
      setVehicles((prev) =>
        prev.map((v) => (v.id === id ? data.vehicle! : v)),
      );
      return { ok: true, vehicle: data.vehicle };
    } catch {
      return { ok: false, error: 'تعذّر الاتصال بالخادم.' };
    }
  }

  async function handleDeleteVehicle(
    id: string,
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch(`/api/vehicles/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(false),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        return {
          ok: false,
          error: data.error || 'تعذّر حذف العجلة من السجل.',
        };
      }
      setVehicles((prev) => prev.filter((v) => v.id !== id));
      return { ok: true };
    } catch {
      return { ok: false, error: 'تعذّر الاتصال بالخادم.' };
    }
  }

  function handleOpenVehiclesManager() {
    setStaffSectionTarget('vehicles');
    setStaffSectionNonce((n) => n + 1);
    setActiveView('staff');
  }

  // Memory v2: Pending suggestions, conflict detection, active/disabled/superseded rules
  function handleProposeRule(text: string, cat: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    const { suggestion, conflict } = createPendingSuggestion(
      trimmed,
      cat,
      memory.rules,
      'إضافة يدوية',
    );
    persistMemory({
      ...memory,
      pendingSuggestions: [...(memory.pendingSuggestions ?? []), suggestion],
      conflicts: conflict
        ? [...(memory.conflicts ?? []), conflict]
        : memory.conflicts ?? [],
    });
  }

  function handleApproveSuggestion(suggestionId: string) {
    const pending = memory.pendingSuggestions ?? [];
    const target = pending.find((s) => s.id === suggestionId);
    if (!target) return;
    if (memory.rules.length >= MAX_RULES) return;

    const newRule: RuleRecord = {
      id: 'R' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
      time: new Date().toISOString(),
      cat: target.cat || '*',
      text: target.text,
      status: 'active',
    };

    persistMemory({
      ...memory,
      rules: [...memory.rules, newRule],
      pendingSuggestions: pending.filter((s) => s.id !== suggestionId),
      conflicts: (memory.conflicts ?? []).map((cf) =>
        cf.candidateId === suggestionId
          ? { ...cf, resolved: true, resolution: 'keep_both' }
          : cf,
      ),
    });
  }

  function handleRejectSuggestion(suggestionId: string) {
    persistMemory({
      ...memory,
      pendingSuggestions: (memory.pendingSuggestions ?? []).filter(
        (s) => s.id !== suggestionId,
      ),
      conflicts: (memory.conflicts ?? []).map((cf) =>
        cf.candidateId === suggestionId
          ? { ...cf, resolved: true, resolution: 'keep_existing' }
          : cf,
      ),
    });
  }

  function handleToggleRuleStatus(ruleId: string, status: 'active' | 'disabled') {
    persistMemory({
      ...memory,
      rules: memory.rules.map((r) =>
        r.id === ruleId
          ? {
              ...r,
              status,
              ...(status === 'active' ? { supersededBy: undefined } : {}),
            }
          : r,
      ),
    });
  }

  function handleDeleteRule(id: string) {
    persistMemory({
      ...memory,
      rules: memory.rules.filter((r) => r.id !== id),
    });
  }

  function handleResolveConflict(
    conflictId: string,
    resolution: 'keep_existing' | 'replace_with_new' | 'keep_both',
  ) {
    const conflicts = memory.conflicts ?? [];
    const target = conflicts.find((c) => c.id === conflictId);
    if (!target || target.resolved) return;

    const pending = memory.pendingSuggestions ?? [];
    let nextRules = [...memory.rules];

    if (resolution === 'replace_with_new') {
      const newRuleId =
        'R' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
      const newRule: RuleRecord = {
        id: newRuleId,
        time: new Date().toISOString(),
        cat: target.cat || '*',
        text: target.candidateText,
        status: 'active',
      };
      nextRules = nextRules.map((r) =>
        r.id === target.existingRuleId
          ? { ...r, status: 'superseded', supersededBy: newRuleId }
          : r,
      );
      if (nextRules.length < MAX_RULES) {
        nextRules.push(newRule);
      }
    } else if (resolution === 'keep_both') {
      if (nextRules.length < MAX_RULES) {
        nextRules.push({
          id: 'R' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
          time: new Date().toISOString(),
          cat: target.cat || '*',
          text: target.candidateText,
          status: 'active',
        });
      }
    }

    persistMemory({
      ...memory,
      rules: nextRules,
      pendingSuggestions: pending.filter((s) => s.id !== target.candidateId),
      conflicts: conflicts.map((cf) =>
        cf.id === conflictId ? { ...cf, resolved: true, resolution } : cf,
      ),
    });
  }

  function handleDeleteCorrection(id: string) {
    persistMemory({
      ...memory,
      corrections: memory.corrections.filter((c) => c.id !== id),
    });
  }

  function handleImportMemory(incoming: Partial<MemoryStore>): {
    addedCorrections: number;
    addedRules: number;
  } {
    const existingCorrIds = new Set(memory.corrections.map((c) => c.id));
    const existingRuleIds = new Set(memory.rules.map((r) => r.id));

    const newCorrections = (
      Array.isArray(incoming.corrections) ? incoming.corrections : []
    ).filter(
      (c): c is CorrectionRecord =>
        Boolean(c && typeof c.id === 'string' && typeof c.right === 'string') &&
        !existingCorrIds.has(c.id),
    );

    const remainingRuleSlots = Math.max(0, MAX_RULES - memory.rules.length);
    const newRules = (Array.isArray(incoming.rules) ? incoming.rules : [])
      .filter(
        (r): r is RuleRecord =>
          Boolean(r && typeof r.id === 'string' && typeof r.text === 'string') &&
          !existingRuleIds.has(r.id),
      )
      .slice(0, remainingRuleSlots)
      .map((r) => ({ ...r, status: r.status ?? 'active' }));

    persistMemory({
      ...memory,
      corrections: [...memory.corrections, ...newCorrections],
      rules: [...memory.rules, ...newRules],
    });

    return {
      addedCorrections: newCorrections.length,
      addedRules: newRules.length,
    };
  }

  function handleClearMemory() {
    persistMemory({
      corrections: [],
      rules: [],
      pendingSuggestions: [],
      conflicts: [],
    });
  }

  function handleClearRectangles() {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    requestSeqRef.current += 1;
    setLoading(false);
    setOriginalText('');
    setCorrectedText('');
    setSummaryText('');
    setIsGeneralQuestion(false);
    setError('');
    setAssistantWarnings([]);
  }

  // History handlers (30-item cap, per-user SQLite + local cache, backup restore)
  function recordHistoryEntry(entry: Omit<HistoryRecord, 'id' | 'timestamp'>) {
    const item: HistoryRecord = {
      id: 'H' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      timestamp: new Date().toISOString(),
      ...entry,
    };
    const res = appendHistoryItem(userKey, historyRecords, item);
    if (res.ok) {
      setHistoryRecords(res.records);
      setStorageNotice('');
    } else {
      setStorageNotice(res.error || 'تعذّر حفظ السجل.');
    }
    if (authStatus?.authenticated && sessionToken) {
      void fetch('/api/history', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(item),
      }).catch(() => {
        // Offline cache already holds the record
      });
    }
  }

  function handleDeleteHistoryRecord(id: string) {
    const res = deleteHistoryItem(userKey, historyRecords, id);
    if (res.ok) {
      setHistoryRecords(res.records);
      setStorageNotice('');
    } else {
      setStorageNotice(res.error || 'تعذّر حذف العنصر.');
    }
    if (authStatus?.authenticated && sessionToken) {
      void fetch(`/api/history/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(false),
      }).catch(() => {
        // Ignore offline errors safely
      });
    }
  }

  function handleClearHistoryAll() {
    const res = clearHistory(userKey);
    if (res.ok) {
      setHistoryRecords([]);
      setStorageNotice('');
    } else {
      setStorageNotice(res.error || 'تعذّر مسح السجل.');
    }
    if (authStatus?.authenticated && sessionToken) {
      void fetch('/api/history', {
        method: 'DELETE',
        headers: authHeaders(false),
      }).catch(() => {
        // Ignore offline errors safely
      });
    }
  }

  function handleRestoreHistoryBackup() {
    const backup = loadHistoryBackup(userKey);
    if (backup.length === 0) {
      setStorageNotice('لا توجد نسخة احتياطية محفوظة لهذا المستخدم.');
      return;
    }
    const res = saveHistory(userKey, backup);
    if (res.ok) {
      setHistoryRecords(res.records);
      setStorageNotice('تمت استعادة السجل من النسخة الاحتياطية.');
    } else {
      setStorageNotice(res.error || 'تعذّرت استعادة النسخة الاحتياطية.');
    }
    if (authStatus?.authenticated && sessionToken) {
      void fetch('/api/history/merge', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ records: backup }),
      }).catch(() => {
        // Ignore offline errors safely
      });
    }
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

    // Cancel any previous in-flight request cleanly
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
        // Cancelled deliberately by user (e.g. Clear button or new submit)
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

  // Require authentication to match mandatory fail-closed server auth
  if (authStatus && !authStatus.authenticated) {
    return (
      <LockScreen
        authStatus={authStatus}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const activeRulesCount = memory.rules.filter(
    (r) => (r.status ?? 'active') === 'active',
  ).length;
  const pendingCount = (memory.pendingSuggestions ?? []).length;

  return (
    <ElectronicBookProvider>
      <div className="flex min-h-screen bg-transparent text-ink">
      {/* Collapsible 3D Tactile Sidebar */}
      <Sidebar
        activeView={activeView}
        activeWorkspaceTask={workspaceTask}
        onSelectView={setActiveView}
        onSelectWorkspaceTask={(task) => {
          setWorkspaceTask(task);
          setActiveView('compose');
        }}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        memoryCount={memory.corrections.length + activeRulesCount + pendingCount}
        reviewStaffCount={reviewStaffCount}
        staffCount={staffEntries.length}
        logCount={historyRecords.length}
        clockOffsetMs={clockOffsetMs}
        currentUsername={authStatus?.user?.username ?? null}
        onLogout={authStatus?.authenticated ? handleLogout : undefined}
        showSidebarClock={themeConfig.showSidebarClock}
        showNavCounts={themeConfig.showNavCounts}
      />

      {/* Main App Canvas */}
      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />

        <Header
          activeView={activeView}
          onOpenSidebar={() => setSidebarOpen(true)}
          onSelectView={setActiveView}
          isDark={themeConfig.isDark}
          onToggleTheme={handleToggleDarkMode}
        />

        <main
          className={`mx-auto w-full flex-1 px-4 py-5 sm:px-6 sm:py-7 ${
            themeConfig.contentWidth === 'narrow'
              ? 'max-w-5xl'
              : themeConfig.contentWidth === 'wide'
                ? 'max-w-full'
                : 'max-w-7xl'
          }`}
        >
          {activeView === 'compose' && (
            <ThreeRectanglesWorkspace
              workspaceTask={workspaceTask}
              onSelectWorkspaceTask={setWorkspaceTask}
              originalText={originalText}
              correctedText={correctedText}
              summaryText={summaryText}
              loading={loading}
              error={error}
              assistantWarnings={assistantWarnings}
              processingMode={processingMode}
              rawNames={rawNames}
              clockOffsetMs={clockOffsetMs}
              vehicles={vehicles}
              authHeaders={authHeaders}
              onRecordHistory={recordHistoryEntry}
              onOpenVehiclesManager={handleOpenVehiclesManager}
              onOriginalChange={(val) => {
                setOriginalText(val);
                if (error) setError('');
              }}
              onCorrectedChange={(val) => setCorrectedText(val)}
              onSummaryChange={(val) => setSummaryText(val)}
              onSubmit={handleSubmit}
              onManualApply={handleManualApply}
              onClear={handleClearRectangles}
            />
          )}

          {activeView === 'leaves' && (
            <LeavesView rawNames={rawNames} clockOffsetMs={clockOffsetMs} />
          )}

          {activeView === 'outgoingAction' && (
            <OutgoingActionView
              authHeaders={authHeaders}
              clockOffsetMs={clockOffsetMs}
              onRecordHistory={recordHistoryEntry}
            />
          )}

          {activeView === 'bookTemplates' && (
            <BookTemplatesView
              templates={bookTemplates}
              categories={bookCategories}
              generatedLetters={generatedLetters}
              rawNames={rawNames}
              loadingTemplates={loadingBookTemplates}
              onCreateTemplate={handleCreateBookTemplate}
              onUpdateTemplate={handleUpdateBookTemplate}
              onDeleteTemplate={handleDeleteBookTemplate}
              onDuplicateTemplate={handleDuplicateBookTemplate}
              onToggleTemplate={handleToggleBookTemplate}
              onToggleFavorite={handleToggleFavoriteBookTemplate}
              onSaveGeneratedLetter={handleSaveGeneratedLetter}
              onDeleteGeneratedLetter={handleDeleteGeneratedLetter}
            />
          )}

          {activeView === 'memory' && (
            <MemoryView
              memory={memory}
              persistent={memoryPersistent}
              onProposeRule={handleProposeRule}
              onApproveSuggestion={handleApproveSuggestion}
              onRejectSuggestion={handleRejectSuggestion}
              onToggleRuleStatus={handleToggleRuleStatus}
              onDeleteRule={handleDeleteRule}
              onResolveConflict={handleResolveConflict}
              onDeleteCorrection={handleDeleteCorrection}
              onImportMemory={handleImportMemory}
              onClearMemory={handleClearMemory}
            />
          )}

          {activeView === 'staff' && (
            <StaffDirectoryView
              rawNames={rawNames}
              onChangeNames={handleNamesChange}
              onConfirmAndAdopt={handleConfirmAndAdoptStaff}
              onAddStaffMember={handleAddStaffMember}
              onUpdateStaffMember={handleUpdateStaffMember}
              onDeleteStaffMember={handleDeleteStaffMember}
              staffUpdatedAt={staffUpdatedAt}
              staffUpdatedByName={staffUpdatedByName}
              staffAuditLog={staffAuditLog}
              canCreateStaff={authStatus?.user?.role === 'owner' || staffCapabilities.canCreate}
              canUpdateStaff={authStatus?.user?.role === 'owner' || staffCapabilities.canUpdate}
              canDeleteStaff={authStatus?.user?.role === 'owner' || staffCapabilities.canDelete}
              onResetDefault={handleResetDefaultNames}
              vehicles={vehicles}
              initialSection={staffSectionTarget}
              sectionNavNonce={staffSectionNonce}
              authHeaders={authHeaders}
              isOwner={authStatus?.user?.role === 'owner'}
              onCreateVehicle={handleCreateVehicle}
              onUpdateVehicle={handleUpdateVehicle}
              onDeleteVehicle={handleDeleteVehicle}
              canCreateVehicle={
                authStatus?.user?.role === 'owner' || vehicleCapabilities.canCreate
              }
              canUpdateVehicle={
                authStatus?.user?.role === 'owner' || vehicleCapabilities.canUpdate
              }
              canDeleteVehicle={
                authStatus?.user?.role === 'owner' || vehicleCapabilities.canDelete
              }
            />
          )}

          {activeView === 'templates' && (
            <TemplatesView
              authHeaders={authHeaders}
              onUseTemplate={(promptText) => {
                setOriginalText(promptText);
                setCorrectedText('');
                setSummaryText('');
                setIsGeneralQuestion(false);
                setActiveView('compose');
              }}
            />
          )}

          {activeView === 'knowledge' && <KnowledgeView />}

          {activeView === 'log' && (
            <UsageLogView
              records={historyRecords}
              onGoCompose={() => setActiveView('compose')}
              onReopenRecord={handleReopenHistoryRecord}
              onDeleteRecord={handleDeleteHistoryRecord}
              onClearAll={handleClearHistoryAll}
              onRestoreBackup={handleRestoreHistoryBackup}
              storageNotice={storageNotice}
            />
          )}

          {activeView === 'theme' && (
            <ThemeCustomizerView
              themeConfig={themeConfig}
              onChangeTheme={handleChangeTheme}
              onSaveThemeNow={handleSaveThemeNow}
              onResetDefaults={handleResetThemeDefaults}
              syncStatus={themeSyncStatus}
              currentUsername={authStatus?.user?.username ?? null}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              isDark={themeConfig.isDark}
              onToggleTheme={handleToggleDarkMode}
              themeConfig={themeConfig}
              onChangeTheme={handleChangeTheme}
              onResetThemeDefaults={handleResetThemeDefaults}
              onOpenTheme={() => setActiveView('theme')}
              processingMode={processingMode}
              onChangeProcessingMode={handleChangeProcessingMode}
              memory={memory}
              onImportMemory={handleImportMemory}
              authStatus={authStatus}
              sessionToken={sessionToken}
              onRefreshAuth={() => refreshAuthStatus()}
              onAuthenticated={handleAuthenticated}
            />
          )}
        </main>
      </div>
    </div>
    </ElectronicBookProvider>
  );
}
