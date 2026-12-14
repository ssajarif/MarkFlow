import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Download,
  Keyboard,
  Lock,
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
  onToggleTheme: () => void;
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
  onToggleTheme,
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

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 h-12 sm:h-14 flex items-center justify-between gap-2 md:gap-6">
        {/* Zone 1: Wordmark */}
        {isUnlocked ? (
          <button
            type="button"
            onClick={() => onChangeMode('entry')}
            className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
          >
            Marks Entry
          </button>
        ) : (
          <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0">
            Marks Entry
          </span>
        )}

        {/* Zone 2 (Desktop): Navigation links only when unlocked */}
        {isUnlocked && (
          <nav className="hidden md:flex items-center gap-7" aria-label="Workspace modes">
            {navItems.map((item) => {
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeMode(item.id)}
                  className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:text-blue-600 dark:focus-visible:text-blue-400 ${
                    active
                      ? 'text-blue-700 dark:text-blue-400'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Zone 3: Save indicator, lock/security, theme, export, Done */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {isUnlocked && (
            <>
              <span
                title={saveError ?? undefined}
                aria-live="polite"
                className={`hidden lg:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md whitespace-nowrap ${
                  saveStatus === 'error'
                    ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                    : saveStatus === 'saved'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {saveStatus === 'error' && <AlertCircle className="w-3 h-3 shrink-0" />}
                <span>
                  {saveStatus === 'error'
                    ? 'Save failed'
                    : saveStatus === 'saving'
                      ? 'Saving...'
                      : saveStatus === 'saved'
                        ? 'Saved'
                        : 'Not saved yet'}
                </span>
              </span>

              {onUndo && onRedo && (
                <div className="inline-flex items-center gap-0.5 mr-0.5">
                  <button
                    type="button"
                    onClick={onUndo}
                    disabled={!canUndo}
                    title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Nothing to undo (Ctrl+Z)'}
                    aria-label="Undo"
                    className="p-1.5 sm:p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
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
                    className="p-1.5 sm:p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    <Redo2 className="w-4 h-4" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={onOpenShortcuts}
                title="Keyboard shortcuts (?)"
                aria-label="Keyboard shortcuts"
                className="hidden sm:inline-flex p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Keyboard className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onOpenSecurity}
                title="Password & Auto-Lock Settings"
                aria-label="Password and auto-lock settings"
                className="p-1.5 sm:p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <ShieldCheck className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onLockWorkspace}
                title="Lock Workspace (Ctrl+Shift+L)"
                aria-label="Lock workspace"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Lock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Lock</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to light mode (Ctrl+L)' : 'Switch to dark mode (Ctrl+L)'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-1.5 sm:p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {isUnlocked && (
            <>
              <div className="relative flex items-center" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => onExportCSV(session)}
                  title="Download CSV (Ctrl+D)"
                  className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-l-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExportOpen((v) => !v)}
                  aria-label="More export and backup options"
                  aria-expanded={exportOpen}
                  className="inline-flex items-center px-1.5 sm:px-2 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 border-l border-blue-600 dark:border-blue-500 rounded-r-lg transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {exportOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-60 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg z-50">
                    <button
                      type="button"
                      onClick={() => {
                        onExportCSV(session);
                        setExportOpen(false);
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
                    >
                      <span>Download CSV (.csv)</span>
                      <span className="text-slate-400 font-mono">.csv</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onExportExcel(session, 'xlsx');
                        setExportOpen(false);
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
                    >
                      <span>Download Excel (.xlsx)</span>
                      <span className="text-slate-400 font-mono">.xlsx</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onExportExcel(session, 'xls');
                        setExportOpen(false);
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
                    >
                      <span>Download Legacy (.xls)</span>
                      <span className="text-slate-400 font-mono">.xls</span>
                    </button>

                    <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

                    <button
                      type="button"
                      onClick={() => {
                        onBackupWorkspace();
                        setExportOpen(false);
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
                    >
                      <span>Backup Workspace</span>
                      <span className="text-slate-400 font-mono">.json</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onTriggerRestoreBackup();
                        setExportOpen(false);
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
                    >
                      <span>Restore Workspace...</span>
                      <span className="text-slate-400 font-mono">.json</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onOpenDone}
                title="Export sheets and erase all local data"
                className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Done</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mobile-only compact workspace navigation strip (only when unlocked) */}
      {isUnlocked && (
        <nav
          className="md:hidden border-t border-slate-100 dark:border-slate-800/80 px-3 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar"
          aria-label="Workspace modes mobile"
        >
          {navItems.map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeMode(item.id)}
                className={`relative py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-blue-700 dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400"
                  />
                )}
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
}
