import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  createPreSqliteMigrationBackup,
  loadCustomNames,
  loadMemory,
  MAX_RULES,
  purgeLocalMemoryStorage,
  saveMemory,
} from './lib/memory';
import {
  loadHistory,
  purgeLocalHistoryStorage,
  saveHistory,
} from './lib/historyStore';
import {
  mergeHistoryRecordsSafe,
  mergeMemoryStoresSafe,
} from './lib/userSync';
import { loadProcessingMode, saveProcessingMode } from './lib/manualPrompt';
import type {
  ActiveView,
  AuthStatus,
  DynamicBookTemplate,
  GeneratedLetterRecord,
  HistoryRecord,
  MemoryStore,
  ProcessingMode,
  StaffAuditEntry,
  VehicleRecord,
  WorkspaceTask,
} from './types';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { LockScreen } from './components/LockScreen';
import { OfflineBanner } from './components/OfflineBanner';
import { ElectronicBookProvider } from './components/ElectronicBookContext';
import { useMemoryAndHistory } from './hooks/useMemoryAndHistory';
import { useStaffAndVehicles } from './hooks/useStaffAndVehicles';
import { useBookTemplatesAndLetters } from './hooks/useBookTemplatesAndLetters';
import { useThemeSync } from './hooks/useThemeSync';
import { useWorkspaceAssistant } from './hooks/useWorkspaceAssistant';

const ThreeRectanglesWorkspace = lazy(() =>
  import('./components/ThreeRectanglesWorkspace').then((m) => ({
    default: m.ThreeRectanglesWorkspace,
  })),
);
const BookTemplatesView = lazy(() =>
  import('./components/BookTemplatesView').then((m) => ({
    default: m.BookTemplatesView,
  })),
);
const MemoryView = lazy(() =>
  import('./components/MemoryView').then((m) => ({
    default: m.MemoryView,
  })),
);
const StaffDirectoryView = lazy(() =>
  import('./components/StaffDirectoryView').then((m) => ({
    default: m.StaffDirectoryView,
  })),
);
const UsageLogView = lazy(() =>
  import('./components/UsageLogView').then((m) => ({
    default: m.UsageLogView,
  })),
);
const TemplatesView = lazy(() =>
  import('./components/TemplatesView').then((m) => ({
    default: m.TemplatesView,
  })),
);
const KnowledgeView = lazy(() =>
  import('./components/KnowledgeView').then((m) => ({
    default: m.KnowledgeView,
  })),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({
    default: m.SettingsView,
  })),
);
const ThemeCustomizerView = lazy(() =>
  import('./components/ThemeCustomizerView').then((m) => ({
    default: m.ThemeCustomizerView,
  })),
);
const LeavesView = lazy(() =>
  import('./components/LeavesView').then((m) => ({
    default: m.LeavesView,
  })),
);
const OutgoingActionView = lazy(() =>
  import('./components/OutgoingActionView').then((m) => ({
    default: m.OutgoingActionView,
  })),
);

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
  const [processingMode, setProcessingMode] = useState<ProcessingMode>(() =>
    loadProcessingMode(),
  );

  // Auth status & in-memory Bearer token (intentionally NOT stored in localStorage)
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const userKey = authStatus?.user?.id || 'local';

  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [staffSectionTarget, setStaffSectionTarget] = useState<'staff' | 'vehicles'>('staff');
  const [staffSectionNonce, setStaffSectionNonce] = useState(0);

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
          setClockOffsetMs(data.serverEpochMs - Date.now());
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

  const {
    themeConfig,
    themeSyncStatus,
    applyServerTheme,
    handleChangeTheme,
    handleSaveThemeNow,
    handleToggleDarkMode,
    handleResetThemeDefaults,
  } = useThemeSync({
    userKey,
    authStatus,
    sessionToken,
    authHeaders,
  });

  const {
    memory,
    setMemory,
    memoryPersistent,
    setMemoryPersistent,
    historyRecords,
    setHistoryRecords,
    storageNotice,
    resetMemoryAndHistoryForLogout,
    handleProposeRule,
    handleApproveSuggestion,
    handleRejectSuggestion,
    handleToggleRuleStatus,
    handleDeleteRule,
    handleResolveConflict,
    handleDeleteCorrection,
    handleImportMemory,
    handleClearMemory,
    recordHistoryEntry,
    handleDeleteHistoryRecord,
    handleClearHistoryAll,
    handleRestoreHistoryBackup,
  } = useMemoryAndHistory({
    userKey,
    authStatus,
    sessionToken,
    authHeaders,
  });

  const {
    rawNames,
    staffEntries,
    reviewStaffCount,
    staffUpdatedAt,
    staffUpdatedByName,
    staffAuditLog,
    staffCapabilities,
    vehicles,
    setVehicles,
    vehicleCapabilities,
    setVehicleCapabilities,
    applyInitialStaffFetch,
    resetStaffAndVehiclesForLogout,
    handleNamesChange,
    handleConfirmAndAdoptStaff,
    handleAddStaffMember,
    handleUpdateStaffMember,
    handleDeleteStaffMember,
    handleResetDefaultNames,
    handleCreateVehicle,
    handleUpdateVehicle,
    handleDeleteVehicle,
  } = useStaffAndVehicles({
    userKey,
    authStatus,
    sessionToken,
    setSessionToken,
    refreshAuthStatus,
    authHeaders,
  });

  const {
    bookTemplates,
    setBookTemplates,
    bookCategories,
    setBookCategories,
    generatedLetters,
    setGeneratedLetters,
    loadingBookTemplates,
    setLoadingBookTemplates,
    resetBookTemplatesForLogout,
    handleCreateBookTemplate,
    handleUpdateBookTemplate,
    handleDeleteBookTemplate,
    handleDuplicateBookTemplate,
    handleToggleBookTemplate,
    handleToggleFavoriteBookTemplate,
    handleSaveGeneratedLetter,
    handleDeleteGeneratedLetter,
  } = useBookTemplatesAndLetters({
    authHeaders,
  });

  const {
    originalText,
    setOriginalText,
    correctedText,
    setCorrectedText,
    summaryText,
    setSummaryText,
    loading,
    error,
    setError,
    assistantWarnings,
    resetAssistantForLogout,
    handleClearRectangles,
    handleReopenHistoryRecord,
    handleUseTemplatePrompt,
    handleManualApply,
    handleSubmit,
  } = useWorkspaceAssistant({
    rawNames,
    sessionToken,
    setSessionToken,
    refreshAuthStatus,
    recordHistoryEntry,
    setActiveView,
  });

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
        applyInitialStaffFetch(data);
        if (typeof data.rawNames === 'string') {
          purgeLocalMemoryStorage(activeUserId, true, false);
        }
      }

      let memorySyncedToServer = false;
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
        memorySyncedToServer = true;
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
            memorySyncedToServer = false;
          }
        }
        setMemory(authoritativeMem);
        setMemoryPersistent(true);
        if (memorySyncedToServer) {
          // Clear memory caches without deleting pre-migration backup until history sync also finishes
          purgeLocalMemoryStorage(activeUserId, false, false);
          purgeLocalMemoryStorage('local', false, false);
        } else {
          setMemoryPersistent(saveMemory(authoritativeMem, activeUserId));
        }
      }

      let historySyncedToServer = false;
      if (histRes.ok) {
        const histData = (await histRes.json()) as { records?: HistoryRecord[] };
        const serverHist = Array.isArray(histData.records) ? histData.records : [];
        const combinedLocalHist = mergeHistoryRecordsSafe(
          localHistUser,
          localHistGuest,
        ).merged;
        const comparison = mergeHistoryRecordsSafe(serverHist, combinedLocalHist);

        let authoritativeHist = serverHist;
        historySyncedToServer = true;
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
            historySyncedToServer = false;
          }
        }
        setHistoryRecords(authoritativeHist);
        if (historySyncedToServer) {
          purgeLocalHistoryStorage(activeUserId);
          purgeLocalHistoryStorage('local');
        } else {
          saveHistory(activeUserId, authoritativeHist);
        }
      }

      // Only purge the pre-SQLite migration backup once both memory and history synced cleanly
      if (memRes.ok && memorySyncedToServer && histRes.ok && historySyncedToServer) {
        purgeLocalMemoryStorage(activeUserId, false, true);
        purgeLocalMemoryStorage('local', false, true);
      }

      if (prefRes.ok) {
        const prefData = (await prefRes.json()) as { themeConfig?: unknown };
        if (prefData.themeConfig) {
          applyServerTheme(prefData.themeConfig, activeUserId);
        }
      }
    } catch {
      // Keep UI responsive offline
    } finally {
      setLoadingBookTemplates(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    const loggedOutUserId = authStatus?.user?.id || userKey;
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
    resetAssistantForLogout();
    resetMemoryAndHistoryForLogout(loggedOutUserId);
    resetStaffAndVehiclesForLogout();
    resetBookTemplatesForLogout();
    setSessionToken(null);
    await refreshAuthStatus(null);
  }

  function handleChangeProcessingMode(mode: ProcessingMode) {
    setProcessingMode(mode);
    saveProcessingMode(mode);
  }

  function handleOpenVehiclesManager() {
    setStaffSectionTarget('vehicles');
    setStaffSectionNonce((n) => n + 1);
    setActiveView('staff');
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
            <Suspense
              fallback={
                <div className="flex min-h-[240px] items-center justify-center rounded-2xl border border-line bg-card/70 p-8 text-sm font-semibold text-ink-muted">
                  جارٍ تحميل القسم...
                </div>
              }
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
                  onUseTemplate={handleUseTemplatePrompt}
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
            </Suspense>
          </main>
        </div>
      </div>
    </ElectronicBookProvider>
  );
}
