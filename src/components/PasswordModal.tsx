import { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck, X } from 'lucide-react';
import {
  assessPasswordStrength,
  MIN_PASSWORD_LENGTH,
  validatePasswordChoice,
} from '../utils/crypto';

export type PasswordModalMode = 'create' | 'migrate' | 'security';

const TIMEOUT_OPTIONS = [
  { label: '2 minutes', value: 2 * 60 * 1000 },
  { label: '5 minutes (Recommended)', value: 5 * 60 * 1000 },
  { label: '10 minutes', value: 10 * 60 * 1000 },
  { label: '15 minutes', value: 15 * 60 * 1000 },
  { label: 'Off (manual lock only)', value: 0 },
];

interface PasswordModalProps {
  open: boolean;
  mode: PasswordModalMode;
  currentTimeoutMs: number;
  busy?: boolean;
  externalError?: string | null;
  onClose: () => void;
  onCreatePassword?: (password: string, inactivityTimeoutMs: number) => Promise<void>;
  onUpdateSecuritySettings?: (inactivityTimeoutMs: number) => Promise<void>;
  onChangePassword?: (
    currentPassword: string,
    newPassword: string,
    inactivityTimeoutMs: number
  ) => Promise<void>;
}

export function PasswordModal({
  open,
  mode,
  currentTimeoutMs,
  busy = false,
  externalError = null,
  onClose,
  onCreatePassword,
  onUpdateSecuritySettings,
  onChangePassword,
}: PasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [timeoutMs, setTimeoutMs] = useState(currentTimeoutMs);
  const [wantChangePassword, setWantChangePassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCurrentPassword('');
    setPassword('');
    setConfirmPassword('');
    setShowPasswords(false);
    setTimeoutMs(currentTimeoutMs);
    setWantChangePassword(false);
    setLocalError(null);
  }, [open, mode, currentTimeoutMs]);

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

  const showPasswordForm = mode === 'create' || mode === 'migrate' || wantChangePassword;
  const strength = assessPasswordStrength(password);
  const displayedError = localError || externalError;

  const strengthColors: Record<typeof strength.level, string> = {
    'too-short': 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400',
    weak: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
    fair: 'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300',
    strong: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300',
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setLocalError(null);

    if (mode === 'create' || mode === 'migrate') {
      const validationMsg = validatePasswordChoice(password, confirmPassword);
      if (validationMsg) {
        setLocalError(validationMsg);
        return;
      }
      await onCreatePassword?.(password, timeoutMs);
      return;
    }

    if (wantChangePassword) {
      if (!currentPassword) {
        setLocalError('Enter your current workspace password.');
        return;
      }
      const validationMsg = validatePasswordChoice(password, confirmPassword);
      if (validationMsg) {
        setLocalError(validationMsg);
        return;
      }
      await onChangePassword?.(currentPassword, password, timeoutMs);
      return;
    }

    await onUpdateSecuritySettings?.(timeoutMs);
  }

  const title =
    mode === 'create'
      ? 'Protect Workspace with a Password'
      : mode === 'migrate'
        ? 'Encrypt Existing Workspace'
        : 'Workspace Privacy & Lock Settings';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-modal-title"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {mode === 'security' ? (
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            ) : (
              <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            )}
            <h2
              id="password-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              {title}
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

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {mode === 'create' && (
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Your examination sheets and marks are encrypted locally on this computer with AES-256-GCM before saving. Another user cannot view unfinished work without your password.
            </p>
          )}

          {mode === 'migrate' && (
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Create a password to encrypt the unfinished workspace found on this computer. The previous unencrypted copy will be permanently replaced with encrypted storage.
            </p>
          )}

          {mode === 'security' && (
            <div className="flex items-center justify-between gap-2 pb-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Workspace password
              </span>
              <button
                type="button"
                onClick={() => {
                  setWantChangePassword((v) => !v);
                  setLocalError(null);
                }}
                className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                {wantChangePassword ? 'Keep current password' : 'Change password'}
              </button>
            </div>
          )}

          {showPasswordForm && (
            <div className="space-y-3.5">
              {mode === 'security' && wantChangePassword && (
                <div>
                  <label
                    htmlFor="current-workspace-password"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Current Password
                  </label>
                  <input
                    id="current-workspace-password"
                    type={showPasswords ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    disabled={busy}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="new-workspace-password"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {mode === 'security' ? 'New Password' : 'Password'} (min {MIN_PASSWORD_LENGTH}{' '}
                    characters)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPasswords((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    {showPasswords ? (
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
                  id="new-workspace-password"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  autoFocus
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setLocalError(null);
                  }}
                  disabled={busy}
                  placeholder="Enter at least 5 characters"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />

                {password.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Password strength</span>
                      <span
                        className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                          strengthColors[strength.level]
                        }`}
                      >
                        {strength.label}
                      </span>
                    </div>
                    {strength.warning && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
                        {strength.warning}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="confirm-workspace-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Confirm Password
                </label>
                <input
                  id="confirm-workspace-password"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setLocalError(null);
                  }}
                  disabled={busy}
                  placeholder="Re-enter password"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                <strong>No recovery backdoor:</strong> Your password is never stored anywhere. If you forget it, the encrypted local recovery data cannot be recovered.
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="inactivity-timeout"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Auto-Lock After Inactivity
            </label>
            <select
              id="inactivity-timeout"
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(Number(e.target.value))}
              disabled={busy}
              className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {TIMEOUT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {displayedError && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {displayedError}
            </p>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-50 transition-colors"
            >
              {busy
                ? 'Encrypting...'
                : mode === 'create'
                  ? 'Create & Encrypt Workspace'
                  : mode === 'migrate'
                    ? 'Encrypt & Continue'
                    : wantChangePassword
                      ? 'Update Password & Save'
                      : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
