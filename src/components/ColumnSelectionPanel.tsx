import { ColumnConfig } from '../types';

export interface ColumnSelectionItem {
  col: ColumnConfig;
  idx: number;
}

interface ColumnSelectionPanelProps {
  ariaLabel: string;
  title: string;
  emptyMessage: string;
  eligibleColumns: ColumnSelectionItem[];
  selectedCount: number;
  isSelected: (col: ColumnConfig) => boolean;
  onToggle: (idx: number, col: ColumnConfig) => void;
}

export function ColumnSelectionPanel({
  ariaLabel,
  title,
  emptyMessage,
  eligibleColumns,
  selectedCount,
  isSelected,
  onToggle,
}: ColumnSelectionPanelProps) {
  if (eligibleColumns.length === 0) return null;

  return (
    <section
      aria-label={ariaLabel}
      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--text-secondary)]">
          {title}
        </span>
        <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
          {selectedCount} of {eligibleColumns.length} selected · Unchecked columns are skipped
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        {eligibleColumns.map(({ col, idx }) => {
          const checked = isSelected(col);
          const colLabel = col.header.trim() || `Column ${idx + 1}`;
          return (
            <button
              key={col.id}
              type="button"
              role="checkbox"
              aria-checked={checked}
              onClick={() => onToggle(idx, col)}
              className={`inline-flex items-center gap-2 min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer select-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                checked
                  ? 'border-blue-600/40 bg-blue-50/55 dark:bg-blue-950/30 text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-4 h-4 rounded border inline-flex items-center justify-center shrink-0 transition-colors ${
                  checked
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-[var(--bg-input)] border-[var(--border-strong)]'
                }`}
              >
                {checked && (
                  <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2">
                    <polyline points="2.5 6 5 8.5 9.5 3.5" />
                  </svg>
                )}
              </span>
              <span className="whitespace-nowrap">{colLabel}</span>
              {col.mode === 'sequential' && (
                <span className="text-[10px] text-[var(--text-muted)] font-normal whitespace-nowrap">
                  (Auto)
                </span>
              )}
              {col.mode === 'calculated' && (
                <span className="text-[10px] text-[var(--text-muted)] font-normal whitespace-nowrap">
                  (Calc)
                </span>
              )}
            </button>
          );
        })}
      </div>

      {selectedCount === 0 && (
        <p
          role="alert"
          className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/40 px-2.5 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200"
        >
          {emptyMessage}
        </p>
      )}
    </section>
  );
}
