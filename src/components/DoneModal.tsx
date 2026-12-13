import { useEffect } from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';

interface DoneModalProps {
  open: boolean;
  sheetName: string;
  otherSheetCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DoneModal({
  open,
  sheetName,
  otherSheetCount,
  onCancel,
  onConfirm,
}: DoneModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onCancel();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="done-modal-title"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <h2
              id="done-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Finish &amp; Erase Data
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <p>
            This will download <span className="font-semibold text-slate-900 dark:text-slate-100">{sheetName}</span> as a{' '}
            <span className="font-mono text-xs">.csv</span> file and permanently erase all entered marks, student IDs, and saved sheets from this browser.
          </p>
          {otherSheetCount > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Note: {otherSheetCount} other saved {otherSheetCount === 1 ? 'sheet' : 'sheets'} in this browser will also be erased.
            </p>
          )}
        </div>

        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Save CSV &amp; Erase All</span>
          </button>
        </div>
      </div>
    </div>
  );
}
