import * as XLSX from 'xlsx';
import { SheetSession } from '../types';

function sanitizeFilename(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9\-_ ]+/g, '')
    .replace(/\s+/g, '_');
  return cleaned || 'exam_scripts';
}

function getExportRowRange(session: SheetSession): number {
  const { rows, config } = session;
  let lastNonEmpty = -1;
  for (let r = rows.length - 1; r >= 0; r--) {
    const hasEditableData = rows[r].some((val, cIdx) => {
      if (config.columns[cIdx]?.mode === 'sequential') return false;
      return val.trim() !== '';
    });
    if (hasEditableData) {
      lastNonEmpty = r;
      break;
    }
  }
  // If user hasn't typed any non-sequential data yet, export all configured rows so sequential/template exports work too
  return lastNonEmpty >= 0 ? lastNonEmpty + 1 : rows.length;
}

export function buildExportMatrix(session: SheetSession, onlyEnteredRows = true): string[][] {
  const { config, rows, rowHeaders } = session;
  const rowLimit = onlyEnteredRows ? getExportRowRange(session) : rows.length;

  const headers = config.columns.map((c) => c.header || 'Column');
  if (config.includeRowHeaderInExport) {
    headers.unshift('Row');
  }

  const matrix: string[][] = [headers];

  for (let r = 0; r < rowLimit; r++) {
    const rowData = rows[r] ?? [];
    const cells = config.columns.map((_, c) => rowData[c] ?? '');
    if (config.includeRowHeaderInExport) {
      cells.unshift(rowHeaders[r] ?? `Script ${r + 1}`);
    }
    matrix.push(cells);
  }

  return matrix;
}

function escapeCSVCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportSessionToCSV(session: SheetSession): void {
  const matrix = buildExportMatrix(session, true);
  const csvContent = matrix.map((row) => row.map(escapeCSVCell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = `${sanitizeFilename(session.config.name)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseCellForExcel(val: string): string | number {
  const trimmed = val.trim();
  if (!trimmed) return '';
  // Preserve strings with leading zeros (e.g. "0042") or very long IDs (>= 12 digits)
  if (/^0\d+/.test(trimmed) || /^\d{12,}$/.test(trimmed)) {
    return trimmed;
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }
  return trimmed;
}

export function exportSessionToExcel(session: SheetSession, format: 'xlsx' | 'xls'): void {
  const stringMatrix = buildExportMatrix(session, true);
  const typedMatrix: (string | number)[][] = stringMatrix.map((row, rowIdx) =>
    rowIdx === 0 ? row : row.map(parseCellForExcel)
  );

  const worksheet = XLSX.utils.aoa_to_sheet(typedMatrix);
  const workbook = XLSX.utils.book_new();
  const sheetName = sanitizeFilename(session.config.name).slice(0, 31) || 'ExamScripts';
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);

  const filename = `${sanitizeFilename(session.config.name)}.${format}`;
  XLSX.writeFile(workbook, filename, {
    bookType: format === 'xls' ? 'xls' : 'xlsx',
  });
}
