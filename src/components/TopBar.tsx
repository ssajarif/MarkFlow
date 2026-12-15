import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  Download,
  Keyboard,
  Lock,
  Monitor,
  Moon,
  Redo2,
  ShieldCheck,
  Sun,
  Undo2,
} from 'lucide-react';
import { AppMode, SaveStatus, SheetSession, ThemeMode, VaultStatus } from '../types';

interface TopBarProps {
  mode: AppMode;
  onChangeMode: (mode: AppMode) => void;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onOpenGettingStarted: () => void;
  onOpenShortcuts: () => void;
  onOpenDone: () => void;
  onOpenSecurity: () => void;
  onLockWorkspace: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  undoLabel?: string | null;
  redoLabel?: string | null;
  onExportCSV: (session: SheetSession) => void;
  onExportExcel: (session: SheetSession, format: 'xlsx' | 'xls') => Promise<void> | void;
  onBackupWorkspace: () => void;
  onTriggerRestoreBackup: () => void;
  session: SheetSession;
  vaultStatus: VaultStatus;
  saveStatus: SaveStatus;
  saveError: string | null;
}

export function TopBar({
  mode,
  onChangeMode,
  theme,
  onChangeTheme,
  onOpenGettingStarted,
  onOpenShortcuts,
  onOpenDone,
  onOpenSecurity,
  onLockWorkspace,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  undoLabel = null,
  redoLabel = null,
  onExportCSV,
  onExportExcel,
  onBackupWorkspace,
  onTriggerRestoreBackup,
  session,
  vaultStatus,
  saveStatus,
  saveError,
}: TopBarProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    }
    if (exportOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [exportOpen]);

  const isUnlocked = vaultStatus === 'unlocked';

  const navItems: { id: AppMode; label: string }[] = [
    { id: 'setup', label: 'Setup' },
    { id: 'entry', label: 'Fast Entry' },
    { id: 'echo', label: 'Echo Check' },
    { id: 'grid', label: 'Full Sheet' },
  ];

  const themeOptions: { id: ThemeMode; label: string; ariaLabel: string; Icon: typeof Sun }[] = [
    { id: 'system', label: 'System', ariaLabel: 'Use system theme', Icon: Monitor },
    { id: 'light', label: 'Light', ariaLabel: 'Use light theme', Icon: Sun },
    { id: 'dark', label: 'Dark', ariaLabel: 'Use dark theme', Icon: Moon },
  ];

  const saveLabel =
    saveStatus === 'error'
      ? 'Save failed'
      : saveStatus === 'saving'
        ? 'Saving...'
        : saveStatus === 'saved'
          ? 'Saved'
          : 'Not saved yet';

  return (
    <header className="md:sticky md:top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-page)]/95 backdrop-blur-sm">
      <div
        className={`max-w-7xl mx-auto px-2.5 sm:px-4 xl:px-5 py-2 flex flex-col gap-1.5 sm:gap-2 ${
          isUnlocked
            ? 'sm:flex-row sm:flex-wrap lg:flex-nowrap sm:items-center sm:justify-between lg:gap-2'
            : 'sm:flex-row sm:items-center sm:justify-between sm:gap-3'
        }`}
      >
        {/* Container 1: Identity / Brand Header */}
        <div
          data-topbar-section="identity"
          className="order-1 w-full sm:w-auto flex items-center justify-between sm:justify-start gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 lg:px-2.5 xl:px-3 py-1.5 shadow-2xs shrink-0"
        >
          {isUnlocked ? (
            <button
              type="button"
              onClick={() => onChangeMode('entry')}
              className="text-base font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded px-0.5 min-h-[32px] inline-flex items-center"
            >
              MarkFlow
            </button>
          ) : (
            <span className="text-base font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 px-0.5 min-h-[32px] inline-flex items-center">
              MarkFlow
            </span>
          )}

          {isUnlocked && (
            <span
              title={saveError ?? saveLabel}
              aria-live="polite"
              className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                saveStatus === 'error'
                  ? 'text-red-700 dark:text-red-300'
                  : saveStatus === 'saved'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-[var(--text-muted)]'
              }`}
            >
              <span className="hidden sm:inline lg:hidden xl:inline text-[var(--border-strong)]" aria-hidden="true">
                ·
              </span>
              {saveStatus === 'error' ? (
                <AlertCircle className="w-3 h-3 shrink-0" />
              ) : (
                <span
                  aria-hidden="true"
                  className={`hidden lg:inline-block xl:hidden w-2 h-2 rounded-full shrink-0 ${
                    saveStatus === 'saved'
                      ? 'bg-emerald-600 dark:bg-emerald-400'
                      : saveStatus === 'saving'
                        ? 'bg-amber-500 animate-pulse'
                        : 'bg-[var(--text-muted)]'
                  }`}
                />
              )}
              <span className={saveStatus === 'error' ? 'inline' : 'inline lg:sr-only xl:not-sr-only'}>
                {saveLabel}
              </span>
            </span>
          )}
        </div>

        {/* Container 2: Workspace Mode Navigation (immediately below Identity on mobile, inline on tablet/desktop) */}
        {isUnlocked && (
          <nav
            data-topbar-section="navigation"
            aria-label="Workspace modes"
            className="order-2 w-full sm:w-auto grid grid-cols-4 items-stretch sm:flex sm:items-center gap-1 lg:gap-0.5 xl:gap-1 p-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] shadow-2xs shrink-0"
          >
            {navItems.map((item) => {
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeMode(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`min-w-0 h-full min-h-[38px] sm:min-h-[32px] inline-flex items-center justify-center px-1 sm:px-2.5 lg:px-2 xl:px-3 py-1 text-[11px] min-[360px]:text-xs sm:text-[13px] xl:text-sm font-medium rounded-lg transition-colors whitespace-normal sm:whitespace-nowrap text-center leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    active
                      ? 'bg-[var(--bg-surface)] text-blue-700 dark:text-blue-400 border border-[var(--border-subtle)] shadow-2xs font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]/60 border border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        )}

        {/* Container 3: Workspace Toolbar */}
        <div
          data-topbar-section="toolbar"
          role="toolbar"
          aria-label="Workspace actions"
          className={`order-3 flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-x-1.5 gap-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 sm:px-2.5 lg:px-2 xl:px-2.5 py-1.5 shadow-2xs min-w-0 ${
            isUnlocked ? 'w-full lg:w-auto' : 'w-full sm:w-auto'
          }`}
        >
          {isUnlocked && onUndo && onRedo && (
            <div className="order-4 sm:order-first inline-flex items-center gap-0.5 sm:pr-1 lg:pr-0.5 xl:pr-1 sm:border-r sm:border-[var(--border-subtle)] shrink-0">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Nothing to undo (Ctrl+Z)'}
                aria-label="Undo"
                className="min-h-[34px] min-w-[30px] min-[360px]:min-w-[34px] sm:min-h-[32px] sm:min-w-[30px] lg:min-h-[30px] lg:min-w-[28px] xl:min-h-[32px] xl:min-w-[32px] inline-flex items-center justify-center p-1 min-[360px]:p-1.5 lg:p-1 xl:p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                title={
                  redoLabel
                    ? `Redo: ${redoLabel} (Ctrl+Shift+Z)`
                    : 'Nothing to redo (Ctrl+Shift+Z)'
                }
                aria-label="Redo"
                className="min-h-[34px] min-w-[30px] min-[360px]:min-w-[34px] sm:min-h-[32px] sm:min-w-[30px] lg:min-h-[30px] lg:min-w-[28px] xl:min-h-[32px] xl:min-w-[32px] inline-flex items-center justify-center p-1 min-[360px]:p-1.5 lg:p-1 xl:p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Security, Lock & Guide group */}
          <div className="order-1 flex items-center gap-0.5 sm:gap-1 min-w-0">
            {isUnlocked && (
              <>
                <button
                  type="button"
                  onClick={onOpenShortcuts}
                  title="Keyboard shortcuts (?)"
                  aria-label="Keyboard shortcuts"
                  className="hidden sm:inline-flex min-h-[32px] min-w-[30px] lg:min-h-[30px] lg:min-w-[28px] xl:min-h-[32px] xl:min-w-[32px] items-center justify-center p-1.5 lg:p-1 xl:p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Keyboard className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onOpenSecurity}
                  title="Password & Auto-Lock Settings"
                  aria-label="Password and auto-lock settings"
                  className="min-h-[34px] min-w-[34px] sm:min-h-[32px] sm:min-w-[30px] lg:min-h-[30px] lg:min-w-[28px] xl:min-h-[32px] xl:min-w-[32px] inline-flex items-center justify-center p-1.5 lg:p-1 xl:p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <ShieldCheck className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onLockWorkspace}
                  title="Lock Workspace (Ctrl+Shift+L)"
                  aria-label="Lock workspace"
                  className="min-h-[34px] sm:min-h-[32px] lg:min-h-[30px] xl:min-h-[32px] inline-flex items-center gap-1 px-1.5 sm:px-2 lg:px-1.5 xl:px-2 py-1 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Lock</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onOpenGettingStarted}
              title="Getting started guide"
              aria-label="Getting started"
              className="min-h-[34px] sm:min-h-[32px] lg:min-h-[30px] xl:min-h-[32px] inline-flex items-center gap-1 px-1.5 sm:px-2 lg:px-1.5 xl:px-2 py-1 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>{isUnlocked ? 'Guide' : 'Getting started'}</span>
            </button>
          </div>

          {/* Compact 3-option segmented Theme selector */}
          <div
            role="group"
            aria-label="Color theme"
            title="Switch theme (Ctrl+L)"
            className="order-2 ml-auto sm:ml-0 inline-flex items-center p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] shrink-0"
          >
            {themeOptions.map(({ id, label, ariaLabel, Icon }) => {
              const selected = theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeTheme(id)}
                  aria-label={ariaLabel}
                  aria-pressed={selected}
                  title={`${label} theme (Ctrl+L to cycle)`}
                  className={`min-h-[30px] sm:min-h-[28px] lg:min-h-[26px] xl:min-h-[28px] inline-flex items-center gap-1 px-1.5 sm:px-2 lg:px-1.5 xl:px-2 py-1 rounded-md text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    selected
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs border border-[var(--border-subtle)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className={isUnlocked ? 'hidden 2xl:inline' : 'hidden sm:inline'}>
                    {label}
                  </span>
                </button>
              );
            })}
          </div>

          {isUnlocked && (
            <span aria-hidden="true" className="order-3 basis-full h-0 -mt-1.5 sm:hidden" />
          )}

          {isUnlocked && (
            <div className="order-5 ml-auto lg:ml-0 flex items-center gap-1 min-[360px]:gap-1.5 shrink-0">
              <div className="relative flex items-center" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => onExportCSV(session)}
                  title="Download CSV (Ctrl+D)"
                  className="min-h-[34px] sm:min-h-[32px] lg:min-h-[30px] xl:min-h-[32px] inline-flex items-center gap-1 px-1.5 min-[360px]:px-2 sm:px-2.5 lg:px-2 xl:px-2.5 py-1 text-[11px] min-[360px]:text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-l-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExportOpen((v) => !v)}
                  aria-label="More export and backup options"
                  aria-expanded={exportOpen}
                  className="min-h-[34px] sm:min-h-[32px] lg:min-h-[30px] xl:min-h-[32px] inline-flex items-center px-1.5 sm:px-2 lg:px-1.5 xl:px-2 py-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 border-l border-blue-600 dark:border-blue-500 rounded-r-lg transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {exportOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-60 py-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-50">
                    <button
                      type="button"
                      onClick={() => {
                        onExportCSV(session);
                        setExportOpen(false);
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center justify-between"
                    >
                      <span>Download CSV (.csv)</span>
                      <span className="text-[var(--text-muted)] font-mono">.csv</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onExportExcel(session, 'xlsx');
                        setExportOpen(false);
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center justify-between"
                    >
                      <span>Download Excel (.xlsx)</span>
                      <span className="text-[var(--text-muted)] font-mono">.xlsx</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onExportExcel(session, 'xls');
                        setExportOpen(false);
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center justify-between"
                    >
                      <span>Download Legacy (.xls)</span>
                      <span className="text-[var(--text-muted)] font-mono">.xls</span>
                    </button>

                    <div className="my-1 border-t border-[var(--border-subtle)]" />

                    <button
                      type="button"
                      onClick={() => {
                        onBackupWorkspace();
                        setExportOpen(false);
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-[var(--bg-subtle)] flex items-center justify-between"
                    >
                      <span>Backup Workspace</span>
                      <span className="text-[var(--text-muted)] font-mono">.json</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onTriggerRestoreBackup();
                        setExportOpen(false);
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center justify-between"
                    >
                      <span>Restore Workspace...</span>
                      <span className="text-[var(--text-muted)] font-mono">.json</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onOpenDone}
                title="Verify, export sheets, and optionally erase local data"
                className="min-h-[34px] sm:min-h-[32px] lg:min-h-[30px] xl:min-h-[32px] inline-flex items-center gap-1 px-1.5 min-[360px]:px-2 sm:px-2.5 lg:px-2 xl:px-3 py-1 text-[11px] min-[360px]:text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Export &amp; Finish</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
