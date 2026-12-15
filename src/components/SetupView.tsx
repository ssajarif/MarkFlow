import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CalculationOperation,
  ColumnConfig,
  ColumnMode,
  ColumnValidation,
  SheetConfig,
  SheetSession,
} from '../types';
import {
  STRICT_DECIMAL_REGEX,
  createDefaultCalculation,
  describeCalculationSummary,
  wouldCreateCalculationCycle,
} from '../utils/calculations';
import {
  combineSuffixValue,
  createDefaultColumn,
  describeModeChangeEffect,
  generateSequentialValue,
  getColumnDataStatsById,
  hasSheetEnteredData,
  moveColumnInList,
  planPresetApplication,
  PresetApplicationPlan,
  PresetId,
  reconcileKeypadKeywords,
} from '../utils/seqAndSuffix';
import { isIdentifierColumn } from '../utils/verification';

interface SetupViewProps {
  session: SheetSession;
  onApplySetup: (nextConfig: SheetConfig, forceRefillSequential: boolean, navigateToEntry?: boolean) => void;
  onResetAllData: () => void;
  registerCommit?: (
    fn: (() => { config: SheetConfig; forceRefill: boolean }) | null
  ) => void;
  onTriggerImport?: () => void;
  importNotice?: string | null;
  onDismissImportNotice?: () => void;
}

interface PendingDropColsState {
  indices: number[];
  details: { label: string; count: number }[];
}

interface PendingModeChangeState {
  colIndex: number;
  colId: string;
  colHeader: string;
  fromMode: ColumnMode;
  toMode: ColumnMode;
  valueCount: number;
  explanation: string;
}

interface PendingRefillConfirmState {
  affectedCols: { header: string; count: number }[];
}

export function SetupView({
  session,
  onApplySetup,
  onResetAllData,
  registerCommit,
  onTriggerImport,
  importNotice,
  onDismissImportNotice,
}: SetupViewProps) {
  const [config, setConfig] = useState<SheetConfig>(() => structuredClone(session.config));
  const [colCountText, setColCountText] = useState<string>(() => String(session.config.columns.length));
  const [customHeadersText, setCustomHeadersText] = useState<string>(() =>
    session.config.customRowHeaders.join('\n')
  );
  const [forceRefill, setForceRefill] = useState<boolean>(
    () => !session.setupCompleted && !hasSheetEnteredData(session)
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const [pendingDropCols, setPendingDropCols] = useState<PendingDropColsState | null>(null);
  const [pendingPreset, setPendingPreset] = useState<PresetApplicationPlan | null>(null);
  const [pendingModeChange, setPendingModeChange] = useState<PendingModeChangeState | null>(null);
  const [pendingRefillConfirm, setPendingRefillConfirm] = useState<PendingRefillConfirmState | null>(null);
  const [keywordDrafts, setKeywordDrafts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    session.config.columns.forEach((col) => {
      if (col.validation?.allowedKeywords?.length) {
        map[col.id] = col.validation.allowedKeywords.join(', ');
      }
    });
    return map;
  });

  function parseKeywords(raw: string): string[] {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }

  function getUniqueKeywords(keywords: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of keywords) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const norm = trimmed.toLowerCase();
      if (seen.has(norm)) continue;
      seen.add(norm);
      out.push(trimmed);
    }
    return out;
  }

  function getUniqueNonNumericKeywords(keywords: string[]): string[] {
    return getUniqueKeywords(keywords).filter((kw) => !STRICT_DECIMAL_REGEX.test(kw));
  }

  function pruneKeywordValues(
    current: Record<string, number> | undefined,
    activeKeywords: string[]
  ): Record<string, number> | undefined {
    if (!current) return undefined;
    const validNorms = new Set(
      getUniqueNonNumericKeywords(activeKeywords).map((k) => k.toLowerCase())
    );
    const next: Record<string, number> = {};
    for (const [k, v] of Object.entries(current)) {
      const norm = k.trim().toLowerCase();
      if (validNorms.has(norm) && typeof v === 'number' && Number.isFinite(v)) {
        next[norm] = v;
      }
    }
    return Object.keys(next).length > 0 ? next : undefined;
  }

  const sheetHasUserData = hasSheetEnteredData(session);
  const hasEnteredScores = session.rows.some((row) =>
    row.some((val, cIdx) => {
      const m = session.config.columns[cIdx]?.mode;
      if (m === 'sequential' || m === 'calculated') return false;
      return val.trim() !== '';
    })
  );

  function executeRemoveIndices(indicesToRemove: number[]) {
    const dropSet = new Set(indicesToRemove);
    setConfig((prev) => {
      const removedIds = new Set(
        prev.columns.filter((_, i) => dropSet.has(i)).map((c) => c.id)
      );
      const remaining = prev.columns.filter((_, i) => !dropSet.has(i));
      const baseCols = remaining.length > 0 ? remaining : [prev.columns[0]];
      const nextCols = baseCols.map((c) => {
        if (!c.calculation) return c;
        const filteredSources = c.calculation.sourceColIds.filter((id) => !removedIds.has(id));
        const nextWeights = c.calculation.weights
          ? Object.fromEntries(
              Object.entries(c.calculation.weights).filter(([id]) => !removedIds.has(id))
            )
          : undefined;
        return {
          ...c,
          calculation: {
            ...c.calculation,
            sourceColIds: filteredSources,
            ...(nextWeights ? { weights: nextWeights } : {}),
          },
        };
      });
      setColCountText(String(nextCols.length));
      return { ...prev, columns: nextCols };
    });
    setPendingDropCols(null);
    setPendingModeChange(null);
    setPendingPreset(null);
  }

  function requestDropColumns(indices: number[]) {
    const dropSet = new Set(indices);
    const details = indices
      .map((idx) => {
        const col = config.columns[idx];
        if (!col) return null;
        const stats = getColumnDataStatsById(session, col.id);
        const hasManualData =
          col.mode !== 'calculated' &&
          stats.count > 0 &&
          (!stats.isAutoGeneratedOnly || sheetHasUserData || session.setupCompleted);
        const usedByCalculated = config.columns.some(
          (other, otherIdx) =>
            !dropSet.has(otherIdx) &&
            other.mode === 'calculated' &&
            (other.calculation?.sourceColIds.includes(col.id) ?? false)
        );
        if (!hasManualData && !usedByCalculated) return null;
        return {
          label: col.header.trim() || `Column ${idx + 1}`,
          count: hasManualData ? stats.count : 0,
        };
      })
      .filter((item): item is { label: string; count: number } => item !== null);

    if (details.length > 0) {
      setPendingDropCols({ indices, details });
      setColCountText(String(config.columns.length));
      return;
    }

    executeRemoveIndices(indices);
  }

  function setColumnCount(nextCount: number) {
    const clamped = Math.max(1, nextCount);
    if (clamped === config.columns.length) {
      setColCountText(String(clamped));
      return;
    }
    if (clamped < config.columns.length) {
      const dropIndices = Array.from(
        { length: config.columns.length - clamped },
        (_, i) => clamped + i
      );
      requestDropColumns(dropIndices);
      return;
    }
    setPendingDropCols(null);
    setColCountText(String(clamped));
    setConfig((prev) => {
      const added = Array.from({ length: clamped - prev.columns.length }, (_, i) =>
        createDefaultColumn(prev.columns.length + i)
      );
      return { ...prev, columns: [...prev.columns, ...added] };
    });
  }

  function updateColumn(index: number, patch: Partial<ColumnConfig>) {
    setConfig((prev) => {
      const nextCols = [...prev.columns];
      nextCols[index] = { ...nextCols[index], ...patch };
      return { ...prev, columns: nextCols };
    });
  }

  function requestModeChange(colIndex: number, nextMode: ColumnMode) {
    const col = config.columns[colIndex];
    if (!col || col.mode === nextMode) return;

    const stats = getColumnDataStatsById(session, col.id);
    const hasExistingData =
      stats.count > 0 &&
      (!stats.isAutoGeneratedOnly || sheetHasUserData || session.setupCompleted);

    if (hasExistingData) {
      const colHeader = col.header.trim() || `Column ${colIndex + 1}`;
      setPendingModeChange({
        colIndex,
        colId: col.id,
        colHeader,
        fromMode: col.mode,
        toMode: nextMode,
        valueCount: stats.count,
        explanation: describeModeChangeEffect(colHeader, col.mode, nextMode, stats.count),
      });
      return;
    }

    setPendingModeChange(null);
    updateColumn(colIndex, {
      mode: nextMode,
      ...(nextMode === 'calculated' && !col.calculation
        ? { calculation: createDefaultCalculation() }
        : {}),
    });
  }

  function confirmPendingModeChange() {
    if (!pendingModeChange) return;
    const { colId, toMode } = pendingModeChange;
    setConfig((prev) => {
      const idx = prev.columns.findIndex((c) => c.id === colId);
      if (idx < 0) return prev;
      const nextCols = [...prev.columns];
      const existing = nextCols[idx];
      nextCols[idx] = {
        ...existing,
        mode: toMode,
        ...(toMode === 'calculated' && !existing.calculation
          ? { calculation: createDefaultCalculation() }
          : {}),
      };
      return { ...prev, columns: nextCols };
    });
    if (toMode === 'sequential') {
      // Never auto-overwrite existing values in a newly sequential column
      setForceRefill(false);
    }
    setPendingModeChange(null);
  }

  function moveColumn(fromIndex: number, toIndex: number) {
    setConfig((prev) => ({
      ...prev,
      columns: moveColumnInList(prev.columns, fromIndex, toIndex),
    }));
    setPendingDropCols(null);
    setPendingModeChange(null);
  }

  function executePresetPlan(plan: PresetApplicationPlan) {
    setColCountText(String(plan.nextColumns.length));
    setConfig((prev) => ({
      ...prev,
      columns: plan.nextColumns,
      skipSequentialInEntry: true,
    }));
    setForceRefill(plan.defaultForceRefill);
    setPendingPreset(null);
    setPendingDropCols(null);
    setPendingModeChange(null);
    setPendingRefillConfirm(null);
  }

  function applyPreset(preset: PresetId) {
    const plan = planPresetApplication(config, session, preset);
    if (plan.requiresConfirmation) {
      setPendingPreset(plan);
      return;
    }
    executePresetPlan(plan);
  }

  function handleForceRefillToggle(checked: boolean) {
    if (!checked) {
      setForceRefill(false);
      setPendingRefillConfirm(null);
      return;
    }

    const affectedCols = config.columns
      .map((col, idx) => {
        if (col.mode !== 'sequential') return null;
        const stats = getColumnDataStatsById(session, col.id);
        if (stats.count === 0) return null;
        return {
          header: col.header.trim() || `Column ${idx + 1}`,
          count: stats.count,
        };
      })
      .filter((item): item is { header: string; count: number } => item !== null);

    if (affectedCols.length > 0) {
      setPendingRefillConfirm({ affectedCols });
      return;
    }

    setForceRefill(true);
  }

  const buildFinalConfig = useCallback((): SheetConfig => {
    const parsedCustomHeaders = customHeadersText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    return {
      ...config,
      name: config.name.trim() || 'Exam Script Batch',
      customRowHeaders: parsedCustomHeaders,
      initialRowCount: Math.max(
        1,
        config.rowHeaderMode === 'custom' && parsedCustomHeaders.length > 0
          ? Math.max(config.initialRowCount, parsedCustomHeaders.length)
          : config.initialRowCount
      ),
    };
  }, [config, customHeadersText]);

  useEffect(() => {
    if (!registerCommit) return;
    registerCommit(() => {
      const next = buildFinalConfig();
      onApplySetup(next, forceRefill, false);
      return { config: next, forceRefill };
    });
    return () => registerCommit(null);
  }, [registerCommit, buildFinalConfig, forceRefill, onApplySetup]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onApplySetup(buildFinalConfig(), forceRefill, true);
  }

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Sheet Setup
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Configure columns, sequential prefilling, last-digit entry, and row headers before entering scores.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onApplySetup(buildFinalConfig(), forceRefill, true)}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl shadow-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <span>{session.setupCompleted ? 'Apply & Open Entry' : 'Start Fast Entry'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => applyPreset('id-score')}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            Preset: ID + Score
          </button>
          <button
            type="button"
            onClick={() => applyPreset('seq-multi')}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            Preset: ID + Q1–Q4
          </button>
          <button
            type="button"
            onClick={() => applyPreset('suffix-score')}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            Preset: Last-Digits ID
          </button>
        </div>

        {onTriggerImport && (
          <button
            type="button"
            onClick={onTriggerImport}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-900/50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV / Excel</span>
          </button>
        )}
      </div>

      {pendingPreset && (
        <div
          role="alertdialog"
          aria-label={`Confirm applying ${pendingPreset.presetLabel}`}
          className="mt-4 p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 space-y-2.5 text-xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5 text-amber-950 dark:text-amber-100">
              <p className="font-semibold">
                Confirm applying {pendingPreset.presetLabel}
              </p>
              {pendingPreset.dropped.length > 0 && (
                <p className="text-red-800 dark:text-red-300">
                  <strong>Will remove entered data in:</strong>{' '}
                  {pendingPreset.dropped
                    .map(
                      (d) =>
                        `${d.header} (${d.valueCount} ${d.valueCount === 1 ? 'entry' : 'entries'})`
                    )
                    .join(', ')}
                  .
                </p>
              )}
              {pendingPreset.preserved.filter((p) => p.valueCount > 0).length > 0 && (
                <p className="text-amber-900 dark:text-amber-200">
                  <strong>Will preserve compatible columns:</strong>{' '}
                  {pendingPreset.preserved
                    .filter((p) => p.valueCount > 0)
                    .map((p) => {
                      const details: string[] = [
                        `${p.valueCount} ${p.valueCount === 1 ? 'entry' : 'entries'}`,
                      ];
                      if (p.headerChanged) {
                        details.push(`renamed from "${p.fromHeader}" to "${p.toHeader}"`);
                      }
                      if (p.modeChanged) {
                        details.push(`${p.fromMode} → ${p.toMode}, values kept`);
                      }
                      return `${p.toHeader} (${details.join('; ')})`;
                    })
                    .join(', ')}
                  .
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => executePresetPlan(pendingPreset)}
                className="px-3 py-1.5 font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white"
              >
                Apply Preset
              </button>
              <button
                type="button"
                onClick={() => setPendingPreset(null)}
                className="px-3 py-1.5 font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {importNotice && (
        <div className="mt-4 p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 flex items-center justify-between gap-3 text-xs text-blue-800 dark:text-blue-200">
          <span>{importNotice}</span>
          {onDismissImportNotice && (
            <button
              type="button"
              onClick={onDismissImportNotice}
              className="underline hover:no-underline shrink-0 font-medium"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-8 space-y-10">
        {/* Batch Name & Column Count */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div className="sm:col-span-2">
            <label
              htmlFor="sheet-name"
              className="block text-sm font-medium text-[var(--text-secondary)] mb-2"
            >
              Exam / Batch Name
            </label>
            <input
              id="sheet-name"
              type="text"
              value={config.name}
              onChange={(e) => setConfig({ ...config, name: e.target.value })}
              placeholder="e.g. PHY201 Midterm Scripts"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
            />
          </div>

          <div>
            <label
              htmlFor="column-count"
              className="block text-sm font-medium text-[var(--text-secondary)] mb-2"
            >
              Number of Columns
            </label>
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => setColumnCount(config.columns.length - 1)}
                aria-label="Decrease columns"
                className="p-2.5 rounded-l-lg border border-r-0 border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:opacity-90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                id="column-count"
                type="number"
                min={1}
                value={colCountText}
                onChange={(e) => {
                  const val = e.target.value;
                  setColCountText(val);
                  const parsed = parseInt(val, 10);
                  if (Number.isFinite(parsed) && parsed >= 1) {
                    setColumnCount(parsed);
                  }
                }}
                onBlur={() => setColCountText(String(config.columns.length))}
                className="w-full text-center font-mono tabular-nums py-2 text-sm border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="button"
                onClick={() => setColumnCount(config.columns.length + 1)}
                aria-label="Increase columns"
                className="p-2.5 rounded-r-lg border border-l-0 border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:opacity-90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* Columns Configuration */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Column Headers &amp; Entry Rules
            </h2>
            <span className="text-xs text-[var(--text-muted)]">
              {config.columns.length} {config.columns.length === 1 ? 'column' : 'columns'} configured
            </span>
          </div>

          {pendingDropCols && (
            <div
              role="alertdialog"
              aria-label="Confirm column removal"
              className="mb-3 p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <span className="text-red-800 dark:text-red-200">
                <strong>Confirm column removal:</strong>{' '}
                {pendingDropCols.details
                  .map(
                    (d) =>
                      `${d.label} (${d.count} ${d.count === 1 ? 'entry' : 'entries'})`
                  )
                  .join(', ')}{' '}
                {pendingDropCols.details.length === 1 ? 'contains' : 'contain'} entered data that will be removed.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => executeRemoveIndices(pendingDropCols.indices)}
                  className="px-3 py-1.5 font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white"
                >
                  Remove {pendingDropCols.indices.length === 1 ? 'Column' : 'Columns'}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingDropCols(null)}
                  className="px-3 py-1.5 font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="overflow-hidden divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl bg-[var(--bg-surface)] shadow-xs">
            {config.columns.map((col, idx) => {
              const colLabel = col.header.trim() || `Column ${idx + 1}`;
              return (
              <div
                key={col.id}
                data-column-card-index={idx}
                className={`p-4 sm:p-5 space-y-4 transition-colors ${
                  idx % 2 === 0
                    ? 'bg-[var(--bg-surface)]'
                    : 'bg-[var(--bg-surface-alt)]'
                }`}
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                  <div className="sm:col-span-4">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-medium text-[var(--text-secondary)]">
                        Column {idx + 1} Header
                      </label>
                      {col.header.trim() === '' && (
                        <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                          Header missing
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={col.header}
                      onChange={(e) => updateColumn(idx, { header: e.target.value })}
                      placeholder={`Enter header for Column ${idx + 1}`}
                      className={`w-full px-3 py-2 text-sm font-medium rounded-lg border bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                        col.header.trim() === ''
                          ? 'border-amber-500 ring-1 ring-amber-400/50'
                          : 'border-[var(--border-strong)]'
                      }`}
                    />
                  </div>

                  <div className="sm:col-span-6">
                    <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                      Input Mode
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                      {(
                        [
                          { id: 'standard', label: 'Standard' },
                          { id: 'sequential', label: 'Sequential' },
                          { id: 'suffix', label: 'Last Digits' },
                          { id: 'calculated', label: 'Calculated' },
                        ] as { id: ColumnMode; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => requestModeChange(idx, opt.id)}
                          className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            col.mode === opt.id
                              ? 'bg-[var(--bg-input)] text-[var(--text-primary)] shadow-sm'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="sm:col-span-2 flex items-center justify-end gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveColumn(idx, idx - 1)}
                      title={`Move ${colLabel} up`}
                      aria-label={`Move ${colLabel} up`}
                      className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-30 disabled:pointer-events-none transition-colors"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === config.columns.length - 1}
                      onClick={() => moveColumn(idx, idx + 1)}
                      title={`Move ${colLabel} down`}
                      aria-label={`Move ${colLabel} down`}
                      className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-30 disabled:pointer-events-none transition-colors"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={config.columns.length <= 1}
                      onClick={() => requestDropColumns([idx])}
                      title={`Delete ${colLabel}`}
                      aria-label={`Delete ${colLabel}`}
                      className="p-2 rounded-lg text-[var(--text-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-[var(--bg-subtle)] disabled:opacity-30 disabled:pointer-events-none transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {pendingModeChange && pendingModeChange.colId === col.id && (
                  <div
                    role="alertdialog"
                    aria-label={`Confirm mode change for ${pendingModeChange.colHeader}`}
                    className="p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-amber-950 dark:text-amber-100">
                      <strong>Confirm mode change:</strong> {pendingModeChange.explanation}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={confirmPendingModeChange}
                        className="px-3 py-1.5 font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white"
                      >
                        Apply Mode Change
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingModeChange(null)}
                        className="px-3 py-1.5 font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {col.mode === 'sequential' && (
                  <div className="pt-3 border-t border-[var(--border-subtle)] grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">
                        Prefix (optional)
                      </label>
                      <input
                        type="text"
                        value={col.seqPrefix}
                        onChange={(e) => updateColumn(idx, { seqPrefix: e.target.value })}
                        placeholder="None"
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">
                        Start Number
                      </label>
                      <input
                        type="number"
                        value={col.seqStart}
                        onChange={(e) =>
                          updateColumn(idx, { seqStart: parseInt(e.target.value || '0', 10) })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">
                        Step
                      </label>
                      <input
                        type="number"
                        value={col.seqStep}
                        onChange={(e) =>
                          updateColumn(idx, { seqStep: parseInt(e.target.value || '1', 10) })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1">
                        Min Digits (Pad)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={12}
                        value={col.seqPadLength}
                        onChange={(e) =>
                          updateColumn(idx, { seqPadLength: parseInt(e.target.value || '0', 10) })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-4 text-xs text-[var(--text-muted)] font-mono tabular-nums">
                      Preview: {generateSequentialValue(col, 0)}, {generateSequentialValue(col, 1)},{' '}
                      {generateSequentialValue(col, 2)}...
                    </div>
                  </div>
                )}

                {col.mode === 'suffix' && (
                  <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs text-[var(--text-secondary)] mb-1">
                          Fixed Prefix (auto-prepended)
                        </label>
                        <input
                          type="text"
                          value={col.suffixPrefix}
                          onChange={(e) => updateColumn(idx, { suffixPrefix: e.target.value })}
                          placeholder="e.g. 20260"
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[var(--text-secondary)] mb-1">
                          Last Digits Count
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={col.suffixDigits}
                          onChange={(e) =>
                            updateColumn(idx, {
                              suffixDigits: Math.max(1, Math.min(10, parseInt(e.target.value || '2', 10))),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="inline-flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={col.suffixZeroPad}
                            onChange={(e) => updateColumn(idx, { suffixZeroPad: e.target.checked })}
                            className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                          />
                          <span>Zero-pad to {col.suffixDigits} digits</span>
                        </label>
                        <label className="inline-flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={col.autoAdvanceOnDigits}
                            onChange={(e) =>
                              updateColumn(idx, { autoAdvanceOnDigits: e.target.checked })
                            }
                            className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                          />
                          <span>Auto-advance after {col.suffixDigits} digits typed</span>
                        </label>
                      </div>
                      <span className="font-mono tabular-nums text-[var(--text-muted)]">
                        Typing &ldquo;42&rdquo; → {combineSuffixValue(col, '42')}
                      </span>
                    </div>

                    <p className="text-[11px] text-[var(--text-muted)]">
                      Enter only the final digits during Fast Entry — the fixed prefix repeats automatically on every row (allowed keywords override the prefix).
                    </p>
                  </div>
                )}

                {col.mode === 'calculated' && (() => {
                  const calc = col.calculation ?? createDefaultCalculation();
                  const updateCalc = (patch: Partial<NonNullable<ColumnConfig['calculation']>>) => {
                    updateColumn(idx, { calculation: { ...calc, ...patch } });
                  };
                  const candidateSources = config.columns.filter((other) => other.id !== col.id);

                  return (
                    <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                        <div>
                          <label
                            htmlFor={`calc-op-${col.id}`}
                            className="block text-xs text-[var(--text-secondary)] mb-1"
                          >
                            Calculation Operation
                          </label>
                          <select
                            id={`calc-op-${col.id}`}
                            value={calc.operation}
                            onChange={(e) =>
                              updateCalc({ operation: e.target.value as CalculationOperation })
                            }
                            className="w-full px-2.5 py-1.5 text-xs rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                          >
                            <option value="sum">Sum of selected columns</option>
                            <option value="best_of">Best N of selected columns</option>
                            <option value="weighted_sum">Weighted sum</option>
                          </select>
                        </div>

                        {calc.operation === 'best_of' && (
                          <div>
                            <label
                              htmlFor={`calc-best-${col.id}`}
                              className="block text-xs text-[var(--text-secondary)] mb-1"
                            >
                              Best N Count
                            </label>
                            <input
                              id={`calc-best-${col.id}`}
                              type="number"
                              min={1}
                              max={Math.max(1, config.columns.length - 1)}
                              value={calc.bestCount ?? 2}
                              onChange={(e) =>
                                updateCalc({
                                  bestCount: Math.max(1, parseInt(e.target.value || '1', 10)),
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor={`calc-dec-${col.id}`}
                            className="block text-xs text-[var(--text-secondary)] mb-1"
                          >
                            Decimal Precision
                          </label>
                          <select
                            id={`calc-dec-${col.id}`}
                            value={calc.decimalPlaces === null || calc.decimalPlaces === undefined ? 'auto' : String(calc.decimalPlaces)}
                            onChange={(e) =>
                              updateCalc({
                                decimalPlaces:
                                  e.target.value === 'auto' ? null : parseInt(e.target.value, 10),
                              })
                            }
                            className="w-full px-2.5 py-1.5 text-xs rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                          >
                            <option value="auto">Auto (clean decimals)</option>
                            <option value="0">0 decimal places</option>
                            <option value="1">1 decimal place</option>
                            <option value="2">2 decimal places</option>
                            <option value="3">3 decimal places</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-xs text-[var(--text-secondary)]">
                          Source Columns ({calc.sourceColIds.length} selected · blank cells ignored)
                        </span>
                        {candidateSources.length === 0 ? (
                          <p className="text-xs text-amber-700 dark:text-amber-400">
                            Add at least one other column to select calculation sources.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {candidateSources.map((src) => {
                              const srcIdx = config.columns.findIndex((c) => c.id === src.id);
                              const srcLabel = src.header.trim() || `Column ${srcIdx + 1}`;
                              const checked = calc.sourceColIds.includes(src.id);
                              const wouldCycle =
                                !checked && wouldCreateCalculationCycle(config.columns, col.id, src.id);
                              const weightVal = calc.weights?.[src.id] ?? 1;

                              return (
                                <div
                                  key={src.id}
                                  className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                                    wouldCycle
                                      ? 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] opacity-60'
                                      : checked
                                        ? 'border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-[var(--text-primary)]'
                                        : 'border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-secondary)]'
                                  }`}
                                >
                                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      disabled={wouldCycle}
                                      checked={checked}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          if (wouldCreateCalculationCycle(config.columns, col.id, src.id)) {
                                            return;
                                          }
                                          const nextIds = [...calc.sourceColIds, src.id];
                                          const nextWeights = {
                                            ...(calc.weights ?? {}),
                                            ...(calc.weights?.[src.id] === undefined ? { [src.id]: 1 } : {}),
                                          };
                                          updateCalc({ sourceColIds: nextIds, weights: nextWeights });
                                        } else {
                                          updateCalc({
                                            sourceColIds: calc.sourceColIds.filter((id) => id !== src.id),
                                          });
                                        }
                                      }}
                                      className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                                    />
                                    <span>{srcLabel}</span>
                                    {wouldCycle && (
                                      <span className="text-[10px] text-amber-700 dark:text-amber-400">
                                        (Circular)
                                      </span>
                                    )}
                                  </label>

                                  {checked && calc.operation === 'weighted_sum' && (
                                    <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                                      <span>×</span>
                                      <input
                                        type="number"
                                        step="any"
                                        aria-label={`Weight for ${srcLabel}`}
                                        value={Number.isFinite(weightVal) ? weightVal : 1}
                                        onChange={(e) => {
                                          const parsed = parseFloat(e.target.value);
                                          updateCalc({
                                            weights: {
                                              ...(calc.weights ?? {}),
                                              [src.id]: Number.isFinite(parsed) ? parsed : 0,
                                            },
                                          });
                                        }}
                                        className="w-14 px-1.5 py-0.5 text-xs font-mono tabular-nums rounded border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)]"
                                      />
                                    </label>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="text-xs text-[var(--text-muted)]">
                        {describeCalculationSummary(col, config.columns)} ·{' '}
                        {calc.operation === 'best_of'
                          ? 'Sums the top N numeric scores'
                          : calc.operation === 'weighted_sum'
                            ? 'Multiplies each source by its weight'
                            : 'Adds all selected numeric scores'}{' '}
                        · Read-only during entry; non-numeric keywords require numeric mapping under source column validation or raise an error.
                      </div>
                    </div>
                  );
                })()}

                {/* Column Verification & Validation Options */}
                {col.mode !== 'calculated' && (
                <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isIdentifierColumn(col)}
                        onChange={(e) => updateColumn(idx, { isIdentifier: e.target.checked })}
                        className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                      />
                      <span>Student ID / Identifier column</span>
                    </label>

                    <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(col.required)}
                        onChange={(e) => updateColumn(idx, { required: e.target.checked })}
                        className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                      />
                      <span>Required (flag missing values)</span>
                    </label>

                    <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(col.validation?.enabled)}
                        onChange={(e) => {
                          const current: ColumnValidation = col.validation ?? {
                            enabled: false,
                            min: '',
                            max: '',
                            integerOnly: false,
                            blockInvalidAdvance: true,
                            allowedKeywords: [],
                          };
                          updateColumn(idx, {
                            validation: { ...current, enabled: e.target.checked },
                          });
                        }}
                        className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                      />
                      <span>Enable input validation (e.g. min / max range)</span>
                    </label>
                  </div>

                  {col.validation?.enabled && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
                        <div>
                          <label className="block text-xs text-[var(--text-secondary)] mb-1">
                            Min Value (optional)
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={col.validation.min}
                            onChange={(e) =>
                              updateColumn(idx, {
                                validation: { ...col.validation!, min: e.target.value },
                              })
                            }
                            placeholder="e.g. 0 or 1"
                            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[var(--text-secondary)] mb-1">
                            Max Value (optional)
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={col.validation.max}
                            onChange={(e) =>
                              updateColumn(idx, {
                                validation: { ...col.validation!, max: e.target.value },
                              })
                            }
                            placeholder="e.g. 20 or 120"
                            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                          />
                        </div>
                        <label className="inline-flex items-center gap-2 py-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={col.validation.integerOnly}
                            onChange={(e) =>
                              updateColumn(idx, {
                                validation: { ...col.validation!, integerOnly: e.target.checked },
                              })
                            }
                            className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                          />
                          <span>Whole numbers</span>
                        </label>
                        <label className="inline-flex items-center gap-2 py-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={col.validation.blockInvalidAdvance}
                            onChange={(e) =>
                              updateColumn(idx, {
                                validation: {
                                  ...col.validation!,
                                  blockInvalidAdvance: e.target.checked,
                                },
                              })
                            }
                            className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                          />
                          <span>Block Enter if invalid</span>
                        </label>
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                          <label className="block text-xs text-[var(--text-secondary)]">
                            Allowed Text Keywords (comma-separated, optional)
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const defaults = ['Absent', 'Cancelled', 'Expelled'];
                              const reconciledKeypad = reconcileKeypadKeywords(
                                defaults,
                                col.validation!.keypadKeywords
                              );
                              const { keypadKeywords: _prevKp, ...restValidation } = col.validation!;
                              setKeywordDrafts((prev) => ({
                                ...prev,
                                [col.id]: defaults.join(', '),
                              }));
                              updateColumn(idx, {
                                validation: {
                                  ...restValidation,
                                  allowedKeywords: defaults,
                                  keywordValues: pruneKeywordValues(
                                    col.validation!.keywordValues,
                                    defaults
                                  ),
                                  ...(reconciledKeypad.length > 0
                                    ? { keypadKeywords: reconciledKeypad }
                                    : {}),
                                },
                              });
                            }}
                            className="text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline"
                          >
                            + Absent, Cancelled, Expelled
                          </button>
                        </div>
                        <input
                          type="text"
                          value={
                            keywordDrafts[col.id] ??
                            (col.validation.allowedKeywords?.join(', ') ?? '')
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            const nextKeywords = parseKeywords(raw);
                            const reconciledKeypad = reconcileKeypadKeywords(
                              nextKeywords,
                              col.validation!.keypadKeywords
                            );
                            const { keypadKeywords: _prevKp, ...restValidation } = col.validation!;
                            setKeywordDrafts((prev) => ({ ...prev, [col.id]: raw }));
                            updateColumn(idx, {
                              validation: {
                                ...restValidation,
                                allowedKeywords: nextKeywords,
                                keywordValues: pruneKeywordValues(
                                  col.validation!.keywordValues,
                                  nextKeywords
                                ),
                                ...(reconciledKeypad.length > 0
                                  ? { keypadKeywords: reconciledKeypad }
                                  : {}),
                              },
                            });
                          }}
                          placeholder="e.g. Absent, Cancelled, Expelled"
                          className="w-full px-2.5 py-1.5 text-xs rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />

                        {(() => {
                          const uniqueKeywords = getUniqueKeywords(
                            col.validation.allowedKeywords ?? []
                          );
                          if (uniqueKeywords.length === 0) return null;
                          const selectedKeypad = reconcileKeypadKeywords(
                            uniqueKeywords,
                            col.validation.keypadKeywords
                          );
                          const selectedLower = new Set(
                            selectedKeypad.map((k) => k.toLowerCase())
                          );

                          const setKeypadSelection = (nextSelected: string[]) => {
                            const reconciled = reconcileKeypadKeywords(uniqueKeywords, nextSelected);
                            const { keypadKeywords: _prevKp, ...restValidation } = col.validation!;
                            updateColumn(idx, {
                              validation: {
                                ...restValidation,
                                ...(reconciled.length > 0 ? { keypadKeywords: reconciled } : {}),
                              },
                            });
                          };

                          return (
                            <div
                              role="group"
                              aria-label={`Fast Entry keypad keywords for ${colLabel}`}
                              className="mt-2.5 space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] text-[var(--text-muted)]">
                                  Show on Fast Entry keypad (checked keywords appear as 1-tap buttons in Numpad &amp; ABC modes)
                                </span>
                                <div className="flex items-center gap-2 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() => setKeypadSelection(uniqueKeywords)}
                                    className="font-medium text-blue-700 dark:text-blue-400 hover:underline"
                                  >
                                    Select all
                                  </button>
                                  <span aria-hidden="true" className="text-[var(--text-muted)]">
                                    ·
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setKeypadSelection([])}
                                    className="font-medium text-[var(--text-secondary)] hover:underline"
                                  >
                                    Clear
                                  </button>
                                </div>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {uniqueKeywords.map((kw) => {
                                  const normKey = kw.toLowerCase();
                                  const checked = selectedLower.has(normKey);
                                  return (
                                    <label
                                      key={normKey}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition-colors ${
                                        checked
                                          ? 'border-blue-400 dark:border-blue-700 bg-blue-50/75 dark:bg-blue-950/35 text-[var(--text-primary)] font-medium'
                                          : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setKeypadSelection([...selectedKeypad, kw]);
                                          } else {
                                            setKeypadSelection(
                                              selectedKeypad.filter(
                                                (existingKw) =>
                                                  existingKw.toLowerCase() !== normKey
                                              )
                                            );
                                          }
                                        }}
                                        className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                                      />
                                      <span>{kw}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })()}

                        {(() => {
                          const mappableKeywords = getUniqueNonNumericKeywords(
                            col.validation.allowedKeywords ?? []
                          );
                          if (mappableKeywords.length === 0) return null;
                          return (
                            <div className="mt-2.5 space-y-1.5">
                              <span className="block text-[11px] text-[var(--text-muted)]">
                                Numeric value for calculations (optional · leave blank to flag an error)
                              </span>
                              <div className="flex flex-wrap gap-2">
                                {mappableKeywords.map((kw) => {
                                  const normKey = kw.toLowerCase();
                                  const mappedVal = col.validation?.keywordValues?.[normKey];
                                  return (
                                    <label
                                      key={normKey}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] text-xs text-[var(--text-primary)]"
                                    >
                                      <span className="font-medium">{kw}</span>
                                      <span aria-hidden="true" className="text-[var(--text-muted)]">
                                        →
                                      </span>
                                      <input
                                        type="number"
                                        step="any"
                                        aria-label={`Numeric value for ${col.header.trim() || `Column ${idx + 1}`} keyword ${kw}`}
                                        value={
                                          typeof mappedVal === 'number' && Number.isFinite(mappedVal)
                                            ? mappedVal
                                            : ''
                                        }
                                        onChange={(e) => {
                                          const rawVal = e.target.value.trim();
                                          const nextMap = { ...(col.validation?.keywordValues ?? {}) };
                                          if (rawVal === '') {
                                            delete nextMap[normKey];
                                          } else {
                                            const parsed = Number(rawVal);
                                            if (Number.isFinite(parsed)) {
                                              nextMap[normKey] = parsed;
                                            }
                                          }
                                          updateColumn(idx, {
                                            validation: {
                                              ...col.validation!,
                                              keywordValues:
                                                Object.keys(nextMap).length > 0 ? nextMap : undefined,
                                            },
                                          });
                                        }}
                                        placeholder="Unset"
                                        className="w-16 px-1.5 py-0.5 text-xs font-mono tabular-nums rounded border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)]"
                                      />
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  )}
                </div>
                )}
              </div>
              );
            })}
          </div>
        </section>

        {/* Row Headers & Navigation Behavior */}
        <section className="space-y-4">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Row Headers &amp; Entry Preferences
          </h2>

          <div
            data-row-headers-section="true"
            className="p-5 rounded-xl border border-[var(--border-rowhdr)] bg-[var(--bg-surface-rowhdr)] space-y-5 shadow-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="initial-rows"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Initial Number of Rows
                </label>
                <input
                  id="initial-rows"
                  type="number"
                  min={1}
                  max={2000}
                  value={config.initialRowCount}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      initialRowCount: Math.max(1, parseInt(e.target.value || '1', 10)),
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-2">
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Row Header Style
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-strong)]">
                  <button
                    type="button"
                    onClick={() => setConfig({ ...config, rowHeaderMode: 'auto' })}
                    className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors ${
                      config.rowHeaderMode === 'auto'
                        ? 'bg-[var(--bg-input)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Auto Numbered (SL No. 1, 2...)
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfig({ ...config, rowHeaderMode: 'custom' })}
                    className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors ${
                      config.rowHeaderMode === 'custom'
                        ? 'bg-[var(--bg-input)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Custom Row Headers List
                  </button>
                </div>
              </div>
            </div>

            {config.rowHeaderMode === 'auto' ? (
              <div>
                <label
                  htmlFor="row-prefix"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Row Header Label Prefix
                </label>
                <input
                  id="row-prefix"
                  type="text"
                  value={config.rowHeaderPrefix}
                  onChange={(e) => setConfig({ ...config, rowHeaderPrefix: e.target.value })}
                  placeholder="SL No."
                  className="w-full sm:w-64 px-3 py-2 text-sm rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            ) : (
              <div>
                <label
                  htmlFor="custom-row-headers"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Paste or Enter Row Headers (one per line)
                </label>
                <textarea
                  id="custom-row-headers"
                  rows={4}
                  value={customHeadersText}
                  onChange={(e) => setCustomHeadersText(e.target.value)}
                  placeholder={'2106001 - Alice\n2106002 - Bob\n2106003 - Carol'}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}

            <div className="pt-3 border-t border-[var(--border-rowhdr)] flex flex-col gap-2.5 text-sm">
              <label className="inline-flex items-center gap-2.5 text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.skipSequentialInEntry}
                  onChange={(e) =>
                    setConfig({ ...config, skipSequentialInEntry: e.target.checked })
                  }
                  className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                />
                <span>Skip auto-sequential columns during fast entry (jump straight to score cells)</span>
              </label>

              <label className="inline-flex items-center gap-2.5 text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.includeRowHeaderInExport}
                  onChange={(e) =>
                    setConfig({ ...config, includeRowHeaderInExport: e.target.checked })
                  }
                  className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                />
                <span>Include row headers as first column in CSV / Excel exports</span>
              </label>

              {(hasEnteredScores || sheetHasUserData || session.setupCompleted) &&
                config.columns.some((c) => c.mode === 'sequential') && (
                  <div className="space-y-2">
                    <label className="inline-flex items-center gap-2.5 text-[var(--text-primary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={forceRefill}
                        onChange={(e) => handleForceRefillToggle(e.target.checked)}
                        className="rounded border-[var(--border-strong)] text-blue-600 focus:ring-blue-600"
                      />
                      <span>Re-populate sequential columns from start number</span>
                    </label>

                    {pendingRefillConfirm && (
                      <div
                        role="alertdialog"
                        aria-label="Confirm sequential overwrite"
                        className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <span className="text-red-800 dark:text-red-200">
                          <strong>Confirm sequential overwrite:</strong> Re-populating from the start number will overwrite existing values in{' '}
                          {pendingRefillConfirm.affectedCols
                            .map(
                              (c) =>
                                `${c.header} (${c.count} ${c.count === 1 ? 'entry' : 'entries'})`
                            )
                            .join(', ')}
                          .
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setForceRefill(true);
                              setPendingRefillConfirm(null);
                            }}
                            className="px-3 py-1.5 font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white"
                          >
                            Overwrite with Sequence
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingRefillConfirm(null)}
                            className="px-3 py-1.5 font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
            </div>
          </div>
        </section>

        {/* Submit & Reset */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <div>
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-muted)] hover:text-red-600 dark:hover:text-red-400 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear all entered data</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-red-600 dark:text-red-400 font-medium">
                  Erase all rows in this sheet?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onResetAllData();
                    setConfirmReset(false);
                  }}
                  className="px-2.5 py-1 text-xs font-semibold rounded bg-red-600 text-white hover:bg-red-700"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2.5 py-1 text-xs font-medium rounded border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            <span>{session.setupCompleted ? 'Apply & Resume Entry' : 'Start Fast Entry'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </form>
    </main>
  );
}
