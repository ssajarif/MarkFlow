import type * as XLSXTypes from 'xlsx';
import { SheetSession } from '../types';
import { buildRowHeaders, createDefaultColumn, makeId } from './seqAndSuffix';

export const DEFAULT_MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const DEFAULT_MAX_WORKBOOK_SHEETS = 25;
export const DEFAULT_MAX_ROWS_PER_SHEET = 50_000;
export const DEFAULT_MAX_COLS_PER_SHEET = 500;
export const DEFAULT_MAX_PARSED_CELLS = 500_000;
export const LARGE_FILE_YIELD_BYTES = 256 * 1024;

export interface ParseImportOptions {
  maxFileBytes?: number;
  maxSheets?: number;
  maxRowsPerSheet?: number;
  maxColsPerSheet?: number;
  maxParsedCells?: number;
}

export class ImportValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportValidationError';
  }
}

export interface ParsedSheetTable {
  sheetName: string;
  rows: string[][];
  suggestedHasHeader: boolean;
}

export interface ParsedImportWorkbook {
  fileName: string;
  sheets: ParsedSheetTable[];
}

const SUPPORTED_EXTENSIONS = new Set(['csv', 'tsv', 'txt', 'xlsx', 'xls']);

function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx + 1).toLowerCase() : '';
}

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${bytes} B`;
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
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

function normalizeParseErrorMessage(err: unknown): string {
  if (err instanceof ImportValidationError) {
    return err.message;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();

  if (lower.includes('password') || lower.includes('encrypt')) {
    return 'This file appears to be password-protected or encrypted and cannot be imported. Remove the password and try again.';
  }
  if (
    lower.includes('end of data') ||
    lower.includes('corrupted') ||
    lower.includes('invalid') ||
    lower.includes('unexpected') ||
    lower.includes('bad') ||
    lower.includes('cfb') ||
    lower.includes('zip')
  ) {
    return 'The selected spreadsheet file appears corrupted or malformed and could not be read.';
  }
  if (lower.includes('unsupported')) {
    return 'This spreadsheet format or feature is not supported. Try re-saving as .xlsx or .csv.';
  }
  return 'Could not parse the selected spreadsheet file. Please verify that it is a valid CSV, XLSX, or XLS file.';
}

function hasZipSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function hasOleSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}

function looksLikeTextMarkup(bytes: Uint8Array): boolean {
  for (let i = 0; i < Math.min(bytes.length, 64); i++) {
    const b = bytes[i];
    if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d || b === 0xef || b === 0xbb || b === 0xbf) {
      continue;
    }
    return b === 0x3c; // '<' (XML / HTML SpreadsheetML)
  }
  return false;
}

function extractBoundedSheetMatrix(
  XLSX: typeof XLSXTypes,
  sheet: XLSXTypes.WorkSheet,
  sheetName: string,
  limits: {
    maxRowsPerSheet: number;
    maxColsPerSheet: number;
    maxParsedCells: number;
  }
): unknown[][] {
  if (!sheet || typeof sheet !== 'object') {
    return [];
  }

  let effectiveRef = typeof sheet['!ref'] === 'string' ? sheet['!ref'] : undefined;
  let needsTightRef = false;

  if (effectiveRef) {
    try {
      const range = XLSX.utils.decode_range(effectiveRef);
      const rowSpan = range.e.r - range.s.r + 1;
      const colSpan = range.e.c - range.s.c + 1;
      if (
        rowSpan > limits.maxRowsPerSheet ||
        colSpan > limits.maxColsPerSheet ||
        rowSpan * colSpan > limits.maxParsedCells
      ) {
        needsTightRef = true;
      }
    } catch {
      needsTightRef = true;
    }
  } else {
    needsTightRef = true;
  }

  if (needsTightRef) {
    // Guard against sparse/inflated !ref ranges (e.g. A1:XFD1048576) by inspecting actual populated cell coordinates
    let minR = Infinity;
    let minC = Infinity;
    let maxR = -1;
    let maxC = -1;
    let cellCount = 0;

    for (const key of Object.keys(sheet)) {
      if (key.startsWith('!')) continue;
      let addr: XLSXTypes.CellAddress;
      try {
        addr = XLSX.utils.decode_cell(key);
      } catch {
        continue;
      }
      if (addr.r < 0 || addr.c < 0) continue;
      cellCount++;
      if (cellCount > limits.maxParsedCells) {
        throw new ImportValidationError(
          `Worksheet "${sheetName}" exceeds the maximum limit of ${limits.maxParsedCells.toLocaleString()} cells.`
        );
      }
      if (addr.r < minR) minR = addr.r;
      if (addr.c < minC) minC = addr.c;
      if (addr.r > maxR) maxR = addr.r;
      if (addr.c > maxC) maxC = addr.c;
    }

    if (maxR < 0 || maxC < 0) {
      return [];
    }

    const actualRows = maxR - minR + 1;
    const actualCols = maxC - minC + 1;
    if (actualRows > limits.maxRowsPerSheet) {
      throw new ImportValidationError(
        `Worksheet "${sheetName}" has ${actualRows.toLocaleString()} rows, exceeding the maximum of ${limits.maxRowsPerSheet.toLocaleString()} rows.`
      );
    }
    if (actualCols > limits.maxColsPerSheet) {
      throw new ImportValidationError(
        `Worksheet "${sheetName}" spans ${actualCols.toLocaleString()} columns, exceeding the maximum of ${limits.maxColsPerSheet.toLocaleString()} columns.`
      );
    }
    if (actualRows * actualCols > limits.maxParsedCells) {
      throw new ImportValidationError(
        `Worksheet "${sheetName}" grid size (${(actualRows * actualCols).toLocaleString()} cells) exceeds the maximum of ${limits.maxParsedCells.toLocaleString()} cells.`
      );
    }

    effectiveRef = XLSX.utils.encode_range({
      s: { r: minR, c: minC },
      e: { r: maxR, c: maxC },
    });
  }

  return XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
    ...(effectiveRef ? { range: effectiveRef } : {}),
  });
}

export async function parseImportFile(
  file: File,
  options?: ParseImportOptions
): Promise<ParsedImportWorkbook> {
  const maxFileBytes = options?.maxFileBytes ?? DEFAULT_MAX_IMPORT_FILE_BYTES;
  const maxSheets = options?.maxSheets ?? DEFAULT_MAX_WORKBOOK_SHEETS;
  const maxRowsPerSheet = options?.maxRowsPerSheet ?? DEFAULT_MAX_ROWS_PER_SHEET;
  const maxColsPerSheet = options?.maxColsPerSheet ?? DEFAULT_MAX_COLS_PER_SHEET;
  const maxParsedCells = options?.maxParsedCells ?? DEFAULT_MAX_PARSED_CELLS;

  if (!file) {
    throw new ImportValidationError('No file was selected.');
  }

  const ext = getFileExtension(file.name);
  if (!SUPPORTED_EXTENSIONS.has(ext)) {
    throw new ImportValidationError(
      `Unsupported file type${ext ? ` (.${ext})` : ''}. Please choose a .csv, .tsv, .xlsx, or .xls file.`
    );
  }

  if (file.size === 0) {
    throw new ImportValidationError('The selected file is empty.');
  }

  if (file.size > maxFileBytes) {
    throw new ImportValidationError(
      `File is too large (${formatFileSize(file.size)}). Maximum supported import size is ${formatFileSize(maxFileBytes)}.`
    );
  }

  // Yield a frame before synchronous parsing so loading UI can paint cleanly
  await yieldToMainThread();

  try {
    const XLSX = await import('xlsx');
    let workbook: XLSXTypes.WorkBook;

    const readOpts: XLSXTypes.ParsingOptions = {
      type: 'array',
      raw: false,
      cellFormula: false,
      cellHTML: false,
      cellStyles: false,
      cellNF: false,
      sheetStubs: false,
    };

    if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
      const text = await file.text();
      if (text.includes('\u0000')) {
        throw new ImportValidationError(
          'The selected file contains binary data and is not a valid text/CSV file.'
        );
      }
      if (text.trim().length === 0) {
        throw new ImportValidationError(
          'The selected file does not contain any readable columns or rows.'
        );
      }
      workbook = XLSX.read(text, { ...readOpts, type: 'string' });
    } else {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      if (bytes.byteLength === 0) {
        throw new ImportValidationError('The selected file is empty.');
      }
      if (bytes.byteLength > maxFileBytes) {
        throw new ImportValidationError(
          `File is too large (${formatFileSize(bytes.byteLength)}). Maximum supported import size is ${formatFileSize(maxFileBytes)}.`
        );
      }

      if (ext === 'xlsx') {
        if (hasOleSignature(bytes)) {
          throw new ImportValidationError(
            'This Excel file appears to be password-protected or encrypted and cannot be imported. Remove the password and try again.'
          );
        }
        if (!hasZipSignature(bytes) && !looksLikeTextMarkup(bytes)) {
          throw new ImportValidationError(
            'The selected .xlsx file is malformed or not a valid Excel workbook.'
          );
        }
      }

      workbook = XLSX.read(bytes, readOpts);
    }

    if (!workbook || !Array.isArray(workbook.SheetNames) || workbook.SheetNames.length === 0) {
      throw new ImportValidationError('No readable worksheets were found in the selected file.');
    }

    if (workbook.SheetNames.length > maxSheets) {
      throw new ImportValidationError(
        `This workbook contains ${workbook.SheetNames.length} worksheets, exceeding the maximum limit of ${maxSheets}.`
      );
    }

    const sheets: ParsedSheetTable[] = [];
    for (let i = 0; i < workbook.SheetNames.length; i++) {
      if (i > 0 && file.size >= LARGE_FILE_YIELD_BYTES) {
        await yieldToMainThread();
      }
      const sheetName = workbook.SheetNames[i];
      const sheet = workbook.Sheets?.[sheetName];
      const rawMatrix = extractBoundedSheetMatrix(XLSX, sheet, sheetName, {
        maxRowsPerSheet,
        maxColsPerSheet,
        maxParsedCells,
      });
      const cleaned = trimEmptyEdges(rawMatrix);
      if (cleaned.length > 0) {
        sheets.push({
          sheetName,
          rows: cleaned,
          suggestedHasHeader: detectHasHeaderRow(cleaned),
        });
      }
    }

    if (sheets.length === 0) {
      throw new ImportValidationError(
        'The selected file does not contain any readable columns or rows.'
      );
    }

    return {
      fileName: file.name,
      sheets,
    };
  } catch (err) {
    throw new ImportValidationError(normalizeParseErrorMessage(err));
  }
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
} {
  const rawRows = table.rows;
  const colCount = Math.max(1, rawRows[0]?.length ?? 1);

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
    revision: existingSession ? (existingSession.revision ?? 0) + 1 : 0,
  };

  return { session, missingHeaderCount, importedRowCount };
}
