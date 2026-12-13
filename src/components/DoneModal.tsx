import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { SheetSession, StorageCleanupResult } from '../types';
import { isSheetExportCurrent } from '../utils/seqAndSuffix';

interface DoneModalProps {
  open: boolean;
  sessions: SheetSession[];
  activeId: string;
  exportedRevisions: Record<string, number>;
  onExportCSV: (session: SheetSession) => void;
  onExportExcel: (session: SheetSession, format: 'xlsx' | 'xls') => Promise<void> | void;
  onExportAllExcel: () => Promise<void> | void;
  onCancel: () => void;
  onConfirmFinalize: () => Promise<StorageCleanupResult> | StorageCleanupResult;
}

export function DoneModal({
  open,
  sessions,
  activeId,
  exportedRevisions,
  onExportCSV,
  onExportExcel,
  onExportAllExcel,
  onCancel,
  onConfirmFinalize,
}: DoneModalProps) {
  const [busy, setBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [finalizeError, setFinalizeError] = useState<string | null>(null);
  const [filesSavedConfirmed, setFilesSavedConfirmed] = useState(false);
  const [confirmUnexportedErase, setConfirmUnexportedErase] = useState(false);

  const allExported =
    sessions.length > 0 && sessions.every((s) => isSheetExportCurrent(s, exportedRevisions));
  const anyExported = sessions.some((s) => isSheetExportCurrent(s, exportedRevisions));

  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setExportError(null);
    setFinalizeError(null);
    setFilesSavedConfirmed(false);
    setConfirmUnexportedErase(false);
  }, [open]);

  useEffect(() => {
    if (!allExported) {
      setFilesSavedConfirmed(false);
    }
  }, [allExported]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  async function runExportAction(fn: () => Promise<void> | void) {
    if (busy) return;
    setExportError(null);
    setFinalizeError(null);
    setFilesSavedConfirmed(false);
    setConfirmUnexportedErase(false);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Export failed. Your saved workspace was preserved.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleFinalizeConfirmed() {
    if (busy) return;
    setFinalizeError(null);
    setBusy(true);
    try {
      const cleanup = await onConfirmFinalize();
      if (!cleanup.ok) {
        setFinalizeError(
          cleanup.error ||
            'Could not verify removal of all stored browser data. Please retry before closing.'
        );
      }
    } catch (err) {
      setFinalizeError(
        err instanceof Error
          ? err.message
          : 'Failed to erase local workspace data. Please retry.'
      );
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
              Export &amp; Finalize Workspace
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

        <div className="p-6 space-y-5 text-sm text-slate-600 dark:text-slate-300 overflow-y-auto">
          {/* Step 1: Export */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Step 1 · Export Examination Sheets
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Download your files first. Your encrypted workspace stays safe until you confirm Step 2.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runExportAction(() => onExportAllExcel())}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-50 transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Download All Sheets (.xlsx)</span>
              </button>
            </div>

            {exportError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{exportError}</span>
              </div>
            )}

            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
              {sessions.map((sheet) => {
                const isExported = isSheetExportCurrent(sheet, exportedRevisions);
                const wasEverExported = Object.prototype.hasOwnProperty.call(
                  exportedRevisions,
                  sheet.config.id
                );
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
                            Exported (up to date)
                          </span>
                        ) : wasEverExported ? (
                          <span className="font-medium text-amber-700 dark:text-amber-400">
                            Modified since last export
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
                        onClick={() => void runExportAction(() => onExportCSV(sheet))}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        <Download className="w-3 h-3" />
                        <span>CSV</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runExportAction(() => onExportExcel(sheet, 'xlsx'))}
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
          </section>

          {/* Step 2: Explicit Finalization */}
          <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Step 2 · Confirm Saved &amp; Erase Local Data
            </h3>

            {finalizeError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{finalizeError}</span>
              </div>
            )}

            {allExported ? (
              <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 space-y-2.5">
                <p className="text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
                  All {sessions.length === 1 ? 'sheet is' : `${sessions.length} sheets are`} exported at the latest revision. Verify your downloaded files opened cleanly, then confirm finalization below.
                </p>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-950 dark:text-emerald-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filesSavedConfirmed}
                    onChange={(e) => setFilesSavedConfirmed(e.target.checked)}
                    disabled={busy}
                    className="rounded border-emerald-400 text-emerald-700 focus:ring-emerald-600"
                  />
                  <span>I confirm that my exported files have been saved</span>
                </label>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/25 space-y-2.5 text-xs text-amber-900 dark:text-amber-200">
                <p className="leading-relaxed">
                  {anyExported
                    ? 'Some sheets have not been exported at their current version. Export them above before erasing local data.'
                    : 'No up-to-date export has completed yet. Download your sheets above before finalizing.'}
                </p>

                {!confirmUnexportedErase ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmUnexportedErase(true)}
                    className="inline-flex items-center gap-1.5 font-semibold text-red-700 dark:text-red-300 hover:underline disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Erase without exporting...</span>
                  </button>
                ) : (
                  <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 space-y-2">
                    <p className="font-semibold text-red-800 dark:text-red-200">
                      Permanently erase all sheets without exporting the latest changes?
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleFinalizeConfirmed()}
                        className="px-3 py-1.5 font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
                      >
                        {busy ? 'Erasing...' : 'Yes, Erase Without Exporting'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmUnexportedErase(false)}
                        className="px-3 py-1.5 font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
          >
            Back to Workspace
          </button>
          <button
            type="button"
            disabled={busy || !allExported || !filesSavedConfirmed}
            onClick={() => void handleFinalizeConfirmed()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white disabled:opacity-40 transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{busy ? 'Erasing...' : 'Finalize & Erase Local Data'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
