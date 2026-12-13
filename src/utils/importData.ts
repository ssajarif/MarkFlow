import type * as XLSXTypes from 'xlsx';
import { SheetSession } from '../types';
import { buildRowHeaders, createDefaultColumn, makeId } from './seqAndSuffix';

export const MAX_IMPORT_COLUMNS = 32;

export interface ParsedSheetTable {
  sheetName: string;
  rows: string[][];
  suggestedHasHeader: boolean;
}

export interface ParsedImportWorkbook {
  fileName: string;
  sheets: ParsedSheetTable[];
}

function isNumericLike(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return false;
  return /^-?\d+([.,]\d+)?$/.test(trimmed);
}

export function trimEmptyEdges(rawMatrix: unknown[][]): string[][] {
  const stringRows = rawMatrix.map((row) =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? '').trim()) : []
  );

  // Drop leading completely empty rows
  let firstNonEmptyRow = 0;
  while (
    firstNonEmptyRow < stringRows.length &&
    stringRows[firstNonEmptyRow].every((c) => c === '')
  ) {
    firstNonEmptyRow++;
  }

  // Drop trailing completely empty rows
  let lastNonEmptyRow = stringRows.length - 1;
  while (
    lastNonEmptyRow >= firstNonEmptyRow &&
    stringRows[lastNonEmptyRow].every((c) => c === '')
  ) {
    lastNonEmptyRow--;
  }

  if (lastNonEmptyRow < firstNonEmptyRow) {
    return [];
  }

  const slicedRows = stringRows.slice(firstNonEmptyRow, lastNonEmptyRow + 1);

  // Find rightmost non-empty column across remaining rows
  let maxCol = -1;
  for (const r of slicedRows) {
    for (let c = r.length - 1; c > maxCol; c--) {
      if (r[c] !== '') {
        maxCol = c;
        break;
      }
    }
  }

  if (maxCol < 0) {
    return [];
  }

  const colCount = maxCol + 1;
  return slicedRows.map((r) =>
    Array.from({ length: colCount }, (_, c) => r[c] ?? '')
  );
}

export function detectHasHeaderRow(rows: string[][]): boolean {
  if (rows.length === 0) return true;

  const firstRow = rows[0];
  const nonEmptyFirst = firstRow.filter((c) => c !== '');
  if (nonEmptyFirst.length === 0) return false;

  // If any non-empty cell in the first row is purely numeric, it's almost certainly data (missing header)
  const hasNumericInFirst = nonEmptyFirst.some(isNumericLike);
  if (hasNumericInFirst) {
    return false;
  }

  // Single-row file with text cells -> headers-only template
  if (rows.length === 1) {
    return true;
  }

  // Multi-row file where row 0 is all text/labels -> likely header row
  return true;
}

export async function parseImportFile(file: File): Promise<ParsedImportWorkbook> {
  const XLSX = await import('xlsx');
  const lower = file.name.toLowerCase();
  let workbook: XLSXTypes.WorkBook;

  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    const text = await file.text();
    workbook = XLSX.read(text, { type: 'string', raw: false });
  } else {
    const buffer = await file.arrayBuffer();
    workbook = XLSX.read(buffer, { type: 'array', raw: false });
  }

  const sheets: ParsedSheetTable[] = workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      raw: false,
    });
    const cleaned = trimEmptyEdges(rawMatrix);
    return {
      sheetName,
      rows: cleaned,
      suggestedHasHeader: detectHasHeaderRow(cleaned),
    };
  }).filter((s) => s.rows.length > 0);

  if (sheets.length === 0) {
    throw new Error('The selected file does not contain any readable columns or rows.');
  }

  return {
    fileName: file.name,
    sheets,
  };
}

export function buildImportedSession(
  fileName: string,
  table: ParsedSheetTable,
  hasHeaderRow: boolean,
  includeDataRows: boolean,
  existingSession?: SheetSession
): {
  session: SheetSession;
  missingHeaderCount: number;
  importedRowCount: number;
  truncatedColumnCount: number;
} {
  const rawRows = table.rows;
  const rawColCount = rawRows[0]?.length ?? 1;
  const truncatedColumnCount = Math.max(0, rawColCount - MAX_IMPORT_COLUMNS);
  const colCount = Math.max(1, Math.min(MAX_IMPORT_COLUMNS, rawColCount));

  const headerValues = hasHeaderRow
    ? Array.from({ length: colCount }, (_, c) => rawRows[0]?.[c]?.trim() ?? '')
    : Array.from({ length: colCount }, () => '');

  const missingHeaderCount = headerValues.filter((h) => h === '').length;
  const dataSourceRows = hasHeaderRow ? rawRows.slice(1) : rawRows;
  const importedRowCount = includeDataRows ? dataSourceRows.length : 0;

  const finalRows: string[][] =
    includeDataRows && dataSourceRows.length > 0
      ? dataSourceRows.map((r) => Array.from({ length: colCount }, (_, c) => r[c] ?? ''))
      : [Array.from({ length: colCount }, () => '')];

  const baseName = fileName.replace(/\.(csv|xlsx|xls|tsv|txt)$/i, '').trim() || 'Imported Sheet';
  const columns = headerValues.map((header, idx) =>
    createDefaultColumn(idx, {
      id: makeId(),
      header,
      mode: 'standard',
    })
  );

  // Point activeCol to first empty cell in row 0 if data was imported, else 0
  let startCol = 0;
  if (includeDataRows && dataSourceRows.length > 0) {
    const firstBlank = finalRows[0].findIndex((val) => val.trim() === '');
    startCol = firstBlank >= 0 ? firstBlank : 0;
  }

  const config = {
    id: existingSession ? existingSession.config.id : makeId(),
    name: existingSession ? existingSession.config.name : baseName,
    columns,
    initialRowCount: finalRows.length,
    rowHeaderMode: 'auto' as const,
    rowHeaderPrefix: existingSession?.config.rowHeaderPrefix || 'SL No.',
    customRowHeaders: [],
    includeRowHeaderInExport: existingSession?.config.includeRowHeaderInExport ?? false,
    skipSequentialInEntry: true,
  };

  if (existingSession && baseName) {
    config.name = baseName;
  }

  const session: SheetSession = {
    config,
    rows: finalRows,
    rowHeaders: buildRowHeaders(config, finalRows.length),
    activeRow: 0,
    activeCol: startCol,
    updatedAt: Date.now(),
    setupCompleted: missingHeaderCount === 0,
  };

  return { session, missingHeaderCount, importedRowCount, truncatedColumnCount };
}
