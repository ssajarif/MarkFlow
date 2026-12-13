import { useCallback, useEffect, useRef, useState } from 'react';
import { DoneModal } from './components/DoneModal';
import { EchoCheckMonitor } from './components/EchoCheckMonitor';
import { FastEntryMonitor } from './components/FastEntryMonitor';
import { ImportModal } from './components/ImportModal';
import { SetupView } from './components/SetupView';
import { SheetGridView } from './components/SheetGridView';
import { ShortcutsModal } from './components/ShortcutsModal';
import { TopBar } from './components/TopBar';
import { AppMode, EchoSettings, SheetConfig, SheetSession, ThemeMode } from './types';
import { exportSessionToCSV } from './utils/exportData';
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
  clearStoredSessions,
  loadActiveSessionId,
  loadAllSessions,
  loadEchoSettings,
  loadTheme,
  saveActiveSessionId,
  saveAllSessions,
  saveEchoSettings,
  saveTheme,
} from './utils/storage';

export default function App() {
  const [sessions, setSessions] = useState<SheetSession[]>(() => loadAllSessions());
  const [activeId, setActiveId] = useState<string>(() => loadActiveSessionId(sessions));
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [echoSettings, setEchoSettings] = useState<EchoSettings>(() => loadEchoSettings());

  const activeSession =
    sessions.find((s) => s.config.id === activeId) ?? sessions[0];

  const [mode, setMode] = useState<AppMode>(() =>
    activeSession.setupCompleted ? 'entry' : 'setup'
  );
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [erasedNotice, setErasedNotice] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importWorkbook, setImportWorkbook] = useState<ParsedImportWorkbook | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [setupNonce, setSetupNonce] = useState(0);

  const skipSaveRef = useRef(false);
  const setupCommitRef = useRef<(() => void) | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;

  // Apply theme class to <html> and persist
  useEffect(() => {
    saveTheme(theme);
  }, [theme]);

  // Persist sessions immediately on every update (unless freshly wiped by Done)
  useEffect(() => {
    if (skipSaveRef.current) {
      return;
    }
    saveAllSessions(sessions);
  }, [sessions]);

  // Persist active session ID
  useEffect(() => {
    if (skipSaveRef.current) {
      return;
    }
    saveActiveSessionId(activeId);
  }, [activeId]);

  // Persist echo settings
  useEffect(() => {
    saveEchoSettings(echoSettings);
  }, [echoSettings]);

  // Extra safeguard on page hide / close
  useEffect(() => {
    const flush = () => {
      if (!skipSaveRef.current) {
        saveAllSessions(sessionsRef.current);
      }
    };
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, []);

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

  const handleConfirmDone = useCallback(() => {
    exportSessionToCSV(activeSession);
    skipSaveRef.current = true;
    clearStoredSessions();
    const blank = createInitialSession();
    setSessions([blank]);
    setActiveId(blank.config.id);
    setDoneOpen(false);
    setErasedNotice(true);
    setImportNotice(null);
    setMode('setup');
  }, [activeSession]);

  const activeHasEnteredData = activeSession.rows.some((row) =>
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
      skipSaveRef.current = false;
      setErasedNotice(false);

      const { session: importedSession, missingHeaderCount, importedRowCount } =
        buildImportedSession(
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

      setImportNotice(
        `Imported ${rowPart}${importedSession.config.columns.length} ${colWord} from ${importWorkbook.fileName}.${missingPart}`
      );
      setSetupNonce((n) => n + 1);
      setImportOpen(false);
      setMode('setup');
    },
    [importWorkbook, activeSession, activeId]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        exportSessionToCSV(activeSession);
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

      if (mod && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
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
  }, [activeSession, handleModeChange, mode]);

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <TopBar
        mode={mode}
        onChangeMode={handleModeChange}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenDone={() => setDoneOpen(true)}
        session={activeSession}
      />

      {erasedNotice && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-900">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 text-xs font-medium text-emerald-800 dark:text-emerald-300">
            <span>CSV downloaded and all local exam data has been erased.</span>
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
        />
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

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <DoneModal
        open={doneOpen}
        sheetName={activeSession.config.name}
        otherSheetCount={Math.max(0, sessions.length - 1)}
        onCancel={() => setDoneOpen(false)}
        onConfirm={handleConfirmDone}
      />
    </div>
  );
}
