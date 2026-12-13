import { useEffect, useState } from 'react';
import { AlertTriangle, FileSpreadsheet, Info, Upload, X } from 'lucide-react';
import {
  collectSheetWarnings,
  findDuplicateHeaders,
  ParsedImportWorkbook,
  ParsedSheetTable,
} from '../utils/importData';

export interface CurrentSheetSummary {
  name: string;
  columnCount: number;
  rowCount: number;
  enteredCellCount: number;
}

interface ImportModalProps {
  open: boolean;
  loading?: boolean;
  workbook: ParsedImportWorkbook | null;
  error: string | null;
  hasExistingData: boolean;
  currentSheetInfo?: CurrentSheetSummary;
  onChooseFile: () => void;
  onConfirm: (params: {
    table: ParsedSheetTable;
    headerRowIndex: number | null;
    hasHeaderRow: boolean;
    includeDataRows: boolean;
    importAsNewSheet: boolean;
  }) => void;
  onClose: () => void;
}

export function ImportModal({
  open,
  loading = false,
  workbook,
  error,
  hasExistingData,
  currentSheetInfo,
  onChooseFile,
  onConfirm,
  onClose,
}: ImportModalProps) {
  const [sheetIdx, setSheetIdx] = useState(0);
  const [headerRowIndex, setHeaderRowIndex] = useState<number | null>(0);
  const [importAsNewSheet, setImportAsNewSheet] = useState(hasExistingData);
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);

  const activeTable = workbook?.sheets[sheetIdx] ?? workbook?.sheets[0];

  useEffect(() => {
    if (!open) return;
    setSheetIdx(0);
    setImportAsNewSheet(hasExistingData);
    setReplaceConfirmed(false);
    if (workbook?.sheets[0]) {
      setHeaderRowIndex(workbook.sheets[0].suggestedHasHeader ? 0 : null);
    }
  }, [open, workbook, hasExistingData]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const totalRows = activeTable?.rows.length ?? 0;
  const colCount = activeTable?.rows[0]?.length ?? 0;
  const validHeaderRowIndex =
    headerRowIndex !== null && headerRowIndex >= 0 && headerRowIndex < totalRows
      ? headerRowIndex
      : null;

  const dataRows = activeTable
    ? validHeaderRowIndex !== null
      ? activeTable.rows.slice(validHeaderRowIndex + 1)
      : activeTable.rows
    : [];
  const dataRowCount = dataRows.length;

  const previewHeaders = activeTable
    ? Array.from({ length: colCount }, (_, c) =>
        validHeaderRowIndex !== null ? activeTable.rows[validHeaderRowIndex]?.[c]?.trim() ?? '' : ''
      )
    : [];

  const missingHeaderCount = previewHeaders.filter((h) => h === '').length;
  const duplicateHeaders = findDuplicateHeaders(previewHeaders);
  const duplicateLowerSet = new Set(duplicateHeaders.map((d) => d.header.toLowerCase()));
  const previewRows = dataRows.slice(0, 5);

  const suggestedHeaderIndex = activeTable?.suggestedHasHeader ? 0 : null;
  const isUsingSuggestedHeader = validHeaderRowIndex === suggestedHeaderIndex;
  const maxSelectableHeaderRow = Math.min(totalRows, 10);

  const warnings = activeTable
    ? collectSheetWarnings(
        activeTable,
        validHeaderRowIndex,
        duplicateHeaders,
        missingHeaderCount,
        workbook?.skippedEmptySheets ?? []
      )
    : [];

  const formulaCachedCount = activeTable?.diagnostics?.formulaCachedCount ?? 0;
  const requiresReplaceAck = hasExistingData && !importAsNewSheet;
  const confirmDisabled = requiresReplaceAck && !replaceConfirmed;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2
              id="import-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              Import CSV / TSV / Excel File
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
          {loading ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                Reading spreadsheet locally...
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All parsing runs offline inside your browser. No file leaves this computer.
              </p>
            </div>
          ) : error ? (
            <div
              role="alert"
              className="p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300 space-y-3"
            >
              <p>{error}</p>
              <button
                type="button"
                onClick={onChooseFile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-100/60 dark:hover:bg-red-900/30"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Choose another file</span>
              </button>
            </div>
          ) : workbook && activeTable ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {workbook.fileName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    Worksheet: <span className="font-medium text-slate-700 dark:text-slate-300">{activeTable.sheetName}</span> · {colCount} {colCount === 1 ? 'column' : 'columns'} · {totalRows}{' '}
                    {totalRows === 1 ? 'row' : 'rows'} detected
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {workbook.sheets.length > 1 && (
                    <select
                      aria-label="Select worksheet"
                      value={sheetIdx}
                      onChange={(e) => {
                        const nextIdx = parseInt(e.target.value, 10);
                        setSheetIdx(nextIdx);
                        setReplaceConfirmed(false);
                        const nextTable = workbook.sheets[nextIdx];
                        if (nextTable) {
                          setHeaderRowIndex(nextTable.suggestedHasHeader ? 0 : null);
                        }
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
                    >
                      {workbook.sheets.map((s, idx) => (
                        <option key={`${s.sheetName}-${idx}`} value={idx}>
                          Sheet: {s.sheetName}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={onChooseFile}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Change file</span>
                  </button>
                </div>
              </div>

              {/* Header row choice & destination */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label
                      htmlFor="import-header-row-select"
                      className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200"
                    >
                      Header row:
                    </label>
                    <select
                      id="import-header-row-select"
                      aria-label="Header row"
                      value={validHeaderRowIndex === null ? 'none' : String(validHeaderRowIndex)}
                      onChange={(e) => {
                        const v = e.target.value;
                        setHeaderRowIndex(v === 'none' ? null : parseInt(v, 10));
                      }}
                      className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                    >
                      <option value="none">
                        No header row (all rows are data){suggestedHeaderIndex === null ? ' · Suggested' : ''}
                      </option>
                      {Array.from({ length: maxSelectableHeaderRow }, (_, idx) => (
                        <option key={idx} value={String(idx)}>
                          Row {idx + 1}{idx === 0 ? ' (first row)' : ''}
                          {suggestedHeaderIndex === idx ? ' · Suggested' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {hasExistingData && (
                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setImportAsNewSheet(true);
                          setReplaceConfirmed(false);
                        }}
                        className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                          importAsNewSheet
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        New sheet
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setImportAsNewSheet(false);
                          setReplaceConfirmed(false);
                        }}
                        className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                          !importAsNewSheet
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Replace current
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                  <span>
                    Auto-detected suggestion:{' '}
                    <strong className="text-slate-800 dark:text-slate-200">
                      {activeTable.suggestedHasHeader
                        ? 'Row 1 looks like column headers'
                        : 'No header row (Row 1 contains numeric data)'}
                    </strong>
                    {!isUsingSuggestedHeader ? ' · Overridden manually' : ''}
                  </span>
                  {!isUsingSuggestedHeader && (
                    <button
                      type="button"
                      onClick={() => setHeaderRowIndex(suggestedHeaderIndex)}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                    >
                      Reset to suggestion
                    </button>
                  )}
                </div>
              </div>

              {/* Warnings & diagnostics (formulas, errors, merges, duplicates, blank headers/rows/cols) */}
              {warnings.length > 0 && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-800 dark:text-amber-300"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <ul className="space-y-1 list-disc list-inside">
                    {warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {formulaCachedCount > 0 && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 text-[11px] text-slate-600 dark:text-slate-400">
                  <Info className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                  <span>
                    Importing cached calculated values for {formulaCachedCount} formula{' '}
                    {formulaCachedCount === 1 ? 'cell' : 'cells'} (formula expressions themselves are never imported).
                  </span>
                </div>
              )}

              {/* Preview Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70">
                      <th className="py-2 px-2.5 text-slate-400 font-mono w-10">#</th>
                      {previewHeaders.map((h, cIdx) => {
                        const isDup = h !== '' && duplicateLowerSet.has(h.toLowerCase());
                        return (
                          <th key={cIdx} className="py-2 px-2.5 whitespace-nowrap">
                            {h ? (
                              <span
                                className={`font-semibold ${
                                  isDup
                                    ? 'text-amber-700 dark:text-amber-300 underline decoration-dotted'
                                    : 'text-slate-800 dark:text-slate-100'
                                }`}
                              >
                                {h}
                                {isDup ? ' (duplicate)' : ''}
                              </span>
                            ) : (
                              <span className="italic font-medium text-amber-600 dark:text-amber-400">
                                Missing header {cIdx + 1}
                              </span>
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono-tabular">
                    {previewRows.length > 0 ? (
                      previewRows.map((row, rIdx) => {
                        const isBlankRow = row.every((cell) => cell === '');
                        return (
                          <tr
                            key={rIdx}
                            className={`text-slate-700 dark:text-slate-300 ${
                              isBlankRow ? 'bg-amber-50/40 dark:bg-amber-950/15' : ''
                            }`}
                          >
                            <td className="py-1.5 px-2.5 text-slate-400">{rIdx + 1}</td>
                            {Array.from({ length: colCount }, (_, cIdx) => (
                              <td key={cIdx} className="py-1.5 px-2.5 whitespace-nowrap">
                                {row[cIdx] ? (
                                  row[cIdx]
                                ) : (
                                  <span className="text-slate-300 dark:text-slate-700">—</span>
                                )}
                              </td>
                            ))}
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td
                          colSpan={colCount + 1}
                          className="py-4 px-3 text-center text-slate-500 dark:text-slate-400 font-sans"
                        >
                          Headers only — no data rows below header.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                {dataRowCount > 5 && (
                  <div className="px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                    Showing first 5 of {dataRowCount} entries
                  </div>
                )}
              </div>

              {/* Explicit replacement confirmation when overwriting a populated sheet */}
              {requiresReplaceAck && (
                <div
                  role="alert"
                  className="p-4 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50/80 dark:bg-red-950/30 space-y-2.5 text-xs text-red-900 dark:text-red-200"
                >
                  <p className="font-semibold">
                    Replace populated sheet &ldquo;{currentSheetInfo?.name || 'Current Sheet'}&rdquo;?
                  </p>
                  <p>
                    {currentSheetInfo
                      ? `This will permanently overwrite ${currentSheetInfo.enteredCellCount} entered ${
                          currentSheetInfo.enteredCellCount === 1 ? 'cell' : 'cells'
                        } across ${currentSheetInfo.rowCount} ${
                          currentSheetInfo.rowCount === 1 ? 'row' : 'rows'
                        } and ${currentSheetInfo.columnCount} ${
                          currentSheetInfo.columnCount === 1 ? 'column' : 'columns'
                        }.`
                      : 'This will permanently overwrite your current sheet data and column configuration.'}
                  </p>
                  <label className="inline-flex items-start gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={replaceConfirmed}
                      onChange={(e) => setReplaceConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-red-400 text-red-600 focus:ring-red-600"
                    />
                    <span>
                      I understand this will replace &ldquo;{currentSheetInfo?.name || 'Current Sheet'}&rdquo; and overwrite its existing marks.
                    </span>
                  </label>
                </div>
              )}

              {/* Confirmation step summary showing selected worksheet + exact counts */}
              {dataRowCount > 0 ? (
                <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/25 space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Do you want to import {dataRowCount}{' '}
                    {dataRowCount === 1 ? 'entry' : 'entries'}?
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Worksheet: <strong className="text-slate-800 dark:text-slate-200">{activeTable.sheetName}</strong> ·{' '}
                    {colCount} {colCount === 1 ? 'column' : 'columns'} ·{' '}
                    {dataRowCount} data {dataRowCount === 1 ? 'row' : 'rows'}
                    {validHeaderRowIndex !== null ? ` (header from Row ${validHeaderRowIndex + 1})` : ' (no header row)'}.
                  </p>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/25 text-xs text-slate-700 dark:text-slate-300">
                  Worksheet: <strong>{activeTable.sheetName}</strong> · Ready to import{' '}
                  {colCount} {colCount === 1 ? 'column' : 'columns'} (0 data entries) as your sheet template.
                </div>
              )}
            </>
          ) : (
            <div className="py-8 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Select a CSV, TSV, XLSX, or XLS file containing column headers and/or prefilled columns.
              </p>
              <button
                type="button"
                onClick={onChooseFile}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Select CSV / Excel File</span>
              </button>
            </div>
          )}
        </div>

        <div className="px-5 sm:px-6 py-4 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>

          {activeTable && dataRowCount > 0 && (
            <>
              <button
                type="button"
                disabled={confirmDisabled}
                onClick={() =>
                  onConfirm({
                    table: activeTable,
                    headerRowIndex: validHeaderRowIndex,
                    hasHeaderRow: validHeaderRowIndex !== null,
                    includeDataRows: false,
                    importAsNewSheet,
                  })
                }
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                {validHeaderRowIndex !== null
                  ? 'Headers Only (0 Entries)'
                  : 'Template Only (0 Entries)'}
              </button>
              <button
                type="button"
                disabled={confirmDisabled}
                onClick={() =>
                  onConfirm({
                    table: activeTable,
                    headerRowIndex: validHeaderRowIndex,
                    hasHeaderRow: validHeaderRowIndex !== null,
                    includeDataRows: true,
                    importAsNewSheet,
                  })
                }
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                Import {dataRowCount} {dataRowCount === 1 ? 'Entry' : 'Entries'}
              </button>
            </>
          )}

          {activeTable && dataRowCount === 0 && (
            <button
              type="button"
              disabled={confirmDisabled}
              onClick={() =>
                onConfirm({
                  table: activeTable,
                  headerRowIndex: validHeaderRowIndex,
                  hasHeaderRow: validHeaderRowIndex !== null,
                  includeDataRows: false,
                  importAsNewSheet,
                })
              }
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              Import {colCount} {colCount === 1 ? 'Column' : 'Columns'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
