import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Minus, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { ColumnConfig, ColumnMode, ColumnValidation, SheetConfig, SheetSession } from '../types';
import {
  columnHasEnteredData,
  combineSuffixValue,
  createDefaultColumn,
  generateSequentialValue,
  makeId,
} from '../utils/seqAndSuffix';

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
  const [forceRefill, setForceRefill] = useState<boolean>(!session.setupCompleted);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pendingDropCols, setPendingDropCols] = useState<{
    indices: number[];
    labels: string[];
  } | null>(null);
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

  const hasEnteredScores = session.rows.some((row) =>
    row.some((val, cIdx) => {
      if (session.config.columns[cIdx]?.mode === 'sequential') return false;
      return val.trim() !== '';
    })
  );

  function executeRemoveIndices(indicesToRemove: number[]) {
    const dropSet = new Set(indicesToRemove);
    setConfig((prev) => {
      const remaining = prev.columns.filter((_, i) => !dropSet.has(i));
      const nextCols = remaining.length > 0 ? remaining : [prev.columns[0]];
      setColCountText(String(nextCols.length));
      return { ...prev, columns: nextCols };
    });
    setPendingDropCols(null);
  }

  function requestDropColumns(indices: number[]) {
    const dataCols = indices.filter((idx) => {
      const col = config.columns[idx];
      if (!col) return false;
      const origIdx = session.config.columns.findIndex((c) => c.id === col.id);
      return origIdx >= 0 && columnHasEnteredData(session, origIdx);
    });

    if (dataCols.length > 0) {
      setPendingDropCols({
        indices,
        labels: dataCols.map((idx) => config.columns[idx]?.header.trim() || `Column ${idx + 1}`),
      });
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

  function applyPreset(preset: 'id-score' | 'seq-multi' | 'suffix-score') {
    if (preset === 'id-score') {
      setColCountText('2');
      setConfig((prev) => ({
        ...prev,
        columns: [
          createDefaultColumn(0, {
            id: makeId(),
            header: 'Student ID',
            mode: 'sequential',
            seqPrefix: '2106',
            seqStart: 1,
            seqStep: 1,
            seqPadLength: 3,
          }),
          createDefaultColumn(1, { id: makeId(), header: 'Score', mode: 'standard' }),
        ],
        skipSequentialInEntry: true,
      }));
      setForceRefill(true);
    } else if (preset === 'seq-multi') {
      setColCountText('5');
      setConfig((prev) => ({
        ...prev,
        columns: [
          createDefaultColumn(0, {
            id: makeId(),
            header: 'Student ID',
            mode: 'sequential',
            seqPrefix: '2106',
            seqStart: 1,
            seqStep: 1,
            seqPadLength: 3,
          }),
          createDefaultColumn(1, { id: makeId(), header: 'Q1', mode: 'standard' }),
          createDefaultColumn(2, { id: makeId(), header: 'Q2', mode: 'standard' }),
          createDefaultColumn(3, { id: makeId(), header: 'Q3', mode: 'standard' }),
          createDefaultColumn(4, { id: makeId(), header: 'Q4', mode: 'standard' }),
        ],
        skipSequentialInEntry: true,
      }));
      setForceRefill(true);
    } else if (preset === 'suffix-score') {
      setColCountText('2');
      setConfig((prev) => ({
        ...prev,
        columns: [
          createDefaultColumn(0, {
            id: makeId(),
            header: 'Student ID',
            mode: 'suffix',
            suffixPrefix: '20260',
            suffixDigits: 3,
            suffixZeroPad: true,
            autoAdvanceOnDigits: false,
          }),
          createDefaultColumn(1, { id: makeId(), header: 'Score', mode: 'standard' }),
        ],
        skipSequentialInEntry: true,
      }));
    }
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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Sheet Setup
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Configure columns, sequential prefilling, last-digit entry, and row headers before entering scores.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onApplySetup(buildFinalConfig(), forceRefill, true)}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl shadow-sm transition-colors whitespace-nowrap shrink-0"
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
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Preset: ID + Score
          </button>
          <button
            type="button"
            onClick={() => applyPreset('seq-multi')}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Preset: ID + Q1–Q4
          </button>
          <button
            type="button"
            onClick={() => applyPreset('suffix-score')}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Preset: Last-Digits ID
          </button>
        </div>

        {onTriggerImport && (
          <button
            type="button"
            onClick={onTriggerImport}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-900/50 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV / Excel</span>
          </button>
        )}
      </div>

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
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2"
            >
              Exam / Batch Name
            </label>
            <input
              id="sheet-name"
              type="text"
              value={config.name}
              onChange={(e) => setConfig({ ...config, name: e.target.value })}
              placeholder="e.g. PHY201 Midterm Scripts"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
            />
          </div>

          <div>
            <label
              htmlFor="column-count"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2"
            >
              Number of Columns
            </label>
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => setColumnCount(config.columns.length - 1)}
                aria-label="Decrease columns"
                className="p-2.5 rounded-l-lg border border-r-0 border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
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
                className="w-full text-center font-mono tabular-nums py-2 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="button"
                onClick={() => setColumnCount(config.columns.length + 1)}
                aria-label="Increase columns"
                className="p-2.5 rounded-r-lg border border-l-0 border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* Columns Configuration */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Column Headers & Entry Rules
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {config.columns.length} {config.columns.length === 1 ? 'column' : 'columns'} configured
            </span>
          </div>

          {pendingDropCols && (
            <div className="mb-3 p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-red-800 dark:text-red-200">
                <strong>Confirm column removal:</strong>{' '}
                {pendingDropCols.labels.join(', ')} {pendingDropCols.labels.length === 1 ? 'contains' : 'contain'} entered data that will be removed.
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
                  className="px-3 py-1.5 font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
            {config.columns.map((col, idx) => (
              <div key={col.id} className="p-4 sm:p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                  <div className="sm:col-span-5">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                        Column {idx + 1} Header
                      </label>
                      {col.header.trim() === '' && (
                        <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          Header missing
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={col.header}
                      onChange={(e) => updateColumn(idx, { header: e.target.value })}
                      placeholder={`Enter header for Column ${idx + 1}`}
                      className={`w-full px-3 py-2 text-sm font-medium rounded-lg border bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                        col.header.trim() === ''
                          ? 'border-amber-400 dark:border-amber-500 ring-1 ring-amber-400/50'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    />
                  </div>

                  <div className="sm:col-span-6">
                    <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Input Mode
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                      {(
                        [
                          { id: 'standard', label: 'Standard' },
                          { id: 'sequential', label: 'Sequential' },
                          { id: 'suffix', label: 'Last Digits' },
                        ] as { id: ColumnMode; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateColumn(idx, { mode: opt.id })}
                          className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            col.mode === opt.id
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      disabled={config.columns.length <= 1}
                      onClick={() => requestDropColumns([idx])}
                      title={`Delete ${col.header.trim() || `Column ${idx + 1}`}`}
                      aria-label={`Delete ${col.header.trim() || `Column ${idx + 1}`}`}
                      className="p-2 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {col.mode === 'sequential' && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                        Prefix (optional)
                      </label>
                      <input
                        type="text"
                        value={col.seqPrefix}
                        onChange={(e) => updateColumn(idx, { seqPrefix: e.target.value })}
                        placeholder="None"
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                        Start Number
                      </label>
                      <input
                        type="number"
                        value={col.seqStart}
                        onChange={(e) =>
                          updateColumn(idx, { seqStart: parseInt(e.target.value || '0', 10) })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                        Step
                      </label>
                      <input
                        type="number"
                        value={col.seqStep}
                        onChange={(e) =>
                          updateColumn(idx, { seqStep: parseInt(e.target.value || '1', 10) })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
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
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-4 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Preview: {generateSequentialValue(col, 0)}, {generateSequentialValue(col, 1)},{' '}
                      {generateSequentialValue(col, 2)}...
                    </div>
                  </div>
                )}

                {col.mode === 'suffix' && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                          Fixed Prefix (auto-prepended)
                        </label>
                        <input
                          type="text"
                          value={col.suffixPrefix}
                          onChange={(e) => updateColumn(idx, { suffixPrefix: e.target.value })}
                          placeholder="e.g. 20260"
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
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
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={col.suffixZeroPad}
                            onChange={(e) => updateColumn(idx, { suffixZeroPad: e.target.checked })}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <span>Zero-pad to {col.suffixDigits} digits</span>
                        </label>
                        <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={col.autoAdvanceOnDigits}
                            onChange={(e) =>
                              updateColumn(idx, { autoAdvanceOnDigits: e.target.checked })
                            }
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <span>Auto-advance after {col.suffixDigits} digits typed</span>
                        </label>
                      </div>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Typing &ldquo;42&rdquo; → {combineSuffixValue(col, '42')}
                      </span>
                    </div>
                  </div>
                )}

                {/* Optional Per-Column Validation */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-3">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400 cursor-pointer">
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
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>Enable input validation (e.g. min / max range)</span>
                  </label>

                  {col.validation?.enabled && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
                        <div>
                          <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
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
                            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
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
                            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <label className="inline-flex items-center gap-2 py-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={col.validation.integerOnly}
                            onChange={(e) =>
                              updateColumn(idx, {
                                validation: { ...col.validation!, integerOnly: e.target.checked },
                              })
                            }
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <span>Whole numbers</span>
                        </label>
                        <label className="inline-flex items-center gap-2 py-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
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
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <span>Block Enter if invalid</span>
                        </label>
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                          <label className="block text-xs text-slate-500 dark:text-slate-400">
                            Allowed Text Keywords (comma-separated, optional)
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const defaults = ['Absent', 'Cancelled', 'Expelled'];
                              setKeywordDrafts((prev) => ({
                                ...prev,
                                [col.id]: defaults.join(', '),
                              }));
                              updateColumn(idx, {
                                validation: { ...col.validation!, allowedKeywords: defaults },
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
                            setKeywordDrafts((prev) => ({ ...prev, [col.id]: raw }));
                            updateColumn(idx, {
                              validation: {
                                ...col.validation!,
                                allowedKeywords: parseKeywords(raw),
                              },
                            });
                          }}
                          placeholder="e.g. Absent, Cancelled, Expelled"
                          className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Row Headers & Navigation Behavior */}
        <section className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Row Headers & Entry Preferences
          </h2>

          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="initial-rows"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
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
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-2">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Row Header Style
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setConfig({ ...config, rowHeaderMode: 'auto' })}
                    className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors ${
                      config.rowHeaderMode === 'auto'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Auto Numbered (SL No. 1, 2...)
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfig({ ...config, rowHeaderMode: 'custom' })}
                    className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors ${
                      config.rowHeaderMode === 'custom'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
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
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  Row Header Label Prefix
                </label>
                <input
                  id="row-prefix"
                  type="text"
                  value={config.rowHeaderPrefix}
                  onChange={(e) => setConfig({ ...config, rowHeaderPrefix: e.target.value })}
                  placeholder="SL No."
                  className="w-full sm:w-64 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            ) : (
              <div>
                <label
                  htmlFor="custom-row-headers"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  Paste or Enter Row Headers (one per line)
                </label>
                <textarea
                  id="custom-row-headers"
                  rows={4}
                  value={customHeadersText}
                  onChange={(e) => setCustomHeadersText(e.target.value)}
                  placeholder={'2106001 - Alice\n2106002 - Bob\n2106003 - Carol'}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2.5 text-sm">
              <label className="inline-flex items-center gap-2.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.skipSequentialInEntry}
                  onChange={(e) =>
                    setConfig({ ...config, skipSequentialInEntry: e.target.checked })
                  }
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>Skip auto-sequential columns during fast entry (jump straight to score cells)</span>
              </label>

              <label className="inline-flex items-center gap-2.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.includeRowHeaderInExport}
                  onChange={(e) =>
                    setConfig({ ...config, includeRowHeaderInExport: e.target.checked })
                  }
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>Include row headers as first column in CSV / Excel exports</span>
              </label>

              {hasEnteredScores && (
                <label className="inline-flex items-center gap-2.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={forceRefill}
                    onChange={(e) => setForceRefill(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                  <span>Re-populate sequential columns from start number</span>
                </label>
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
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors"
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
                  className="px-2.5 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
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
