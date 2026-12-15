import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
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
import {
  describeSheetVerificationWarnings,
  verifyWorkspaceSessions,
} from '../utils/verification';

interface DoneModalProps {
  open: boolean;
  sessions: SheetSession[];
  activeId: string;
  exportedRevisions: Record<string, number>;
  onExportCSV: (session: SheetSession) => void;
  onExportExcel: (session: SheetSession, format: 'xlsx' | 'xls') => Promise<void> | void;
  onExportAllExcel: () => Promise<void> | void;
  onReviewIssue?: (sheetId: string, row: number, col: number) => void;
  onCancel: () => void;
  onConfirmFinalize: () => Promise<StorageCleanupResult> | StorageCleanupResult;
}

interface PendingConfirmedExport {
  label: string;
  warnings: string[];
  reviewTarget: { sheetId: string; row: number; col: number } | null;
  execute: () => Promise<void> | void;
}

export function DoneModal({
  open,
  sessions,
  activeId,
  exportedRevisions,
  onExportCSV,
  onExportExcel,
  onExportAllExcel,
  onReviewIssue,
  onCancel,
  onConfirmFinalize,
}: DoneModalProps) {
  const [busy, setBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [finalizeError, setFinalizeError] = useState<string | null>(null);
  const [filesSavedConfirmed, setFilesSavedConfirmed] = useState(false);
  const [confirmUnexportedErase, setConfirmUnexportedErase] = useState(false);
  const [pendingExportConfirm, setPendingExportConfirm] = useState<PendingConfirmedExport | null>(
    null
  );
  const [verificationExpanded, setVerificationExpanded] = useState(false);
  const [showColumnCompletion, setShowColumnCompletion] = useState(false);

  const verification = useMemo(() => verifyWorkspaceSessions(sessions), [sessions]);
  const attentionCount =
    verification.invalidCount +
    verification.calculationErrorCount +
    verification.duplicateGroupCount +
    verification.blankRequiredCount;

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
    setPendingExportConfirm(null);
    setVerificationExpanded(false);
    setShowColumnCompletion(false);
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
    setPendingExportConfirm(null);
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

  function requestExportAll() {
    if (verification.hasExportWarnings) {
      const sheetWarnings: string[] = [];
      for (const item of verification.sheets) {
        const msgs = describeSheetVerificationWarnings(item.summary);
        if (msgs.length > 0) {
          sheetWarnings.push(
            verification.sheets.length > 1
              ? `${item.sheetName}: ${msgs.join(', ')}`
              : msgs.join(', ')
          );
        }
      }
      setPendingExportConfirm({
        label: 'All Sheets (.xlsx)',
        warnings: sheetWarnings,
        reviewTarget: verification.firstIssue
          ? {
              sheetId: verification.firstIssue.sheetId,
              row: verification.firstIssue.row,
              col: verification.firstIssue.col,
            }
          : null,
        execute: () => onExportAllExcel(),
      });
      return;
    }
    void runExportAction(() => onExportAllExcel());
  }

  function requestSingleSheetExport(
    sheet: SheetSession,
    format: 'csv' | 'xlsx'
  ) {
    const item = verification.sheets.find((s) => s.sheetId === sheet.config.id);
    if (item && item.summary.hasExportWarnings) {
      const warnings = describeSheetVerificationWarnings(item.summary);
      setPendingExportConfirm({
        label: `${sheet.config.name} (${format.toUpperCase()})`,
        warnings,
        reviewTarget: item.summary.firstIssue
          ? {
              sheetId: sheet.config.id,
              row: item.summary.firstIssue.row,
              col: item.summary.firstIssue.col,
            }
          : null,
        execute: () =>
          format === 'csv' ? onExportCSV(sheet) : onExportExcel(sheet, 'xlsx'),
      });
      return;
    }
    void runExportAction(() =>
      format === 'csv' ? onExportCSV(sheet) : onExportExcel(sheet, 'xlsx')
    );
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
        className="w-full max-w-lg rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl overflow-hidden max-h-[90dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <h2
              id="done-modal-title"
              className="text-base font-semibold text-[var(--text-primary)]"
            >
              Export Examination Sheets
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Cancel"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-sm text-[var(--text-secondary)] overflow-y-auto">
          {/* Verification Summary before Export (collapsed by default) */}
          <section
            aria-label="Pre-export verification summary"
            className={`p-3.5 rounded-xl border space-y-2.5 text-xs ${
              verification.hasExportWarnings
                ? 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-alt)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)] min-w-0">
                {verification.hasExportWarnings ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )}
                <span className="truncate">
                  {verification.hasExportWarnings
                    ? `Verification: ${attentionCount} ${
                        attentionCount === 1 ? 'item needs' : 'items need'
                      } attention`
                    : verification.incompleteRows > 0
                      ? `Verification: ${verification.incompleteRows} incomplete ${
                          verification.incompleteRows === 1 ? 'row' : 'rows'
                        }`
                      : `Verification: All clear · ${verification.populatedRows} of ${verification.totalRows} rows populated`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {verification.firstIssue && onReviewIssue && (
                  <button
                    type="button"
                    onClick={() =>
                      onReviewIssue(
                        verification.firstIssue!.sheetId,
                        verification.firstIssue!.row,
                        verification.firstIssue!.col
                      )
                    }
                    className="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-amber-300 dark:border-amber-700 bg-[var(--bg-surface)] text-amber-900 dark:text-amber-200 hover:bg-amber-100/60"
                  >
                    Jump to First Issue
                  </button>
                )}
                <button
                  type="button"
                  aria-expanded={verificationExpanded}
                  onClick={() => setVerificationExpanded((v) => !v)}
                  className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded px-1"
                >
                  {verificationExpanded ? 'Hide verification details' : 'View verification details'}
                </button>
              </div>
            </div>

            {verificationExpanded && (
              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2.5">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1 tabular-nums text-[var(--text-secondary)]">
                  <span>
                    Total rows: <strong className="text-[var(--text-primary)]">{verification.totalRows}</strong>
                  </span>
                  <span>
                    Populated: <strong className="text-[var(--text-primary)]">{verification.populatedRows}</strong>
                  </span>
                  <span>
                    Incomplete rows:{' '}
                    <strong
                      className={
                        verification.incompleteRows > 0
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-[var(--text-primary)]'
                      }
                    >
                      {verification.incompleteRows}
                    </strong>
                  </span>
                  <span>
                    Missing required values:{' '}
                    <strong
                      className={
                        verification.blankRequiredCount > 0
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-[var(--text-primary)]'
                      }
                    >
                      {verification.blankRequiredCount}
                    </strong>
                    {verification.missingRequiredIdCount > 0 && (
                      <span className="text-amber-700 dark:text-amber-300">
                        {' '}
                        ({verification.missingRequiredIdCount} ID)
                      </span>
                    )}
                  </span>
                  <span>
                    Invalid values:{' '}
                    <strong
                      className={
                        verification.invalidCount > 0
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-[var(--text-primary)]'
                      }
                    >
                      {verification.invalidCount}
                    </strong>
                  </span>
                  <span>
                    Duplicate IDs:{' '}
                    <strong
                      className={
                        verification.duplicateGroupCount > 0
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-[var(--text-primary)]'
                      }
                    >
                      {verification.duplicateGroupCount}
                    </strong>
                  </span>
                  {verification.calculationErrorCount > 0 && (
                    <span>
                      Calc errors:{' '}
                      <strong className="text-red-700 dark:text-red-400">
                        {verification.calculationErrorCount}
                      </strong>
                    </span>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowColumnCompletion((v) => !v)}
                    className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
                  >
                    {showColumnCompletion ? 'Hide columns' : 'Column counts'}
                  </button>
                </div>

                {showColumnCompletion && (
                  <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
                    {verification.sheets.map((item) => (
                      <div key={item.sheetId} className="text-[11px] text-[var(--text-secondary)]">
                        {verification.sheets.length > 1 && (
                          <span className="font-semibold text-[var(--text-primary)] mr-1.5">
                            {item.sheetName}:
                          </span>
                        )}
                        {item.summary.columnStats
                          .map((cs) => `${cs.colHeader}: ${cs.filledCount}/${cs.activeRowCount}`)
                          .join(' · ')}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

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
                onClick={requestExportAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-50 transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Download All Sheets (.xlsx)</span>
              </button>
            </div>

            {pendingExportConfirm && (
              <div
                role="alertdialog"
                aria-label="Confirm export with verification issues"
                className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/85 dark:bg-amber-950/35 space-y-2.5 text-xs text-amber-950 dark:text-amber-100"
              >
                <p className="font-semibold">
                  Issues detected before exporting {pendingExportConfirm.label}
                </p>
                <ul className="list-disc list-inside space-y-0.5 text-amber-900 dark:text-amber-200">
                  {pendingExportConfirm.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
                <p className="text-[11px] text-amber-800 dark:text-amber-300">
                  Exporting will not modify or delete any entered marks or IDs.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runExportAction(pendingExportConfirm.execute)}
                    className="px-3 py-1.5 font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
                  >
                    Export Anyway
                  </button>
                  {pendingExportConfirm.reviewTarget && onReviewIssue && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const target = pendingExportConfirm.reviewTarget!;
                        setPendingExportConfirm(null);
                        onReviewIssue(target.sheetId, target.row, target.col);
                      }}
                      className="px-3 py-1.5 font-medium rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200"
                    >
                      Review Issues
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingExportConfirm(null)}
                    className="px-3 py-1.5 font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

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
                const sheetItem = verification.sheets.find(
                  (s) => s.sheetId === sheet.config.id
                );
                const sheetWarnings = sheetItem
                  ? describeSheetVerificationWarnings(sheetItem.summary)
                  : [];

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
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]">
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
                        {sheetWarnings.length > 0 && (
                          <>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                              ·
                            </span>
                            <span className="font-medium text-amber-700 dark:text-amber-400">
                              {sheetWarnings.join(', ')}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => requestSingleSheetExport(sheet, 'csv')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        <Download className="w-3 h-3" />
                        <span>CSV</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => requestSingleSheetExport(sheet, 'xlsx')}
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
          <section className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Step 2 · Optional Local Cleanup (After Verifying Downloads)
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
                  All {sessions.length === 1 ? 'sheet is' : `${sessions.length} sheets are`} exported at the latest revision. Check your downloaded files opened cleanly, then confirm below if you want to erase local browser storage.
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
                    : 'No up-to-date export has completed yet. Download your sheets above; your workspace stays intact until you confirm erasure.'}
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
                        className="px-3 py-1.5 font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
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

        <div className="px-6 py-4 bg-[var(--bg-surface-alt)] border-t border-[var(--border-subtle)] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 transition-colors"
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
            <span>{busy ? 'Erasing...' : 'Erase Local Workspace'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
