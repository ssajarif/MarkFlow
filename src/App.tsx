import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { DoneModal } from './components/DoneModal';
import { EchoCheckMonitor } from './components/EchoCheckMonitor';
import { FastEntryMonitor } from './components/FastEntryMonitor';
import { ImportModal } from './components/ImportModal';
import { PasswordModal, PasswordModalMode } from './components/PasswordModal';
import { RecoveryScreen } from './components/RecoveryScreen';
import { SetupView } from './components/SetupView';
import { SheetGridView } from './components/SheetGridView';
import { ShortcutsModal } from './components/ShortcutsModal';
import { TopBar } from './components/TopBar';
import {
  AppMode,
  DecryptedWorkspacePayload,
  EchoSettings,
  EncryptedWorkspaceEnvelope,
  SaveStatus,
  SheetConfig,
  SheetSession,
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
import { exportSessionToCSV, exportSessionToExcel } from './utils/exportData';
import {
  buildImportedSession,
  ParsedImportWorkbook,
  ParsedSheetTable,
  parseImportFile,
} from './utils/importData';
import {
  applyConfigToSession,
  createInitialSession,
  createPopulatedRow,
  generateRowHeader,
  getFirstEditableColumnIndex,
} from './utils/seqAndSuffix';
import {
  clearLegacyPlaintextStorage,
  clearWorkspaceStorage,
  DEFAULT_ECHO_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  inspectStoredWorkspace,
  loadTheme,
  parseDecryptedWorkspacePayload,
  readAndValidateLegacyWorkspace,
  saveTheme,
  writeEncryptedVault,
} from './utils/storage';

interface PendingImportParams {
  fileName: string;
  table: ParsedSheetTable;
  hasHeaderRow: boolean;
  includeDataRows: boolean;
}

export default function App() {
  const [initialInspection] = useState(() => inspectStoredWorkspace());

  const [vaultStatus, setVaultStatus] = useState<VaultStatus>(initialInspection.status);
  const [corruptedReason, setCorruptedReason] = useState<string | undefined>(
    initialInspection.corruptedReason
  );
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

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
  const [exportedSessionIds, setExportedSessionIds] = useState<Set<string>>(() => new Set());

  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [erasedNotice, setErasedNotice] = useState(false);

  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [passwordModalMode, setPasswordModalMode] = useState<PasswordModalMode>('create');
  const [passwordModalBusy, setPasswordModalBusy] = useState(false);
  const [passwordModalError, setPasswordModalError] = useState<string | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [importWorkbook, setImportWorkbook] = useState<ParsedImportWorkbook | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [setupNonce, setSetupNonce] = useState(0);

  // Refs for cryptographic material & synchronized state
  const keyMaterialRef = useRef<VaultKeyMaterial | null>(null);
  const lockedEnvelopeRef = useRef<EncryptedWorkspaceEnvelope | null>(initialInspection.envelope);
  const pendingImportRef = useRef<PendingImportParams | null>(null);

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

  const skipSaveRef = useRef(false);
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const lockingRef = useRef(false);
  const setupCommitRef = useRef<(() => void) | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const lastActivityRef = useRef<number>(Date.now());

  const activeSession =
    sessions.find((s) => s.config.id === activeId) ?? sessions[0] ?? createInitialSession();

  // Apply theme class to <html> and persist non-sensitive theme preference
  useEffect(() => {
    saveTheme(theme);
  }, [theme]);

  const clearScheduledSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const buildCurrentPayload = useCallback((): DecryptedWorkspacePayload => {
    return {
      v: 1,
      sessions: sessionsRef.current,
      activeId: activeIdRef.current,
      echoSettings: echoSettingsRef.current,
      securitySettings: securitySettingsRef.current,
    };
  }, []);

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

      const task = saveChainRef.current.then(async () => {
        if (vaultStatusRef.current !== 'unlocked' || keyMaterialRef.current !== material) {
          return false;
        }
        try {
          const serialized = JSON.stringify(payload);
          const envelope = await encryptWithKeyMaterial(serialized, material);
          // Re-verify unlocked & active key before committing to localStorage
          if (vaultStatusRef.current !== 'unlocked' || keyMaterialRef.current !== material) {
            return false;
          }
          const writeRes = writeEncryptedVault(envelope);
          if (!writeRes.ok) {
            setSaveStatus('error');
            setSaveError(writeRes.error);
            return false;
          }
          lockedEnvelopeRef.current = envelope;
          setSaveStatus('saved');
          setSaveError(null);
          return true;
        } catch (err) {
          setSaveStatus('error');
          setSaveError(
            err instanceof Error
              ? err.message
              : 'Encryption or local storage write failed. Export a CSV backup now.'
          );
          return false;
        }
      });

      saveChainRef.current = task.then(
        () => undefined,
        () => undefined
      );
      return task;
    },
    [buildCurrentPayload]
  );

  const flushPendingSave = useCallback(async () => {
    clearScheduledSave();
    if (vaultStatusRef.current === 'unlocked' && dirtyRef.current) {
      await enqueueEncryptedSave();
    } else {
      await saveChainRef.current;
    }
  }, [clearScheduledSave, enqueueEncryptedSave]);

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

  // Flush pending encrypted save when tab becomes hidden (never depends on beforeunload/unload)
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === 'hidden' && vaultStatusRef.current === 'unlocked') {
        void flushPendingSave();
      }
    }
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [flushPendingSave]);

  const releaseMemoryAndLock = useCallback(() => {
    clearScheduledSave();
    dirtyRef.current = false;
    keyMaterialRef.current = null;
    pendingImportRef.current = null;
    setupCommitRef.current = null;

    setSessions([]);
    setActiveId('');
    setEchoSettings({ ...DEFAULT_ECHO_SETTINGS });
    setExportedSessionIds(new Set());
    setImportOpen(false);
    setImportWorkbook(null);
    setImportError(null);
    setImportNotice(null);
    setDoneOpen(false);
    setShortcutsOpen(false);
    setPasswordModalOpen(false);
    setUnlockError(null);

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
  }, [clearScheduledSave]);

  const handleLockWorkspace = useCallback(async () => {
    if (vaultStatusRef.current !== 'unlocked' || lockingRef.current) return;
    lockingRef.current = true;
    try {
      if (modeRef.current === 'setup') {
        setupCommitRef.current?.();
      }
      // Allow React state updates from setupCommitRef to settle into refs if needed, then flush
      await new Promise((r) => window.setTimeout(r, 0));
      await flushPendingSave();
    } finally {
      releaseMemoryAndLock();
      lockingRef.current = false;
    }
  }, [flushPendingSave, releaseMemoryAndLock]);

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
        void handleLockWorkspace();
      }
    }, 5000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bumpActivity));
      window.clearInterval(interval);
    };
  }, [vaultStatus, securitySettings.inactivityTimeoutMs, handleLockWorkspace]);

  // Export handlers that also mark sheets exported in memory
  const markExported = useCallback((sessionId: string) => {
    setExportedSessionIds((prev) => {
      if (prev.has(sessionId)) return prev;
      const next = new Set(prev);
      next.add(sessionId);
      return next;
    });
  }, []);

  const handleExportCSV = useCallback(
    (targetSession: SheetSession) => {
      exportSessionToCSV(targetSession);
      markExported(targetSession.config.id);
    },
    [markExported]
  );

  const handleExportExcel = useCallback(
    async (targetSession: SheetSession, format: 'xlsx' | 'xls') => {
      await exportSessionToExcel(targetSession, format);
      markExported(targetSession.config.id);
    },
    [markExported]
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
    try {
      const { plaintextJson, material, envelope } = await decryptEnvelopeWithPassword(
        env,
        password
      );
      const payload = parseDecryptedWorkspacePayload(plaintextJson);

      skipSaveRef.current = false;
      dirtyRef.current = false;
      keyMaterialRef.current = material;
      lockedEnvelopeRef.current = envelope;

      const restoredActive =
        payload.sessions.find((s) => s.config.id === payload.activeId) ?? payload.sessions[0];

      setSessions(payload.sessions);
      setActiveId(restoredActive.config.id);
      setEchoSettings(payload.echoSettings);
      setSecuritySettings(payload.securitySettings);
      setExportedSessionIds(new Set());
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
  }, []);

  // Discard saved/corrupted/legacy workspace after confirmation
  const handleDiscardWorkspace = useCallback(() => {
    clearScheduledSave();
    dirtyRef.current = false;
    keyMaterialRef.current = null;
    lockedEnvelopeRef.current = null;
    pendingImportRef.current = null;
    clearWorkspaceStorage();
    setSessions([]);
    setActiveId('');
    setUnlockError(null);
    setCorruptedReason(undefined);
    setSaveStatus('idle');
    setSaveError(null);
    setVaultStatus('none');
  }, [clearScheduledSave]);

  // Create new encrypted workspace (or migrate legacy, or finalize pending import)
  const handleCreateOrMigratePassword = useCallback(
    async (password: string, inactivityTimeoutMs: number) => {
      setPasswordModalBusy(true);
      setPasswordModalError(null);
      try {
        const material = await createVaultKeyMaterial(password);
        const nextSec: WorkspaceSecuritySettings = { inactivityTimeoutMs };

        let nextSessions: SheetSession[];
        let nextActiveId: string;
        let nextEcho: EchoSettings = { ...DEFAULT_ECHO_SETTINGS };
        let nextMode: AppMode = 'setup';
        let nextNotice: string | null = null;

        if (passwordModalMode === 'migrate') {
          const legacy = readAndValidateLegacyWorkspace();
          nextSessions = legacy.sessions;
          nextActiveId = legacy.activeId;
          nextEcho = legacy.echoSettings;
          const active =
            nextSessions.find((s) => s.config.id === nextActiveId) ?? nextSessions[0];
          nextMode = active.setupCompleted ? 'entry' : 'setup';
        } else if (pendingImportRef.current) {
          const pending = pendingImportRef.current;
          const {
            session: importedSession,
            missingHeaderCount,
            importedRowCount,
            truncatedColumnCount,
          } = buildImportedSession(
            pending.fileName,
            pending.table,
            pending.hasHeaderRow,
            pending.includeDataRows
          );
          nextSessions = [importedSession];
          nextActiveId = importedSession.config.id;
          nextMode = 'setup';

          const colWord = importedSession.config.columns.length === 1 ? 'column' : 'columns';
          const rowPart =
            importedRowCount > 0
              ? `${importedRowCount} ${importedRowCount === 1 ? 'entry' : 'entries'} across `
              : 'template with ';
          const missingPart =
            missingHeaderCount > 0
              ? ` Fill in the ${missingHeaderCount} missing column ${missingHeaderCount === 1 ? 'header' : 'headers'} highlighted below before starting Fast Entry.`
              : ' Review column headers or modes below, then start Fast Entry.';
          const truncPart =
            truncatedColumnCount > 0
              ? ` Note: ${truncatedColumnCount} extra ${truncatedColumnCount === 1 ? 'column beyond 32 was' : 'columns beyond 32 were'} omitted.`
              : '';
          nextNotice = `Imported ${rowPart}${importedSession.config.columns.length} ${colWord} from ${pending.fileName}.${missingPart}${truncPart}`;
        } else {
          const initial = createInitialSession();
          nextSessions = [initial];
          nextActiveId = initial.config.id;
          nextMode = 'setup';
        }

        const payload: DecryptedWorkspacePayload = {
          v: 1,
          sessions: nextSessions,
          activeId: nextActiveId,
          echoSettings: nextEcho,
          securitySettings: nextSec,
        };

        const envelope = await encryptWithKeyMaterial(JSON.stringify(payload), material);
        const writeRes = writeEncryptedVault(envelope);
        if (!writeRes.ok) {
          setPasswordModalError(writeRes.error);
          return;
        }

        if (passwordModalMode === 'migrate') {
          clearLegacyPlaintextStorage();
        }

        pendingImportRef.current = null;
        skipSaveRef.current = false;
        dirtyRef.current = false;
        keyMaterialRef.current = material;
        lockedEnvelopeRef.current = envelope;

        setSessions(nextSessions);
        setActiveId(nextActiveId);
        setEchoSettings(nextEcho);
        setSecuritySettings(nextSec);
        setExportedSessionIds(new Set());
        setImportNotice(nextNotice);
        setErasedNotice(false);
        setSaveStatus('saved');
        setSaveError(null);
        setMode(nextMode);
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
    [passwordModalMode]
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

  // Change password while unlocked (verifies current password first)
  const handleChangePassword = useCallback(
    async (currentPassword: string, newPassword: string, inactivityTimeoutMs: number) => {
      setPasswordModalBusy(true);
      setPasswordModalError(null);
      try {
        await flushPendingSave();
        const env = lockedEnvelopeRef.current ?? inspectStoredWorkspace().envelope;
        if (!env) {
          setPasswordModalError('No encrypted snapshot available to verify current password.');
          return;
        }

        try {
          await decryptEnvelopeWithPassword(env, currentPassword);
        } catch {
          setPasswordModalError('Current password is incorrect.');
          return;
        }

        const newMaterial = await createVaultKeyMaterial(newPassword);
        const nextSec: WorkspaceSecuritySettings = { inactivityTimeoutMs };
        const nextPayload: DecryptedWorkspacePayload = {
          ...buildCurrentPayload(),
          securitySettings: nextSec,
        };
        const newEnvelope = await encryptWithKeyMaterial(
          JSON.stringify(nextPayload),
          newMaterial
        );
        const writeRes = writeEncryptedVault(newEnvelope);
        if (!writeRes.ok) {
          setPasswordModalError(writeRes.error);
          return;
        }

        keyMaterialRef.current = newMaterial;
        lockedEnvelopeRef.current = newEnvelope;
        dirtyRef.current = false;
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
    [buildCurrentPayload, flushPendingSave]
  );

  const updateActiveSession = useCallback(
    (updater: (prev: SheetSession) => SheetSession) => {
      skipSaveRef.current = false;
      setErasedNotice(false);
      setSessions((prevList) =>
        prevList.map((s) => (s.config.id === activeId ? updater(s) : s))
      );
    },
    [activeId]
  );

  const handleUpdateCell = useCallback(
    (row: number, col: number, value: string) => {
      updateActiveSession((prev) => {
        if (prev.rows[row]?.[col] === value) return prev;
        const nextRows = prev.rows.map((r, rIdx) => {
          if (rIdx !== row) return r;
          const copy = [...r];
          copy[col] = value;
          return copy;
        });
        return {
          ...prev,
          rows: nextRows,
          updatedAt: Date.now(),
        };
      });
    },
    [updateActiveSession]
  );

  const handleSetCursor = useCallback(
    (row: number, col: number) => {
      updateActiveSession((prev) => {
        const clampedRow = Math.max(0, Math.min(prev.rows.length - 1, row));
        const clampedCol = Math.max(0, Math.min(prev.config.columns.length - 1, col));
        if (prev.activeRow === clampedRow && prev.activeCol === clampedCol) return prev;
        return {
          ...prev,
          activeRow: clampedRow,
          activeCol: clampedCol,
        };
      });
    },
    [updateActiveSession]
  );

  const handleAddRow = useCallback(
    (focusNewRow = true) => {
      updateActiveSession((prev) => {
        const nextIndex = prev.rows.length;
        const newRow = createPopulatedRow(prev.config.columns, nextIndex);
        const newHeader = generateRowHeader(prev.config, nextIndex);
        const firstEditable = getFirstEditableColumnIndex(prev.config);
        return {
          ...prev,
          rows: [...prev.rows, newRow],
          rowHeaders: [...prev.rowHeaders, newHeader],
          activeRow: focusNewRow ? nextIndex : prev.activeRow,
          activeCol: focusNewRow ? firstEditable : prev.activeCol,
          updatedAt: Date.now(),
        };
      });
    },
    [updateActiveSession]
  );

  const handleApplySetup = useCallback(
    (nextConfig: SheetConfig, forceRefillSequential: boolean, navigateToEntry = true) => {
      updateActiveSession((prev) =>
        applyConfigToSession(prev, nextConfig, forceRefillSequential)
      );
      if (navigateToEntry) {
        setMode('entry');
      }
    },
    [updateActiveSession]
  );

  const handleModeChange = useCallback(
    (nextMode: AppMode) => {
      if (mode === 'setup' && nextMode !== 'setup') {
        setupCommitRef.current?.();
      }
      setMode(nextMode);
    },
    [mode]
  );

  const registerSetupCommit = useCallback((fn: (() => void) | null) => {
    setupCommitRef.current = fn;
  }, []);

  const handleResetAllData = useCallback(() => {
    updateActiveSession((prev) => {
      const count = Math.max(1, prev.config.initialRowCount);
      const freshRows = Array.from({ length: count }, (_, r) =>
        createPopulatedRow(prev.config.columns, r)
      );
      return {
        ...prev,
        rows: freshRows,
        activeRow: 0,
        activeCol: getFirstEditableColumnIndex(prev.config),
        updatedAt: Date.now(),
      };
    });
  }, [updateActiveSession]);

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
      setSessions(remaining);
      if (activeId === id) {
        setActiveId(remaining[0].config.id);
      }
    },
    [sessions, activeId]
  );

  const handleConfirmDoneEraseAll = useCallback(
    async (exportUnexportedFirst: boolean) => {
      if (exportUnexportedFirst) {
        const unexported = sessionsRef.current.filter(
          (s) => !exportedSessionIds.has(s.config.id)
        );
        for (let i = 0; i < unexported.length; i++) {
          handleExportCSV(unexported[i]);
          if (i < unexported.length - 1) {
            await new Promise((r) => window.setTimeout(r, 150));
          }
        }
      }

      clearScheduledSave();
      skipSaveRef.current = true;
      dirtyRef.current = false;
      keyMaterialRef.current = null;
      lockedEnvelopeRef.current = null;
      pendingImportRef.current = null;
      clearWorkspaceStorage();

      setSessions([]);
      setActiveId('');
      setEchoSettings({ ...DEFAULT_ECHO_SETTINGS });
      setSecuritySettings({ ...DEFAULT_SECURITY_SETTINGS });
      setExportedSessionIds(new Set());
      setDoneOpen(false);
      setImportNotice(null);
      setSaveStatus('idle');
      setSaveError(null);
      setErasedNotice(true);
      setVaultStatus('none');
    },
    [clearScheduledSave, exportedSessionIds, handleExportCSV]
  );

  const activeHasEnteredData =
    vaultStatus === 'unlocked' &&
    activeSession.rows.some((row) =>
      row.some((val, cIdx) => {
        if (activeSession.config.columns[cIdx]?.mode === 'sequential') return false;
        return val.trim() !== '';
      })
    );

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
      setImportError(null);
      try {
        const parsed = await parseImportFile(file);
        setImportWorkbook(parsed);
        setImportOpen(true);
      } catch (err) {
        setImportWorkbook(null);
        setImportError(
          err instanceof Error ? err.message : 'Could not read the selected file.'
        );
        setImportOpen(true);
      }
    },
    []
  );

  const handleConfirmImport = useCallback(
    ({
      table,
      hasHeaderRow,
      includeDataRows,
      importAsNewSheet,
    }: {
      table: ParsedSheetTable;
      hasHeaderRow: boolean;
      includeDataRows: boolean;
      importAsNewSheet: boolean;
    }) => {
      if (!importWorkbook) return;

      if (vaultStatus !== 'unlocked') {
        pendingImportRef.current = {
          fileName: importWorkbook.fileName,
          table,
          hasHeaderRow,
          includeDataRows,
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
        missingHeaderCount,
        importedRowCount,
        truncatedColumnCount,
      } = buildImportedSession(
        importWorkbook.fileName,
        table,
        hasHeaderRow,
        includeDataRows,
        importAsNewSheet ? undefined : activeSession
      );

      if (importAsNewSheet) {
        setSessions((prev) => [...prev, importedSession]);
        setActiveId(importedSession.config.id);
      } else {
        setSessions((prev) =>
          prev.map((s) => (s.config.id === activeId ? importedSession : s))
        );
      }

      const colWord = importedSession.config.columns.length === 1 ? 'column' : 'columns';
      const rowPart =
        importedRowCount > 0
          ? `${importedRowCount} ${importedRowCount === 1 ? 'entry' : 'entries'} across `
          : 'template with ';
      const missingPart =
        missingHeaderCount > 0
          ? ` Fill in the ${missingHeaderCount} missing column ${missingHeaderCount === 1 ? 'header' : 'headers'} highlighted below before starting Fast Entry.`
          : ' Review column headers or modes below, then start Fast Entry.';
      const truncPart =
        truncatedColumnCount > 0
          ? ` Note: ${truncatedColumnCount} extra ${truncatedColumnCount === 1 ? 'column beyond 32 was' : 'columns beyond 32 were'} omitted.`
          : '';

      setImportNotice(
        `Imported ${rowPart}${importedSession.config.columns.length} ${colWord} from ${importWorkbook.fileName}.${missingPart}${truncPart}`
      );
      setSetupNonce((n) => n + 1);
      setImportOpen(false);
      setMode('setup');
    },
    [vaultStatus, importWorkbook, activeSession, activeId]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;

      // Theme toggle always available
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
        return;
      }

      if (vaultStatus !== 'unlocked') {
        return;
      }

      if (mod && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        void handleLockWorkspace();
        return;
      }

      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleExportCSV(activeSession);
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
  }, [vaultStatus, activeSession, handleExportCSV, handleLockWorkspace, handleModeChange, mode]);

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <TopBar
        mode={mode}
        onChangeMode={handleModeChange}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenDone={() => setDoneOpen(true)}
        onOpenSecurity={() => {
          setPasswordModalMode('security');
          setPasswordModalError(null);
          setPasswordModalOpen(true);
        }}
        onLockWorkspace={() => void handleLockWorkspace()}
        onExportCSV={handleExportCSV}
        onExportExcel={handleExportExcel}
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
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void enqueueEncryptedSave()}
                className="px-2.5 py-1 font-semibold rounded bg-red-600 hover:bg-red-700 text-white"
              >
                Retry Save
              </button>
              <button
                type="button"
                onClick={() => handleExportCSV(activeSession)}
                className="px-2.5 py-1 font-semibold rounded border border-red-300 dark:border-red-700 bg-white dark:bg-slate-900 text-red-700 dark:text-red-200"
              >
                Download CSV Backup
              </button>
            </div>
          </div>
        </div>
      )}

      {vaultStatus !== 'unlocked' ? (
        <RecoveryScreen
          status={vaultStatus}
          corruptedReason={corruptedReason}
          unlockBusy={unlockBusy}
          unlockError={unlockError}
          onUnlock={handleUnlockWorkspace}
          onDiscardWorkspace={handleDiscardWorkspace}
          onStartNewWorkspace={() => {
            pendingImportRef.current = null;
            setErasedNotice(false);
            setPasswordModalMode('create');
            setPasswordModalError(null);
            setPasswordModalOpen(true);
          }}
          onTriggerImport={handleTriggerImport}
          onEncryptLegacyWorkspace={() => {
            pendingImportRef.current = null;
            setPasswordModalMode('migrate');
            setPasswordModalError(null);
            setPasswordModalOpen(true);
          }}
        />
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
            />
          )}

          {mode === 'echo' && (
            <EchoCheckMonitor
              session={activeSession}
              settings={echoSettings}
              onUpdateSettings={setEchoSettings}
              onUpdateCell={handleUpdateCell}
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
              onTriggerImport={handleTriggerImport}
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

      <ImportModal
        open={importOpen}
        workbook={importWorkbook}
        error={importError}
        hasExistingData={activeHasEnteredData}
        onChooseFile={handleTriggerImport}
        onConfirm={handleConfirmImport}
        onClose={() => setImportOpen(false)}
      />

      <PasswordModal
        open={passwordModalOpen}
        mode={passwordModalMode}
        currentTimeoutMs={securitySettings.inactivityTimeoutMs}
        busy={passwordModalBusy}
        externalError={passwordModalError}
        onClose={() => setPasswordModalOpen(false)}
        onCreatePassword={handleCreateOrMigratePassword}
        onUpdateSecuritySettings={handleUpdateSecuritySettings}
        onChangePassword={handleChangePassword}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <DoneModal
        open={doneOpen}
        sessions={sessions}
        activeId={activeId}
        exportedSessionIds={exportedSessionIds}
        onExportCSV={handleExportCSV}
        onExportExcel={handleExportExcel}
        onCancel={() => setDoneOpen(false)}
        onConfirmEraseAll={handleConfirmDoneEraseAll}
      />
    </div>
  );
}
