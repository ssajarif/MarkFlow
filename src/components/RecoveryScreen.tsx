import { useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  FileArchive,
  FilePlus2,
  Lock,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { VaultStatus } from '../types';

interface RecoveryScreenProps {
  status: Exclude<VaultStatus, 'unlocked'>;
  corruptedReason?: string;
  unlockBusy?: boolean;
  unlockError?: string | null;
  discardError?: string | null;
  onUnlock: (password: string) => Promise<void>;
  onDiscardWorkspace: () => void;
  onStartNewWorkspace: () => void;
  onTriggerImport: () => void;
  onTriggerRestoreBackup: () => void;
  onEncryptLegacyWorkspace: () => void;
}

export function RecoveryScreen({
  status,
  corruptedReason,
  unlockBusy = false,
  unlockError = null,
  discardError = null,
  onUnlock,
  onDiscardWorkspace,
  onStartNewWorkspace,
  onTriggerImport,
  onTriggerRestoreBackup,
  onEncryptLegacyWorkspace,
}: RecoveryScreenProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  async function handleUnlockSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!password || unlockBusy) return;
    await onUnlock(password);
  }

  if (status === 'none') {
    return (
      <main className="min-h-[calc(100dvh-3.5rem)] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-lg rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-7 sm:p-9 shadow-sm space-y-6">
          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
              MarkFlow
            </h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Fast, keyboard-first examination marks entry with Echo Check verification. All sheets are encrypted locally in your browser so confidential scores stay protected on shared computers.
            </p>
          </div>

          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={onStartNewWorkspace}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>New Workspace</span>
              </button>

              <button
                type="button"
                onClick={onTriggerImport}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Upload className="w-4 h-4" />
                <span>Import CSV / Excel</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onTriggerRestoreBackup}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <FileArchive className="w-4 h-4" />
              <span>Restore Workspace Backup (.json)</span>
            </button>
          </div>

          <div className="pt-4 border-t border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] leading-relaxed">
            Runs completely offline. When you begin a workspace, you will choose a password to encrypt automatic local recovery copies. Click <strong>Export &amp; Finish</strong> when finished to download your sheets and optionally erase local data.
          </div>
        </div>
      </main>
    );
  }

  if (status === 'locked') {
    return (
      <main className="min-h-[calc(100dvh-3.5rem)] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-400 shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-bold text-[var(--text-primary)]">
                Protected Workspace
              </h1>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                An unfinished workspace was found on this computer. Enter your password to continue.
              </p>
            </div>
          </div>

          <form onSubmit={handleUnlockSubmit} className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="unlock-workspace-password"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Workspace Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showPassword ? (
                    <>
                      <EyeOff className="w-3 h-3" />
                      <span>Hide</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3 h-3" />
                      <span>Show</span>
                    </>
                  )}
                </button>
              </div>
              <input
                id="unlock-workspace-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={unlockBusy}
                placeholder="Enter your password"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {unlockError && (
              <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                {unlockError}
              </p>
            )}

            <button
              type="submit"
              disabled={unlockBusy || password.length === 0}
              className="w-full px-4 py-2.5 text-sm font-semibold rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-50 transition-colors"
            >
              {unlockBusy ? 'Unlocking...' : 'Unlock / Recover'}
            </button>
          </form>

          <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
            <button
              type="button"
              onClick={onTriggerRestoreBackup}
              disabled={unlockBusy}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline disabled:opacity-50"
            >
              <FileArchive className="w-3.5 h-3.5" />
              <span>Restore from Workspace Backup (.json)</span>
            </button>

            {discardError && (
              <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                {discardError}
              </p>
            )}
            <div>
              {!confirmDiscard ? (
                <button
                  type="button"
                  onClick={() => setConfirmDiscard(true)}
                  disabled={unlockBusy}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-red-600 dark:hover:text-red-400 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Discard previous workspace</span>
                </button>
              ) : (
                <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 space-y-2.5">
                  <p className="text-xs text-red-800 dark:text-red-200 leading-relaxed">
                    <strong>Discard permanently?</strong> This will erase all encrypted recovery data on this computer and cannot be undone.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDiscard(false);
                        setPassword('');
                        onDiscardWorkspace();
                      }}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white"
                    >
                      Yes, Discard All Data
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDiscard(false)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (status === 'legacy_migration') {
    return (
      <main className="min-h-[calc(100dvh-3.5rem)] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-amber-300 dark:border-amber-900/60 bg-[var(--bg-surface)] p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-bold text-[var(--text-primary)]">
                Unencrypted Previous Workspace Found
              </h1>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                A workspace saved by an older version of this app was detected on this computer. Set a password to encrypt it before continuing, or discard it.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onEncryptLegacyWorkspace}
              className="w-full px-4 py-2.5 text-sm font-semibold rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors"
            >
              Set Password &amp; Encrypt Workspace
            </button>

            <button
              type="button"
              onClick={onTriggerRestoreBackup}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
            >
              <FileArchive className="w-3.5 h-3.5" />
              <span>Restore from Workspace Backup (.json)</span>
            </button>
          </div>

          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
            {discardError && (
              <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                {discardError}
              </p>
            )}
            {!confirmDiscard ? (
              <button
                type="button"
                onClick={() => setConfirmDiscard(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-red-600 dark:hover:text-red-400 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Discard previous workspace</span>
              </button>
            ) : (
              <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 space-y-2.5">
                <p className="text-xs text-red-800 dark:text-red-200 leading-relaxed">
                  <strong>Discard permanently?</strong> This will erase the previous workspace from this browser.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDiscard(false);
                      onDiscardWorkspace();
                    }}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white"
                  >
                    Yes, Discard All Data
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDiscard(false)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    );
  }

  // status === 'corrupted'
  return (
    <main className="min-h-[calc(100dvh-3.5rem)] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-red-200 dark:border-red-900/60 bg-[var(--bg-surface)] p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-[var(--text-primary)]">
              Saved Workspace Unreadable
            </h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {corruptedReason ||
                'The stored workspace data in this browser appears corrupted or incomplete.'}
            </p>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              To prevent accidental loss or silent overwriting, automatic initialization has been paused. You can restore a workspace backup file or discard the damaged data to start fresh.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onTriggerRestoreBackup}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors"
        >
          <FileArchive className="w-4 h-4" />
          <span>Restore Workspace Backup (.json)</span>
        </button>

        {discardError && (
          <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
            {discardError}
          </p>
        )}

        {!confirmDiscard ? (
          <button
            type="button"
            onClick={() => setConfirmDiscard(true)}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl border border-red-300 dark:border-red-800 bg-[var(--bg-input)] text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            <span>Discard Damaged Data &amp; Start Fresh</span>
          </button>
        ) : (
          <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 space-y-2.5">
            <p className="text-xs text-red-800 dark:text-red-200">
              Confirm permanent removal of the unreadable local storage entries?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscard(false);
                  onDiscardWorkspace();
                }}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white"
              >
                Confirm Discard
              </button>
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
