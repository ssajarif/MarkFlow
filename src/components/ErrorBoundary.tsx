import React from 'react';
import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react';
import { clearWorkspaceStorage } from '../utils/storage';

interface ErrorBoundaryState {
  hasError: boolean;
  confirmClear: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    confirmClear: false,
  };

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Intentionally avoid logging confidential examination data or error payloads that may include cell state
  }

  handleReload = () => {
    window.location.reload();
  };

  handleDiscardAndReload = () => {
    clearWorkspaceStorage();
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-page)] text-[var(--text-primary)] p-4">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-bold text-[var(--text-primary)]">
                Something went wrong
              </h1>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                The screen encountered an unexpected error. Your encrypted local workspace remains protected — reload to unlock and continue.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reload Application</span>
            </button>

            {!this.state.confirmClear ? (
              <button
                type="button"
                onClick={() => this.setState({ confirmClear: true })}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] hover:text-red-600 dark:hover:text-red-400 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Discard saved workspace &amp; reset</span>
              </button>
            ) : (
              <div className="p-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 space-y-2">
                <p className="text-xs text-red-800 dark:text-red-200">
                  Permanently erase all encrypted workspace data from this browser?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={this.handleDiscardAndReload}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white"
                  >
                    Yes, Discard &amp; Reload
                  </button>
                  <button
                    type="button"
                    onClick={() => this.setState({ confirmClear: false })}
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
    );
  }
}
