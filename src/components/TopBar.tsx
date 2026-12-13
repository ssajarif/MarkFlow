import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Download, Keyboard, Moon, Sun } from 'lucide-react';
import { AppMode, SheetSession, ThemeMode } from '../types';
import { exportSessionToCSV, exportSessionToExcel } from '../utils/exportData';

interface TopBarProps {
  mode: AppMode;
  onChangeMode: (mode: AppMode) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onOpenDone: () => void;
  session: SheetSession;
}

export function TopBar({
  mode,
  onChangeMode,
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onOpenDone,
  session,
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

  const navItems: { id: AppMode; label: string }[] = [
    { id: 'setup', label: 'Setup' },
    { id: 'entry', label: 'Fast Entry' },
    { id: 'echo', label: 'Echo Check' },
    { id: 'grid', label: 'Full Sheet' },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 h-12 sm:h-14 flex items-center justify-between gap-2 md:gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => onChangeMode('entry')}
          className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          Marks Entry
        </button>

        {/* Zone 2 (Desktop): Clean single-line text navigation links */}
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

        {/* Zone 3: Primary export action + clean utility affordances */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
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
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to light mode (Ctrl+L)' : 'Switch to dark mode (Ctrl+L)'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-1.5 sm:p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className="relative flex items-center" ref={menuRef}>
            <button
              type="button"
              onClick={() => exportSessionToCSV(session)}
              title="Download CSV (Ctrl+D)"
              className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-l-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setExportOpen((v) => !v)}
              aria-label="More export formats"
              aria-expanded={exportOpen}
              className="inline-flex items-center px-1.5 sm:px-2 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 border-l border-blue-600 dark:border-blue-500 rounded-r-lg transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {exportOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-48 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg z-50">
                <button
                  type="button"
                  onClick={() => {
                    exportSessionToCSV(session);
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
                    exportSessionToExcel(session, 'xlsx');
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
                    exportSessionToExcel(session, 'xls');
                    setExportOpen(false);
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
                >
                  <span>Download Legacy (.xls)</span>
                  <span className="text-slate-400 font-mono">.xls</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenDone}
            title="Save CSV and erase all local data"
            className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Done</span>
          </button>
        </div>
      </div>

      {/* Mobile-only compact workspace navigation strip */}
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
    </header>
  );
}
