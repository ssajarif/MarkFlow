import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileArchive,
  FileSpreadsheet,
  FolderPlus,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CalculationOperation,
  ColumnCalculation,
  ColumnConfig,
  SheetSession,
} from '../types';
import {
  cloneCalculation,
  createDefaultCalculation,
  describeCalculationSummary,
  wouldCreateCalculationCycle,
} from '../utils/calculations';
import { createDefaultColumn, makeId, validateCellValue } from '../utils/seqAndSuffix';
import {
  describeSheetVerificationWarnings,
  getCellIssueKey,
  verifySheetSession,
} from '../utils/verification';

interface SheetGridViewProps {
  session: SheetSession;
  allSessions: SheetSession[];
  onSelectSession: (id: string) => void;
  onCreateNewSession: () => void;
  onDeleteSession: (id: string) => void;
  onUpdateCell: (row: number, col: number, value: string) => void;
  onJumpToEntry: (row: number, col: number) => void;
  onAddRow: (focusNewRow?: boolean) => void;
  onInsertCalculatedColumn?: (column: ColumnConfig, insertIndex: number) => void;
  onUpdateCalculatedColumn?: (column: ColumnConfig) => void;
  onTriggerImport?: () => void;
  onBackupWorkspace?: () => void;
  onTriggerRestoreBackup?: () => void;
  onExportCSV: (session: SheetSession) => void;
  onExportExcel: (session: SheetSession, format: 'xlsx' | 'xls') => Promise<void> | void;
}

type PendingGridExport =
  | { kind: 'csv' }
  | { kind: 'excel'; format: 'xlsx' | 'xls' };

export function SheetGridView({
  session,
  allSessions,
  onSelectSession,
  onCreateNewSession,
  onDeleteSession,
  onUpdateCell,
  onJumpToEntry,
  onAddRow,
  onInsertCalculatedColumn,
  onUpdateCalculatedColumn,
  onTriggerImport,
  onBackupWorkspace,
  onTriggerRestoreBackup,
  onExportCSV,
  onExportExcel,
}: SheetGridViewProps) {
  const { config, rows, rowHeaders } = session;
  const [query, setQuery] = useState('');
  const [showColumnStats, setShowColumnStats] = useState(false);
  const [focusedCell, setFocusedCell] = useState<{ row: number; col: number } | null>(null);
  const [pendingFocus, setPendingFocus] = useState<{ row: number; col: number } | null>(null);
  const [pendingExport, setPendingExport] = useState<PendingGridExport | null>(null);

  // Compact modal state for inserting or editing a calculated column directly from Full Sheet
  const [calcModalOpen, setCalcModalOpen] = useState(false);
  const [calcTargetId, setCalcTargetId] = useState<string>('__new__');
  const [calcHeader, setCalcHeader] = useState('Calculated Total');
  const [calcInsertIndex, setCalcInsertIndex] = useState<number>(config.columns.length);
  const [calcDraft, setCalcDraft] = useState<ColumnCalculation>(() => createDefaultCalculation());

  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const calcHeaderInputRef = useRef<HTMLInputElement | null>(null);

  const summary = useMemo(() => verifySheetSession(session), [session]);
  const warningMessages = useMemo(() => describeSheetVerificationWarnings(summary), [summary]);

  // Clear pending export warning banner if sheet becomes clean or changes
  useEffect(() => {
    if (!summary.hasExportWarnings) {
      setPendingExport(null);
    }
  }, [summary.hasExportWarnings, config.id]);

  // Close calc modal when switching sheets and support Escape key
  useEffect(() => {
    setCalcModalOpen(false);
  }, [config.id]);

  useEffect(() => {
    if (!calcModalOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setCalcModalOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [calcModalOpen]);

  const calculatedColumns = useMemo(
    () =>
      config.columns
        .map((col, idx) => ({ col, idx }))
        .filter((entry) => entry.col.mode === 'calculated'),
    [config.columns]
  );

  const filteredRowIndices = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows.map((_, i) => i);
    return rows
      .map((r, i) => ({ r, i }))
      .filter(({ r, i }) => {
        const rh = (rowHeaders[i] ?? '').toLowerCase();
        if (rh.includes(q)) return true;
        return r.some((cell) => cell.toLowerCase().includes(q));
      })
      .map(({ i }) => i);
  }, [rows, rowHeaders, query]);

  // Focus requested grid cell once visible in DOM
  useEffect(() => {
    if (!pendingFocus) return;
    const key = getCellIssueKey(pendingFocus.row, pendingFocus.col);
    const el = inputRefs.current[key];
    if (el) {
      el.focus();
      try {
        el.select();
      } catch {
        // ignore selection issues
      }
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
      setFocusedCell(pendingFocus);
      setPendingFocus(null);
    }
  }, [pendingFocus, filteredRowIndices]);

  function focusGridCell(row: number, col: number) {
    if (!filteredRowIndices.includes(row)) {
      setQuery('');
    }
    setPendingFocus({ row, col });
  }

  function stepIssueList(
    list: Array<{ row: number; col: number }>,
    direction: 'next' | 'prev'
  ) {
    if (list.length === 0) return;
    const currentIdx = focusedCell
      ? list.findIndex((item) => item.row === focusedCell.row && item.col === focusedCell.col)
      : -1;

    if (currentIdx >= 0) {
      const nextIdx =
        direction === 'next'
          ? (currentIdx + 1) % list.length
          : (currentIdx - 1 + list.length) % list.length;
      focusGridCell(list[nextIdx].row, list[nextIdx].col);
      return;
    }

    const fallback = direction === 'next' ? list[0] : list[list.length - 1];
    focusGridCell(fallback.row, fallback.col);
  }

  function jumpNextIncompleteRow() {
    if (summary.incompleteRowIndices.length === 0) return;
    const targets = summary.incompleteRowIndices.map((r) => {
      const rowData = rows[r] ?? [];
      const firstBlankCol = config.columns.findIndex(
        (col, c) => col.mode !== 'calculated' && (rowData[c] ?? '').trim() === ''
      );
      return { row: r, col: firstBlankCol >= 0 ? firstBlankCol : 0 };
    });
    stepIssueList(targets, 'next');
  }

  function requestExport(action: PendingGridExport) {
    if (summary.hasExportWarnings) {
      setPendingExport(action);
      return;
    }
    if (action.kind === 'csv') {
      onExportCSV(session);
    } else {
      void onExportExcel(session, action.format);
    }
  }

  function confirmExportAnyway() {
    if (!pendingExport) return;
    const action = pendingExport;
    setPendingExport(null);
    if (action.kind === 'csv') {
      onExportCSV(session);
    } else {
      void onExportExcel(session, action.format);
    }
  }

  function selectCalcTarget(targetId: string) {
    if (targetId === '__new__') {
      setCalcTargetId('__new__');
      setCalcHeader('Calculated Total');
      setCalcInsertIndex(config.columns.length);
      setCalcDraft(createDefaultCalculation());
      return;
    }
    const existing = config.columns.find((c) => c.id === targetId && c.mode === 'calculated');
    if (!existing) {
      selectCalcTarget('__new__');
      return;
    }
    setCalcTargetId(existing.id);
    setCalcHeader(existing.header);
    setCalcDraft(cloneCalculation(existing.calculation) ?? createDefaultCalculation());
  }

  function openCalcModal() {
    if (onInsertCalculatedColumn) {
      selectCalcTarget('__new__');
    } else if (calculatedColumns.length > 0) {
      selectCalcTarget(calculatedColumns[0].col.id);
    } else {
      return;
    }
    setCalcModalOpen(true);
    requestAnimationFrame(() => {
      calcHeaderInputRef.current?.focus();
      calcHeaderInputRef.current?.select();
    });
  }

  function handleConfirmCalcModal(e: React.FormEvent) {
    e.preventDefault();
    if (calcDraft.sourceColIds.length === 0) return;

    if (calcTargetId === '__new__') {
      if (!onInsertCalculatedColumn) return;
      const safeIdx = Math.max(0, Math.min(config.columns.length, calcInsertIndex));
      const newColumn = createDefaultColumn(safeIdx, {
        id: makeId(),
        header: calcHeader.trim() || 'Calculated Total',
        mode: 'calculated',
        required: false,
        isIdentifier: false,
        calculation: {
          ...calcDraft,
          sourceColIds: [...calcDraft.sourceColIds],
          ...(calcDraft.weights ? { weights: { ...calcDraft.weights } } : {}),
        },
      });
      onInsertCalculatedColumn(newColumn, safeIdx);
      setCalcModalOpen(false);
      return;
    }

    if (!onUpdateCalculatedColumn) return;
    const existing = config.columns.find((c) => c.id === calcTargetId && c.mode === 'calculated');
    if (!existing) return;

    const safeSourceIds = calcDraft.sourceColIds.filter(
      (id) => id !== existing.id && !wouldCreateCalculationCycle(config.columns, existing.id, id)
    );
    if (safeSourceIds.length === 0) return;

    const updatedColumn: ColumnConfig = {
      ...existing,
      header: calcHeader.trim() || 'Calculated Total',
      mode: 'calculated',
      required: false,
      isIdentifier: false,
      calculation: {
        ...calcDraft,
        sourceColIds: safeSourceIds,
        ...(calcDraft.weights ? { weights: { ...calcDraft.weights } } : {}),
      },
    };
    onUpdateCalculatedColumn(updatedColumn);
    setCalcModalOpen(false);
  }

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 pb-16 space-y-5">
      {/* Header & Export Buttons */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {config.name}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums">
            {rows.length} rows · {config.columns.length} columns · Click any row number to resume Fast Entry
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => requestExport({ kind: 'csv' })}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => requestExport({ kind: 'excel', format: 'xlsx' })}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>XLSX</span>
          </button>
          <button
            type="button"
            onClick={() => requestExport({ kind: 'excel', format: 'xls' })}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>XLS</span>
          </button>
        </div>
      </div>

      {/* Export Warning Confirmation (when exporting from Full Sheet with warnings) */}
      {pendingExport && summary.hasExportWarnings && (
        <div
          role="alertdialog"
          aria-label="Confirm export with verification issues"
          className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 flex flex-wrap items-start justify-between gap-3 text-xs"
        >
          <div className="space-y-1 text-amber-950 dark:text-amber-100">
            <p className="font-semibold">
              Verification issues found before exporting {pendingExport.kind === 'csv' ? 'CSV' : pendingExport.format.toUpperCase()}
            </p>
            <p className="text-amber-900 dark:text-amber-200">
              This sheet currently has {warningMessages.join(', ')}. Exporting will save the sheet as entered without modifying values.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {summary.firstIssue && (
              <button
                type="button"
                onClick={() => {
                  const target = summary.firstIssue!;
                  setPendingExport(null);
                  focusGridCell(target.row, target.col);
                }}
                className="px-3 py-1.5 font-medium rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 hover:bg-amber-100/60"
              >
                Jump to First Issue
              </button>
            )}
            <button
              type="button"
              onClick={confirmExportAnyway}
              className="px-3 py-1.5 font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white"
            >
              Export Anyway
            </button>
            <button
              type="button"
              onClick={() => setPendingExport(null)}
              className="px-3 py-1.5 font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Saved Batches & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Switch saved exam batch"
            value={config.id}
            onChange={(e) => onSelectSession(e.target.value)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
          >
            {allSessions.map((s) => (
              <option key={s.config.id} value={s.config.id}>
                {s.config.name} ({s.rows.length} rows)
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onCreateNewSession}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>New Sheet</span>
          </button>

          {onTriggerImport && (
            <button
              type="button"
              onClick={onTriggerImport}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import CSV / Excel</span>
            </button>
          )}

          {onBackupWorkspace && (
            <button
              type="button"
              onClick={onBackupWorkspace}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <FileArchive className="w-3.5 h-3.5" />
              <span>Backup Workspace</span>
            </button>
          )}

          {onTriggerRestoreBackup && (
            <button
              type="button"
              onClick={onTriggerRestoreBackup}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Restore Backup</span>
            </button>
          )}

          {allSessions.length > 1 && (
            <button
              type="button"
              onClick={() => onDeleteSession(config.id)}
              title="Delete current sheet"
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter rows or IDs..."
            className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      {/* Concise Examination Verification Summary above data table */}
      <section
        aria-label="Sheet verification summary"
        className={`rounded-xl border p-3.5 sm:p-4 space-y-3 text-xs ${
          summary.invalidCells.length > 0 ||
          summary.calculationErrors.length > 0 ||
          summary.duplicateGroups.length > 0
            ? 'border-amber-300 dark:border-amber-800/80 bg-amber-50/50 dark:bg-amber-950/20'
            : summary.blankRequiredCells.length > 0
              ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/15'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {summary.hasExportWarnings ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <h2 className="font-semibold text-slate-900 dark:text-slate-100">
              Verification Summary
            </h2>
            {!summary.hasAnyIssues && summary.populatedRows > 0 && (
              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                No issues detected
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {focusedCell && (
              <button
                type="button"
                onClick={() => onJumpToEntry(focusedCell.row, focusedCell.col)}
                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100/70"
              >
                Edit Row {focusedCell.row + 1} in Fast Entry
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowColumnStats((v) => !v)}
              className="text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline"
            >
              {showColumnStats ? 'Hide per-column counts' : 'Per-column completion'}
            </button>
          </div>
        </div>

        {/* Core verification metrics */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-slate-700 dark:text-slate-300 tabular-nums">
          <span>
            Total rows: <strong className="text-slate-900 dark:text-slate-100">{summary.totalRows}</strong>
          </span>
          <span>
            Populated rows: <strong className="text-slate-900 dark:text-slate-100">{summary.populatedRows}</strong>
          </span>
          <span>
            Incomplete rows:{' '}
            <strong
              className={
                summary.incompleteRows > 0
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-slate-900 dark:text-slate-100'
              }
            >
              {summary.incompleteRows}
            </strong>
          </span>
          <span>
            Blank required:{' '}
            <strong
              className={
                summary.blankRequiredCells.length > 0
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-slate-900 dark:text-slate-100'
              }
            >
              {summary.blankRequiredCells.length}
            </strong>
            {summary.missingRequiredIdCells.length > 0 && (
              <span className="text-amber-700 dark:text-amber-300">
                {' '}
                ({summary.missingRequiredIdCells.length} missing ID
                {summary.missingRequiredIdCells.length === 1 ? '' : 's'})
              </span>
            )}
          </span>
          <span>
            Invalid values:{' '}
            <strong
              className={
                summary.invalidCells.length > 0
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-slate-900 dark:text-slate-100'
              }
            >
              {summary.invalidCells.length}
            </strong>
          </span>
          <span>
            Duplicate IDs:{' '}
            <strong
              className={
                summary.duplicateGroups.length > 0
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-slate-900 dark:text-slate-100'
              }
            >
              {summary.duplicateGroups.length}
            </strong>
            {summary.duplicateOccurrenceCount > 0 && (
              <span className="text-amber-700 dark:text-amber-300">
                {' '}
                ({summary.duplicateOccurrenceCount} rows)
              </span>
            )}
          </span>
          {summary.calculationErrors.length > 0 && (
            <span>
              Calc errors:{' '}
              <strong className="text-red-700 dark:text-red-400">
                {summary.calculationErrors.length}
              </strong>
            </span>
          )}
        </div>

        {/* Issue navigation controls */}
        {(summary.invalidCells.length > 0 ||
          summary.calculationErrors.length > 0 ||
          summary.duplicateCells.length > 0 ||
          summary.blankRequiredCells.length > 0 ||
          summary.incompleteRowIndices.length > 0) && (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/80 dark:border-slate-800/80">
            {summary.invalidCells.length > 0 && (
              <div className="inline-flex items-center rounded-md border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 overflow-hidden">
                <button
                  type="button"
                  onClick={() => stepIssueList(summary.invalidCells, 'prev')}
                  aria-label="Previous invalid value"
                  className="px-1.5 py-1 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 border-r border-red-200 dark:border-red-800"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => stepIssueList(summary.invalidCells, 'next')}
                  className="inline-flex items-center gap-1 px-2 py-1 font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  <AlertCircle className="w-3 h-3" />
                  <span>Next Invalid ({summary.invalidCells.length})</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {summary.calculationErrors.length > 0 && (
              <div className="inline-flex items-center rounded-md border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 overflow-hidden">
                <button
                  type="button"
                  onClick={() => stepIssueList(summary.calculationErrors, 'prev')}
                  aria-label="Previous calculation error"
                  className="px-1.5 py-1 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 border-r border-red-200 dark:border-red-800"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => stepIssueList(summary.calculationErrors, 'next')}
                  className="inline-flex items-center gap-1 px-2 py-1 font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  <AlertCircle className="w-3 h-3" />
                  <span>Next Calc Error ({summary.calculationErrors.length})</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {summary.duplicateCells.length > 0 && (
              <div className="inline-flex items-center rounded-md border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 overflow-hidden">
                <button
                  type="button"
                  onClick={() => stepIssueList(summary.duplicateCells, 'prev')}
                  aria-label="Previous duplicate ID"
                  className="px-1.5 py-1 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 border-r border-amber-200 dark:border-amber-800"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => stepIssueList(summary.duplicateCells, 'next')}
                  className="inline-flex items-center gap-1 px-2 py-1 font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                >
                  <span>Next Duplicate ({summary.duplicateGroups.length})</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {summary.blankRequiredCells.length > 0 && (
              <button
                type="button"
                onClick={() => stepIssueList(summary.blankRequiredCells, 'next')}
                className="inline-flex items-center gap-1 px-2.5 py-1 font-medium rounded-md border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40"
              >
                <span>Next Blank Required ({summary.blankRequiredCells.length})</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}

            {summary.incompleteRowIndices.length > 0 && (
              <button
                type="button"
                onClick={jumpNextIncompleteRow}
                className="inline-flex items-center gap-1 px-2.5 py-1 font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <span>Next Incomplete Row ({summary.incompleteRows})</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Duplicate ID breakdown */}
        {summary.duplicateGroups.length > 0 && (
          <div className="pt-1 border-t border-amber-200/70 dark:border-amber-900/50 space-y-1">
            <div className="text-[11px] font-medium text-amber-900 dark:text-amber-200">
              Duplicate student IDs (case-insensitive, leading zeros preserved, outer spaces ignored):
            </div>
            <div className="flex flex-wrap gap-2">
              {summary.duplicateGroups.slice(0, 6).map((group) => (
                <button
                  key={`${group.colIndex}-${group.normalizedValue}`}
                  type="button"
                  onClick={() => focusGridCell(group.rows[0], group.colIndex)}
                  className="px-2 py-1 rounded border border-amber-300 dark:border-amber-800 bg-white/90 dark:bg-slate-900 text-[11px] font-mono text-amber-900 dark:text-amber-200 hover:bg-amber-100/60 dark:hover:bg-amber-950/40"
                >
                  {group.colHeader}: &ldquo;{group.displayValues[0]}&rdquo; on rows{' '}
                  {group.rows.map((r) => r + 1).join(', ')}
                </button>
              ))}
              {summary.duplicateGroups.length > 6 && (
                <span className="text-[11px] text-amber-800 dark:text-amber-300 self-center">
                  +{summary.duplicateGroups.length - 6} more duplicate IDs
                </span>
              )}
            </div>
          </div>
        )}

        {/* Optional per-column completion counts */}
        {showColumnStats && (
          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 grid grid-cols-2 sm:grid-cols-4 gap-2">
            {summary.columnStats.map((colStat) => (
              <div
                key={colStat.colId}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] tabular-nums"
              >
                <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                  {colStat.colHeader}
                  {colStat.isIdentifier ? ' (ID)' : ''}
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  {colStat.filledCount}/{colStat.activeRowCount} filled
                  {colStat.invalidCount > 0 ? ` · ${colStat.invalidCount} invalid` : ''}
                  {colStat.blankRequiredCount > 0
                    ? ` · ${colStat.blankRequiredCount} blank req`
                    : ''}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="space-y-2">
        {(onInsertCalculatedColumn || (onUpdateCalculatedColumn && calculatedColumns.length > 0)) && (
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={openCalcModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Edit/Insert Calculated Column</span>
            </button>
          </div>
        )}

        {/* High-density tabular spreadsheet grid */}
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
              <th className="py-2.5 px-3 w-14 text-right tabular-nums">#</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Row Header</th>
              {config.columns.map((col, cIdx) => (
                <th
                  key={col.id}
                  title={
                    col.mode === 'calculated'
                      ? describeCalculationSummary(col, config.columns)
                      : undefined
                  }
                  className="py-2.5 px-3 whitespace-nowrap"
                >
                  <span>{col.header || `Col ${cIdx + 1}`}</span>
                  {col.required && col.mode !== 'calculated' && (
                    <span className="ml-1 text-amber-600 dark:text-amber-400" title="Required">
                      *
                    </span>
                  )}
                  {col.mode === 'calculated' && (
                    <span className="ml-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      Calc
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
            {filteredRowIndices.map((rIdx) => {
              const rowData = rows[rIdx] ?? [];
              const isCurrent = rIdx === session.activeRow;
              return (
                <tr
                  key={rIdx}
                  className={
                    isCurrent
                      ? 'bg-blue-50/70 dark:bg-blue-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }
                >
                  <td className="py-1.5 px-3 text-right font-mono-tabular text-xs">
                    <button
                      type="button"
                      onClick={() => onJumpToEntry(rIdx, session.activeCol)}
                      title="Jump to Fast Entry on this row"
                      className="text-blue-700 dark:text-blue-400 hover:underline font-medium"
                    >
                      {rIdx + 1}
                    </button>
                  </td>
                  <td className="py-1.5 px-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {rowHeaders[rIdx] ?? `SL No. ${rIdx + 1}`}
                  </td>
                  {config.columns.map((col, cIdx) => {
                    const isCalculated = col.mode === 'calculated';
                    const cellVal = rowData[cIdx] ?? '';
                    const check = cellVal.trim() !== '' ? validateCellValue(col, cellVal) : { valid: true, message: null };
                    const cellKey = getCellIssueKey(rIdx, cIdx);
                    const calcErr = summary.calculationErrorMap[cellKey];
                    const dupMeta = summary.duplicateCellMap[cellKey];
                    const isBlankRequired =
                      !isCalculated &&
                      rIdx < summary.activeRowCount &&
                      Boolean(col.required) &&
                      cellVal.trim() === '';
                    const isFocused =
                      focusedCell?.row === rIdx && focusedCell?.col === cIdx;

                    const tooltipParts: string[] = [];
                    if (isCalculated) {
                      tooltipParts.push(describeCalculationSummary(col, config.columns));
                    }
                    if (calcErr) tooltipParts.push(calcErr.message);
                    if (!check.valid && check.message) tooltipParts.push(check.message);
                    if (dupMeta) {
                      tooltipParts.push(
                        `Duplicate ID (also on row ${dupMeta.otherRows.map((r) => r + 1).join(', ')})`
                      );
                    }
                    if (isBlankRequired) {
                      tooltipParts.push('Required value missing');
                    }

                    const hasInvalid = !check.valid || Boolean(calcErr);

                    return (
                      <td key={col.id} className="py-1 px-2">
                        {isCalculated ? (
                          <input
                            ref={(el) => {
                              inputRefs.current[cellKey] = el;
                            }}
                            type="text"
                            readOnly
                            aria-readonly="true"
                            value={cellVal}
                            placeholder="Auto"
                            title={tooltipParts.length > 0 ? tooltipParts.join(' · ') : undefined}
                            onFocus={() => setFocusedCell({ row: rIdx, col: cIdx })}
                            aria-label={`${rowHeaders[rIdx] ?? `Row ${rIdx + 1}`} ${col.header} (calculated, read-only)`}
                            aria-invalid={Boolean(calcErr)}
                            className={`w-full min-w-[90px] px-2 py-1 text-sm font-mono-tabular rounded border cursor-default focus:outline-none ${
                              calcErr
                                ? 'border-red-500 bg-red-50/50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                                : 'border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-800/45 text-slate-700 dark:text-slate-300'
                            } ${isFocused ? 'ring-2 ring-blue-600/60' : ''}`}
                          />
                        ) : (
                          <input
                            ref={(el) => {
                              inputRefs.current[cellKey] = el;
                            }}
                            data-cell-editor="true"
                            type="text"
                            value={cellVal}
                            title={tooltipParts.length > 0 ? tooltipParts.join(' · ') : undefined}
                            onFocus={() => setFocusedCell({ row: rIdx, col: cIdx })}
                            onChange={(e) => onUpdateCell(rIdx, cIdx, e.target.value)}
                            aria-label={`${rowHeaders[rIdx] ?? `Row ${rIdx + 1}`} ${col.header}`}
                            aria-invalid={hasInvalid || Boolean(dupMeta) || isBlankRequired}
                            className={`w-full min-w-[90px] px-2 py-1 text-sm font-mono-tabular rounded border focus:outline-none ${
                              !check.valid
                                ? 'border-red-500 bg-red-50/50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                                : dupMeta
                                  ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                                  : isBlankRequired
                                    ? 'border-amber-400 border-dashed bg-amber-50/30 dark:bg-amber-950/15 text-slate-900 dark:text-slate-100'
                                    : 'border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-900 dark:text-slate-100'
                            } ${isFocused ? 'ring-2 ring-blue-600/60' : ''}`}
                          />
                        )}
                        {dupMeta && (
                          <div className="mt-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400 leading-tight">
                            Duplicate ID (rows {dupMeta.matchingRows.map((r) => r + 1).join(', ')})
                          </div>
                        )}
                        {calcErr && (
                          <div className="mt-0.5 text-[10px] font-medium text-red-600 dark:text-red-400 leading-tight">
                            {calcErr.message}
                          </div>
                        )}
                        {!calcErr && !check.valid && check.message && (
                          <div className="mt-0.5 text-[10px] font-medium text-red-600 dark:text-red-400 leading-tight">
                            {check.message}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {filteredRowIndices.length === 0 && (
              <tr>
                <td
                  colSpan={config.columns.length + 2}
                  className="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                >
                  No matching rows found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      </div>

      <div className="flex justify-start">
        <button
          type="button"
          onClick={() => onAddRow(false)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Append Row</span>
        </button>
      </div>

      {calcModalOpen && (() => {
        const editingCol =
          calcTargetId !== '__new__'
            ? config.columns.find((c) => c.id === calcTargetId && c.mode === 'calculated')
            : undefined;
        const isEditingExisting = Boolean(editingCol);
        const previewCol = editingCol
          ? {
              ...editingCol,
              header: calcHeader.trim() || 'Calculated Total',
              calculation: calcDraft,
            }
          : createDefaultColumn(calcInsertIndex, {
              id: 'preview-calc',
              header: calcHeader.trim() || 'Calculated Total',
              mode: 'calculated',
              calculation: calcDraft,
            });
        const candidateSources = editingCol
          ? config.columns.filter((src) => src.id !== editingCol.id)
          : config.columns;
        const previewColumns = editingCol
          ? config.columns.map((c) => (c.id === editingCol.id ? previewCol : c))
          : [...config.columns, previewCol];

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-insert-calc-modal-title"
            onClick={() => setCalcModalOpen(false)}
          >
            <form
              onSubmit={handleConfirmCalcModal}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <h2
                    id="edit-insert-calc-modal-title"
                    className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                  >
                    Edit/Insert Calculated Column
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setCalcModalOpen(false)}
                  aria-label="Cancel"
                  className="p-1 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs overflow-y-auto">
                {calculatedColumns.length > 0 && onUpdateCalculatedColumn && (
                  <div>
                    <label
                      htmlFor="grid-calc-target"
                      className="block text-slate-600 dark:text-slate-400 font-medium mb-1"
                    >
                      Action / Target Column
                    </label>
                    <select
                      id="grid-calc-target"
                      value={calcTargetId}
                      onChange={(e) => selectCalcTarget(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      {onInsertCalculatedColumn && (
                        <option value="__new__">+ Insert New Calculated Column</option>
                      )}
                      {calculatedColumns.map(({ col, idx }) => (
                        <option key={col.id} value={col.id}>
                          Edit: {col.header.trim() || `Column ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className={`grid grid-cols-1 ${isEditingExisting ? '' : 'sm:grid-cols-2'} gap-3`}>
                  <div>
                    <label
                      htmlFor="grid-calc-header"
                      className="block text-slate-600 dark:text-slate-400 font-medium mb-1"
                    >
                      Column Name
                    </label>
                    <input
                      id="grid-calc-header"
                      ref={calcHeaderInputRef}
                      type="text"
                      value={calcHeader}
                      onChange={(e) => setCalcHeader(e.target.value)}
                      placeholder="Calculated Total"
                      className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  {!isEditingExisting && (
                    <div>
                      <label
                        htmlFor="grid-calc-position"
                        className="block text-slate-600 dark:text-slate-400 font-medium mb-1"
                      >
                        Insert Position
                      </label>
                      <select
                        id="grid-calc-position"
                        value={calcInsertIndex}
                        onChange={(e) => setCalcInsertIndex(parseInt(e.target.value, 10))}
                        className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        <option value={config.columns.length}>
                          At end (after {config.columns[config.columns.length - 1]?.header.trim() || `Column ${config.columns.length}`})
                        </option>
                        {config.columns.map((col, idx) => (
                          <option key={col.id} value={idx}>
                            Before {col.header.trim() || `Column ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="grid-calc-op"
                      className="block text-slate-600 dark:text-slate-400 font-medium mb-1"
                    >
                      Calculation
                    </label>
                    <select
                      id="grid-calc-op"
                      value={calcDraft.operation}
                      onChange={(e) =>
                        setCalcDraft((prev) => ({
                          ...prev,
                          operation: e.target.value as CalculationOperation,
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      <option value="sum">Sum of selected</option>
                      <option value="best_of">Best N of selected</option>
                      <option value="weighted_sum">Weighted sum</option>
                    </select>
                  </div>

                  {calcDraft.operation === 'best_of' ? (
                    <div>
                      <label
                        htmlFor="grid-calc-best"
                        className="block text-slate-600 dark:text-slate-400 font-medium mb-1"
                      >
                        Best N Count
                      </label>
                      <input
                        id="grid-calc-best"
                        type="number"
                        min={1}
                        max={Math.max(1, config.columns.length)}
                        value={calcDraft.bestCount ?? 2}
                        onChange={(e) =>
                          setCalcDraft((prev) => ({
                            ...prev,
                            bestCount: Math.max(1, parseInt(e.target.value || '1', 10)),
                          }))
                        }
                        className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  ) : (
                    <div>
                      <label
                        htmlFor="grid-calc-dec"
                        className="block text-slate-600 dark:text-slate-400 font-medium mb-1"
                      >
                        Decimal Places
                      </label>
                      <select
                        id="grid-calc-dec"
                        value={
                          calcDraft.decimalPlaces === null || calcDraft.decimalPlaces === undefined
                            ? 'auto'
                            : String(calcDraft.decimalPlaces)
                        }
                        onChange={(e) =>
                          setCalcDraft((prev) => ({
                            ...prev,
                            decimalPlaces:
                              e.target.value === 'auto' ? null : parseInt(e.target.value, 10),
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        <option value="auto">Auto</option>
                        <option value="0">0</option>
                        <option value="1">1</option>
                        <option value="2">2</option>
                        <option value="3">3</option>
                      </select>
                    </div>
                  )}
                </div>

                {calcDraft.operation === 'best_of' && (
                  <div>
                    <label
                      htmlFor="grid-calc-dec-best"
                      className="block text-slate-600 dark:text-slate-400 font-medium mb-1"
                    >
                      Decimal Places
                    </label>
                    <select
                      id="grid-calc-dec-best"
                      value={
                        calcDraft.decimalPlaces === null || calcDraft.decimalPlaces === undefined
                          ? 'auto'
                          : String(calcDraft.decimalPlaces)
                      }
                      onChange={(e) =>
                        setCalcDraft((prev) => ({
                          ...prev,
                          decimalPlaces:
                            e.target.value === 'auto' ? null : parseInt(e.target.value, 10),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      <option value="auto">Auto</option>
                      <option value="0">0</option>
                      <option value="1">1</option>
                      <option value="2">2</option>
                      <option value="3">3</option>
                    </select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <span className="block text-slate-600 dark:text-slate-400 font-medium">
                    Source Columns ({calcDraft.sourceColIds.length} selected)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {candidateSources.map((src) => {
                      const srcIdx = config.columns.findIndex((c) => c.id === src.id);
                      const srcLabel = src.header.trim() || `Column ${srcIdx + 1}`;
                      const checked = calcDraft.sourceColIds.includes(src.id);
                      const wouldCycle =
                        Boolean(editingCol) &&
                        !checked &&
                        wouldCreateCalculationCycle(config.columns, editingCol!.id, src.id);
                      const weightVal = calcDraft.weights?.[src.id] ?? 1;

                      return (
                        <div
                          key={src.id}
                          className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border ${
                            wouldCycle
                              ? 'border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/40 opacity-60'
                              : checked
                                ? 'border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-slate-900 dark:text-slate-100'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={wouldCycle}
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  if (
                                    editingCol &&
                                    wouldCreateCalculationCycle(config.columns, editingCol.id, src.id)
                                  ) {
                                    return;
                                  }
                                  setCalcDraft((prev) => ({
                                    ...prev,
                                    sourceColIds: [...prev.sourceColIds, src.id],
                                    weights: {
                                      ...(prev.weights ?? {}),
                                      ...(prev.weights?.[src.id] === undefined ? { [src.id]: 1 } : {}),
                                    },
                                  }));
                                } else {
                                  setCalcDraft((prev) => ({
                                    ...prev,
                                    sourceColIds: prev.sourceColIds.filter((id) => id !== src.id),
                                  }));
                                }
                              }}
                              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                            />
                            <span>{srcLabel}</span>
                            {wouldCycle && (
                              <span className="text-[10px] text-amber-700 dark:text-amber-400">
                                (Circular)
                              </span>
                            )}
                          </label>

                          {checked && calcDraft.operation === 'weighted_sum' && (
                            <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>×</span>
                              <input
                                type="number"
                                step="any"
                                aria-label={`Weight for ${srcLabel}`}
                                value={Number.isFinite(weightVal) ? weightVal : 1}
                                onChange={(e) => {
                                  const parsed = parseFloat(e.target.value);
                                  setCalcDraft((prev) => ({
                                    ...prev,
                                    weights: {
                                      ...(prev.weights ?? {}),
                                      [src.id]: Number.isFinite(parsed) ? parsed : 0,
                                    },
                                  }));
                                }}
                                className="w-14 px-1.5 py-0.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              />
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {calcDraft.sourceColIds.length > 0
                    ? describeCalculationSummary(previewCol, previewColumns)
                    : 'Select at least one source column.'}
                </p>
              </div>

              <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCalcModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={calcDraft.sourceColIds.length === 0}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-40"
                >
                  {isEditingExisting ? 'Save Changes' : 'Insert Column'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}
    </main>
  );
}
