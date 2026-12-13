import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Eye, Plus } from 'lucide-react';
import { ColumnConfig, SheetSession } from '../types';
import {
  combineSuffixValue,
  extractSuffixPart,
  getEditableColumnIndices,
  getFirstEditableColumnIndex,
  validateCellValue,
} from '../utils/seqAndSuffix';

interface FastEntryMonitorProps {
  session: SheetSession;
  onUpdateCell: (row: number, col: number, value: string) => void;
  onSetCursor: (row: number, col: number) => void;
  onAddRow: (focusNewRow?: boolean) => void;
  onOpenEchoCheck: () => void;
}

export function FastEntryMonitor({
  session,
  onUpdateCell,
  onSetCursor,
  onAddRow,
  onOpenEchoCheck,
}: FastEntryMonitorProps) {
  const { config, rows, rowHeaders, activeRow, activeCol } = session;
  const currentRow = rows[activeRow] ?? [];
  const currentRowHeader = rowHeaders[activeRow] ?? `Script ${activeRow + 1}`;
  const editableCols = getEditableColumnIndices(config);

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const jumpInputRef = useRef<HTMLInputElement | null>(null);

  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpValue, setJumpValue] = useState('');

  // Keep local draft for active suffix cell so zero-padding doesn't fight mid-typing
  const activeColConfig = config.columns[activeCol];
  const [suffixDraft, setSuffixDraft] = useState<string>(() =>
    activeColConfig?.mode === 'suffix'
      ? extractSuffixPart(activeColConfig, currentRow[activeCol] ?? '')
      : ''
  );

  // Sync suffixDraft whenever cursor moves to a different cell
  useEffect(() => {
    const colCfg = config.columns[activeCol];
    if (colCfg?.mode === 'suffix') {
      setSuffixDraft(extractSuffixPart(colCfg, (rows[activeRow] ?? [])[activeCol] ?? ''));
    } else {
      setSuffixDraft('');
    }
  }, [activeRow, activeCol, config.id]);

  // Synchronously focus the active cell before paint so rapid keystrokes are never dropped
  useLayoutEffect(() => {
    if (jumpOpen) return;
    const el = inputRefs.current[activeCol];
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {
        // ignore selection errors on unsupported input types
      }
    }
  }, [activeRow, activeCol, jumpOpen, config.columns.length]);

  // Listen for Ctrl+G to jump to row
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g' && !e.shiftKey) {
        e.preventDefault();
        setJumpValue(String(activeRow + 1));
        setJumpOpen(true);
        requestAnimationFrame(() => {
          jumpInputRef.current?.focus();
          jumpInputRef.current?.select();
        });
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeRow]);

  function commitSuffixIfNeeded(colIdx: number, rawDraft?: string) {
    const colCfg = config.columns[colIdx];
    if (!colCfg || colCfg.mode !== 'suffix') return;
    const draft = rawDraft !== undefined ? rawDraft : suffixDraft;
    const formatted = combineSuffixValue(colCfg, draft);
    if (formatted !== (currentRow[colIdx] ?? '')) {
      onUpdateCell(activeRow, colIdx, formatted);
    }
    setSuffixDraft(extractSuffixPart(colCfg, formatted));
  }

  function isBlockedByValidation(colIdx: number, overrideVal?: string): boolean {
    const colCfg = config.columns[colIdx];
    if (!colCfg?.validation?.enabled || !colCfg.validation.blockInvalidAdvance) {
      return false;
    }
    const raw =
      overrideVal !== undefined
        ? overrideVal
        : colCfg.mode === 'suffix'
          ? suffixDraft
          : currentRow[colIdx] ?? '';
    return !validateCellValue(colCfg, raw).valid;
  }

  function moveNext(fromCol: number) {
    if (isBlockedByValidation(fromCol)) {
      const el = inputRefs.current[fromCol];
      el?.focus();
      el?.select();
      return;
    }
    commitSuffixIfNeeded(fromCol);
    const posInEditable = editableCols.indexOf(fromCol);
    if (posInEditable >= 0 && posInEditable < editableCols.length - 1) {
      onSetCursor(activeRow, editableCols[posInEditable + 1]);
      return;
    }
    // If not in editable list (e.g. user clicked a sequential cell manually), go to next col
    if (posInEditable === -1 && fromCol < config.columns.length - 1) {
      const nextEditable = editableCols.find((c) => c > fromCol);
      if (nextEditable !== undefined) {
        onSetCursor(activeRow, nextEditable);
        return;
      }
    }
    // Advance to next row
    const firstCol = getFirstEditableColumnIndex(config);
    if (activeRow + 1 < rows.length) {
      onSetCursor(activeRow + 1, firstCol);
    } else {
      onAddRow(true);
    }
  }

  function movePrevious(fromCol: number) {
    commitSuffixIfNeeded(fromCol);
    const posInEditable = editableCols.indexOf(fromCol);
    if (posInEditable > 0) {
      onSetCursor(activeRow, editableCols[posInEditable - 1]);
      return;
    }
    if (posInEditable === -1 && fromCol > 0) {
      const prevEditable = [...editableCols].reverse().find((c) => c < fromCol);
      if (prevEditable !== undefined) {
        onSetCursor(activeRow, prevEditable);
        return;
      }
    }
    // Move to previous row's last editable column
    if (activeRow > 0) {
      const lastCol = editableCols[editableCols.length - 1] ?? config.columns.length - 1;
      onSetCursor(activeRow - 1, lastCol);
    }
  }

  function moveRow(delta: number) {
    commitSuffixIfNeeded(activeCol);
    const target = Math.max(0, Math.min(rows.length - 1, activeRow + delta));
    if (target !== activeRow) {
      onSetCursor(target, activeCol);
    }
  }

  function handleCellKeyDown(e: React.KeyboardEvent<HTMLInputElement>, colIdx: number, colCfg: ColumnConfig) {
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        movePrevious(colIdx);
      } else {
        moveNext(colIdx);
      }
      return;
    }

    if (e.key === 'Backspace') {
      const currentDisplayVal =
        colCfg.mode === 'suffix' ? suffixDraft : currentRow[colIdx] ?? '';
      if (currentDisplayVal === '' || e.altKey) {
        e.preventDefault();
        movePrevious(colIdx);
        return;
      }
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveRow(-1);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveRow(1);
      return;
    }

    if (e.key === 'ArrowLeft') {
      const el = e.currentTarget;
      if (e.altKey || (el.selectionStart === 0 && el.selectionEnd === 0)) {
        e.preventDefault();
        movePrevious(colIdx);
      }
      return;
    }

    if (e.key === 'ArrowRight') {
      const el = e.currentTarget;
      if (
        e.altKey ||
        (el.selectionStart === el.value.length && el.selectionEnd === el.value.length)
      ) {
        e.preventDefault();
        moveNext(colIdx);
      }
    }
  }

  function handleCellChange(colIdx: number, colCfg: ColumnConfig, nextRaw: string) {
    if (colCfg.mode === 'suffix') {
      const prevLen = suffixDraft.length;
      setSuffixDraft(nextRaw);
      // Save immediately without padding so closing browser never loses keystrokes
      const immediateVal = nextRaw.trim() ? `${colCfg.suffixPrefix ?? ''}${nextRaw.trim()}` : '';
      onUpdateCell(activeRow, colIdx, immediateVal);

      if (
        colCfg.autoAdvanceOnDigits &&
        colCfg.suffixDigits > 0 &&
        nextRaw.length >= colCfg.suffixDigits &&
        nextRaw.length > prevLen
      ) {
        if (isBlockedByValidation(colIdx, nextRaw)) {
          return;
        }
        const padded = combineSuffixValue(colCfg, nextRaw);
        onUpdateCell(activeRow, colIdx, padded);
        setSuffixDraft(extractSuffixPart(colCfg, padded));
        // Advance to next cell cleanly
        requestAnimationFrame(() => {
          const posInEditable = editableCols.indexOf(colIdx);
          if (posInEditable >= 0 && posInEditable < editableCols.length - 1) {
            onSetCursor(activeRow, editableCols[posInEditable + 1]);
          } else {
            const firstCol = getFirstEditableColumnIndex(config);
            if (activeRow + 1 < rows.length) {
              onSetCursor(activeRow + 1, firstCol);
            } else {
              onAddRow(true);
            }
          }
        });
      }
    } else {
      onUpdateCell(activeRow, colIdx, nextRaw);
    }
  }

  function handleJumpSubmit(e: React.FormEvent) {
    e.preventDefault();
    const num = parseInt(jumpValue, 10);
    if (Number.isFinite(num) && num >= 1) {
      const clamped = Math.min(rows.length - 1, Math.max(0, num - 1));
      onSetCursor(clamped, activeCol);
    }
    setJumpOpen(false);
  }

  // Progress calculation across non-sequential cells
  const filledRowsCount = rows.filter((r) =>
    r.some((val, idx) => config.columns[idx]?.mode !== 'sequential' && val.trim() !== '')
  ).length;

  const colCount = config.columns.length;
  const gridClass =
    colCount === 1
      ? 'grid-cols-1 max-w-xl mx-auto'
      : colCount === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : colCount === 3
          ? 'grid-cols-1 md:grid-cols-3'
          : colCount === 4
            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
            : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

  const bigTextClass =
    colCount <= 2
      ? 'text-5xl sm:text-6xl lg:text-7xl'
      : colCount <= 4
        ? 'text-4xl sm:text-5xl'
        : 'text-3xl sm:text-4xl';

  return (
    <main className="min-h-[calc(100vh-3.5rem)] flex flex-col justify-between max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
      {/* Top quiet unboxed metadata bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          <span className="font-medium text-slate-800 dark:text-slate-200">{config.name}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            Row {activeRow + 1} of {rows.length}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{filledRowsCount} entered</span>
          <span aria-hidden="true">·</span>
          <span>Saved locally</span>
        </div>

        <button
          type="button"
          onClick={onOpenEchoCheck}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Echo Check (Ctrl+E)</span>
        </button>
      </div>

      {/* Focal Anchor: Single Current Row in Giant Characters */}
      <section className="my-auto py-8 sm:py-12">
        <div className="mb-6 flex items-baseline justify-between gap-4">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
            {currentRowHeader}
          </h1>
          <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
            Cell {activeCol + 1} / {colCount}
          </span>
        </div>

        <div className={`grid ${gridClass} gap-4 sm:gap-5`}>
          {config.columns.map((col, colIdx) => {
            const isActive = colIdx === activeCol;
            const rawVal = currentRow[colIdx] ?? '';
            const suffixDisplay =
              col.mode === 'suffix'
                ? isActive
                  ? suffixDraft
                  : extractSuffixPart(col, rawVal)
                : rawVal;
            const validation = validateCellValue(col, suffixDisplay);
            const hasError = !validation.valid;

            return (
              <div
                key={col.id}
                onClick={() => {
                  if (!isActive) {
                    commitSuffixIfNeeded(activeCol);
                    onSetCursor(activeRow, colIdx);
                  }
                }}
                className={`group rounded-2xl border p-5 sm:p-6 transition-colors cursor-text ${
                  hasError
                    ? 'border-red-600 dark:border-red-500 bg-red-50/40 dark:bg-red-950/20 ring-4 ring-red-600/15'
                    : isActive
                      ? 'border-blue-600 dark:border-blue-500 bg-white dark:bg-slate-900 ring-4 ring-blue-600/15 dark:ring-blue-500/20'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <label
                    htmlFor={`cell-input-${col.id}`}
                    className={`text-sm font-semibold truncate ${
                      hasError
                        ? 'text-red-700 dark:text-red-400'
                        : isActive
                          ? 'text-blue-700 dark:text-blue-400'
                          : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {col.header || `Col ${colIdx + 1}`}
                  </label>

                  {col.mode === 'sequential' && (
                    <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                      Auto
                    </span>
                  )}
                  {col.mode === 'suffix' && (
                    <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                      Last {col.suffixDigits}
                    </span>
                  )}
                  {col.mode === 'standard' && col.validation?.enabled && (
                    <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                      {col.validation.min && col.validation.max
                        ? `${col.validation.min}–${col.validation.max}`
                        : col.validation.max
                          ? `≤ ${col.validation.max}`
                          : col.validation.min
                            ? `≥ ${col.validation.min}`
                            : 'Num'}
                    </span>
                  )}
                </div>

                {col.mode === 'suffix' ? (
                  <div className="flex items-baseline gap-0.5 overflow-hidden">
                    {col.suffixPrefix && (
                      <span
                        className={`${bigTextClass} font-mono-tabular font-medium text-slate-400 dark:text-slate-500 select-none shrink-0 leading-none`}
                      >
                        {col.suffixPrefix}
                      </span>
                    )}
                    <input
                      id={`cell-input-${col.id}`}
                      ref={(el) => {
                        inputRefs.current[colIdx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      spellCheck={false}
                      value={suffixDisplay}
                      placeholder={'_'.repeat(Math.min(col.suffixDigits, 6))}
                      onFocus={() => {
                        if (activeCol !== colIdx) {
                          commitSuffixIfNeeded(activeCol);
                          onSetCursor(activeRow, colIdx);
                        }
                      }}
                      onBlur={() => {
                        if (isActive) commitSuffixIfNeeded(colIdx);
                      }}
                      onChange={(e) => handleCellChange(colIdx, col, e.target.value)}
                      onKeyDown={(e) => handleCellKeyDown(e, colIdx, col)}
                      className={`w-full min-w-0 bg-transparent ${bigTextClass} font-mono-tabular font-bold leading-none text-slate-900 dark:text-slate-50 placeholder:text-slate-300 dark:placeholder:text-slate-700 focus:outline-none`}
                    />
                  </div>
                ) : (
                  <input
                    id={`cell-input-${col.id}`}
                    ref={(el) => {
                      inputRefs.current[colIdx] = el;
                    }}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    value={rawVal}
                    placeholder="—"
                    onFocus={() => {
                      if (activeCol !== colIdx) {
                        commitSuffixIfNeeded(activeCol);
                        onSetCursor(activeRow, colIdx);
                      }
                    }}
                    onChange={(e) => handleCellChange(colIdx, col, e.target.value)}
                    onKeyDown={(e) => handleCellKeyDown(e, colIdx, col)}
                    className={`w-full min-w-0 bg-transparent ${bigTextClass} font-mono-tabular font-bold leading-none text-slate-900 dark:text-slate-50 placeholder:text-slate-300 dark:placeholder:text-slate-700 focus:outline-none`}
                  />
                )}

                {hasError && (
                  <p role="alert" className="mt-3 text-xs font-medium text-red-600 dark:text-red-400">
                    {validation.message}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Bottom Row Controls & Shortcut Hint */}
      <footer className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => moveRow(-1)}
              disabled={activeRow === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              <span>Prev Row</span>
            </button>

            <button
              type="button"
              onClick={() => moveRow(1)}
              disabled={activeRow >= rows.length - 1}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              <span>Next Row</span>
            </button>

            {jumpOpen ? (
              <form onSubmit={handleJumpSubmit} className="inline-flex items-center gap-1.5">
                <input
                  ref={jumpInputRef}
                  type="number"
                  min={1}
                  max={rows.length}
                  value={jumpValue}
                  onChange={(e) => setJumpValue(e.target.value)}
                  onBlur={() => setJumpOpen(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setJumpOpen(false);
                  }}
                  aria-label="Go to row number"
                  className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-blue-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none"
                />
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setJumpValue(String(activeRow + 1));
                  setJumpOpen(true);
                  requestAnimationFrame(() => {
                    jumpInputRef.current?.focus();
                    jumpInputRef.current?.select();
                  });
                }}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Go to Row...
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => movePrevious(activeCol)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Prev Cell</span>
            </button>

            <button
              type="button"
              onClick={() => moveNext(activeCol)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Next Cell</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onAddRow(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Row</span>
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Enter: Next cell · Backspace (on empty cell) or Shift+Enter: Previous cell · ↑ / ↓: Change row · Ctrl+G: Jump to row · Ctrl+D: Download CSV
        </p>
      </footer>
    </main>
  );
}
