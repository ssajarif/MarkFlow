import { useEffect, useState } from 'react';
import { Check, CheckCircle2, Download, FileSpreadsheet, ShieldAlert, X } from 'lucide-react';
import { SheetSession } from '../types';

interface DoneModalProps {
  open: boolean;
  sessions: SheetSession[];
  activeId: string;
  exportedSessionIds: Set<string>;
  onExportCSV: (session: SheetSession) => void;
  onExportExcel: (session: SheetSession, format: 'xlsx' | 'xls') => Promise<void> | void;
  onCancel: () => void;
  onConfirmEraseAll: (exportUnexportedFirst: boolean) => Promise<void> | void;
}

export function DoneModal({
  open,
  sessions,
  activeId,
  exportedSessionIds,
  onExportCSV,
  onExportExcel,
  onCancel,
  onConfirmEraseAll,
}: DoneModalProps) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBusy(false);
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const unexportedCount = sessions.filter((s) => !exportedSessionIds.has(s.config.id)).length;

  async function handleDownloadAllCSV() {
    if (busy) return;
    setBusy(true);
    try {
      for (let i = 0; i < sessions.length; i++) {
        onExportCSV(sessions[i]);
        if (i < sessions.length - 1) {
          await new Promise((r) => setTimeout(r, 150));
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleFinish(exportUnexported: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirmEraseAll(exportUnexported);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="done-modal-title"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <h2
              id="done-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Finish, Export &amp; Erase Local Data
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Cancel"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-sm text-slate-600 dark:text-slate-300 overflow-y-auto">
          <p className="leading-relaxed">
            Make sure every sheet you want to keep has been downloaded before erasing confidential examination data from this browser.
          </p>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Sheets in workspace ({sessions.length})
            </span>
            {sessions.length > 1 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownloadAllCSV()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-900/50 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download All CSVs</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
            {sessions.map((sheet) => {
              const isExported = exportedSessionIds.has(sheet.config.id);
              const isCurrent = sheet.config.id === activeId;
              return (
                <div
                  key={sheet.config.id}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {sheet.config.name}
                      </span>
                      {isCurrent && (
                        <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">
                          (Active)
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                        {sheet.rows.length} {sheet.rows.length === 1 ? 'row' : 'rows'}
                      </span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                        ·
                      </span>
                      {isExported ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" />
                          Exported this session
                        </span>
                      ) : (
                        <span className="font-medium text-amber-700 dark:text-amber-400">
                          Not yet exported
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onExportCSV(sheet)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Download className="w-3 h-3" />
                      <span>CSV</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onExportExcel(sheet, 'xlsx')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <FileSpreadsheet className="w-3 h-3" />
                      <span>XLSX</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Finishing clears all sheets, encryption state, and stored recovery files from this browser immediately.
          </p>
        </div>

        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          {unexportedCount > 0 ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleFinish(false)}
              className="text-xs font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 underline disabled:opacity-50"
            >
              Erase without exporting
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleFinish(unexportedCount > 0)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white disabled:opacity-50 transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                {busy
                  ? 'Finishing...'
                  : unexportedCount > 0
                    ? `Download ${unexportedCount === sessions.length && sessions.length > 1 ? 'All CSVs' : unexportedCount === 1 ? 'CSV' : `${unexportedCount} CSVs`} & Erase All`
                    : 'Erase All Local Data'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
