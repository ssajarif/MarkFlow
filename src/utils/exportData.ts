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
      const mode = config.columns[cIdx]?.mode;
      if (mode === 'sequential' || mode === 'calculated') return false;
      return val.trim() !== '';
    });
    if (hasEditableData) {
      lastNonEmpty = r;
      break;
    }
  }
  // If user hasn't typed any non-sequential/non-calculated data yet, export all configured rows so sequential/template exports work too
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
      cells.unshift(rowHeaders[r] ?? `SL No. ${r + 1}`);
    }
    matrix.push(cells);
  }

  return matrix;
}

/**
 * Neutralize spreadsheet formula injection (=, +, @, \t, \r, or non-numeric '-')
 * while keeping genuine negative numeric scores (e.g. "-2.5") intact.
 */
export function neutralizeSpreadsheetFormula(value: string): string {
  if (!value) return value;
  const trimmed = value.trim();
  const isNegativeNumber = /^-\d+(\.\d+)?$/.test(trimmed);
  if (isNegativeNumber && value.startsWith('-')) {
    return value;
  }
  if (/^[=+\-@\t\r]/.test(value) || (/^\s+[=+\-@]/.test(value) && !isNegativeNumber)) {
    return `'${value}`;
  }
  return value;
}

function escapeCSVCell(value: string): string {
  const safe = neutralizeSpreadsheetFormula(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function generateCSVString(session: SheetSession): string {
  const matrix = buildExportMatrix(session, true);
  return matrix.map((row) => row.map(escapeCSVCell).join(',')).join('\r\n');
}

export function exportSessionToCSV(session: SheetSession): void {
  const csvContent = generateCSVString(session);
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('Browser download API is unavailable in this environment.');
  }
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = `${sanitizeFilename(session.config.name)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function parseCellForExcel(val: string): string | number {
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
  return neutralizeSpreadsheetFormula(val);
}

/**
 * Normalize worksheet tab names to obey Excel constraints:
 * - Forbidden characters : \ / ? * [ ] replaced
 * - Leading/trailing single quotes trimmed
 * - Non-empty fallback
 * - Max 31 characters
 * - Case-insensitive uniqueness across all worksheets in a workbook
 */
export function buildUniqueExcelSheetNames(rawNames: string[]): string[] {
  const usedLower = new Set<string>();

  return rawNames.map((raw, idx) => {
    const cleaned = (raw ?? '')
      .replace(/[:\\/?*[\]]+/g, '_')
      .replace(/^'+|'+$/g, '')
      .trim();
    const base = (cleaned || `Sheet ${idx + 1}`).slice(0, 31).replace(/^'+|'+$/g, '') || `Sheet ${idx + 1}`;

    let candidate = base;
    let counter = 2;
    while (usedLower.has(candidate.toLowerCase())) {
      const suffix = ` (${counter})`;
      const prefixLen = Math.max(1, 31 - suffix.length);
      const trimmedBase = base.slice(0, prefixLen).replace(/^'+|'+$/g, '') || 'Sheet';
      candidate = `${trimmedBase}${suffix}`;
      counter++;
    }

    usedLower.add(candidate.toLowerCase());
    return candidate;
  });
}

function buildExcelTypedMatrix(session: SheetSession): (string | number)[][] {
  const stringMatrix = buildExportMatrix(session, true);
  return stringMatrix.map((row, rowIdx) =>
    rowIdx === 0 ? row.map((h) => neutralizeSpreadsheetFormula(h)) : row.map(parseCellForExcel)
  );
}

export async function buildCombinedWorkbookBuffer(sessions: SheetSession[]): Promise<ArrayBuffer> {
  if (sessions.length === 0) {
    throw new Error('No sheets available to export.');
  }
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  const sheetNames = buildUniqueExcelSheetNames(sessions.map((s) => s.config.name));

  sessions.forEach((session, idx) => {
    const typedMatrix = buildExcelTypedMatrix(session);
    const worksheet = XLSX.utils.aoa_to_sheet(typedMatrix);
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetNames[idx]);
  });

  const output = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
  if (output instanceof ArrayBuffer) return output;
  const copy = new Uint8Array(output.byteLength);
  copy.set(output);
  return copy.buffer;
}

export async function exportSessionToExcel(
  session: SheetSession,
  format: 'xlsx' | 'xls'
): Promise<void> {
  const typedMatrix = buildExcelTypedMatrix(session);
  const colCount = typedMatrix[0]?.length ?? 0;
  if (format === 'xls' && colCount > 256) {
    throw new Error(
      `Legacy .xls files support at most 256 columns (this sheet has ${colCount}). Export as .xlsx or .csv instead.`
    );
  }

  const XLSX = await import('xlsx');
  const worksheet = XLSX.utils.aoa_to_sheet(typedMatrix);
  const workbook = XLSX.utils.book_new();
  const [sheetName] = buildUniqueExcelSheetNames([session.config.name]);
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);

  const filename = `${sanitizeFilename(session.config.name)}.${format}`;
  XLSX.writeFile(workbook, filename, {
    bookType: format === 'xls' ? 'xls' : 'xlsx',
  });
}

export async function exportAllSessionsToExcel(sessions: SheetSession[]): Promise<void> {
  const buffer = await buildCombinedWorkbookBuffer(sessions);
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('Browser download API is unavailable in this environment.');
  }
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);

  try {
    const baseName =
      sessions.length === 1
        ? sanitizeFilename(sessions[0].config.name)
        : `${sanitizeFilename(sessions[0].config.name)}_all_sheets`;
    const link = document.createElement('a');
    link.href = url;
    link.download = `${baseName}.xlsx`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
