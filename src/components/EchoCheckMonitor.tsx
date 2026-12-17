import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Pencil,
  Play,
  RotateCcw,
} from 'lucide-react';
import { ColumnConfig, EchoSettings, SheetSession } from '../types';
import {
  ColumnSelectionOverrides,
  getSelectedEchoCheckColumnIndices,
  isColumnEligibleForEchoCheck,
  isColumnSelectedForEchoCheck,
  reconcileEchoCheckSelectionOverrides,
  toggleEchoCheckColumnSelection,
  validateCellValue,
} from '../utils/seqAndSuffix';
import { getCellIssueKey, verifySheetSession } from '../utils/verification';
import { ColumnSelectionPanel } from './ColumnSelectionPanel';

interface EchoCheckMonitorProps {
  session: SheetSession;
  settings: EchoSettings;
  onUpdateSettings: (next: EchoSettings) => void;
  onUpdateCell: (row: number, col: number, value: string) => void;
  selectionOverrides?: ColumnSelectionOverrides;
  onChangeSelectionOverrides?: (next: ColumnSelectionOverrides) => void;
}

interface EchoItem {
  rowIdx: number;
  colIdx: number;
  rowHeader: string;
  colHeader: string;
  value: string;
}

export function EchoCheckMonitor({
  session,
  settings,
  onUpdateSettings,
  onUpdateCell,
  selectionOverrides,
  onChangeSelectionOverrides,
}: EchoCheckMonitorProps) {
  const { config, rows, rowHeaders } = session;

  const [isPlaying, setIsPlaying] = useState(false);
  const [inPauseGap, setInPauseGap] = useState(false);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState('');
  const [startRowInput, setStartRowInput] = useState('1');

  const editInputRef = useRef<HTMLInputElement | null>(null);

  const [localSelectionOverrides, setLocalSelectionOverrides] =
    useState<ColumnSelectionOverrides>({});
  const rawOverrides = selectionOverrides ?? localSelectionOverrides;
  const reconciledOverrides = useMemo(
    () => reconcileEchoCheckSelectionOverrides(config.columns, rawOverrides),
    [config.columns, rawOverrides]
  );

  useEffect(() => {
    if (selectionOverrides !== undefined) return;
    if (JSON.stringify(reconciledOverrides) !== JSON.stringify(localSelectionOverrides)) {
      setLocalSelectionOverrides(reconciledOverrides);
    }
  }, [selectionOverrides, reconciledOverrides, localSelectionOverrides]);

  const setOverrides = (next: ColumnSelectionOverrides) => {
    if (onChangeSelectionOverrides) {
      onChangeSelectionOverrides(next);
    } else {
      setLocalSelectionOverrides(next);
    }
  };

  const eligibleColumns = useMemo(
    () =>
      config.columns
        .map((col, idx) => ({ col, idx }))
        .filter(({ col }) => isColumnEligibleForEchoCheck(col)),
    [config.columns]
  );

  const selectedCols = useMemo(
    () => getSelectedEchoCheckColumnIndices(config, reconciledOverrides),
    [config, reconciledOverrides]
  );
  const selectedColSet = useMemo(() => new Set(selectedCols), [selectedCols]);

  const handleToggleColumnSelection = (_idx: number, col: ColumnConfig) => {
    const next = toggleEchoCheckColumnSelection(reconciledOverrides, col);
    setOverrides(next);
    setIsPlaying(false);
    setInPauseGap(false);
    setEditing(false);
  };

  // Determine populated row range based on selected columns so skipped or trailing blank rows aren't replayed
  const populatedRowCount = useMemo(() => {
    if (selectedCols.length === 0) return 0;
    let last = -1;
    for (let r = rows.length - 1; r >= 0; r--) {
      const hasEntered = rows[r].some((val, cIdx) => {
        if (!selectedColSet.has(cIdx)) {
          return false;
        }
        return val.trim() !== '';
      });
      if (hasEntered) {
        last = r;
        break;
      }
    }
    return last >= 0 ? last + 1 : 0;
  }, [rows, selectedCols.length, selectedColSet]);

  // Build flat sequence in exact row-by-row, selected-column order
  const items: EchoItem[] = useMemo(() => {
    if (selectedCols.length === 0) return [];
    const list: EchoItem[] = [];
    for (let r = 0; r < populatedRowCount; r++) {
      const rowHeader = rowHeaders[r] ?? `SL No. ${r + 1}`;
      const rowData = rows[r] ?? [];

      config.columns.forEach((col, c) => {
        if (!selectedColSet.has(c)) {
          return;
        }
        const val = rowData[c] ?? '';
        list.push({
          rowIdx: r,
          colIdx: c,
          rowHeader,
          colHeader: col.header || `Column ${c + 1}`,
          value: val,
        });
      });
    }
    return list;
  }, [populatedRowCount, rows, rowHeaders, config.columns, selectedCols.length, selectedColSet]);

  useEffect(() => {
    setCurrentIdx((i) => Math.min(i, Math.max(0, items.length - 1)));
  }, [items.length]);

  const safeIdx = Math.min(currentIdx, Math.max(0, items.length - 1));
  const currentItem = items[safeIdx];
  const currentColConfig = currentItem ? config.columns[currentItem.colIdx] : undefined;

  const currentItemValidation =
    currentItem && currentColConfig
      ? validateCellValue(currentColConfig, currentItem.value)
      : { valid: true, message: null };

  const editValidation =
    editing && currentColConfig
      ? validateCellValue(currentColConfig, editValue)
      : { valid: true, message: null };

  const verification = useMemo(() => verifySheetSession(session), [session]);

  const currentCalcError = currentItem
    ? verification.calculationErrorMap[getCellIssueKey(currentItem.rowIdx, currentItem.colIdx)]
    : undefined;

  const isCurrentCalculated = currentColConfig?.mode === 'calculated';

  const invalidIndices = useMemo(() => {
    const out: number[] = [];
    items.forEach((item, idx) => {
      const colCfg = config.columns[item.colIdx];
      const hasCalcErr = Boolean(
        verification.calculationErrorMap[getCellIssueKey(item.rowIdx, item.colIdx)]
      );
      if (
        hasCalcErr ||
        (colCfg && item.value.trim() !== '' && !validateCellValue(colCfg, item.value).valid)
      ) {
        out.push(idx);
      }
    });
    return out;
  }, [items, config.columns, verification.calculationErrorMap]);

  const selectedDuplicateGroups = useMemo(
    () => verification.duplicateGroups.filter((g) => selectedColSet.has(g.colIndex)),
    [verification.duplicateGroups, selectedColSet]
  );

  const currentDuplicateMeta =
    currentItem && selectedColSet.has(currentItem.colIdx)
      ? verification.duplicateCellMap[getCellIssueKey(currentItem.rowIdx, currentItem.colIdx)]
      : undefined;

  // Reliable timer-driven visual echo check loop:
  // Phase 1 (inPauseGap = false): display current item for `settings.displayMs`.
  // Phase 2 (inPauseGap = true, if pauseMs > 0): brief blank gap for `settings.pauseMs` so duplicate values are clearly distinct, then advance!
  useEffect(() => {
    if (!isPlaying || editing || items.length === 0) {
      setInPauseGap(false);
      return;
    }

    if (!inPauseGap) {
      const displayTimer = window.setTimeout(() => {
        if (safeIdx >= items.length - 1) {
          setIsPlaying(false);
          setInPauseGap(false);
        } else if (settings.pauseMs > 0) {
          setInPauseGap(true);
        } else {
          setCurrentIdx((i) => Math.min(items.length - 1, i + 1));
        }
      }, Math.max(200, settings.displayMs));

      return () => window.clearTimeout(displayTimer);
    }

    const gapTimer = window.setTimeout(() => {
      setInPauseGap(false);
      setCurrentIdx((i) => Math.min(items.length - 1, i + 1));
    }, settings.pauseMs);

    return () => window.clearTimeout(gapTimer);
  }, [isPlaying, editing, inPauseGap, safeIdx, items.length, settings.displayMs, settings.pauseMs]);

  // Keyboard shortcuts during Echo Check
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (editing) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA')
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (items.length > 0) {
          setIsPlaying((p) => !p);
          setInPauseGap(false);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        setInPauseGap(false);
        setCurrentIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        setInPauseGap(false);
        setCurrentIdx((i) => Math.min(items.length - 1, i + 1));
      } else if (e.key.toLowerCase() === 'e' && !e.ctrlKey && !e.metaKey) {
        if (currentItem && currentColConfig?.mode !== 'calculated') {
          e.preventDefault();
          startInlineEdit();
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, items.length, currentItem, currentColConfig?.mode]);

  function startInlineEdit() {
    if (!currentItem || currentColConfig?.mode === 'calculated') return;
    setIsPlaying(false);
    setInPauseGap(false);
    setEditValue(rows[currentItem.rowIdx]?.[currentItem.colIdx] ?? '');
    setEditing(true);
    requestAnimationFrame(() => {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    });
  }

  function saveInlineEdit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (currentItem && currentColConfig) {
      const check = validateCellValue(currentColConfig, editValue);
      if (!check.valid && currentColConfig.validation?.blockInvalidAdvance) {
        editInputRef.current?.focus();
        editInputRef.current?.select();
        return;
      }
      onUpdateCell(currentItem.rowIdx, currentItem.colIdx, editValue);
    }
    setEditing(false);
  }

  function jumpToPrevInvalid() {
    if (invalidIndices.length === 0) return;
    setIsPlaying(false);
    setInPauseGap(false);
    const prevBefore = [...invalidIndices].reverse().find((idx) => idx < safeIdx);
    setCurrentIdx(prevBefore !== undefined ? prevBefore : invalidIndices[invalidIndices.length - 1]);
  }

  function jumpToNextInvalid() {
    if (invalidIndices.length === 0) return;
    setIsPlaying(false);
    setInPauseGap(false);
    const nextAfter = invalidIndices.find((idx) => idx > safeIdx);
    setCurrentIdx(nextAfter !== undefined ? nextAfter : invalidIndices[0]);
  }

  function jumpToRow(e: React.FormEvent) {
    e.preventDefault();
    const rowNum = parseInt(startRowInput, 10);
    if (!Number.isFinite(rowNum) || populatedRowCount === 0) return;
    const targetRow = Math.max(0, Math.min(populatedRowCount - 1, rowNum - 1));
    const foundIdx = items.findIndex((item) => item.rowIdx === targetRow);
    if (foundIdx >= 0) {
      setIsPlaying(false);
      setInPauseGap(false);
      setCurrentIdx(foundIdx);
    }
  }

  const activeRowData = currentItem ? rows[currentItem.rowIdx] ?? [] : [];

  function getEchoTextClass(charLen: number): string {
    if (charLen <= 5) return 'text-5xl sm:text-7xl lg:text-8xl';
    if (charLen <= 8) return 'text-4xl sm:text-6xl lg:text-7xl';
    if (charLen <= 12) return 'text-2xl sm:text-5xl lg:text-6xl';
    if (charLen <= 16) return 'text-xl sm:text-4xl lg:text-5xl';
    return 'text-lg sm:text-3xl lg:text-4xl';
  }

  const displayCharLen = Math.max((currentItem?.value || 'Blank').length, 1);
  const editCharLen = Math.max(editValue.length, 1);

  return (
    <main className="min-h-[calc(100dvh-5.25rem)] md:min-h-[calc(100vh-3.5rem)] flex flex-col justify-between max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-10">
      {/* Header & Timing Controls */}
      <div className="space-y-4 pb-6 border-b border-[var(--border-subtle)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Echo Check Sequence
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs sm:text-sm text-[var(--text-muted)]">
              <span>{config.name}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                Item {items.length > 0 ? safeIdx + 1 : 0} of {items.length}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {populatedRowCount} {populatedRowCount === 1 ? 'row' : 'rows'} entered
              </span>
              {invalidIndices.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <button
                      type="button"
                      onClick={jumpToPrevInvalid}
                      className="font-medium text-red-600 dark:text-red-400 hover:underline"
                    >
                      Prev invalid
                    </button>
                    <span className="text-[var(--border-strong)]">/</span>
                    <button
                      type="button"
                      onClick={jumpToNextInvalid}
                      className="font-medium text-red-600 dark:text-red-400 hover:underline"
                    >
                      Next invalid ({invalidIndices.length})
                    </button>
                  </span>
                </>
              )}
              {selectedDuplicateGroups.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-amber-700 dark:text-amber-400 tabular-nums">
                    {selectedDuplicateGroups.length} duplicate ID
                    {selectedDuplicateGroups.length === 1 ? '' : 's'}
                  </span>
                </>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Step through entered cells at a steady pace with an optional blank pause gap to catch repeated scores, duplicate IDs, or calculation errors.
            </p>
          </div>
        </div>

        {/* Per-column Echo Check selection */}
        <ColumnSelectionPanel
          ariaLabel="Echo check column selection"
          title="Echo Check columns"
          emptyMessage="No columns selected for Echo Check. Please select at least one column before starting Echo Check."
          eligibleColumns={eligibleColumns}
          selectedCount={selectedCols.length}
          isSelected={(col) => isColumnSelectedForEchoCheck(col, reconciledOverrides)}
          onToggle={handleToggleColumnSelection}
        />

        {/* Adjustable Speed & Pause Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-medium text-[var(--text-secondary)]">
                Display Duration (Speed)
              </span>
              <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                {(settings.displayMs / 1000).toFixed(1)}s
              </span>
            </div>
            <input
              type="range"
              min={300}
              max={4000}
              step={100}
              value={settings.displayMs}
              onChange={(e) =>
                onUpdateSettings({ ...settings, displayMs: parseInt(e.target.value, 10) })
              }
              aria-label="Item display duration"
              className="w-full accent-blue-600"
            />
            <div className="mt-1 flex justify-between text-[11px] text-[var(--text-muted)]">
              <span>Fast (0.3s)</span>
              <span>Slow (4.0s)</span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-medium text-[var(--text-secondary)]">
                Pause Between Items
              </span>
              <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                {(settings.pauseMs / 1000).toFixed(1)}s
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={3000}
              step={100}
              value={settings.pauseMs}
              onChange={(e) =>
                onUpdateSettings({ ...settings, pauseMs: parseInt(e.target.value, 10) })
              }
              aria-label="Pause between items"
              className="w-full accent-blue-600"
            />
            <div className="mt-1 flex justify-between text-[11px] text-[var(--text-muted)]">
              <span>No gap (0.0s)</span>
              <span>Long (3.0s)</span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)] mb-2">
              Jump to Row
            </span>
            <form onSubmit={jumpToRow} className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={Math.max(1, populatedRowCount)}
                value={startRowInput}
                onChange={(e) => setStartRowInput(e.target.value)}
                aria-label="Start row number"
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-alt)] whitespace-nowrap transition-colors"
              >
                Go
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Giant Sequential Display */}
      {currentItem ? (
        <section className="my-auto py-8 sm:py-12">
          <div className="flex items-baseline justify-between gap-4 mb-5">
            <div className="flex items-baseline gap-3 min-w-0">
              <span className="text-lg sm:text-xl font-bold text-[var(--text-primary)] tabular-nums shrink-0">
                {currentItem.rowHeader}
              </span>
              <span className="text-sm text-[var(--text-muted)] tabular-nums truncate">
                Row {currentItem.rowIdx + 1} · {currentItem.colHeader}
              </span>
            </div>

            {!editing && (
              isCurrentCalculated ? (
                <span className="text-xs font-medium text-[var(--text-muted)] whitespace-nowrap shrink-0">
                  Calculated (read-only)
                </span>
              ) : (
                <button
                  type="button"
                  onClick={startInlineEdit}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-blue-700 dark:hover:text-blue-400 whitespace-nowrap shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Fix Value (E)</span>
                </button>
              )
            )}
          </div>

          <div
            className={`min-w-0 overflow-hidden rounded-2xl border p-5 sm:p-12 min-h-[200px] sm:min-h-[220px] flex flex-col justify-between transition-colors ${
              (editing ? !editValidation.valid : !inPauseGap && (!currentItemValidation.valid || Boolean(currentCalcError)))
                ? 'border-red-600 dark:border-red-500 bg-red-50/40 dark:bg-red-950/20'
                : 'border-blue-600/40 dark:border-blue-500/40 bg-[var(--bg-surface)]'
            }`}
          >
            <div className="flex items-center justify-between gap-4 mb-4">
              <span
                className={`text-sm font-semibold truncate ${
                  (editing ? !editValidation.valid : !inPauseGap && (!currentItemValidation.valid || Boolean(currentCalcError)))
                    ? 'text-red-700 dark:text-red-400'
                    : 'text-blue-700 dark:text-blue-400'
                }`}
              >
                {currentItem.colHeader}
              </span>
              <span className="text-xs font-mono tabular-nums text-[var(--text-muted)] whitespace-nowrap shrink-0">
                #{safeIdx + 1} / {items.length}
              </span>
            </div>

            {editing ? (
              <div className="space-y-3">
                <form onSubmit={saveInlineEdit} className="flex flex-wrap items-center gap-3">
                  <input
                    ref={editInputRef}
                    type="text"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setEditing(false);
                    }}
                    className={`flex-1 min-w-[160px] ${getEchoTextClass(editCharLen)} font-mono-tabular font-bold bg-[var(--bg-input)] border rounded-xl px-4 py-2 text-[var(--text-primary)] focus:outline-none ${
                      !editValidation.valid
                        ? 'border-red-600 dark:border-red-500'
                        : 'border-blue-600'
                    }`}
                  />
                  <button
                    type="submit"
                    className="px-5 py-3 text-sm font-semibold rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="px-4 py-3 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    Cancel
                  </button>
                </form>
                {!editValidation.valid && (
                  <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
                    {editValidation.message}
                  </p>
                )}
              </div>
            ) : inPauseGap ? (
              <div className="text-4xl sm:text-6xl font-mono-tabular font-medium text-[var(--border-strong)] select-none">
                —
              </div>
            ) : (
              <div className="min-w-0">
                <div
                  onClick={isCurrentCalculated ? undefined : startInlineEdit}
                  className={`${getEchoTextClass(displayCharLen)} font-mono-tabular font-bold tracking-tight break-words leading-tight ${
                    isCurrentCalculated ? 'cursor-default' : 'cursor-pointer'
                  } ${
                    !currentItemValidation.valid || Boolean(currentCalcError)
                      ? 'text-red-700 dark:text-red-400'
                      : currentItem.value
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--border-strong)]'
                  }`}
                >
                  {currentItem.value || 'Blank'}
                </div>
                {currentCalcError && (
                  <p role="alert" className="mt-3 text-sm font-medium text-red-600 dark:text-red-400">
                    {currentCalcError.message}
                  </p>
                )}
                {!currentCalcError && !currentItemValidation.valid && (
                  <p role="alert" className="mt-3 text-sm font-medium text-red-600 dark:text-red-400">
                    {currentItemValidation.message}
                  </p>
                )}
                {currentDuplicateMeta && (
                  <p role="status" className="mt-3 text-sm font-medium text-amber-700 dark:text-amber-300">
                    Duplicate ID &ldquo;{currentDuplicateMeta.displayValue}&rdquo; (also on row{' '}
                    {currentDuplicateMeta.otherRows.map((r) => r + 1).join(', ')})
                  </p>
                )}
              </div>
            )}

            {/* Subtle progress bar across total items */}
            <div className="mt-8 h-1 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
              <div
                className="h-full bg-blue-600 dark:bg-blue-500 transition-[width] duration-150"
                style={{
                  width: `${items.length > 0 ? ((safeIdx + 1) / items.length) * 100 : 0}%`,
                }}
              />
            </div>
          </div>

          {/* Context strip showing selected columns of this row quietly underneath */}
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {config.columns.map((col, cIdx) => {
              if (!selectedColSet.has(cIdx)) return null;
              const active = cIdx === currentItem.colIdx && !inPauseGap;
              const cellVal = activeRowData[cIdx] ?? '';
              const cellCalcErr =
                verification.calculationErrorMap[getCellIssueKey(currentItem.rowIdx, cIdx)];
              const cellValid = validateCellValue(col, cellVal).valid && !cellCalcErr;
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setInPauseGap(false);
                    const targetItemIdx = items.findIndex(
                      (it) => it.rowIdx === currentItem.rowIdx && it.colIdx === cIdx
                    );
                    if (targetItemIdx >= 0) setCurrentIdx(targetItemIdx);
                  }}
                  className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors ${
                    !cellValid
                      ? 'border-red-500 dark:border-red-500 bg-red-50/50 dark:bg-red-950/25'
                      : active
                        ? 'border-blue-600 dark:border-blue-500 bg-blue-50/60 dark:bg-blue-950/30'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="text-xs text-[var(--text-muted)] truncate">
                    {col.header}
                  </div>
                  <div
                    className={`mt-0.5 text-base font-mono-tabular font-semibold truncate ${
                      !cellValid
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {cellVal || '—'}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : (
        <div className="my-auto py-16 text-center text-[var(--text-muted)]">
          {selectedCols.length === 0
            ? 'Select at least one column above before starting Echo Check.'
            : 'No entered values yet. Enter scores in Fast Entry first, then run Echo Check.'}
        </div>
      )}

      {/* Playback Controls Footer */}
      <footer className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setInPauseGap(false);
              setCurrentIdx(0);
            }}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restart</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setInPauseGap(false);
              setCurrentIdx((i) => Math.max(0, i - 1));
            }}
            disabled={safeIdx === 0 || items.length === 0}
            className="inline-flex items-center gap-1 px-3.5 py-2.5 text-xs font-medium rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Prev</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (safeIdx >= items.length - 1 && !isPlaying) {
                setCurrentIdx(0);
              }
              setInPauseGap(false);
              setIsPlaying((p) => !p);
            }}
            disabled={items.length === 0}
            className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white shadow-sm disabled:opacity-40 transition-colors"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{isPlaying ? 'Pause' : 'Start Echo Check'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setInPauseGap(false);
              setCurrentIdx((i) => Math.min(items.length - 1, i + 1));
            }}
            disabled={safeIdx >= items.length - 1 || items.length === 0}
            className="inline-flex items-center gap-1 px-3.5 py-2.5 text-xs font-medium rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 transition-colors"
          >
            <span>Next</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-muted)]">
          Space: Play / Pause · ← / →: Step item · E: Fix highlighted score
        </p>
      </footer>
    </main>
  );
}
