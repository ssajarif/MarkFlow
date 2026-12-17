import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { DoneModal } from './components/DoneModal';
import { EchoCheckMonitor } from './components/EchoCheckMonitor';
import { FastEntryMonitor } from './components/FastEntryMonitor';
import { ImportModal } from './components/ImportModal';
import { PasswordModal, PasswordModalMode } from './components/PasswordModal';
import { RecoveryScreen } from './components/RecoveryScreen';
import { RestoreBackupModal } from './components/RestoreBackupModal';
import { SetupView } from './components/SetupView';
import { SheetGridView } from './components/SheetGridView';
import { ShortcutsModal } from './components/ShortcutsModal';
import { TopBar } from './components/TopBar';
import { WelcomeView } from './components/WelcomeView';
import {
  AppMode,
  DecryptedWorkspacePayload,
  EchoSettings,
  EncryptedWorkspaceEnvelope,
  SaveStatus,
  SheetConfig,
  SheetSession,
  StorageCleanupResult,
  ThemeMode,
  VaultStatus,
  WorkspaceSecuritySettings,
} from './types';
import {
  createVaultKeyMaterial,
  decryptEnvelopeWithPassword,
  encryptWithKeyMaterial,
  VaultAuthenticationError,
  VaultCorruptedError,
  VaultKeyMaterial,
} from './utils/crypto';
import {
  exportAllSessionsToExcel,
  exportSessionToCSV,
  exportSessionToExcel,
} from './utils/exportData';
import {
  buildImportedSession,
  ParsedImportWorkbook,
  ParsedSheetTable,
  parseImportFile,
} from './utils/importData';
import {
  getHistoryAvailability,
  recordSheetHistory,
  RecordHistoryOptions,
  redoSheetHistory,
  undoSheetHistory,
  WorkspaceHistoryMap,
} from './utils/history';
import {
  appendSessionRow,
  applyConfigToSession,
  ColumnSelectionOverrides,
  createInitialSession,
  FastEntrySelectionOverrides,
  reconcileEchoCheckSelectionOverrides,
  reconcileFastEntrySelectionOverrides,
  recordExportedRevisions,
  resetSessionEnteredData,
  setSessionCursor,
  updateSessionCellValue,
} from './utils/seqAndSuffix';
import {
  applyThemeToDocument,
  clearLegacyPlaintextStorage,
  clearWorkspaceStorage,
  DEFAULT_ECHO_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  inspectStoredWorkspace,
  loadTheme,
  loadWelcomeDismissed,
  parseDecryptedWorkspacePayload,
  saveTheme,
  saveWelcomeDismissed,
  writeEncryptedVault,
  writeSlotAndVerify,
} from './utils/storage';
import { migrateLegacyWorkspace, rotateVaultPassword } from './utils/vaultLifecycle';
import {
  describeSheetVerificationWarnings,
  verifySheetSession,
} from './utils/verification';
import {
  downloadWorkspaceBackup,
  parseAndValidateWorkspaceBackup,
  readBackupFileText,
  summarizeWorkspacePayload,
  WorkspaceBackupSummary,
} from './utils/workspaceBackup';

interface PendingImportParams {
  fileName: string;
  table: ParsedSheetTable;
  headerRowIndex: number | null;
  includeDataRows: boolean;
  skippedEmptySheets: string[];
}

export default function App() {
  const [initialInspection] = useState(() => inspectStoredWorkspace());

  const [vaultStatus, setVaultStatus] = useState<VaultStatus>(initialInspection.status);
  const [corruptedReason, setCorruptedReason] = useState<string | undefined>(
    initialInspection.corruptedReason
  );
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [discardError, setDiscardError] = useState<string | null>(null);
  const [legacyCleanupWarning, setLegacyCleanupWarning] = useState<string | null>(null);

  const [sessions, setSessions] = useState<SheetSession[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [echoSettings, setEchoSettings] = useState<EchoSettings>({ ...DEFAULT_ECHO_SETTINGS });
  const [securitySettings, setSecuritySettings] = useState<WorkspaceSecuritySettings>({
    ...DEFAULT_SECURITY_SETTINGS,
  });

  const [mode, setMode] = useState<AppMode>('setup');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [exportedRevisions, setExportedRevisions] = useState<Record<string, number>>({});

  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [erasedNotice, setErasedNotice] = useState(false);
  const [welcomeDismissed, setWelcomeDismissed] = useState<boolean>(() => loadWelcomeDismissed());
  const [gettingStartedOpen, setGettingStartedOpen] = useState(false);
  const [pendingTopBarExport, setPendingTopBarExport] = useState<{
    session: SheetSession;
    format: 'csv' | 'xlsx' | 'xls';
    warnings: string[];
  } | null>(null);

  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [passwordModalMode, setPasswordModalMode] = useState<PasswordModalMode>('create');
  const [passwordModalBusy, setPasswordModalBusy] = useState(false);
  const [passwordModalError, setPasswordModalError] = useState<string | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importWorkbook, setImportWorkbook] = useState<ParsedImportWorkbook | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [setupNonce, setSetupNonce] = useState(0);

  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [restoreRestoring, setRestoreRestoring] = useState(false);
  const [restoreFileName, setRestoreFileName] = useState<string | null>(null);
  const [restoreSummary, setRestoreSummary] = useState<WorkspaceBackupSummary | null>(null);
  const [restorePayload, setRestorePayload] = useState<DecryptedWorkspacePayload | null>(null);
  const [restoreParseError, setRestoreParseError] = useState<string | null>(null);
  const [restoreActionError, setRestoreActionError] = useState<string | null>(null);
  const [historyMap, setHistoryMap] = useState<WorkspaceHistoryMap>({});
  const [fastEntrySelections, setFastEntrySelections] = useState<
    Record<string, FastEntrySelectionOverrides>
  >({});
  const [echoCheckSelections, setEchoCheckSelections] = useState<
    Record<string, ColumnSelectionOverrides>
  >({});
  const [keypadMinimized, setKeypadMinimized] = useState(false);

  // Refs for cryptographic material & synchronized state
  const historyMapRef = useRef<WorkspaceHistoryMap>({});
  const keyMaterialRef = useRef<VaultKeyMaterial | null>(null);
  const lockedEnvelopeRef = useRef<EncryptedWorkspaceEnvelope | null>(initialInspection.envelope);
  const pendingImportRef = useRef<PendingImportParams | null>(null);
  const pendingRestoreRef = useRef<DecryptedWorkspacePayload | null>(null);

  const vaultStatusRef = useRef(vaultStatus);
  vaultStatusRef.current = vaultStatus;
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const echoSettingsRef = useRef(echoSettings);
  echoSettingsRef.current = echoSettings;
  const securitySettingsRef = useRef(securitySettings);
  securitySettingsRef.current = securitySettings;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const saveStatusRef = useRef(saveStatus);
  saveStatusRef.current = saveStatus;

  const skipSaveRef = useRef(false);
  const dirtyRef = useRef(false);
  const lastSaveFailedRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const lockingRef = useRef(false);
  const setupCommitRef = useRef<(() => { config: SheetConfig; forceRefill: boolean }) | null>(
    null
  );
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const importRequestIdRef = useRef(0);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const backupRequestIdRef = useRef(0);
  const lastActivityRef = useRef<number>(Date.now());

  const activeSession =
    sessions.find((s) => s.config.id === activeId) ?? sessions[0] ?? createInitialSession();

  // Apply resolved theme class to <html>, persist preference, and react to OS changes when System is active
  useEffect(() => {
    saveTheme(theme);
    if (
      theme !== 'system' ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleOsThemeChange = (e: MediaQueryListEvent) => {
      applyThemeToDocument('system', e.matches);
    };
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', handleOsThemeChange);
      return () => media.removeEventListener('change', handleOsThemeChange);
    }
    if (typeof media.addListener === 'function') {
      media.addListener(handleOsThemeChange);
      return () => media.removeListener(handleOsThemeChange);
    }
  }, [theme]);

  const dismissWelcome = useCallback(() => {
    saveWelcomeDismissed(true);
    setWelcomeDismissed(true);
  }, []);

  const cycleTheme = useCallback(() => {
    setTheme((t) => (t === 'system' ? 'light' : t === 'light' ? 'dark' : 'system'));
  }, []);

  const handleOpenNewWorkspaceFlow = useCallback(() => {
    dismissWelcome();
    pendingImportRef.current = null;
    pendingRestoreRef.current = null;
    setErasedNotice(false);
    setDiscardError(null);
    setPasswordModalMode('create');
    setPasswordModalError(null);
    setPasswordModalOpen(true);
  }, [dismissWelcome]);

  const clearScheduledSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const buildCurrentPayload = useCallback(
    (sessionsOverride?: SheetSession[]): DecryptedWorkspacePayload => {
      return {
        v: 1,
        sessions: sessionsOverride ?? sessionsRef.current,
        activeId: activeIdRef.current,
        echoSettings: echoSettingsRef.current,
        securitySettings: securitySettingsRef.current,
      };
    },
    []
  );

  const enqueueEncryptedSave = useCallback(
    (payloadOverride?: DecryptedWorkspacePayload): Promise<boolean> => {
      const material = keyMaterialRef.current;
      if (vaultStatusRef.current !== 'unlocked' || !material) {
        return Promise.resolve(false);
      }
      const payload = payloadOverride ?? buildCurrentPayload();
      if (payload.sessions.length === 0) {
        return Promise.resolve(false);
      }

      dirtyRef.current = false;
      setSaveStatus('saving');

      const task = saveChainRef.current.then(async (): Promise<boolean> => {
        if (vaultStatusRef.current !== 'unlocked' || keyMaterialRef.current !== material) {
          return false;
        }
        try {
          const serialized = JSON.stringify(payload);
          const envelope = await encryptWithKeyMaterial(serialized, material);
          if (vaultStatusRef.current !== 'unlocked' || keyMaterialRef.current !== material) {
            return false;
          }
          const writeRes = writeEncryptedVault(envelope);
          if (!writeRes.ok) {
            lastSaveFailedRef.current = true;
            setSaveStatus('error');
            setSaveError(writeRes.error);
            return false;
          }
          lastSaveFailedRef.current = false;
          lockedEnvelopeRef.current = envelope;
          setSaveStatus('saved');
          setSaveError(null);
          return true;
        } catch (err) {
          lastSaveFailedRef.current = true;
          setSaveStatus('error');
          setSaveError(
            err instanceof Error
              ? err.message
              : 'Encryption or local storage write failed. Export a backup now.'
          );
          return false;
        }
      });

      saveChainRef.current = task.catch(() => false);
      return task;
    },
    [buildCurrentPayload]
  );

  const flushPendingSave = useCallback(
    async (sessionsOverride?: SheetSession[]): Promise<boolean> => {
      clearScheduledSave();
      if (vaultStatusRef.current !== 'unlocked' || !keyMaterialRef.current) {
        return false;
      }

      // Wait for any already-queued write first
      const previousOk = await saveChainRef.current;

      if (
        dirtyRef.current ||
        lastSaveFailedRef.current ||
        !previousOk ||
        sessionsOverride !== undefined
      ) {
        return enqueueEncryptedSave(buildCurrentPayload(sessionsOverride));
      }

      return true;
    },
    [buildCurrentPayload, clearScheduledSave, enqueueEncryptedSave]
  );

  // Debounced autosave whenever unlocked workspace state changes
  useEffect(() => {
    if (vaultStatus !== 'unlocked' || skipSaveRef.current || sessions.length === 0) {
      return;
    }
    dirtyRef.current = true;
    setSaveStatus((prev) => (prev === 'error' ? 'error' : 'saving'));
    clearScheduledSave();
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void enqueueEncryptedSave();
    }, 300);

    return () => {
      clearScheduledSave();
    };
  }, [
    vaultStatus,
    sessions,
    activeId,
    echoSettings,
    securitySettings,
    clearScheduledSave,
    enqueueEncryptedSave,
  ]);

  // Flush pending encrypted save when tab becomes hidden
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === 'hidden' && vaultStatusRef.current === 'unlocked') {
        void flushPendingSave();
      }
    }
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [flushPendingSave]);

  const clearAllHistory = useCallback(() => {
    historyMapRef.current = {};
    setHistoryMap({});
  }, []);

  const clearSheetHistory = useCallback((sheetId: string) => {
    if (!historyMapRef.current[sheetId]) return;
    const nextMap = { ...historyMapRef.current };
    delete nextMap[sheetId];
    historyMapRef.current = nextMap;
    setHistoryMap(nextMap);
  }, []);

  const releaseMemoryAndLock = useCallback(() => {
    clearScheduledSave();
    clearAllHistory();
    dirtyRef.current = false;
    lastSaveFailedRef.current = false;
    keyMaterialRef.current = null;
    pendingImportRef.current = null;
    pendingRestoreRef.current = null;
    setupCommitRef.current = null;

    setSessions([]);
    setActiveId('');
    setFastEntrySelections({});
    setEchoCheckSelections({});
    setKeypadMinimized(false);
    setEchoSettings({ ...DEFAULT_ECHO_SETTINGS });
    setExportedRevisions({});
    setImportOpen(false);
    setImportWorkbook(null);
    setImportError(null);
    setImportNotice(null);
    setRestoreOpen(false);
    setRestoreSummary(null);
    setRestorePayload(null);
    setRestoreParseError(null);
    setRestoreActionError(null);
    setDoneOpen(false);
    setShortcutsOpen(false);
    setPasswordModalOpen(false);
    setUnlockError(null);
    setDiscardError(null);
    setLegacyCleanupWarning(null);

    const inspected = inspectStoredWorkspace();
    if (inspected.status === 'locked' && inspected.envelope) {
      lockedEnvelopeRef.current = inspected.envelope;
      setVaultStatus('locked');
    } else if (inspected.status === 'corrupted') {
      lockedEnvelopeRef.current = null;
      setCorruptedReason(inspected.corruptedReason);
      setVaultStatus('corrupted');
    } else if (lockedEnvelopeRef.current) {
      setVaultStatus('locked');
    } else {
      setVaultStatus('none');
    }
  }, [clearAllHistory, clearScheduledSave]);

  const commitSetupIfNeededSynchronously = useCallback((): SheetSession[] | undefined => {
    if (modeRef.current !== 'setup' || !setupCommitRef.current) {
      return undefined;
    }
    const { config, forceRefill } = setupCommitRef.current();
    return sessionsRef.current.map((s) =>
      s.config.id === activeIdRef.current
        ? applyConfigToSession(s, config, forceRefill)
        : s
    );
  }, []);

  const handleLockWorkspace = useCallback(
    async (isInactivity = false): Promise<boolean> => {
      if (vaultStatusRef.current !== 'unlocked' || lockingRef.current) return false;
      lockingRef.current = true;
      try {
        const committedSessions = commitSetupIfNeededSynchronously();
        const savedOk = await flushPendingSave(committedSessions);
        if (!savedOk) {
          // Do NOT release key or clear decrypted workspace when final save failed
          if (isInactivity) {
            lastActivityRef.current = Date.now();
          }
          setSaveStatus('error');
          setSaveError((prev) =>
            prev ||
            'Cannot lock safely because the latest changes could not be saved to browser storage. Retry saving or export a backup.'
          );
          return false;
        }
        releaseMemoryAndLock();
        return true;
      } finally {
        lockingRef.current = false;
      }
    },
    [commitSetupIfNeededSynchronously, flushPendingSave, releaseMemoryAndLock]
  );

  // Configurable inactivity auto-lock timer while unlocked
  useEffect(() => {
    if (vaultStatus !== 'unlocked' || securitySettings.inactivityTimeoutMs <= 0) {
      return;
    }

    lastActivityRef.current = Date.now();

    const bumpActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const events: (keyof WindowEventMap)[] = [
      'pointerdown',
      'keydown',
      'input',
      'scroll',
      'touchstart',
    ];
    events.forEach((ev) => window.addEventListener(ev, bumpActivity, { passive: true }));

    const interval = window.setInterval(() => {
      if (vaultStatusRef.current !== 'unlocked') return;
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= securitySettings.inactivityTimeoutMs) {
        void handleLockWorkspace(true);
      }
    }, 5000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bumpActivity));
      window.clearInterval(interval);
    };
  }, [vaultStatus, securitySettings.inactivityTimeoutMs, handleLockWorkspace]);

  // Export handlers recording revision ONLY after export call completes without throwing
  const handleExportCSV = useCallback((targetSession: SheetSession) => {
    try {
      exportSessionToCSV(targetSession);
      setExportedRevisions((prev) => recordExportedRevisions(prev, [targetSession]));
      setSaveError((prev) => (saveStatusRef.current === 'error' ? prev : null));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export CSV.';
      setSaveError(msg);
      throw err;
    }
  }, []);

  const handleExportExcel = useCallback(
    async (targetSession: SheetSession, format: 'xlsx' | 'xls') => {
      try {
        await exportSessionToExcel(targetSession, format);
        setExportedRevisions((prev) => recordExportedRevisions(prev, [targetSession]));
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to export .${format}.`;
        setSaveError(msg);
        throw err;
      }
    },
    []
  );

  const handleExportAllExcel = useCallback(async () => {
    const all = sessionsRef.current;
    try {
      await exportAllSessionsToExcel(all);
      setExportedRevisions((prev) => recordExportedRevisions(prev, all));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export combined workbook.';
      setSaveError(msg);
      throw err;
    }
  }, []);

  const handleGuardedTopBarExportCSV = useCallback(
    (targetSession: SheetSession) => {
      const summary = verifySheetSession(targetSession);
      if (summary.hasExportWarnings) {
        setPendingTopBarExport({
          session: targetSession,
          format: 'csv',
          warnings: describeSheetVerificationWarnings(summary),
        });
        return;
      }
      handleExportCSV(targetSession);
    },
    [handleExportCSV]
  );

  const handleGuardedTopBarExportExcel = useCallback(
    async (targetSession: SheetSession, format: 'xlsx' | 'xls') => {
      const summary = verifySheetSession(targetSession);
      if (summary.hasExportWarnings) {
        setPendingTopBarExport({
          session: targetSession,
          format,
          warnings: describeSheetVerificationWarnings(summary),
        });
        return;
      }
      await handleExportExcel(targetSession, format);
    },
    [handleExportExcel]
  );

  // Unlock encrypted workspace
  const handleUnlockWorkspace = useCallback(async (password: string) => {
    const env = lockedEnvelopeRef.current ?? inspectStoredWorkspace().envelope;
    if (!env) {
      const check = inspectStoredWorkspace();
      setVaultStatus(check.status);
      setCorruptedReason(check.corruptedReason);
      return;
    }

    setUnlockBusy(true);
    setUnlockError(null);
    setDiscardError(null);
    try {
      const { plaintextJson, material, envelope } = await decryptEnvelopeWithPassword(
        env,
        password
      );
      const payload = parseDecryptedWorkspacePayload(plaintextJson);

      skipSaveRef.current = false;
      dirtyRef.current = false;
      lastSaveFailedRef.current = false;
      keyMaterialRef.current = material;
      lockedEnvelopeRef.current = envelope;

      const restoredActive =
        payload.sessions.find((s) => s.config.id === payload.activeId) ?? payload.sessions[0];

      setSessions(payload.sessions);
      setActiveId(restoredActive.config.id);
      setFastEntrySelections({});
      setEchoCheckSelections({});
      setKeypadMinimized(false);
      setEchoSettings(payload.echoSettings);
      setSecuritySettings(payload.securitySettings);
      setExportedRevisions({});
      clearAllHistory();
      setSaveStatus('saved');
      setSaveError(null);
      setErasedNotice(false);
      setMode(restoredActive.setupCompleted ? 'entry' : 'setup');
      setSetupNonce((n) => n + 1);
      setVaultStatus('unlocked');
    } catch (err) {
      if (err instanceof VaultCorruptedError) {
        lockedEnvelopeRef.current = null;
        setCorruptedReason(err.message);
        setVaultStatus('corrupted');
      } else if (err instanceof VaultAuthenticationError) {
        setUnlockError(err.message);
      } else {
        setUnlockError(
          err instanceof Error ? err.message : 'Unable to unlock the saved workspace.'
        );
      }
    } finally {
      setUnlockBusy(false);
    }
  }, [clearAllHistory]);

  // Discard saved/corrupted/legacy workspace after verified storage cleanup
  const handleDiscardWorkspace = useCallback(() => {
    setDiscardError(null);
    const cleanup = clearWorkspaceStorage();
    if (!cleanup.ok) {
      setDiscardError(
        cleanup.error ||
          'Could not verify removal of all stored workspace entries. Please retry.'
      );
      return;
    }
    clearScheduledSave();
    clearAllHistory();
    dirtyRef.current = false;
    lastSaveFailedRef.current = false;
    keyMaterialRef.current = null;
    lockedEnvelopeRef.current = null;
    pendingImportRef.current = null;
    pendingRestoreRef.current = null;
    setSessions([]);
    setActiveId('');
    setFastEntrySelections({});
    setEchoCheckSelections({});
    setKeypadMinimized(false);
    setUnlockError(null);
    setCorruptedReason(undefined);
    setLegacyCleanupWarning(null);
    setSaveStatus('idle');
    setSaveError(null);
    setVaultStatus('none');
  }, [clearAllHistory, clearScheduledSave]);

  // Create new encrypted workspace (or migrate legacy, or finalize pending import)
  const handleCreateOrMigratePassword = useCallback(
    async (password: string, inactivityTimeoutMs: number) => {
      setPasswordModalBusy(true);
      setPasswordModalError(null);
      try {
        if (passwordModalMode === 'migrate') {
          const migrated = await migrateLegacyWorkspace({
            password,
            inactivityTimeoutMs,
          });
          if (!migrated.ok) {
            setPasswordModalError(migrated.error);
            return;
          }

          pendingImportRef.current = null;
          skipSaveRef.current = false;
          dirtyRef.current = false;
          lastSaveFailedRef.current = false;
          keyMaterialRef.current = migrated.material;
          lockedEnvelopeRef.current = migrated.envelope;

          const active =
            migrated.payload.sessions.find((s) => s.config.id === migrated.payload.activeId) ??
            migrated.payload.sessions[0];

          setSessions(migrated.payload.sessions);
          setActiveId(active.config.id);
          setEchoSettings(migrated.payload.echoSettings);
          setSecuritySettings(migrated.payload.securitySettings);
          setExportedRevisions({});
          clearAllHistory();
          setImportNotice(null);
          setErasedNotice(false);
          setSaveStatus('saved');
          setSaveError(null);
          setLegacyCleanupWarning(
            migrated.cleanup.ok
              ? null
              : migrated.cleanup.error ||
                  'Workspace was encrypted, but previous plaintext legacy keys could not be verified deleted.'
          );
          setMode(active.setupCompleted ? 'entry' : 'setup');
          setSetupNonce((n) => n + 1);
          setPasswordModalOpen(false);
          setVaultStatus('unlocked');
          return;
        }

        const material = await createVaultKeyMaterial(password);
        let nextSessions: SheetSession[];
        let nextActiveId: string;
        let nextEcho: EchoSettings = { ...DEFAULT_ECHO_SETTINGS };
        let nextSec: WorkspaceSecuritySettings = { inactivityTimeoutMs };
        let nextNotice: string | null = null;
        let restoredSetupCompleted = false;
        const restoringBackup = Boolean(pendingRestoreRef.current);

        if (pendingRestoreRef.current) {
          const restored = pendingRestoreRef.current;
          nextSessions = restored.sessions;
          const activeFromBackup =
            restored.sessions.find((s) => s.config.id === restored.activeId) ??
            restored.sessions[0];
          nextActiveId = activeFromBackup.config.id;
          nextEcho = restored.echoSettings;
          nextSec = { inactivityTimeoutMs };
          restoredSetupCompleted = activeFromBackup.setupCompleted;
        } else if (pendingImportRef.current) {
          const pending = pendingImportRef.current;
          const {
            session: importedSession,
            summaryText,
          } = buildImportedSession(
            pending.fileName,
            pending.table,
            pending.headerRowIndex,
            pending.includeDataRows,
            undefined,
            pending.skippedEmptySheets
          );
          nextSessions = [importedSession];
          nextActiveId = importedSession.config.id;
          nextNotice = summaryText;
        } else {
          const initial = createInitialSession();
          nextSessions = [initial];
          nextActiveId = initial.config.id;
        }

        const payload: DecryptedWorkspacePayload = {
          v: 1,
          sessions: nextSessions,
          activeId: nextActiveId,
          echoSettings: nextEcho,
          securitySettings: nextSec,
        };

        const serialized = JSON.stringify(payload);
        const envelope = await encryptWithKeyMaterial(serialized, material);
        const writeRes = writeEncryptedVault(envelope);
        if (!writeRes.ok) {
          setPasswordModalError(writeRes.error);
          return;
        }

        if (restoringBackup) {
          // Ensure redundant slot is updated with the new password and old legacy keys do not linger
          const backupSlot: 'a' | 'b' = writeRes.slot === 'a' ? 'b' : 'a';
          const backupEnvelope = await encryptWithKeyMaterial(serialized, material);
          writeSlotAndVerify(backupSlot, backupEnvelope, undefined, false);
          clearLegacyPlaintextStorage();
        }

        pendingImportRef.current = null;
        pendingRestoreRef.current = null;
        skipSaveRef.current = false;
        dirtyRef.current = false;
        lastSaveFailedRef.current = false;
        keyMaterialRef.current = material;
        lockedEnvelopeRef.current = envelope;

        setSessions(nextSessions);
        setActiveId(nextActiveId);
        setEchoSettings(nextEcho);
        setSecuritySettings(nextSec);
        setExportedRevisions({});
        clearAllHistory();
        setImportNotice(nextNotice);
        setErasedNotice(false);
        setLegacyCleanupWarning(null);
        setCorruptedReason(undefined);
        setUnlockError(null);
        setSaveStatus('saved');
        setSaveError(null);
        setMode(restoringBackup && restoredSetupCompleted ? 'entry' : 'setup');
        setSetupNonce((n) => n + 1);
        setPasswordModalOpen(false);
        setVaultStatus('unlocked');
      } catch (err) {
        setPasswordModalError(
          err instanceof Error ? err.message : 'Failed to encrypt workspace.'
        );
      } finally {
        setPasswordModalBusy(false);
      }
    },
    [clearAllHistory, passwordModalMode]
  );

  // Update auto-lock settings only
  const handleUpdateSecuritySettings = useCallback(
    async (inactivityTimeoutMs: number) => {
      const nextSec: WorkspaceSecuritySettings = { inactivityTimeoutMs };
      setSecuritySettings(nextSec);
      setPasswordModalOpen(false);
      const nextPayload: DecryptedWorkspacePayload = {
        ...buildCurrentPayload(),
        securitySettings: nextSec,
      };
      await enqueueEncryptedSave(nextPayload);
    },
    [buildCurrentPayload, enqueueEncryptedSave]
  );

  // Rotate password safely across both storage slots
  const handleChangePassword = useCallback(
    async (currentPassword: string, newPassword: string, inactivityTimeoutMs: number) => {
      setPasswordModalBusy(true);
      setPasswordModalError(null);
      try {
        const committedSessions = commitSetupIfNeededSynchronously();
        const savedOk = await flushPendingSave(committedSessions);
        if (!savedOk) {
          setPasswordModalError(
            'Could not save pending changes before rotating password. Resolve storage error or export a backup first.'
          );
          return;
        }

        const nextSec: WorkspaceSecuritySettings = { inactivityTimeoutMs };
        const latestPayload: DecryptedWorkspacePayload = {
          ...buildCurrentPayload(committedSessions),
          securitySettings: nextSec,
        };

        const rotated = await rotateVaultPassword({
          currentPassword,
          newPassword,
          payload: latestPayload,
        });

        if (!rotated.ok) {
          if (rotated.rotatedPrimary && rotated.material && rotated.envelope) {
            keyMaterialRef.current = rotated.material;
            lockedEnvelopeRef.current = rotated.envelope;
            setSecuritySettings(nextSec);
            setSaveError(rotated.error);
            setSaveStatus('error');
          }
          setPasswordModalError(rotated.error);
          return;
        }

        keyMaterialRef.current = rotated.material;
        lockedEnvelopeRef.current = rotated.envelope;
        dirtyRef.current = false;
        lastSaveFailedRef.current = false;
        setSecuritySettings(nextSec);
        setSaveStatus('saved');
        setSaveError(null);
        setPasswordModalOpen(false);
      } catch (err) {
        setPasswordModalError(
          err instanceof Error ? err.message : 'Could not update workspace password.'
        );
      } finally {
        setPasswordModalBusy(false);
      }
    },
    [buildCurrentPayload, commitSetupIfNeededSynchronously, flushPendingSave]
  );

  const updateActiveSession = useCallback(
    (
      updater: (prev: SheetSession) => SheetSession,
      historyOptions?: Omit<RecordHistoryOptions, 'timestamp'>
    ) => {
      skipSaveRef.current = false;
      setErasedNotice(false);
      const targetId = activeIdRef.current;
      const current = sessionsRef.current.find((s) => s.config.id === targetId);
      if (!current) return;
      const next = updater(current);
      if (next === current) return;

      const nextSessions = sessionsRef.current.map((s) =>
        s.config.id === targetId ? next : s
      );
      sessionsRef.current = nextSessions;
      setSessions(nextSessions);

      if (historyOptions) {
        const prevHist = historyMapRef.current[targetId];
        const nextHist = recordSheetHistory(prevHist, current, next, historyOptions);
        if (nextHist !== prevHist) {
          const nextMap = { ...historyMapRef.current, [targetId]: nextHist };
          historyMapRef.current = nextMap;
          setHistoryMap(nextMap);
        }
      }
    },
    []
  );

  const handleUpdateCell = useCallback(
    (row: number, col: number, value: string) => {
      const current = sessionsRef.current.find((s) => s.config.id === activeIdRef.current);
      const colCfg = current?.config.columns[col];
      if (!colCfg) return;
      const colLabel = colCfg.header?.trim() || `Column ${col + 1}`;
      updateActiveSession(
        (prev) => updateSessionCellValue(prev, row, col, value),
        {
          kind: 'cell',
          label: `Edit ${colLabel} (Row ${row + 1})`,
          cellKey: `${row}:${colCfg.id}`,
          focusOverride: { row, col },
        }
      );
    },
    [updateActiveSession]
  );

  const handleSetCursor = useCallback((row: number, col: number) => {
    // Cursor navigation alone does NOT bump revision, invalidate export status, or push an undo step
    const nextSessions = sessionsRef.current.map((s) =>
      s.config.id === activeIdRef.current ? setSessionCursor(s, row, col) : s
    );
    sessionsRef.current = nextSessions;
    setSessions(nextSessions);
  }, []);

  const handleAddRow = useCallback(
    (focusNewRow = true, targetCol?: number) => {
      updateActiveSession(
        (prev) => appendSessionRow(prev, focusNewRow, targetCol),
        {
          kind: 'row_add',
          label: 'Add row',
        }
      );
    },
    [updateActiveSession]
  );

  const handleApplySetup = useCallback(
    (nextConfig: SheetConfig, forceRefillSequential: boolean, navigateToEntry = true) => {
      const sheetId = activeIdRef.current;
      updateActiveSession(
        (prev) => applyConfigToSession(prev, nextConfig, forceRefillSequential),
        {
          kind: 'config',
          label: 'Update sheet setup',
        }
      );
      setFastEntrySelections((prev) => {
        const existing = prev[sheetId];
        if (!existing) return prev;
        return {
          ...prev,
          [sheetId]: reconcileFastEntrySelectionOverrides(nextConfig.columns, existing),
        };
      });
      setEchoCheckSelections((prev) => {
        const existing = prev[sheetId];
        if (!existing) return prev;
        return {
          ...prev,
          [sheetId]: reconcileEchoCheckSelectionOverrides(nextConfig.columns, existing),
        };
      });
      if (navigateToEntry) {
        setMode('entry');
      }
    },
    [updateActiveSession]
  );

  const handleUndo = useCallback(() => {
    if (vaultStatusRef.current !== 'unlocked') return;
    const sheetId = activeIdRef.current;
    const current = sessionsRef.current.find((s) => s.config.id === sheetId);
    if (!current) return;
    const res = undoSheetHistory(historyMapRef.current[sheetId], current);
    if (!res) return;

    skipSaveRef.current = false;
    setErasedNotice(false);
    const nextSessions = sessionsRef.current.map((s) =>
      s.config.id === sheetId ? res.session : s
    );
    sessionsRef.current = nextSessions;
    setSessions(nextSessions);

    const nextMap = { ...historyMapRef.current, [sheetId]: res.history };
    historyMapRef.current = nextMap;
    setHistoryMap(nextMap);
    setSetupNonce((n) => n + 1);
  }, []);

  const handleRedo = useCallback(() => {
    if (vaultStatusRef.current !== 'unlocked') return;
    const sheetId = activeIdRef.current;
    const current = sessionsRef.current.find((s) => s.config.id === sheetId);
    if (!current) return;
    const res = redoSheetHistory(historyMapRef.current[sheetId], current);
    if (!res) return;

    skipSaveRef.current = false;
    setErasedNotice(false);
    const nextSessions = sessionsRef.current.map((s) =>
      s.config.id === sheetId ? res.session : s
    );
    sessionsRef.current = nextSessions;
    setSessions(nextSessions);

    const nextMap = { ...historyMapRef.current, [sheetId]: res.history };
    historyMapRef.current = nextMap;
    setHistoryMap(nextMap);
    setSetupNonce((n) => n + 1);
  }, []);

  const handleModeChange = useCallback(
    (nextMode: AppMode) => {
      if (mode === 'setup' && nextMode !== 'setup') {
        setupCommitRef.current?.();
      }
      setMode(nextMode);
    },
    [mode]
  );

  const registerSetupCommit = useCallback(
    (fn: (() => { config: SheetConfig; forceRefill: boolean }) | null) => {
      setupCommitRef.current = fn;
    },
    []
  );

  const handleResetAllData = useCallback(() => {
    const targetId = activeIdRef.current;
    updateActiveSession((prev) => resetSessionEnteredData(prev));
    clearSheetHistory(targetId);
  }, [clearSheetHistory, updateActiveSession]);

  const handleCreateNewSession = useCallback(() => {
    skipSaveRef.current = false;
    setErasedNotice(false);
    const fresh = createInitialSession();
    fresh.config.name = `Exam Script Batch ${sessions.length + 1}`;
    setSessions((prev) => [...prev, fresh]);
    setActiveId(fresh.config.id);
    setMode('setup');
  }, [sessions.length]);

  const handleDeleteSession = useCallback(
    (id: string) => {
      if (sessions.length <= 1) return;
      const remaining = sessions.filter((s) => s.config.id !== id);
      clearSheetHistory(id);
      setSessions(remaining);
      if (activeId === id) {
        setActiveId(remaining[0].config.id);
      }
    },
    [sessions, activeId, clearSheetHistory]
  );

  const handleConfirmFinalizeErase = useCallback((): StorageCleanupResult => {
    const cleanup = clearWorkspaceStorage();
    if (!cleanup.ok) {
      return cleanup;
    }

    clearScheduledSave();
    clearAllHistory();
    skipSaveRef.current = true;
    dirtyRef.current = false;
    lastSaveFailedRef.current = false;
    keyMaterialRef.current = null;
    lockedEnvelopeRef.current = null;
    pendingImportRef.current = null;
    pendingRestoreRef.current = null;

    setSessions([]);
    setActiveId('');
    setFastEntrySelections({});
    setEchoCheckSelections({});
    setKeypadMinimized(false);
    setEchoSettings({ ...DEFAULT_ECHO_SETTINGS });
    setSecuritySettings({ ...DEFAULT_SECURITY_SETTINGS });
    setExportedRevisions({});
    setDoneOpen(false);
    setImportNotice(null);
    setLegacyCleanupWarning(null);
    setSaveStatus('idle');
    setSaveError(null);
    setErasedNotice(true);
    setVaultStatus('none');
    return cleanup;
  }, [clearAllHistory, clearScheduledSave]);

  const activeEnteredCellCount =
    vaultStatus === 'unlocked'
      ? activeSession.rows.reduce((sum, row) => {
          return (
            sum +
            row.reduce((rowSum, val, cIdx) => {
              const colMode = activeSession.config.columns[cIdx]?.mode;
              if (colMode === 'sequential' || colMode === 'calculated') return rowSum;
              return val.trim() !== '' ? rowSum + 1 : rowSum;
            }, 0)
          );
        }, 0)
      : 0;
  const activeHasEnteredData = activeEnteredCellCount > 0;
  const currentSheetInfo =
    vaultStatus === 'unlocked'
      ? {
          name: activeSession.config.name,
          columnCount: activeSession.config.columns.length,
          rowCount: activeSession.rows.length,
          enteredCellCount: activeEnteredCellCount,
        }
      : undefined;

  const handleTriggerImport = useCallback(() => {
    if (importInputRef.current) {
      importInputRef.current.value = '';
      importInputRef.current.click();
    }
  }, []);

  const handleImportFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reqId = ++importRequestIdRef.current;
      setImportError(null);
      setImportWorkbook(null);
      setImportBusy(true);
      setImportOpen(true);
      try {
        const parsed = await parseImportFile(file);
        if (importRequestIdRef.current !== reqId) return;
        setImportWorkbook(parsed);
      } catch (err) {
        if (importRequestIdRef.current !== reqId) return;
        setImportWorkbook(null);
        setImportError(
          err instanceof Error ? err.message : 'Could not read the selected file.'
        );
      } finally {
        if (importRequestIdRef.current === reqId) {
          setImportBusy(false);
        }
      }
    },
    []
  );

  const handleConfirmImport = useCallback(
    ({
      table,
      headerRowIndex,
      hasHeaderRow,
      includeDataRows,
      importAsNewSheet,
    }: {
      table: ParsedSheetTable;
      headerRowIndex: number | null;
      hasHeaderRow: boolean;
      includeDataRows: boolean;
      importAsNewSheet: boolean;
    }) => {
      if (!importWorkbook) return;
      const effectiveHeaderChoice =
        headerRowIndex !== undefined ? headerRowIndex : hasHeaderRow;
      const skippedEmptySheets = importWorkbook.skippedEmptySheets ?? [];

      if (vaultStatus !== 'unlocked') {
        pendingImportRef.current = {
          fileName: importWorkbook.fileName,
          table,
          headerRowIndex: typeof effectiveHeaderChoice === 'number' ? effectiveHeaderChoice : null,
          includeDataRows,
          skippedEmptySheets,
        };
        setImportOpen(false);
        setPasswordModalMode('create');
        setPasswordModalError(null);
        setPasswordModalOpen(true);
        return;
      }

      skipSaveRef.current = false;
      setErasedNotice(false);

      const {
        session: importedSession,
        summaryText,
      } = buildImportedSession(
        importWorkbook.fileName,
        table,
        effectiveHeaderChoice,
        includeDataRows,
        importAsNewSheet ? undefined : activeSession,
        skippedEmptySheets
      );

      if (importAsNewSheet) {
        setSessions((prev) => [...prev, importedSession]);
        setActiveId(importedSession.config.id);
      } else {
        clearSheetHistory(activeId);
        setSessions((prev) =>
          prev.map((s) => (s.config.id === activeId ? importedSession : s))
        );
      }

      setImportNotice(summaryText);
      setSetupNonce((n) => n + 1);
      setImportOpen(false);
      setMode('setup');
    },
    [vaultStatus, importWorkbook, activeSession, activeId, clearSheetHistory]
  );

  const handleBackupWorkspace = useCallback(() => {
    if (vaultStatusRef.current !== 'unlocked') return;
    try {
      const committedSessions = commitSetupIfNeededSynchronously();
      if (committedSessions) {
        setSessions(committedSessions);
      }
      const payload = buildCurrentPayload(committedSessions);
      downloadWorkspaceBackup(payload);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Could not generate workspace backup file.'
      );
    }
  }, [buildCurrentPayload, commitSetupIfNeededSynchronously]);

  const handleTriggerRestoreBackup = useCallback(() => {
    if (backupInputRef.current) {
      backupInputRef.current.value = '';
      backupInputRef.current.click();
    }
  }, []);

  const handleBackupFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reqId = ++backupRequestIdRef.current;
      setRestoreFileName(file.name);
      setRestoreSummary(null);
      setRestorePayload(null);
      setRestoreParseError(null);
      setRestoreActionError(null);
      setRestoreLoading(true);
      setRestoreOpen(true);

      try {
        const text = await readBackupFileText(file);
        if (backupRequestIdRef.current !== reqId) return;
        const parsed = parseAndValidateWorkspaceBackup(text);
        if (!parsed.ok) {
          setRestoreParseError(parsed.error);
          return;
        }
        setRestoreSummary(parsed.summary);
        setRestorePayload(parsed.payload);
      } catch (err) {
        if (backupRequestIdRef.current !== reqId) return;
        setRestoreParseError(
          err instanceof Error ? err.message : 'Could not read the selected backup file.'
        );
      } finally {
        if (backupRequestIdRef.current === reqId) {
          setRestoreLoading(false);
        }
      }
    },
    []
  );

  const handleConfirmRestoreBackup = useCallback(
    async (restoredPayload: DecryptedWorkspacePayload) => {
      setRestoreActionError(null);

      // Locked / empty / legacy / corrupted state: validate complete, now collect password to encrypt before writing storage
      if (vaultStatusRef.current !== 'unlocked' || !keyMaterialRef.current) {
        pendingImportRef.current = null;
        pendingRestoreRef.current = restoredPayload;
        setRestoreOpen(false);
        setPasswordModalMode('create');
        setPasswordModalError(null);
        setPasswordModalOpen(true);
        return;
      }

      // Unlocked state: write & verify encrypted vault FIRST so failed persistence leaves current workspace intact
      const material = keyMaterialRef.current;
      setRestoreRestoring(true);
      try {
        clearScheduledSave();
        await saveChainRef.current;

        const serialized = JSON.stringify(restoredPayload);
        const envelope = await encryptWithKeyMaterial(serialized, material);
        const writeRes = writeEncryptedVault(envelope);
        if (!writeRes.ok) {
          setRestoreActionError(writeRes.error);
          return;
        }

        const restoredActive =
          restoredPayload.sessions.find((s) => s.config.id === restoredPayload.activeId) ??
          restoredPayload.sessions[0];

        dirtyRef.current = false;
        lastSaveFailedRef.current = false;
        skipSaveRef.current = false;
        lockedEnvelopeRef.current = envelope;

        setSessions(restoredPayload.sessions);
        setActiveId(restoredActive.config.id);
        setFastEntrySelections({});
        setEchoCheckSelections({});
        setKeypadMinimized(false);
        setEchoSettings(restoredPayload.echoSettings);
        setSecuritySettings(restoredPayload.securitySettings);
        setExportedRevisions({});
        clearAllHistory();
        setImportNotice(null);
        setErasedNotice(false);
        setSaveStatus('saved');
        setSaveError(null);
        setMode(restoredActive.setupCompleted ? 'entry' : 'setup');
        setSetupNonce((n) => n + 1);
        setRestoreOpen(false);
      } catch (err) {
        setRestoreActionError(
          err instanceof Error
            ? err.message
            : 'Could not persist restored workspace. Your current workspace remains unchanged.'
        );
      } finally {
        setRestoreRestoring(false);
      }
    },
    [clearAllHistory, clearScheduledSave]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;

      if (mod && !e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        cycleTheme();
        return;
      }

      if (vaultStatus !== 'unlocked') {
        return;
      }

      const anyModalOpen =
        doneOpen ||
        importOpen ||
        restoreOpen ||
        passwordModalOpen ||
        shortcutsOpen ||
        gettingStartedOpen ||
        Boolean(pendingTopBarExport) ||
        Boolean(
          typeof document !== 'undefined' &&
            document.querySelector('[role="dialog"][aria-modal="true"]')
        );

      if (!anyModalOpen && mod && !e.altKey) {
        const lowerKey = e.key.toLowerCase();
        const isUndoKey = lowerKey === 'z' && !e.shiftKey;
        const isRedoKey = (lowerKey === 'z' && e.shiftKey) || (lowerKey === 'y' && !e.shiftKey);

        if (isUndoKey || isRedoKey) {
          const target = e.target as HTMLElement | null;
          const isCellEditor = target?.getAttribute('data-cell-editor') === 'true';
          const isOtherTextField =
            Boolean(target) &&
            !isCellEditor &&
            (target!.tagName === 'INPUT' ||
              target!.tagName === 'TEXTAREA' ||
              target!.tagName === 'SELECT' ||
              target!.isContentEditable);
          if (!isOtherTextField) {
            e.preventDefault();
            if (isUndoKey) {
              handleUndo();
            } else {
              handleRedo();
            }
            return;
          }
        }
      }

      if (mod && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        void handleLockWorkspace(false);
        return;
      }

      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        try {
          handleGuardedTopBarExportCSV(activeSession);
        } catch {
          // error state already set in handleExportCSV
        }
        return;
      }

      if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        handleModeChange(mode === 'echo' ? 'entry' : 'echo');
        return;
      }

      if (mod && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        handleModeChange(mode === 'grid' ? 'entry' : 'grid');
        return;
      }

      if ((mod && e.key === '/') || (e.key === '?' && !mod)) {
        const target = e.target as HTMLElement | null;
        const isTyping =
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT');
        if (!isTyping || mod) {
          e.preventDefault();
          setShortcutsOpen((v) => !v);
        }
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    vaultStatus,
    activeSession,
    handleGuardedTopBarExportCSV,
    handleLockWorkspace,
    handleModeChange,
    handleUndo,
    handleRedo,
    mode,
    doneOpen,
    importOpen,
    restoreOpen,
    passwordModalOpen,
    shortcutsOpen,
    gettingStartedOpen,
    pendingTopBarExport,
    cycleTheme,
  ]);

  const historyAvailability = getHistoryAvailability(historyMap[activeSession.config.id]);
  const showFirstRunWelcome =
    vaultStatus === 'none' && !welcomeDismissed && !erasedNotice;

  return (
    <div className="min-h-screen overflow-x-clip bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors">
      <TopBar
        mode={mode}
        onChangeMode={handleModeChange}
        theme={theme}
        onChangeTheme={setTheme}
        onOpenGettingStarted={() => setGettingStartedOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenDone={() => setDoneOpen(true)}
        onOpenSecurity={() => {
          setPasswordModalMode('security');
          setPasswordModalError(null);
          setPasswordModalOpen(true);
        }}
        onLockWorkspace={() => void handleLockWorkspace(false)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={historyAvailability.canUndo}
        canRedo={historyAvailability.canRedo}
        undoLabel={historyAvailability.undoLabel}
        redoLabel={historyAvailability.redoLabel}
        onExportCSV={handleGuardedTopBarExportCSV}
        onExportExcel={handleGuardedTopBarExportExcel}
        onBackupWorkspace={handleBackupWorkspace}
        onTriggerRestoreBackup={handleTriggerRestoreBackup}
        session={activeSession}
        vaultStatus={vaultStatus}
        saveStatus={saveStatus}
        saveError={saveError}
      />

      {erasedNotice && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-900">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 text-xs font-medium text-emerald-800 dark:text-emerald-300">
            <span>All local examination data and encrypted recovery copies have been erased.</span>
            <button
              type="button"
              onClick={() => setErasedNotice(false)}
              className="underline hover:no-underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {vaultStatus === 'unlocked' && legacyCleanupWarning && (
        <div
          role="alert"
          className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                {legacyCleanupWarning} Encrypted workspace is active, but older unencrypted storage keys may still remain.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                const retry = clearLegacyPlaintextStorage();
                if (retry.ok) {
                  setLegacyCleanupWarning(null);
                } else {
                  setLegacyCleanupWarning(retry.error || 'Legacy cleanup still failing.');
                }
              }}
              className="px-2.5 py-1 font-semibold rounded bg-amber-600 hover:bg-amber-700 text-white shrink-0"
            >
              Retry Plaintext Cleanup
            </button>
          </div>
        </div>
      )}

      {vaultStatus === 'unlocked' && saveStatus === 'error' && saveError && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-red-800 dark:text-red-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{saveError}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void flushPendingSave(commitSetupIfNeededSynchronously())}
                className="px-2.5 py-1 font-semibold rounded bg-red-600 hover:bg-red-700 text-white"
              >
                Retry Save
              </button>
              <button
                type="button"
                onClick={handleBackupWorkspace}
                className="px-2.5 py-1 font-semibold rounded border border-red-300 dark:border-red-700 bg-[var(--bg-surface)] text-red-700 dark:text-red-200 hover:bg-red-100/60 dark:hover:bg-red-950/50 transition-colors"
              >
                Download Full Backup (.json)
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    handleExportCSV(activeSession);
                  } catch {
                    // surfaced above
                  }
                }}
                className="px-2.5 py-1 font-medium rounded border border-red-200 dark:border-red-800 bg-[var(--bg-surface)] text-red-700 dark:text-red-300 hover:bg-red-100/60 dark:hover:bg-red-950/50 transition-colors"
              >
                Export Active CSV
              </button>
            </div>
          </div>
        </div>
      )}

      {vaultStatus !== 'unlocked' ? (
        showFirstRunWelcome ? (
          <WelcomeView
            mode="first-run"
            onStartNewWorkspace={handleOpenNewWorkspaceFlow}
            onTriggerImport={() => {
              dismissWelcome();
              handleTriggerImport();
            }}
            onTriggerRestoreBackup={() => {
              dismissWelcome();
              handleTriggerRestoreBackup();
            }}
            onDismiss={dismissWelcome}
          />
        ) : (
          <RecoveryScreen
            status={vaultStatus}
            corruptedReason={corruptedReason}
            unlockBusy={unlockBusy}
            unlockError={unlockError}
            discardError={discardError}
            onUnlock={handleUnlockWorkspace}
            onDiscardWorkspace={handleDiscardWorkspace}
            onStartNewWorkspace={handleOpenNewWorkspaceFlow}
            onTriggerImport={handleTriggerImport}
            onTriggerRestoreBackup={handleTriggerRestoreBackup}
            onEncryptLegacyWorkspace={() => {
              dismissWelcome();
              pendingImportRef.current = null;
              pendingRestoreRef.current = null;
              setDiscardError(null);
              setPasswordModalMode('migrate');
              setPasswordModalError(null);
              setPasswordModalOpen(true);
            }}
          />
        )
      ) : (
        <>
          {mode === 'setup' && (
            <SetupView
              key={`${activeSession.config.id}-${setupNonce}`}
              session={activeSession}
              onApplySetup={handleApplySetup}
              onResetAllData={handleResetAllData}
              registerCommit={registerSetupCommit}
              onTriggerImport={handleTriggerImport}
              importNotice={importNotice}
              onDismissImportNotice={() => setImportNotice(null)}
            />
          )}

          {mode === 'entry' && (
            <FastEntryMonitor
              session={activeSession}
              onUpdateCell={handleUpdateCell}
              onSetCursor={handleSetCursor}
              onAddRow={handleAddRow}
              onOpenEchoCheck={() => setMode('echo')}
              selectionOverrides={fastEntrySelections[activeSession.config.id] ?? {}}
              onChangeSelectionOverrides={(next) => {
                const sid = activeSession.config.id;
                setFastEntrySelections((prev) => ({
                  ...prev,
                  [sid]: next,
                }));
              }}
              keypadMinimized={keypadMinimized}
              onToggleKeypadMinimized={setKeypadMinimized}
            />
          )}

          {mode === 'echo' && (
            <EchoCheckMonitor
              session={activeSession}
              settings={echoSettings}
              onUpdateSettings={setEchoSettings}
              onUpdateCell={handleUpdateCell}
              selectionOverrides={echoCheckSelections[activeSession.config.id] ?? {}}
              onChangeSelectionOverrides={(next) => {
                const sid = activeSession.config.id;
                setEchoCheckSelections((prev) => ({
                  ...prev,
                  [sid]: next,
                }));
              }}
            />
          )}

          {mode === 'grid' && (
            <SheetGridView
              session={activeSession}
              allSessions={sessions}
              onSelectSession={(id) => {
                setActiveId(id);
              }}
              onCreateNewSession={handleCreateNewSession}
              onDeleteSession={handleDeleteSession}
              onUpdateCell={handleUpdateCell}
              onJumpToEntry={(row, col) => {
                handleSetCursor(row, col);
                setMode('entry');
              }}
              onAddRow={handleAddRow}
              onInsertCalculatedColumn={(column, insertIndex) => {
                updateActiveSession(
                  (prev) => {
                    const idx = Math.max(0, Math.min(prev.config.columns.length, insertIndex));
                    const nextColumns = [
                      ...prev.config.columns.slice(0, idx),
                      column,
                      ...prev.config.columns.slice(idx),
                    ];
                    return applyConfigToSession(
                      prev,
                      { ...prev.config, columns: nextColumns },
                      false
                    );
                  },
                  {
                    kind: 'config',
                    label: `Insert calculated column "${column.header.trim() || 'Calculated'}"`,
                  }
                );
              }}
              onUpdateCalculatedColumn={(updatedColumn) => {
                updateActiveSession(
                  (prev) => {
                    const exists = prev.config.columns.some(
                      (c) => c.id === updatedColumn.id && c.mode === 'calculated'
                    );
                    if (!exists) return prev;
                    const nextColumns = prev.config.columns.map((c) =>
                      c.id === updatedColumn.id ? updatedColumn : c
                    );
                    return applyConfigToSession(
                      prev,
                      { ...prev.config, columns: nextColumns },
                      false
                    );
                  },
                  {
                    kind: 'config',
                    label: `Edit calculated column "${updatedColumn.header.trim() || 'Calculated'}"`,
                  }
                );
              }}
              onTriggerImport={handleTriggerImport}
              onBackupWorkspace={handleBackupWorkspace}
              onTriggerRestoreBackup={handleTriggerRestoreBackup}
              onExportCSV={handleExportCSV}
              onExportExcel={handleExportExcel}
            />
          )}
        </>
      )}

      <input
        ref={importInputRef}
        type="file"
        accept=".csv,.xlsx,.xls,.tsv,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={handleImportFileChange}
        className="hidden"
      />

      <input
        ref={backupInputRef}
        type="file"
        accept=".json,.marks-backup.json,application/json"
        aria-label="Select workspace backup file"
        onChange={handleBackupFileChange}
        className="hidden"
      />

      <ImportModal
        open={importOpen}
        loading={importBusy}
        workbook={importWorkbook}
        error={importError}
        hasExistingData={activeHasEnteredData}
        currentSheetInfo={currentSheetInfo}
        onChooseFile={handleTriggerImport}
        onConfirm={handleConfirmImport}
        onClose={() => {
          importRequestIdRef.current++;
          setImportBusy(false);
          setImportOpen(false);
        }}
      />

      <RestoreBackupModal
        open={restoreOpen}
        loading={restoreLoading}
        restoring={restoreRestoring}
        fileName={restoreFileName}
        summary={restoreSummary}
        payload={restorePayload}
        parseError={restoreParseError}
        restoreError={restoreActionError}
        vaultStatus={vaultStatus}
        existingSummary={
          vaultStatus === 'unlocked' && sessions.length > 0
            ? summarizeWorkspacePayload({ sessions, echoSettings, securitySettings })
            : null
        }
        onChooseFile={handleTriggerRestoreBackup}
        onDownloadCurrentBackup={
          vaultStatus === 'unlocked' ? handleBackupWorkspace : undefined
        }
        onConfirmRestore={handleConfirmRestoreBackup}
        onClose={() => {
          backupRequestIdRef.current++;
          setRestoreLoading(false);
          setRestoreRestoring(false);
          setRestoreOpen(false);
        }}
      />

      <PasswordModal
        open={passwordModalOpen}
        mode={passwordModalMode}
        currentTimeoutMs={securitySettings.inactivityTimeoutMs}
        busy={passwordModalBusy}
        externalError={passwordModalError}
        onClose={() => {
          pendingImportRef.current = null;
          pendingRestoreRef.current = null;
          setPasswordModalOpen(false);
        }}
        onCreatePassword={handleCreateOrMigratePassword}
        onUpdateSecuritySettings={handleUpdateSecuritySettings}
        onChangePassword={handleChangePassword}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {gettingStartedOpen && (
        <WelcomeView
          mode="guide"
          onDismiss={() => setGettingStartedOpen(false)}
        />
      )}

      <DoneModal
        open={doneOpen}
        sessions={sessions}
        activeId={activeId}
        exportedRevisions={exportedRevisions}
        onExportCSV={handleExportCSV}
        onExportExcel={handleExportExcel}
        onExportAllExcel={handleExportAllExcel}
        onReviewIssue={(sheetId, row, col) => {
          setActiveId(sheetId);
          setSessions((prevList) =>
            prevList.map((s) => (s.config.id === sheetId ? setSessionCursor(s, row, col) : s))
          );
          setDoneOpen(false);
          setMode('grid');
        }}
        onCancel={() => setDoneOpen(false)}
        onConfirmFinalize={handleConfirmFinalizeErase}
      />

      {pendingTopBarExport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
          role="alertdialog"
          aria-modal="true"
          aria-label="Confirm export with verification issues"
          onClick={() => setPendingTopBarExport(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl p-5 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Issues detected before exporting {pendingTopBarExport.format.toUpperCase()}
              </h2>
              <p className="text-[var(--text-secondary)]">
                <strong>{pendingTopBarExport.session.config.name}</strong> has{' '}
                {pendingTopBarExport.warnings.join(', ')}. Exporting will save the current data without modifying any values.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingTopBarExport(null)}
                className="px-3 py-1.5 font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const s = pendingTopBarExport.session;
                  setPendingTopBarExport(null);
                  setActiveId(s.config.id);
                  setMode('grid');
                }}
                className="px-3 py-1.5 font-medium rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200"
              >
                Review in Full Sheet
              </button>
              <button
                type="button"
                onClick={() => {
                  const { session: target, format } = pendingTopBarExport;
                  setPendingTopBarExport(null);
                  if (format === 'csv') {
                    handleExportCSV(target);
                  } else {
                    void handleExportExcel(target, format);
                  }
                }}
                className="px-3 py-1.5 font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white"
              >
                Export Anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
