import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CornerDownLeft,
  Delete,
  Eye,
  Keyboard,
  Plus,
} from 'lucide-react';
import { ColumnConfig, SheetSession } from '../types';
import {
  combineSuffixValue,
  extractRawSuffixInput,
  extractSuffixPart,
  formatSuffixDisplay,
  getEditableColumnIndices,
  getFirstEditableColumnIndex,
  isAllowedKeyword,
  reconcileKeypadKeywords,
  validateCellValue,
} from '../utils/seqAndSuffix';
import {
  describeCalculationOperation,
  describeCalculationSummary,
} from '../utils/calculations';
import { getCellIssueKey, verifySheetSession } from '../utils/verification';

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
  const currentRowHeader = rowHeaders[activeRow] ?? `SL No. ${activeRow + 1}`;
  const editableCols = getEditableColumnIndices(config);
  const verification = useMemo(() => verifySheetSession(session), [session]);

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const jumpInputRef = useRef<HTMLInputElement | null>(null);

  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpValue, setJumpValue] = useState('');
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(max-width: 767px)').matches
      : false
  );
  const [useSystemKeyboard, setUseSystemKeyboard] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Keep raw typed digits for active suffix cell so digits shift left as newest enters LSB
  const activeColConfig = config.columns[activeCol];
  const [suffixRaw, setSuffixRaw] = useState<string>(() =>
    activeColConfig?.mode === 'suffix'
      ? extractRawSuffixInput(activeColConfig, currentRow[activeCol] ?? '')
      : ''
  );
  const suffixRawRef = useRef<string>(suffixRaw);

  // Sync suffixRaw whenever cursor moves to a different cell, column config changes, or external undo/redo changes cell value
  const activeCellValue = currentRow[activeCol] ?? '';
  useEffect(() => {
    const colCfg = config.columns[activeCol];
    if (colCfg?.mode !== 'suffix') {
      suffixRawRef.current = '';
      setSuffixRaw('');
      return;
    }
    const currentCombined = combineSuffixValue(colCfg, suffixRawRef.current);
    if (currentCombined !== activeCellValue) {
      const nextRaw = extractRawSuffixInput(colCfg, activeCellValue);
      suffixRawRef.current = nextRaw;
      setSuffixRaw(nextRaw);
    }
  }, [activeRow, activeCol, config.id, activeCellValue, activeColConfig?.mode, activeColConfig?.suffixPrefix, activeColConfig?.suffixDigits, activeColConfig?.suffixZeroPad]);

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

  function commitSuffixIfNeeded(colIdx: number, rawOverride?: string) {
    const colCfg = config.columns[colIdx];
    if (!colCfg || colCfg.mode !== 'suffix') return;
    const raw = rawOverride !== undefined ? rawOverride : suffixRawRef.current;
    const formatted = combineSuffixValue(colCfg, raw);
    if (formatted !== (currentRow[colIdx] ?? '')) {
      onUpdateCell(activeRow, colIdx, formatted);
    }
    const synced = extractRawSuffixInput(colCfg, formatted);
    suffixRawRef.current = synced;
    setSuffixRaw(synced);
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
          ? suffixRawRef.current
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

  function jumpToLatestRow() {
    commitSuffixIfNeeded(activeCol);
    const lastRowIndex = Math.max(0, rows.length - 1);
    if (activeRow >= lastRowIndex) return;
    const targetCol = editableCols.includes(activeCol)
      ? activeCol
      : getFirstEditableColumnIndex(config);
    onSetCursor(lastRowIndex, targetCol);
  }

  function handleInsertKeypadKeyword(kw: string) {
    const colCfg = config.columns[activeCol];
    if (!colCfg || colCfg.mode === 'calculated') return;
    if (colCfg.mode === 'suffix') {
      suffixRawRef.current = kw;
      setSuffixRaw(kw);
    }
    onUpdateCell(activeRow, activeCol, kw);
    requestAnimationFrame(() => {
      const el = inputRefs.current[activeCol];
      if (el) {
        el.focus({ preventScroll: true });
        try {
          el.setSelectionRange(kw.length, kw.length);
        } catch {
          // ignore
        }
      }
    });
  }

  function updateSuffixRaw(colIdx: number, colCfg: ColumnConfig, nextRaw: string) {
    const prevRaw = suffixRawRef.current;
    const prevLen = prevRaw.length;
    const maxDigits = Math.max(1, colCfg.suffixDigits || 1);
    const hasAlphaOrKeyword =
      isAllowedKeyword(colCfg, nextRaw) ||
      (Boolean(colCfg.validation?.enabled) && /[a-zA-Z]/.test(nextRaw));
    const clampedRaw = hasAlphaOrKeyword ? nextRaw : nextRaw.slice(-maxDigits);

    suffixRawRef.current = clampedRaw;
    setSuffixRaw(clampedRaw);

    const formatted = combineSuffixValue(colCfg, clampedRaw);
    onUpdateCell(activeRow, colIdx, formatted);

    if (
      !hasAlphaOrKeyword &&
      colCfg.autoAdvanceOnDigits &&
      maxDigits > 0 &&
      clampedRaw.length >= maxDigits &&
      prevLen < maxDigits
    ) {
      if (isBlockedByValidation(colIdx, clampedRaw)) {
        return;
      }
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

    if (colCfg.mode === 'suffix') {
      if (
        e.key.length === 1 &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        /^[a-zA-Z0-9]$/.test(e.key)
      ) {
        e.preventDefault();
        const curRaw = suffixRawRef.current;
        const maxDigits = Math.max(1, colCfg.suffixDigits || 1);
        const allowFullLetters =
          Boolean(colCfg.validation?.enabled) &&
          (colCfg.validation?.allowedKeywords?.length ?? 0) > 0 &&
          (/[a-zA-Z]/.test(e.key) || /[a-zA-Z]/.test(curRaw));
        const nextCandidate = allowFullLetters
          ? curRaw + e.key
          : (curRaw + e.key).slice(-maxDigits);
        updateSuffixRaw(colIdx, colCfg, nextCandidate);
        return;
      }

      if (e.key === 'Backspace') {
        const curRaw = suffixRawRef.current;
        if (curRaw === '' || e.altKey) {
          e.preventDefault();
          movePrevious(colIdx);
          return;
        }
        e.preventDefault();
        updateSuffixRaw(colIdx, colCfg, curRaw.slice(0, -1));
        return;
      }
    } else if (e.key === 'Backspace') {
      const currentDisplayVal = currentRow[colIdx] ?? '';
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

  function handleCellChange(colIdx: number, colCfg: ColumnConfig, nextRawInput: string) {
    if (colCfg.mode === 'calculated') return;
    if (colCfg.mode === 'suffix') {
      const curRaw = suffixRawRef.current;
      const maxDigits = Math.max(1, colCfg.suffixDigits || 1);
      const prevDisplay = formatSuffixDisplay(colCfg, curRaw);

      let nextRaw = '';
      if (nextRawInput === '') {
        nextRaw = '';
      } else if (isAllowedKeyword(colCfg, nextRawInput)) {
        nextRaw = nextRawInput.trim();
      } else if (
        nextRawInput.length === prevDisplay.length + 1 &&
        nextRawInput.startsWith(prevDisplay)
      ) {
        const ch = nextRawInput.slice(-1);
        nextRaw = (curRaw + ch).slice(-maxDigits);
      } else if (
        nextRawInput.length === prevDisplay.length + 1 &&
        nextRawInput.endsWith(prevDisplay)
      ) {
        const ch = nextRawInput[0];
        nextRaw = (curRaw + ch).slice(-maxDigits);
      } else if (nextRawInput.length < prevDisplay.length) {
        const deletedCount = prevDisplay.length - nextRawInput.length;
        nextRaw = curRaw.slice(0, Math.max(0, curRaw.length - deletedCount));
      } else {
        const stripped = extractSuffixPart(colCfg, nextRawInput.trim());
        nextRaw = stripped.slice(-maxDigits);
      }

      updateSuffixRaw(colIdx, colCfg, nextRaw);
    } else {
      onUpdateCell(activeRow, colIdx, nextRawInput);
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

  function handleNumpadChar(char: string) {
    const colCfg = config.columns[activeCol];
    if (!colCfg || colCfg.mode === 'calculated') return;
    if (colCfg.mode === 'suffix') {
      if (char === '.') return;
      const curRaw = isAllowedKeyword(colCfg, suffixRawRef.current) ? '' : suffixRawRef.current;
      const maxDigits = Math.max(1, colCfg.suffixDigits || 1);
      updateSuffixRaw(activeCol, colCfg, (curRaw + char).slice(-maxDigits));
      return;
    }
    const currentVal = currentRow[activeCol] ?? '';
    if (char === '.' && currentVal.includes('.')) return;
    handleCellChange(activeCol, colCfg, currentVal + char);
  }

  function handleNumpadBackspace() {
    const colCfg = config.columns[activeCol];
    if (!colCfg || colCfg.mode === 'calculated') return;
    if (colCfg.mode === 'suffix') {
      const curRaw = suffixRawRef.current;
      if (curRaw === '') {
        movePrevious(activeCol);
        return;
      }
      updateSuffixRaw(activeCol, colCfg, curRaw.slice(0, -1));
      return;
    }
    const currentVal = currentRow[activeCol] ?? '';
    if (currentVal === '') {
      movePrevious(activeCol);
      return;
    }
    handleCellChange(activeCol, colCfg, currentVal.slice(0, -1));
  }

  function handleNumpadEnter() {
    moveNext(activeCol);
  }

  function jumpToIssueList(list: Array<{ row: number; col: number }>) {
    if (list.length === 0) return;
    commitSuffixIfNeeded(activeCol);
    const compare = (a: { row: number; col: number }, b: { row: number; col: number }) =>
      a.row !== b.row ? a.row - b.row : a.col - b.col;
    const after = list.find((item) => compare(item, { row: activeRow, col: activeCol }) > 0);
    const target = after ?? list[0];
    onSetCursor(target.row, target.col);
  }

  // Progress calculation across non-sequential cells
  const filledRowsCount = verification.populatedRows;

  const colCount = config.columns.length;
  const gridClass =
    colCount === 1
      ? 'grid-cols-1 max-w-xl mx-auto'
      : colCount === 2
        ? 'grid-cols-2'
        : colCount === 3
          ? 'grid-cols-2 md:grid-cols-3'
          : colCount === 4
            ? 'grid-cols-2 lg:grid-cols-4'
            : 'grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

  function getCellTextClass(charLen: number): string {
    if (colCount === 1) {
      if (charLen <= 5) return 'text-5xl sm:text-6xl lg:text-7xl';
      if (charLen <= 8) return 'text-4xl sm:text-6xl lg:text-7xl';
      if (charLen <= 12) return 'text-3xl sm:text-5xl lg:text-6xl';
      if (charLen <= 18) return 'text-2xl sm:text-4xl lg:text-5xl';
      return 'text-lg sm:text-3xl lg:text-4xl';
    }
    if (charLen <= 3) return 'text-4xl sm:text-5xl lg:text-6xl';
    if (charLen <= 5) return 'text-2xl sm:text-4xl lg:text-5xl';
    if (charLen <= 8) return 'text-xl sm:text-3xl lg:text-4xl';
    if (charLen <= 11) return 'text-base sm:text-2xl lg:text-3xl';
    if (charLen <= 15) return 'text-sm sm:text-xl lg:text-2xl';
    return 'text-xs sm:text-lg lg:text-xl';
  }

  const mobileNumpadActive = isMobile && !useSystemKeyboard;
  const activeKeypadKeywords =
    activeColConfig?.mode !== 'calculated' && activeColConfig?.validation?.enabled
      ? reconcileKeypadKeywords(
          activeColConfig.validation.allowedKeywords,
          activeColConfig.validation.keypadKeywords
        )
      : [];

  return (
    <main className="min-h-[calc(100dvh-5.25rem)] md:min-h-[calc(100dvh-3.5rem)] flex flex-col justify-between max-w-6xl mx-auto px-3 sm:px-6 py-3 sm:py-10 gap-2.5 sm:gap-0">
      {/* Top quiet unboxed metadata bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-[var(--text-muted)]">
          <span className="font-medium text-[var(--text-primary)]">{config.name}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            Row {activeRow + 1} of {rows.length}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{filledRowsCount} entered</span>
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          <span className="hidden sm:inline">Saved locally</span>
          {verification.invalidCells.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => jumpToIssueList(verification.invalidCells)}
                className="font-medium text-red-600 dark:text-red-400 hover:underline tabular-nums"
              >
                {verification.invalidCells.length} invalid
              </button>
            </>
          )}
          {verification.calculationErrors.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => jumpToIssueList(verification.calculationErrors)}
                className="font-medium text-red-600 dark:text-red-400 hover:underline tabular-nums"
              >
                {verification.calculationErrors.length} calc error
                {verification.calculationErrors.length === 1 ? '' : 's'}
              </button>
            </>
          )}
          {verification.duplicateGroups.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => jumpToIssueList(verification.duplicateCells)}
                className="font-medium text-amber-700 dark:text-amber-400 hover:underline tabular-nums"
              >
                {verification.duplicateGroups.length} duplicate ID
                {verification.duplicateGroups.length === 1 ? '' : 's'}
              </button>
            </>
          )}
          {verification.blankRequiredCells.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => jumpToIssueList(verification.blankRequiredCells)}
                className="font-medium text-amber-700 dark:text-amber-400 hover:underline tabular-nums"
              >
                {verification.blankRequiredCells.length} missing req
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenEchoCheck}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-blue-700 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
        >
          <Eye className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Echo Check (Ctrl+E)</span>
          <span className="sm:hidden">Echo Check</span>
        </button>
      </div>

      {/* Focal Anchor: Single Current Row in Giant Characters */}
      <section className="my-auto py-1 sm:py-12">
        <div className="mb-3 sm:mb-6 flex items-baseline justify-between gap-4">
          <h1 className="text-xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
            {currentRowHeader}
          </h1>
          <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
            Cell {activeCol + 1} / {colCount}
          </span>
        </div>

        <div className={`grid ${gridClass} gap-3 sm:gap-5`}>
          {config.columns.map((col, colIdx) => {
            const isCalculated = col.mode === 'calculated';
            const isActive = colIdx === activeCol;
            const rawVal = currentRow[colIdx] ?? '';
            const suffixDisplay =
              col.mode === 'suffix'
                ? isActive
                  ? formatSuffixDisplay(col, suffixRaw)
                  : extractSuffixPart(col, rawVal)
                : rawVal;
            const validation = validateCellValue(col, suffixDisplay);
            const calcError = verification.calculationErrorMap[getCellIssueKey(activeRow, colIdx)];
            const hasError = !validation.valid || Boolean(calcError);
            const dupMeta = verification.duplicateCellMap[getCellIssueKey(activeRow, colIdx)];
            const isDuplicate = Boolean(dupMeta);
            const isBlankRequired =
              !isCalculated &&
              activeRow < verification.activeRowCount &&
              Boolean(col.required) &&
              rawVal.trim() === '';
            const effectiveLen =
              col.mode === 'suffix'
                ? (col.suffixPrefix?.length ?? 0) + Math.max(suffixDisplay.length, col.suffixDigits || 2)
                : Math.max(rawVal.length, 1);
            const cellTextClass = getCellTextClass(effectiveLen);

            return (
              <div
                key={col.id}
                onClick={() => {
                  if (!isCalculated && !isActive) {
                    commitSuffixIfNeeded(activeCol);
                    onSetCursor(activeRow, colIdx);
                  }
                }}
                className={`group min-w-0 overflow-hidden rounded-2xl border p-3.5 sm:p-6 transition-colors ${
                  isCalculated ? 'cursor-default border-dashed' : 'cursor-text'
                } ${
                    hasError
                    ? 'border-red-600 dark:border-red-500 bg-red-50/40 dark:bg-red-950/20 ring-4 ring-red-600/15'
                    : isCalculated
                      ? 'border-[var(--border-strong)] bg-[var(--bg-surface-alt)]'
                      : isDuplicate
                        ? 'border-amber-500 dark:border-amber-500 bg-amber-50/35 dark:bg-amber-950/20 ring-4 ring-amber-500/15'
                        : isActive
                          ? 'border-blue-600 dark:border-blue-500 bg-[var(--bg-input)] ring-4 ring-blue-600/15 dark:ring-blue-500/20 shadow-xs'
                          : isBlankRequired
                            ? 'border-amber-400 dark:border-amber-600 bg-amber-50/20 dark:bg-amber-950/10'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-3">
                  <label
                    htmlFor={`cell-input-${col.id}`}
                    className={`text-sm font-semibold truncate ${
                      hasError
                        ? 'text-red-700 dark:text-red-400'
                        : isDuplicate
                          ? 'text-amber-800 dark:text-amber-300'
                          : isActive && !isCalculated
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {col.header || `Col ${colIdx + 1}`}
                    {col.required && !isCalculated ? ' *' : ''}
                  </label>

                  {col.mode === 'sequential' && (
                    <span className="text-xs text-[var(--text-muted)] whitespace-nowrap shrink-0">
                      Auto
                    </span>
                  )}
                  {col.mode === 'calculated' && (
                    <span
                      title={describeCalculationSummary(col, config.columns)}
                      className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] whitespace-nowrap shrink-0"
                    >
                      Calc · {describeCalculationOperation(col.calculation?.operation ?? 'sum')}
                    </span>
                  )}
                  {col.mode === 'suffix' && (
                    <span
                      title={
                        col.suffixPrefix
                          ? `Prefix "${col.suffixPrefix}" repeats automatically — enter only the last ${col.suffixDigits} digits`
                          : `Enter the last ${col.suffixDigits} digits`
                      }
                      className="text-xs text-[var(--text-muted)] whitespace-nowrap shrink-0"
                    >
                      Last {col.suffixDigits}
                    </span>
                  )}
                  {col.mode === 'standard' && col.validation?.enabled && (
                    <span className="text-xs text-[var(--text-muted)] whitespace-nowrap shrink-0 tabular-nums">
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

                {isCalculated ? (
                  <>
                    <input
                      id={`cell-input-${col.id}`}
                      ref={(el) => {
                        inputRefs.current[colIdx] = el;
                      }}
                      type="text"
                      readOnly
                      tabIndex={-1}
                      aria-readonly="true"
                      aria-invalid={Boolean(calcError)}
                      value={rawVal}
                      placeholder="Auto"
                      title={describeCalculationSummary(col, config.columns)}
                      onKeyDown={(e) => handleCellKeyDown(e, colIdx, col)}
                      className={`w-full min-w-0 bg-transparent ${cellTextClass} font-mono-tabular font-bold leading-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none cursor-default`}
                    />
                    {!calcError && (
                      <p
                        title={describeCalculationSummary(col, config.columns)}
                        className="mt-2 text-[11px] text-[var(--text-muted)] truncate"
                      >
                        Read-only · {describeCalculationSummary(col, config.columns)}
                      </p>
                    )}
                  </>
                ) : col.mode === 'suffix' && !isAllowedKeyword(col, suffixDisplay) ? (
                  <>
                    <div className="flex items-baseline gap-0.5 overflow-hidden">
                      {col.suffixPrefix && (
                        <span
                          className={`${cellTextClass} font-mono-tabular font-medium text-[var(--text-muted)] select-none shrink-0 leading-none`}
                        >
                          {col.suffixPrefix}
                        </span>
                      )}
                      <input
                        id={`cell-input-${col.id}`}
                        ref={(el) => {
                          inputRefs.current[colIdx] = el;
                        }}
                        data-cell-editor="true"
                        type="text"
                        inputMode={mobileNumpadActive ? 'none' : 'numeric'}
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
                        className={`w-full min-w-0 bg-transparent ${cellTextClass} font-mono-tabular font-bold leading-none text-[var(--text-primary)] placeholder:text-[var(--border-strong)] focus:outline-none`}
                      />
                    </div>
                    {isActive && !hasError && !isDuplicate && !isBlankRequired && (
                      <p className="mt-2 text-[11px] text-[var(--text-muted)] truncate">
                        {col.suffixPrefix
                          ? `Enter last ${col.suffixDigits} digits · prefix "${col.suffixPrefix}" repeats automatically`
                          : `Enter last ${col.suffixDigits} digits`}
                      </p>
                    )}
                  </>
                ) : (
                  <input
                    id={`cell-input-${col.id}`}
                    ref={(el) => {
                      inputRefs.current[colIdx] = el;
                    }}
                    data-cell-editor="true"
                    type="text"
                    inputMode={mobileNumpadActive ? 'none' : col.mode === 'suffix' ? 'text' : 'decimal'}
                    autoComplete="off"
                    spellCheck={false}
                    value={col.mode === 'suffix' ? suffixDisplay : rawVal}
                    placeholder="—"
                    onFocus={() => {
                      if (activeCol !== colIdx) {
                        commitSuffixIfNeeded(activeCol);
                        onSetCursor(activeRow, colIdx);
                      }
                    }}
                    onChange={(e) => handleCellChange(colIdx, col, e.target.value)}
                    onKeyDown={(e) => handleCellKeyDown(e, colIdx, col)}
                    className={`w-full min-w-0 bg-transparent ${cellTextClass} font-mono-tabular font-bold leading-none text-[var(--text-primary)] placeholder:text-[var(--border-strong)] focus:outline-none`}
                  />
                )}

                {hasError && (
                  <p role="alert" className="mt-3 text-xs font-medium text-red-600 dark:text-red-400">
                    {calcError ? calcError.message : validation.message}
                  </p>
                )}
                {isDuplicate && dupMeta && (
                  <p
                    role="status"
                    className="mt-2 text-xs font-medium text-amber-800 dark:text-amber-300 flex flex-wrap items-center gap-x-2 gap-y-1"
                  >
                    <span>
                      Duplicate ID (also in{' '}
                      {dupMeta.otherRows.map((r) => `Row ${r + 1}`).join(', ')})
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        commitSuffixIfNeeded(activeCol);
                        onSetCursor(dupMeta.otherRows[0], colIdx);
                      }}
                      className="underline hover:no-underline font-semibold"
                    >
                      Go to Row {dupMeta.otherRows[0] + 1}
                    </button>
                  </p>
                )}
                {!hasError && !isDuplicate && isBlankRequired && (
                  <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-400">
                    Required value is missing
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Mobile-Only Onscreen Numpad */}
      <section className="md:hidden space-y-2.5 pt-2 pb-[env(safe-area-inset-bottom)]" aria-label="Onscreen number pad">
        {/* Compact row controls above numpad */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => moveRow(-1)}
              disabled={activeRow === 0}
              className="inline-flex items-center gap-1 min-h-[40px] px-2.5 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] disabled:opacity-40 whitespace-nowrap shrink-0 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => moveRow(1)}
              disabled={activeRow >= rows.length - 1}
              className="inline-flex items-center gap-1 min-h-[40px] px-2.5 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] disabled:opacity-40 whitespace-nowrap shrink-0 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              <span>Next</span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={jumpToLatestRow}
              disabled={activeRow >= rows.length - 1}
              aria-label="Jump to latest row"
              title="Jump to last row"
              className="inline-flex items-center gap-1 min-h-[40px] px-2.5 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] disabled:opacity-40 whitespace-nowrap shrink-0 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span>Latest</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => onAddRow(true)}
              className="inline-flex items-center gap-1 min-h-[40px] px-2.5 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] whitespace-nowrap shrink-0 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Row</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !useSystemKeyboard;
                setUseSystemKeyboard(next);
                if (next) {
                  requestAnimationFrame(() => inputRefs.current[activeCol]?.focus());
                }
              }}
              aria-pressed={useSystemKeyboard}
              title="Switch between onscreen numeric pad and full device keyboard"
              className={`inline-flex items-center gap-1 min-h-[40px] px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                useSystemKeyboard
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>{useSystemKeyboard ? 'Numpad' : 'ABC'}</span>
            </button>
          </div>
        </div>

        {/* Custom keypad keyword buttons (available in both Numpad and ABC modes when configured for active column) */}
        {activeKeypadKeywords.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-1.5 pt-0.5"
            aria-label="Onscreen keypad keyword shortcuts"
          >
            {activeKeypadKeywords.map((kw) => (
              <button
                key={kw}
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => handleInsertKeypadKeyword(kw)}
                className="min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] active:scale-[0.97] transition-all touch-manipulation whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                {kw}
              </button>
            ))}
          </div>
        )}

        {!useSystemKeyboard && (
          <div className="grid grid-cols-4 grid-rows-4 gap-2 select-none touch-manipulation">
            {['7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => handleNumpadChar(digit)}
                className="min-h-[56px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-2xl font-mono-tabular font-semibold text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform"
              >
                {digit}
              </button>
            ))}

            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={handleNumpadBackspace}
              aria-label="Backspace"
              className="row-span-2 min-h-[120px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform flex flex-col items-center justify-center gap-1"
            >
              <Delete className="w-6 h-6" />
              <span className="text-[11px] font-medium">Back</span>
            </button>

            {['4', '5', '6'].map((digit) => (
              <button
                key={digit}
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => handleNumpadChar(digit)}
                className="min-h-[56px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-2xl font-mono-tabular font-semibold text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform"
              >
                {digit}
              </button>
            ))}

            {['1', '2', '3'].map((digit) => (
              <button
                key={digit}
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => handleNumpadChar(digit)}
                className="min-h-[56px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-2xl font-mono-tabular font-semibold text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform"
              >
                {digit}
              </button>
            ))}

            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={handleNumpadEnter}
              aria-label="Enter"
              className="row-span-2 min-h-[120px] rounded-xl bg-blue-700 dark:bg-blue-600 text-white active:bg-blue-800 dark:active:bg-blue-500 active:scale-[0.97] transition-transform flex flex-col items-center justify-center gap-1 shadow-sm"
            >
              <CornerDownLeft className="w-6 h-6" />
              <span className="text-xs font-semibold">Enter</span>
            </button>

            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => handleNumpadChar('0')}
              className="col-span-2 min-h-[56px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-2xl font-mono-tabular font-semibold text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform"
            >
              0
            </button>

            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => handleNumpadChar('.')}
              className="min-h-[56px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-2xl font-mono-tabular font-semibold text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform"
            >
              .
            </button>
          </div>
        )}
        <p className="text-[11px] text-[var(--text-muted)]">
          Tap ABC for full device keyboard · Enter advances to the next cell
        </p>
      </section>

      {/* Desktop Bottom Row Controls & Shortcut Hint */}
      <footer className="hidden md:block space-y-4 pt-4 border-t border-[var(--border-subtle)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => moveRow(-1)}
              disabled={activeRow === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              <span>Prev Row</span>
            </button>

            <button
              type="button"
              onClick={() => moveRow(1)}
              disabled={activeRow >= rows.length - 1}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              <span>Next Row</span>
            </button>

            <button
              type="button"
              onClick={jumpToLatestRow}
              disabled={activeRow >= rows.length - 1}
              aria-label="Jump to latest row"
              title="Jump to last row"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span>Latest</span>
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
                  className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-blue-600 bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none"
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
                className="px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                Go to Row...
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => movePrevious(activeCol)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Prev Cell</span>
            </button>

            <button
              type="button"
              onClick={() => moveNext(activeCol)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0"
            >
              <span>Next Cell</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onAddRow(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Row</span>
            </button>
          </div>
        </div>

        <p className="text-xs text-[var(--text-muted)]">
          Enter / Tab: Next cell · Backspace (on empty cell) or Shift+Enter: Previous cell · ↑ / ↓: Change row · Ctrl+G: Jump to row · Ctrl+D: Download CSV
        </p>
      </footer>
    </main>
  );
}
