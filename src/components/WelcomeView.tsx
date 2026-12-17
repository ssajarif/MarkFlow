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
  Table2,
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
    title: '1. Set Up or Import',
    detail: 'Configure your marksheet or import an existing CSV or Excel file.',
  },
  {
    icon: Keyboard,
    title: '2. Fast Entry',
    detail: 'Enter examination marks quickly using keyboard-friendly and mobile-friendly controls.',
  },
  {
    icon: Table2,
    title: '3. Full Sheet Review',
    detail: 'Review, edit, calculate, and correct marks across the complete marksheet.',
  },
  {
    icon: ClipboardCheck,
    title: '4. Echo Check & Verification',
    detail:
      'Perform final sequential verification of entered values and check for duplicate IDs, invalid marks, missing values, and calculation errors.',
  },
  {
    icon: Download,
    title: '5. Export & Finish',
    detail: 'Export your marksheet to CSV or Excel after reviewing the results.',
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
            MarkFlow · Examination Marks Workspace
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            {mode === 'first-run' ? 'Welcome to MarkFlow' : 'Getting started with MarkFlow'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Enter examination marks quickly and accurately, with verification checks and optional calculated columns.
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
        {WORKFLOW_STEPS.map((step, idx) => {
          const Icon = step.icon;
          const spanFull = idx === WORKFLOW_STEPS.length - 1 && WORKFLOW_STEPS.length % 2 === 1;
          return (
            <div
              key={step.title}
              className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-3.5 space-y-1.5 ${
                spanFull ? 'sm:col-span-2' : ''
              }`}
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
            Password-protected local workspace
          </p>
          <p className="font-medium text-emerald-950 dark:text-emerald-100">
            Your marks stay on this device.
          </p>
          <p className="text-emerald-900/90 dark:text-emerald-200/90 leading-relaxed">
            MarkFlow stores your workspace locally in your browser. When you protect it with a password, your saved workspace is encrypted before being stored. Your examination data is not uploaded to a MarkFlow server.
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
              <span>Create a new sheet</span>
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
              <span>Skip introduction</span>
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
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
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
