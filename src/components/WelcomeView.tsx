import { useEffect } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileArchive,
  FilePlus2,
  Keyboard,
  Lock,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';

interface WelcomeViewProps {
  mode: 'first-run' | 'guide';
  onStartNewWorkspace?: () => void;
  onTriggerImport?: () => void;
  onTriggerRestoreBackup?: () => void;
  onDismiss: () => void;
}

const WORKFLOW_STEPS = [
  {
    icon: SlidersHorizontal,
    title: '1. Configure or import',
    detail:
      'Set up ID, score, and optional calculated columns, or import CSV/Excel sheets with validation rules.',
  },
  {
    icon: Keyboard,
    title: '2. Fast Entry',
    detail:
      'Move script-by-script using Enter/Tab or the mobile keypad with quick keyword buttons and Undo/Redo.',
  },
  {
    icon: ClipboardCheck,
    title: '3. Echo Check & Verification',
    detail:
      'Confirm entries with timed read-back and jump straight to duplicate IDs, invalid marks, or missing values.',
  },
  {
    icon: Download,
    title: '4. Export & Finish',
    detail:
      'Download verified CSV or Excel files, verify your downloads, and erase local browser data when done.',
  },
];

export function WelcomeView({
  mode,
  onStartNewWorkspace,
  onTriggerImport,
  onTriggerRestoreBackup,
  onDismiss,
}: WelcomeViewProps) {
  useEffect(() => {
    if (mode !== 'guide') return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismiss();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, onDismiss]);

  const cardBody = (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
            MarkFlow · Offline Examination Entry
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            {mode === 'first-run' ? 'Welcome to MarkFlow' : 'Getting started with MarkFlow'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Built for fast, accurate examination marks entry with sequential IDs, Echo Check read-back, duplicate ID detection, and optional calculated totals.
          </p>
        </div>
        {mode === 'guide' && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close getting started guide"
            className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {WORKFLOW_STEPS.map((step) => {
          const Icon = step.icon;
          return (
            <div
              key={step.title}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-3.5 space-y-1.5"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <Icon className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                <span>{step.title}</span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{step.detail}</p>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-emerald-300/70 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
        <div className="p-2 rounded-lg bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 shrink-0">
          <Lock className="w-4 h-4" />
        </div>
        <div className="space-y-1 text-xs">
          <p className="font-semibold text-emerald-950 dark:text-emerald-100">
            Local AES-256-GCM workspace encryption
          </p>
          <p className="text-emerald-900/90 dark:text-emerald-200/90 leading-relaxed">
            Your marks stay offline inside this browser—never uploaded anywhere. Protecting a workspace with a password encrypts automatic local recovery copies on shared computers, and you can wipe all local data after saving your exports.
          </p>
        </div>
      </div>

      {mode === 'first-run' ? (
        <div className="space-y-3 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={onStartNewWorkspace}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>Create a sheet</span>
            </button>

            <button
              type="button"
              onClick={onTriggerImport}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Upload className="w-4 h-4" />
              <span>Import a spreadsheet</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              onClick={onTriggerRestoreBackup}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <FileArchive className="w-4 h-4" />
              <span>Restore workspace backup</span>
            </button>

            <button
              type="button"
              onClick={onDismiss}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <span>Continue to workspace options</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
          <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>You can reopen this guide anytime from the top bar.</span>
          </p>
          <button
            type="button"
            onClick={onDismiss}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 shrink-0"
          >
            Got it
          </button>
        </div>
      )}
    </div>
  );

  if (mode === 'guide') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Getting started with MarkFlow"
        onClick={onDismiss}
      >
        <div
          className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {cardBody}
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-[calc(100dvh-3.5rem)] flex items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-2xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-9 shadow-sm">
        {cardBody}
      </div>
    </main>
  );
}
