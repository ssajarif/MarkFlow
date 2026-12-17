import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronUp,
  CornerDownLeft,
  Delete,
  Eye,
  Keyboard,
  Plus,
  Settings,
} from 'lucide-react';
import { ColumnConfig, SheetSession } from '../types';
import {
  combineSuffixValue,
  extractRawSuffixInput,
  extractSuffixPart,
  FastEntrySelectionOverrides,
  formatSuffixDisplay,
  getMobileCellInputMode,
  getSelectedFastEntryColumnIndices,
  getUniqueSheetKeypadKeywords,
  isAllowedKeyword,
  isColumnEligibleForFastEntry,
  isColumnSelectedForFastEntry,
  MobileKeyboardMode,
  reconcileFastEntrySelectionOverrides,
  reconcileKeypadKeywords,
  toggleFastEntryColumnSelection,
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
  onAddRow: (focusNewRow?: boolean, targetCol?: number) => void;
  onOpenEchoCheck: () => void;
  selectionOverrides?: FastEntrySelectionOverrides;
  onChangeSelectionOverrides?: (next: FastEntrySelectionOverrides) => void;
  keypadMinimized?: boolean;
  onToggleKeypadMinimized?: (minimized: boolean) => void;
}

export function FastEntryMonitor({
  session,
  onUpdateCell,
  onSetCursor,
  onAddRow,
  onOpenEchoCheck,
  selectionOverrides,
  onChangeSelectionOverrides,
  keypadMinimized,
  onToggleKeypadMinimized,
}: FastEntryMonitorProps) {
  const { config, rows, rowHeaders, activeRow, activeCol } = session;
  const currentRow = rows[activeRow] ?? [];
  const currentRowHeader = rowHeaders[activeRow] ?? `SL No. ${activeRow + 1}`;
  const verification = useMemo(() => verifySheetSession(session), [session]);

  const [localSelectionOverrides, setLocalSelectionOverrides] =
    useState<FastEntrySelectionOverrides>({});
  const rawOverrides = selectionOverrides ?? localSelectionOverrides;
  const reconciledOverrides = useMemo(
    () => reconcileFastEntrySelectionOverrides(config.columns, rawOverrides),
    [config.columns, rawOverrides]
  );

  // Clean up local selection overrides if columns are added/removed/changed
  useEffect(() => {
    if (selectionOverrides !== undefined) return;
    if (JSON.stringify(reconciledOverrides) !== JSON.stringify(localSelectionOverrides)) {
      setLocalSelectionOverrides(reconciledOverrides);
    }
  }, [selectionOverrides, reconciledOverrides, localSelectionOverrides]);

  const setOverrides = (next: FastEntrySelectionOverrides) => {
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
        .filter(({ col }) => isColumnEligibleForFastEntry(col)),
    [config.columns]
  );

  const selectedCols = useMemo(
    () => getSelectedFastEntryColumnIndices(config, reconciledOverrides),
    [config, reconciledOverrides]
  );
  const selectedColSet = useMemo(() => new Set(selectedCols), [selectedCols]);

  const [localKeypadMinimized, setLocalKeypadMinimized] = useState(false);
  const isKeypadMinimized = keypadMinimized ?? localKeypadMinimized;
  const setKeypadMinimized = (next: boolean) => {
    if (onToggleKeypadMinimized) {
      onToggleKeypadMinimized(next);
    } else {
      setLocalKeypadMinimized(next);
    }
  };

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const jumpInputRef = useRef<HTMLInputElement | null>(null);
  const gearMenuRef = useRef<HTMLDivElement | null>(null);
  const suppressBlurCommitRef = useRef(false);

  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpValue, setJumpValue] = useState('');
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(max-width: 767px)').matches
      : false
  );
  const [mobileKeyboardMode, setMobileKeyboardMode] = useState<MobileKeyboardMode>('custom');
  const [gearOpen, setGearOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!gearOpen) return;
    function handleOutside(e: MouseEvent) {
      if (gearMenuRef.current && !gearMenuRef.current.contains(e.target as Node)) {
        setGearOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setGearOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [gearOpen]);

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
  }, [
    activeRow,
    activeCol,
    config.id,
    activeCellValue,
    activeColConfig?.mode,
    activeColConfig?.suffixPrefix,
    activeColConfig?.suffixDigits,
    activeColConfig?.suffixZeroPad,
  ]);

  // Synchronously focus the active cell before paint so rapid keystrokes are never dropped
  useLayoutEffect(() => {
    if (jumpOpen || selectedCols.length === 0) return;
    const el = inputRefs.current[activeCol];
    if (el && !el.readOnly && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {
        // ignore selection errors on unsupported input types
      }
      if (isMobile && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
  }, [activeRow, activeCol, jumpOpen, config.columns.length, selectedCols.length, isMobile]);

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
    if (selectedCols.length === 0) return;
    if (isBlockedByValidation(fromCol)) {
      const el = inputRefs.current[fromCol];
      el?.focus();
      el?.select();
      return;
    }
    commitSuffixIfNeeded(fromCol);
    const posInSelected = selectedCols.indexOf(fromCol);
    if (posInSelected >= 0 && posInSelected < selectedCols.length - 1) {
      onSetCursor(activeRow, selectedCols[posInSelected + 1]);
      return;
    }
    if (posInSelected === -1) {
      const nextSelected = selectedCols.find((c) => c > fromCol);
      if (nextSelected !== undefined) {
        onSetCursor(activeRow, nextSelected);
        return;
      }
    }
    const firstCol = selectedCols[0];
    if (activeRow + 1 < rows.length) {
      onSetCursor(activeRow + 1, firstCol);
    } else {
      onAddRow(true, firstCol);
    }
  }

  function movePrevious(fromCol: number) {
    if (selectedCols.length === 0) return;
    commitSuffixIfNeeded(fromCol);
    const posInSelected = selectedCols.indexOf(fromCol);
    if (posInSelected > 0) {
      onSetCursor(activeRow, selectedCols[posInSelected - 1]);
      return;
    }
    if (posInSelected === -1) {
      const prevSelected = [...selectedCols].reverse().find((c) => c < fromCol);
      if (prevSelected !== undefined) {
        onSetCursor(activeRow, prevSelected);
        return;
      }
    }
    if (activeRow > 0) {
      const lastCol = selectedCols[selectedCols.length - 1];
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
    if (selectedCols.length === 0) return;
    commitSuffixIfNeeded(activeCol);
    const lastRowIndex = Math.max(0, rows.length - 1);
    if (activeRow >= lastRowIndex) return;
    const targetCol = selectedColSet.has(activeCol) ? activeCol : selectedCols[0];
    onSetCursor(lastRowIndex, targetCol);
  }

  function handleToggleColumnSelection(colIdx: number, col: ColumnConfig) {
    const nextOverrides = toggleFastEntryColumnSelection(reconciledOverrides, col);
    setOverrides(nextOverrides);

    const nextSelected = getSelectedFastEntryColumnIndices(config, nextOverrides);
    if (nextSelected.length === 0) {
      commitSuffixIfNeeded(activeCol);
      return;
    }

    if (colIdx === activeCol && !nextSelected.includes(colIdx)) {
      commitSuffixIfNeeded(activeCol);
      const nextTarget = nextSelected.find((c) => c > colIdx) ?? nextSelected[0];
      onSetCursor(activeRow, nextTarget);
    } else if (selectedCols.length === 0 && nextSelected.includes(colIdx)) {
      onSetCursor(activeRow, colIdx);
    }
  }

  // Deduplicated union of custom keypad keywords across all non-calculated columns in the sheet
  const sheetKeypadKeywords = useMemo(
    () => getUniqueSheetKeypadKeywords(config.columns),
    [config.columns]
  );

  const activeKeypadKeywords = useMemo(
    () =>
      activeColConfig?.mode !== 'calculated' && activeColConfig?.validation?.enabled
        ? reconcileKeypadKeywords(
            activeColConfig.validation.allowedKeywords,
            activeColConfig.validation.keypadKeywords
          )
        : [],
    [activeColConfig]
  );

  const activeExactKeywords = useMemo(
    () => new Set(activeKeypadKeywords),
    [activeKeypadKeywords]
  );

  function handleInsertKeypadKeyword(kw: string) {
    const colCfg = config.columns[activeCol];
    if (!colCfg || colCfg.mode === 'calculated') return;
    if (!activeExactKeywords.has(kw)) return;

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
      if (selectedCols.length === 0 || isBlockedByValidation(colIdx, clampedRaw)) {
        return;
      }
      const posInSelected = selectedCols.indexOf(colIdx);
      if (posInSelected >= 0 && posInSelected < selectedCols.length - 1) {
        onSetCursor(activeRow, selectedCols[posInSelected + 1]);
      } else {
        const firstCol = selectedCols[0];
        if (activeRow + 1 < rows.length) {
          onSetCursor(activeRow + 1, firstCol);
        } else {
          onAddRow(true, firstCol);
        }
      }
    }
  }

  function handleCellKeyDown(
    e: React.KeyboardEvent<HTMLInputElement>,
    colIdx: number,
    colCfg: ColumnConfig
  ) {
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
      const allowAlphaKeywords =
        Boolean(colCfg.validation?.enabled) &&
        (colCfg.validation?.allowedKeywords?.length ?? 0) > 0;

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
        const allowFull =
          allowAlphaKeywords && (/[a-zA-Z]/.test(ch) || /[a-zA-Z]/.test(curRaw));
        nextRaw = allowFull ? curRaw + ch : (curRaw + ch).slice(-maxDigits);
      } else if (
        nextRawInput.length === prevDisplay.length + 1 &&
        nextRawInput.endsWith(prevDisplay)
      ) {
        const ch = nextRawInput[0];
        const allowFull =
          allowAlphaKeywords && (/[a-zA-Z]/.test(ch) || /[a-zA-Z]/.test(curRaw));
        nextRaw = allowFull ? curRaw + ch : (curRaw + ch).slice(-maxDigits);
      } else if (nextRawInput.length < prevDisplay.length) {
        const deletedCount = prevDisplay.length - nextRawInput.length;
        nextRaw = curRaw.slice(0, Math.max(0, curRaw.length - deletedCount));
      } else {
        const stripped = extractSuffixPart(colCfg, nextRawInput.trim());
        const allowFull = allowAlphaKeywords && /[a-zA-Z]/.test(stripped);
        nextRaw = allowFull ? stripped : stripped.slice(-maxDigits);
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

  function handleNumpadClear() {
    const colCfg = config.columns[activeCol];
    if (!colCfg || colCfg.mode === 'calculated') return;
    if (colCfg.mode === 'suffix') {
      suffixRawRef.current = '';
      setSuffixRaw('');
    }
    onUpdateCell(activeRow, activeCol, '');
    requestAnimationFrame(() => {
      const el = inputRefs.current[activeCol];
      if (el && !el.readOnly) {
        el.focus({ preventScroll: true });
      }
    });
  }

  function handleNumpadEnter() {
    moveNext(activeCol);
  }

  function switchMobileKeyboardMode(nextMode: MobileKeyboardMode) {
    setGearOpen(false);
    setMobileKeyboardMode(nextMode);

    const targetCol = selectedColSet.has(activeCol)
      ? activeCol
      : (selectedCols[0] ?? activeCol);
    if (targetCol !== activeCol && selectedCols.length > 0) {
      commitSuffixIfNeeded(activeCol);
      onSetCursor(activeRow, targetCol);
    }

    const targetColCfg = config.columns[targetCol];
    const targetInputMode = getMobileCellInputMode(targetColCfg, true, nextMode);
    const el = inputRefs.current[targetCol];
    if (!el || el.readOnly) return;

    const selStart = el.selectionStart;
    const selEnd = el.selectionEnd;

    // Synchronously update inputMode inside the user tap so mobile browsers open the requested native keyboard immediately
    el.inputMode = targetInputMode;
    el.setAttribute('inputmode', targetInputMode);

    if (nextMode !== 'custom') {
      if (document.activeElement === el) {
        suppressBlurCommitRef.current = true;
        el.blur();
        suppressBlurCommitRef.current = false;
      }
      el.focus({ preventScroll: true });
      const fallbackLen = el.value.length;
      try {
        el.setSelectionRange(selStart ?? fallbackLen, selEnd ?? fallbackLen);
      } catch {
        // ignore selection errors on unsupported input types
      }
    }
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

  // Reserved space keeps final cell cards reachable above the compact sticky mobile keypad

  return (
    <main className="min-h-[calc(100dvh-9rem)] md:min-h-[calc(100dvh-4.25rem)] flex flex-col justify-between max-w-6xl mx-auto px-3 sm:px-6 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:py-8 gap-3">
      {/* Top quiet metadata + per-column selection bar */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-[var(--text-muted)]">
            <span className="font-medium text-[var(--text-primary)]">{config.name}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Row {activeRow + 1} of {rows.length}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{filledRowsCount} entered</span>
            <span className="hidden sm:inline" aria-hidden="true">
              ·
            </span>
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

        {/* Per-column Fast Entry navigation selection */}
        {eligibleColumns.length > 0 && (
          <section
            aria-label="Fast entry column selection"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Entry columns
              </span>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {selectedCols.length} of {eligibleColumns.length} selected · Unchecked columns are skipped
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              {eligibleColumns.map(({ col, idx }) => {
                const checked = isColumnSelectedForFastEntry(col, reconciledOverrides);
                const colLabel = col.header.trim() || `Column ${idx + 1}`;
                return (
                  <button
                    key={col.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => handleToggleColumnSelection(idx, col)}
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
                  </button>
                );
              })}
            </div>

            {selectedCols.length === 0 && (
              <p
                role="alert"
                className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/40 px-2.5 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200"
              >
                No columns selected for Fast Entry. Please select at least one column before proceeding.
              </p>
            )}
          </section>
        )}
      </div>

      {/* Focal Anchor: Single Current Row in Giant Characters */}
      <section className="my-auto py-1 sm:py-8">
        <div className="mb-3 sm:mb-5 flex items-baseline justify-between gap-4">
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
            const isSelectedInEntry = isCalculated || selectedColSet.has(colIdx);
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
                ? (col.suffixPrefix?.length ?? 0) +
                  Math.max(suffixDisplay.length, col.suffixDigits || 2)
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
                className={`group min-w-0 scroll-mb-60 md:scroll-mb-6 overflow-hidden rounded-2xl border p-3.5 sm:p-6 transition-colors ${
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
                            : !isSelectedInEntry
                              ? 'border-[var(--border-subtle)] bg-[var(--bg-surface-alt)]/75 opacity-80 hover:border-[var(--border-strong)]'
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

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isCalculated && !isSelectedInEntry && (
                      <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                        Skipped
                      </span>
                    )}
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
                        inputMode={getMobileCellInputMode(col, isMobile, mobileKeyboardMode)}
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
                          if (isActive && !suppressBlurCommitRef.current) {
                            commitSuffixIfNeeded(colIdx);
                          }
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
                    inputMode={getMobileCellInputMode(col, isMobile, mobileKeyboardMode)}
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

      {/* Mobile-Only Sticky & Minimizable Onscreen Numpad */}
      {isKeypadMinimized ? (
        <section
          className="md:hidden sticky bottom-2 z-20 flex justify-end pb-[env(safe-area-inset-bottom)] pointer-events-none"
          aria-label="Onscreen number pad"
        >
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => setKeypadMinimized(false)}
            aria-label="Show keypad"
            aria-expanded={false}
            className="pointer-events-auto inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 backdrop-blur-md text-[var(--text-primary)] shadow-lg hover:bg-[var(--bg-subtle)] active:scale-[0.98] transition-all touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Keyboard className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Show Keypad</span>
            <ChevronUp className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          </button>
        </section>
      ) : (
        <section
          className="md:hidden sticky bottom-0 z-20 -mx-1 px-2.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-md shadow-[0_-6px_24px_-8px_rgba(0,0,0,0.16)] space-y-1.5"
          aria-label="Onscreen number pad"
        >
          {/* Single horizontal row navigation toolbar: Prev, Next, Latest, +Row */}
          <div
            role="toolbar"
            aria-label="Fast entry row navigation"
            className="grid grid-cols-4 gap-1.5"
          >
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => moveRow(-1)}
              disabled={activeRow === 0}
              className="min-w-0 inline-flex items-center justify-center gap-1 min-h-[38px] px-1.5 py-1 text-[11px] min-[360px]:text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] disabled:opacity-40 whitespace-nowrap touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ArrowUp className="w-3.5 h-3.5 shrink-0" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => moveRow(1)}
              disabled={activeRow >= rows.length - 1}
              className="min-w-0 inline-flex items-center justify-center gap-1 min-h-[38px] px-1.5 py-1 text-[11px] min-[360px]:text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] disabled:opacity-40 whitespace-nowrap touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ArrowDown className="w-3.5 h-3.5 shrink-0" />
              <span>Next</span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={jumpToLatestRow}
              disabled={activeRow >= rows.length - 1 || selectedCols.length === 0}
              aria-label="Jump to latest row"
              title="Jump to final existing row"
              className="min-w-0 inline-flex items-center justify-center gap-1 min-h-[38px] px-1.5 py-1 text-[11px] min-[360px]:text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] disabled:opacity-40 whitespace-nowrap touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
              <span>Latest</span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => onAddRow(true, selectedCols[0])}
              disabled={selectedCols.length === 0}
              aria-label="Add row"
              title="Add a new row"
              className="min-w-0 inline-flex items-center justify-center gap-1 min-h-[38px] px-1.5 py-1 text-[11px] min-[360px]:text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] disabled:opacity-40 whitespace-nowrap touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Row</span>
            </button>
          </div>

          {/* Adaptive Full-Width Deduplicated Custom Keyword Row */}
          {sheetKeypadKeywords.length > 0 && (
            <div
              className="flex flex-wrap items-stretch gap-1.5 w-full"
              aria-label="Onscreen keypad keyword shortcuts"
            >
              {sheetKeypadKeywords.map((kw) => {
                const isSupported =
                  activeExactKeywords.has(kw) && activeColConfig?.mode !== 'calculated';
                return (
                  <button
                    key={kw}
                    type="button"
                    disabled={!isSupported}
                    aria-disabled={!isSupported}
                    onPointerDown={(e) => {
                      if (!isSupported) return;
                      e.preventDefault();
                    }}
                    onClick={() => {
                      if (isSupported) {
                        handleInsertKeypadKeyword(kw);
                      }
                    }}
                    title={
                      isSupported
                        ? `Insert ${kw}`
                        : `${kw} is not configured for this column`
                    }
                    className={`flex-1 min-w-[64px] min-h-[38px] px-2 py-1 text-xs font-semibold rounded-lg border transition-colors touch-manipulation truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      isSupported
                        ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] active:scale-[0.98]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)] opacity-45 cursor-not-allowed'
                    }`}
                  >
                    {kw}
                  </button>
                );
              })}
            </div>
          )}

          {/* Numeric key area (strictly <= 50dvh including bottom control row) OR native keyboard status bar */}
          <div
            ref={gearMenuRef}
            data-testid="mobile-numeric-key-area"
            className="fast-entry-numpad-area relative"
          >
            {gearOpen && (
              <div
                role="menu"
                aria-label="Keyboard options"
                className="absolute bottom-full left-0 mb-1.5 w-60 z-30 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-xl p-1.5 space-y-0.5"
              >
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={mobileKeyboardMode === 'native_text'}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => switchMobileKeyboardMode('native_text')}
                  className={`w-full min-h-[40px] px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    mobileKeyboardMode === 'native_text'
                      ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 font-semibold'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div>
                    <div className="font-semibold">ABC</div>
                    <div className="text-[11px] font-normal text-[var(--text-muted)]">
                      Phone alphabetic keyboard
                    </div>
                  </div>
                  {mobileKeyboardMode === 'native_text' && <Check className="w-4 h-4 shrink-0" />}
                </button>

                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={mobileKeyboardMode === 'native_numeric'}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => switchMobileKeyboardMode('native_numeric')}
                  className={`w-full min-h-[40px] px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    mobileKeyboardMode === 'native_numeric'
                      ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 font-semibold'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div>
                    <div className="font-semibold">123</div>
                    <div className="text-[11px] font-normal text-[var(--text-muted)]">
                      Phone numeric keyboard
                    </div>
                  </div>
                  {mobileKeyboardMode === 'native_numeric' && (
                    <Check className="w-4 h-4 shrink-0" />
                  )}
                </button>

                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={mobileKeyboardMode === 'custom'}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => switchMobileKeyboardMode('custom')}
                  className={`w-full min-h-[40px] px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    mobileKeyboardMode === 'custom'
                      ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 font-semibold'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div>
                    <div className="font-semibold">Custom Numpad</div>
                    <div className="text-[11px] font-normal text-[var(--text-muted)]">
                      Onscreen number pad
                    </div>
                  </div>
                  {mobileKeyboardMode === 'custom' && <Check className="w-4 h-4 shrink-0" />}
                </button>

                <div className="my-1 border-t border-[var(--border-subtle)]" />

                <button
                  type="button"
                  role="menuitem"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setGearOpen(false);
                    setKeypadMinimized(true);
                  }}
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <span>Minimize keypad</span>
                  <ChevronUp className="w-3.5 h-3.5 rotate-180 shrink-0" />
                </button>
              </div>
            )}

            {mobileKeyboardMode === 'custom' ? (
              <div className="fast-entry-numpad-grid grid grid-cols-4 gap-1.5 select-none touch-manipulation">
                {/* Row 1 */}
                {['7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => handleNumpadChar(digit)}
                    className="fast-entry-numpad-key rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xl font-mono-tabular font-semibold text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={handleNumpadBackspace}
                  aria-label="Backspace"
                  title="Backspace"
                  className="fast-entry-numpad-key rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Delete className="w-5 h-5" />
                </button>

                {/* Row 2 */}
                {['4', '5', '6'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => handleNumpadChar(digit)}
                    className="fast-entry-numpad-key rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xl font-mono-tabular font-semibold text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={handleNumpadClear}
                  aria-label="Clear cell"
                  title="Clear active cell"
                  className="fast-entry-numpad-key rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  Clear
                </button>

                {/* Row 3 */}
                {['1', '2', '3'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => handleNumpadChar(digit)}
                    className="fast-entry-numpad-key rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xl font-mono-tabular font-semibold text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={handleNumpadEnter}
                  aria-label="Enter"
                  className="row-span-2 h-full fast-entry-numpad-key rounded-xl bg-blue-700 dark:bg-blue-600 text-white active:bg-blue-800 dark:active:bg-blue-500 active:scale-[0.97] transition-transform flex flex-col items-center justify-center gap-1 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <CornerDownLeft className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-semibold">Enter</span>
                </button>

                {/* Row 4: Compact Gear trigger at bottom-left + 0 + Decimal point */}
                <div className="col-span-2 flex items-stretch gap-1.5 min-w-0">
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => setGearOpen((v) => !v)}
                    aria-label="Keyboard settings"
                    aria-haspopup="menu"
                    aria-expanded={gearOpen}
                    title="Keyboard mode & minimize options"
                    className={`fast-entry-numpad-key w-10 shrink-0 rounded-xl border inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      gearOpen
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400'
                        : 'border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Settings className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => handleNumpadChar('0')}
                    className="fast-entry-numpad-key flex-1 min-w-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xl font-mono-tabular font-semibold text-[var(--text-primary)] active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    0
                  </button>
                </div>

                <button
                  type="button"
                  disabled={activeColConfig?.mode === 'suffix'}
                  aria-label="Decimal point"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => handleNumpadChar('.')}
                  className="fast-entry-numpad-key rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xl font-mono-tabular font-semibold text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed active:bg-[var(--bg-subtle)] active:scale-[0.97] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  .
                </button>
              </div>
            ) : (
              <div
                data-testid="mobile-native-keyboard-bar"
                className="flex items-center justify-between gap-2 pt-0.5"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => setGearOpen((v) => !v)}
                    aria-label="Keyboard settings"
                    aria-haspopup="menu"
                    aria-expanded={gearOpen}
                    title="Keyboard mode & minimize options"
                    className={`min-h-[38px] w-10 shrink-0 rounded-lg border inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      gearOpen
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400'
                        : 'border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Settings className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-medium text-[var(--text-secondary)] truncate">
                    {mobileKeyboardMode === 'native_text'
                      ? 'Device ABC keyboard active'
                      : 'Device 123 keyboard active'}
                  </span>
                </div>

                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => switchMobileKeyboardMode('custom')}
                  className="min-h-[38px] px-3 py-1 text-xs font-semibold rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] whitespace-nowrap shrink-0 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  Numpad
                </button>
              </div>
            )}
          </div>
        </section>
      )}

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
              disabled={activeRow >= rows.length - 1 || selectedCols.length === 0}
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
              disabled={selectedCols.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Prev Cell</span>
            </button>

            <button
              type="button"
              onClick={() => moveNext(activeCol)}
              disabled={selectedCols.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
            >
              <span>Next Cell</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onAddRow(true, selectedCols[0])}
              disabled={selectedCols.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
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
