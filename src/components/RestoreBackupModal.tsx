import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  Upload,
  X,
} from 'lucide-react';
import { DecryptedWorkspacePayload, VaultStatus } from '../types';
import { WorkspaceBackupSummary } from '../utils/workspaceBackup';

interface RestoreBackupModalProps {
  open: boolean;
  loading?: boolean;
  restoring?: boolean;
  fileName: string | null;
  summary: WorkspaceBackupSummary | null;
  payload: DecryptedWorkspacePayload | null;
  parseError: string | null;
  restoreError: string | null;
  vaultStatus: VaultStatus;
  existingSummary?: WorkspaceBackupSummary | null;
  onChooseFile: () => void;
  onDownloadCurrentBackup?: () => void;
  onConfirmRestore: (payload: DecryptedWorkspacePayload) => Promise<void> | void;
  onClose: () => void;
}

function formatTimeoutLabel(ms: number): string {
  if (ms === 0) return 'Off (manual lock only)';
  const mins = Math.round(ms / 60_000);
  return `${mins} min`;
}

function formatBackupDate(iso: string | null): string {
  if (!iso) return 'Unknown date';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString();
}

export function RestoreBackupModal({
  open,
  loading = false,
  restoring = false,
  fileName,
  summary,
  payload,
  parseError,
  restoreError,
  vaultStatus,
  existingSummary,
  onChooseFile,
  onDownloadCurrentBackup,
  onConfirmRestore,
  onClose,
}: RestoreBackupModalProps) {
  const [confirmedReplace, setConfirmedReplace] = useState(false);

  const busy = loading || restoring;
  const hasStoredDataToReplace = vaultStatus !== 'none';

  useEffect(() => {
    if (!open) return;
    setConfirmedReplace(false);
  }, [open, fileName, summary]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const canConfirm = Boolean(payload && summary && !parseError && !busy && confirmedReplace);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="restore-backup-modal-title"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileArchive className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2
              id="restore-backup-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              Restore Workspace Backup
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto text-sm text-slate-600 dark:text-slate-300">
          {loading && (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Validating workspace backup file...
            </div>
          )}

          {!loading && parseError && (
            <div className="space-y-4">
              <div
                role="alert"
                className="p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 flex items-start gap-3 text-xs sm:text-sm text-red-800 dark:text-red-200"
              >
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    Could not validate {fileName ? `"${fileName}"` : 'backup file'}
                  </p>
                  <p className="text-xs leading-relaxed">{parseError}</p>
                  <p className="text-xs text-red-700 dark:text-red-300 pt-1">
                    Your current workspace and saved browser storage were not modified.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onChooseFile}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Choose Another Backup File</span>
              </button>
            </div>
          )}

          {!loading && !parseError && summary && payload && (
            <>
              <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <div className="space-y-0.5 min-w-0">
                  <p className="font-semibold truncate">
                    Valid Workspace Backup (Format v{summary.version})
                  </p>
                  <p className="text-[11px] text-emerald-800 dark:text-emerald-300 truncate">
                    {fileName} · Saved {formatBackupDate(summary.exportedAt)}
                  </p>
                </div>
              </div>

              {/* Preview summary */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Backup Contents Preview
                  </h3>
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                    {summary.sheetCount} {summary.sheetCount === 1 ? 'sheet' : 'sheets'} ·{' '}
                    {summary.totalRows} rows · {summary.totalEnteredCells} entered values
                  </span>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 max-h-48 overflow-y-auto">
                  {summary.sheets.map((sheet) => (
                    <div
                      key={sheet.id}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {sheet.name}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {sheet.rowCount} rows · {sheet.columnCount} cols · {sheet.enteredCellCount}{' '}
                        entered
                      </span>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                  <div className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Echo Check:
                    </span>{' '}
                    {summary.echoSettings.displayMs}ms display / {summary.echoSettings.pauseMs}ms
                    pause
                    {summary.echoSettings.includeSequential ? ' (includes sequential)' : ''}
                  </div>
                  <div className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Auto-Lock:
                    </span>{' '}
                    {formatTimeoutLabel(summary.securitySettings.inactivityTimeoutMs)}
                  </div>
                </div>
              </section>

              {/* Replacement warning & explicit confirmation */}
              <section className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 space-y-3 text-xs text-amber-950 dark:text-amber-200">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div className="space-y-1.5">
                    {vaultStatus === 'unlocked' && existingSummary ? (
                      <>
                        <p className="font-semibold">
                          Current workspace data will be replaced
                        </p>
                        <p className="leading-relaxed">
                          Your open workspace currently has{' '}
                          <strong>
                            {existingSummary.sheetCount}{' '}
                            {existingSummary.sheetCount === 1 ? 'sheet' : 'sheets'}
                          </strong>{' '}
                          ({existingSummary.totalRows} rows, {existingSummary.totalEnteredCells}{' '}
                          entered values). Restoring this backup replaces all open sheets, row
                          headers, and settings.
                        </p>
                      </>
                    ) : hasStoredDataToReplace ? (
                      <>
                        <p className="font-semibold">
                          Existing browser workspace will be replaced
                        </p>
                        <p className="leading-relaxed">
                          Restoring this backup will overwrite the existing{' '}
                          {vaultStatus === 'locked'
                            ? 'locked encrypted workspace'
                            : vaultStatus === 'corrupted'
                              ? 'unreadable workspace entry'
                              : 'legacy workspace'}{' '}
                          stored in this browser after you set a workspace password.
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="font-semibold">Confirm workspace restoration</p>
                        <p className="leading-relaxed">
                          After confirming, you will choose a workspace password to encrypt the
                          restored sheets on this computer.
                        </p>
                      </>
                    )}
                  </div>
                </div>

                {vaultStatus === 'unlocked' && onDownloadCurrentBackup && (
                  <div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onDownloadCurrentBackup}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-950/50 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Current Workspace Backup First</span>
                    </button>
                  </div>
                )}

                <label className="flex items-start gap-2 font-semibold cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={confirmedReplace}
                    onChange={(e) => setConfirmedReplace(e.target.checked)}
                    disabled={busy}
                    className="mt-0.5 rounded border-amber-400 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    {hasStoredDataToReplace
                      ? 'I understand this will replace the current workspace data in this browser.'
                      : 'I confirm I want to restore all sheets and settings from this backup.'}
                  </span>
                </label>
              </section>

              {restoreError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{restoreError}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2.5 shrink-0">
          <div>
            {!loading && !parseError && (
              <button
                type="button"
                onClick={onChooseFile}
                disabled={busy}
                className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-40"
              >
                Choose another file
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
            >
              Cancel
            </button>
            {!parseError && summary && payload && (
              <button
                type="button"
                disabled={!canConfirm}
                onClick={() => void onConfirmRestore(payload)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-40 transition-colors"
              >
                {restoring
                  ? 'Restoring...'
                  : vaultStatus === 'unlocked'
                    ? 'Restore Workspace'
                    : 'Continue & Set Password'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
