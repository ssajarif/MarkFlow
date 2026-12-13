import { useMemo, useState } from 'react';
import {
  Download,
  FileArchive,
  FileSpreadsheet,
  FolderPlus,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { SheetSession } from '../types';
import { validateCellValue } from '../utils/seqAndSuffix';

interface SheetGridViewProps {
  session: SheetSession;
  allSessions: SheetSession[];
  onSelectSession: (id: string) => void;
  onCreateNewSession: () => void;
  onDeleteSession: (id: string) => void;
  onUpdateCell: (row: number, col: number, value: string) => void;
  onJumpToEntry: (row: number, col: number) => void;
  onAddRow: (focusNewRow?: boolean) => void;
  onTriggerImport?: () => void;
  onBackupWorkspace?: () => void;
  onTriggerRestoreBackup?: () => void;
  onExportCSV: (session: SheetSession) => void;
  onExportExcel: (session: SheetSession, format: 'xlsx' | 'xls') => Promise<void> | void;
}

export function SheetGridView({
  session,
  allSessions,
  onSelectSession,
  onCreateNewSession,
  onDeleteSession,
  onUpdateCell,
  onJumpToEntry,
  onAddRow,
  onTriggerImport,
  onBackupWorkspace,
  onTriggerRestoreBackup,
  onExportCSV,
  onExportExcel,
}: SheetGridViewProps) {
  const { config, rows, rowHeaders } = session;
  const [query, setQuery] = useState('');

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

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 pb-16 space-y-6">
      {/* Header & Batch Switcher */}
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
            onClick={() => onExportCSV(session)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void onExportExcel(session, 'xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>XLSX</span>
          </button>
          <button
            type="button"
            onClick={() => void onExportExcel(session, 'xls')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>XLS</span>
          </button>
        </div>
      </div>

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

      {/* High-density tabular spreadsheet grid */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
              <th className="py-2.5 px-3 w-14 text-right tabular-nums">#</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Row Header</th>
              {config.columns.map((col, cIdx) => (
                <th key={col.id} className="py-2.5 px-3 whitespace-nowrap">
                  {col.header || `Col ${cIdx + 1}`}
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
                    const cellVal = rowData[cIdx] ?? '';
                    const check = validateCellValue(col, cellVal);
                    return (
                      <td key={col.id} className="py-1 px-2">
                        <input
                          type="text"
                          value={cellVal}
                          title={check.message ?? undefined}
                          onChange={(e) => onUpdateCell(rIdx, cIdx, e.target.value)}
                          aria-label={`${rowHeaders[rIdx] ?? `Row ${rIdx + 1}`} ${col.header}`}
                          className={`w-full min-w-[90px] px-2 py-1 text-sm font-mono-tabular rounded border focus:outline-none ${
                            !check.valid
                              ? 'border-red-500 bg-red-50/50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                              : 'border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-900 dark:text-slate-100'
                          }`}
                        />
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
    </main>
  );
}
