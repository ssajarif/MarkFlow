import { useEffect, useState } from 'react';
import { AlertTriangle, FileSpreadsheet, Upload, X } from 'lucide-react';
import { ParsedImportWorkbook, ParsedSheetTable } from '../utils/importData';

interface ImportModalProps {
  open: boolean;
  workbook: ParsedImportWorkbook | null;
  error: string | null;
  hasExistingData: boolean;
  onChooseFile: () => void;
  onConfirm: (params: {
    table: ParsedSheetTable;
    hasHeaderRow: boolean;
    includeDataRows: boolean;
    importAsNewSheet: boolean;
  }) => void;
  onClose: () => void;
}

export function ImportModal({
  open,
  workbook,
  error,
  hasExistingData,
  onChooseFile,
  onConfirm,
  onClose,
}: ImportModalProps) {
  const [sheetIdx, setSheetIdx] = useState(0);
  const [hasHeaderRow, setHasHeaderRow] = useState(true);
  const [importAsNewSheet, setImportAsNewSheet] = useState(hasExistingData);

  const activeTable = workbook?.sheets[sheetIdx] ?? workbook?.sheets[0];

  useEffect(() => {
    if (!open) return;
    setSheetIdx(0);
    setImportAsNewSheet(hasExistingData);
    if (workbook?.sheets[0]) {
      setHasHeaderRow(workbook.sheets[0].suggestedHasHeader);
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
  const rawColCount = activeTable?.rows[0]?.length ?? 0;
  const colCount = Math.min(32, rawColCount);
  const truncatedColCount = Math.max(0, rawColCount - 32);
  const dataRows = activeTable
    ? hasHeaderRow
      ? activeTable.rows.slice(1)
      : activeTable.rows
    : [];
  const dataRowCount = dataRows.length;

  const previewHeaders = activeTable
    ? Array.from({ length: colCount }, (_, c) =>
        hasHeaderRow ? activeTable.rows[0]?.[c]?.trim() ?? '' : ''
      )
    : [];
  const missingHeaderCount = previewHeaders.filter((h) => h === '').length;
  const previewRows = dataRows.slice(0, 5);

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
              Import CSV / Excel File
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

        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
          {error ? (
            <div className="p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300 space-y-3">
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
                    {colCount} {colCount === 1 ? 'column' : 'columns'} · {totalRows}{' '}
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
                        const nextTable = workbook.sheets[nextIdx];
                        if (nextTable) {
                          setHasHeaderRow(nextTable.suggestedHasHeader);
                        }
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
                    >
                      {workbook.sheets.map((s, idx) => (
                        <option key={s.sheetName} value={idx}>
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

              {/* Header toggle & destination */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasHeaderRow}
                    onChange={(e) => setHasHeaderRow(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                  <span>First row contains column headers</span>
                </label>

                {hasExistingData && (
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-xs">
                    <button
                      type="button"
                      onClick={() => setImportAsNewSheet(true)}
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
                      onClick={() => setImportAsNewSheet(false)}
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

              {truncatedColCount > 0 && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    This file has {rawColCount} columns. Only the first 32 columns can be imported ({truncatedColCount} extra {truncatedColCount === 1 ? 'column' : 'columns'} will be omitted).
                  </span>
                </div>
              )}

              {missingHeaderCount > 0 && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {missingHeaderCount === colCount
                      ? 'No column headers detected. You will be able to fill in every column header in Setup right after importing.'
                      : `${missingHeaderCount} column ${missingHeaderCount === 1 ? 'header is' : 'headers are'} blank. You can fill them in on the Setup page right after importing.`}
                  </span>
                </div>
              )}

              {/* Preview Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70">
                      <th className="py-2 px-2.5 text-slate-400 font-mono w-10">#</th>
                      {previewHeaders.map((h, cIdx) => (
                        <th key={cIdx} className="py-2 px-2.5 whitespace-nowrap">
                          {h ? (
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {h}
                            </span>
                          ) : (
                            <span className="italic font-medium text-amber-600 dark:text-amber-400">
                              Missing header {cIdx + 1}
                            </span>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono-tabular">
                    {previewRows.length > 0 ? (
                      previewRows.map((row, rIdx) => (
                        <tr key={rIdx} className="text-slate-700 dark:text-slate-300">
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
                      ))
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

              {/* Explicit "# entries" confirmation question */}
              {dataRowCount > 0 ? (
                <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/25 space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Do you want to import {dataRowCount}{' '}
                    {dataRowCount === 1 ? 'entry' : 'entries'}?
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Choose whether to load all {dataRowCount}{' '}
                    {dataRowCount === 1 ? 'row' : 'rows'} of existing data, or import just the column template with empty rows.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Ready to import {colCount} column {colCount === 1 ? 'header' : 'headers'} as your sheet template.
                </p>
              )}
            </>
          ) : (
            <div className="py-8 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Select a CSV, XLSX, or XLS file containing column headers and/or prefilled columns.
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
                onClick={() =>
                  onConfirm({
                    table: activeTable,
                    hasHeaderRow,
                    includeDataRows: false,
                    importAsNewSheet,
                  })
                }
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {hasHeaderRow ? 'Headers Only (0 Entries)' : 'Template Only (0 Entries)'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onConfirm({
                    table: activeTable,
                    hasHeaderRow,
                    includeDataRows: true,
                    importAsNewSheet,
                  })
                }
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors"
              >
                Import {dataRowCount} {dataRowCount === 1 ? 'Entry' : 'Entries'}
              </button>
            </>
          )}

          {activeTable && dataRowCount === 0 && (
            <button
              type="button"
              onClick={() =>
                onConfirm({
                  table: activeTable,
                  hasHeaderRow,
                  includeDataRows: false,
                  importAsNewSheet,
                })
              }
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors"
            >
              Import {colCount} {colCount === 1 ? 'Column' : 'Columns'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
