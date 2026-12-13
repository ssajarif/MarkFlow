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

export interface DuplicateHeaderInfo {
  header: string;
  count: number;
}

export interface ParsedSheetDiagnostics {
  trimmedLeadingRows: number;
  trimmedTrailingRows: number;
  trimmedTrailingCols: number;
  internalBlankRows: number;
  internalBlankCols: number;
  mergedCellCount: number;
  formulaCachedCount: number;
  formulaWithoutCachedValueCount: number;
  formulaWithoutCacheSamples: string[];
  errorCellCount: number;
  errorCellSamples: string[];
  precisionWarningCount: number;
  precisionWarningSamples: string[];
}

export interface ParsedSheetTable {
  sheetName: string;
  rows: string[][];
  suggestedHasHeader: boolean;
  diagnostics?: ParsedSheetDiagnostics;
}

export interface ParsedImportWorkbook {
  fileName: string;
  sheets: ParsedSheetTable[];
  skippedEmptySheets?: string[];
}

export type HeaderRowChoice = boolean | number | null;

export interface ImportedSessionResult {
  session: SheetSession;
  missingHeaderCount: number;
  importedRowCount: number;
  colCount: number;
  skippedRowsAboveHeader: number;
  duplicateHeaders: DuplicateHeaderInfo[];
  warnings: string[];
  summaryText: string;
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
  return /^-?[\d\u09E6-\u09EF]+([.,][\d\u09E6-\u09EF]+)?$/.test(trimmed);
}

export interface TrimEdgesResult {
  rows: string[][];
  trimmedLeadingRows: number;
  trimmedTrailingRows: number;
  trimmedTrailingCols: number;
  internalBlankRows: number;
  internalBlankCols: number;
}

export function trimEmptyEdgesWithStats(rawMatrix: unknown[][]): TrimEdgesResult {
  const stringRows = rawMatrix.map((row) =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? '').trim()) : []
  );

  // Drop only leading completely empty rows
  let firstNonEmptyRow = 0;
  while (
    firstNonEmptyRow < stringRows.length &&
    stringRows[firstNonEmptyRow].every((c) => c === '')
  ) {
    firstNonEmptyRow++;
  }

  // Drop only trailing completely empty rows
  let lastNonEmptyRow = stringRows.length - 1;
  while (
    lastNonEmptyRow >= firstNonEmptyRow &&
    stringRows[lastNonEmptyRow].every((c) => c === '')
  ) {
    lastNonEmptyRow--;
  }

  if (lastNonEmptyRow < firstNonEmptyRow) {
    return {
      rows: [],
      trimmedLeadingRows: stringRows.length,
      trimmedTrailingRows: 0,
      trimmedTrailingCols: 0,
      internalBlankRows: 0,
      internalBlankCols: 0,
    };
  }

  const slicedRows = stringRows.slice(firstNonEmptyRow, lastNonEmptyRow + 1);
  const rawMaxCol = slicedRows.reduce((max, r) => Math.max(max, r.length - 1), -1);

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
    return {
      rows: [],
      trimmedLeadingRows: stringRows.length,
      trimmedTrailingRows: 0,
      trimmedTrailingCols: 0,
      internalBlankRows: 0,
      internalBlankCols: 0,
    };
  }

  const colCount = maxCol + 1;
  const rows = slicedRows.map((r) =>
    Array.from({ length: colCount }, (_, c) => r[c] ?? '')
  );

  // Count internal blank rows & entirely blank columns within the preserved table
  let internalBlankRows = 0;
  for (let r = 0; r < rows.length; r++) {
    if (rows[r].every((cell) => cell === '')) {
      internalBlankRows++;
    }
  }

  let internalBlankCols = 0;
  for (let c = 0; c < colCount; c++) {
    if (rows.every((row) => row[c] === '')) {
      internalBlankCols++;
    }
  }

  return {
    rows,
    trimmedLeadingRows: firstNonEmptyRow,
    trimmedTrailingRows: stringRows.length - 1 - lastNonEmptyRow,
    trimmedTrailingCols: Math.max(0, rawMaxCol - maxCol),
    internalBlankRows,
    internalBlankCols,
  };
}

export function trimEmptyEdges(rawMatrix: unknown[][]): string[][] {
  return trimEmptyEdgesWithStats(rawMatrix).rows;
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

export function findDuplicateHeaders(headers: string[]): DuplicateHeaderInfo[] {
  const counts = new Map<string, { display: string; count: number }>();
  for (const h of headers) {
    const trimmed = h.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    const existing = counts.get(key);
    if (existing) {
      existing.count++;
    } else {
      counts.set(key, { display: trimmed, count: 1 });
    }
  }
  return Array.from(counts.values())
    .filter((entry) => entry.count > 1)
    .map((entry) => ({ header: entry.display, count: entry.count }));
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
  return 'Could not parse the selected spreadsheet file. Please verify that it is a valid CSV, TSV, XLSX, or XLS file.';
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

function hasBiffSignature(bytes: Uint8Array): boolean {
  // Legacy BIFF2/3/4/5 BOF opcode signatures
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x09 &&
    (bytes[1] === 0x00 || bytes[1] === 0x02 || bytes[1] === 0x04 || bytes[1] === 0x08)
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

function containsBinaryControlBytes(bytes: Uint8Array): boolean {
  const checkLen = Math.min(bytes.length, 4096);
  for (let i = 0; i < checkLen; i++) {
    const b = bytes[i];
    if (b === 0x00 || (b >= 0x01 && b <= 0x08) || b === 0x0b || b === 0x0c || (b >= 0x0e && b <= 0x1f)) {
      return true;
    }
  }
  return false;
}

function detectTxtFieldSeparator(text: string): string | undefined {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0);
  if (!firstLine) return undefined;
  if (firstLine.includes('\t') && !firstLine.includes(',')) {
    return '\t';
  }
  return undefined;
}

/**
 * Expand finite JavaScript numbers to a plain decimal representation without scientific notation
 * (e.g. 21060012345678 -> "21060012345678", 5e-7 -> "0.0000005").
 */
export function formatNumberWithoutScientific(num: number): string {
  if (!Number.isFinite(num)) return '';
  if (Object.is(num, -0)) return '0';
  const s = String(num);
  if (!/[eE]/.test(s)) return s;

  const sign = num < 0 ? '-' : '';
  const absStr = Math.abs(num).toString();
  const match = absStr.match(/^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/);
  if (!match) return s;

  const intPart = match[1];
  const fracPart = match[2] ?? '';
  const exp = parseInt(match[3], 10);
  const digits = intPart + fracPart;

  if (exp < 0) {
    const zeros = Math.abs(exp) - intPart.length;
    if (zeros >= 0 && zeros <= 30) {
      return `${sign}0.${'0'.repeat(zeros)}${digits}`;
    }
    return s;
  }

  const trailingZeros = exp - fracPart.length;
  if (trailingZeros >= 0 && trailingZeros <= 30) {
    return `${sign}${digits}${'0'.repeat(trailingZeros)}`;
  }
  if (trailingZeros < 0) {
    const dotPos = intPart.length + exp;
    if (dotPos > 0 && dotPos < digits.length) {
      return `${sign}${digits.slice(0, dotPos)}.${digits.slice(dotPos)}`;
    }
  }
  return s;
}

function isPopulatedCellObject(cell: XLSXTypes.CellObject | undefined): boolean {
  if (!cell || cell.t === 'z') return false;
  if (typeof cell.f === 'string' && cell.f.length > 0) return true;
  if (cell.v !== undefined && cell.v !== null && String(cell.v).trim() !== '') return true;
  if (typeof cell.w === 'string' && cell.w.trim() !== '') return true;
  return false;
}

function extractSheetTable(
  XLSX: typeof XLSXTypes,
  sheet: XLSXTypes.WorkSheet | undefined,
  sheetName: string,
  limits: {
    maxRowsPerSheet: number;
    maxColsPerSheet: number;
    maxParsedCells: number;
  },
  isTextDelimited: boolean
): { rows: string[][]; diagnostics: ParsedSheetDiagnostics } {
  const emptyDiag: ParsedSheetDiagnostics = {
    trimmedLeadingRows: 0,
    trimmedTrailingRows: 0,
    trimmedTrailingCols: 0,
    internalBlankRows: 0,
    internalBlankCols: 0,
    mergedCellCount: 0,
    formulaCachedCount: 0,
    formulaWithoutCachedValueCount: 0,
    formulaWithoutCacheSamples: [],
    errorCellCount: 0,
    errorCellSamples: [],
    precisionWarningCount: 0,
    precisionWarningSamples: [],
  };

  if (!sheet || typeof sheet !== 'object') {
    return { rows: [], diagnostics: emptyDiag };
  }

  let declaredRange: XLSXTypes.Range | null = null;
  let needsTightRef = false;
  const effectiveRef = typeof sheet['!ref'] === 'string' ? sheet['!ref'] : undefined;

  if (effectiveRef) {
    try {
      declaredRange = XLSX.utils.decode_range(effectiveRef);
      const rowSpan = declaredRange.e.r - declaredRange.s.r + 1;
      const colSpan = declaredRange.e.c - declaredRange.s.c + 1;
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

  let minR: number;
  let minC: number;
  let maxR: number;
  let maxC: number;

  if (needsTightRef || !declaredRange) {
    // Guard against sparse/inflated !ref ranges (e.g. A1:XFD1048576) by inspecting populated cells
    minR = Infinity;
    minC = Infinity;
    maxR = -1;
    maxC = -1;
    let populatedCount = 0;

    for (const key of Object.keys(sheet)) {
      if (key.startsWith('!')) continue;
      const cell = sheet[key] as XLSXTypes.CellObject | undefined;
      if (!isPopulatedCellObject(cell)) continue;
      let addr: XLSXTypes.CellAddress;
      try {
        addr = XLSX.utils.decode_cell(key);
      } catch {
        continue;
      }
      if (addr.r < 0 || addr.c < 0) continue;
      populatedCount++;
      if (addr.r < minR) minR = addr.r;
      if (addr.c < minC) minC = addr.c;
      if (addr.r > maxR) maxR = addr.r;
      if (addr.c > maxC) maxC = addr.c;
      if (populatedCount > limits.maxParsedCells * 4) {
        break;
      }
    }

    if (maxR < 0 || maxC < 0) {
      return { rows: [], diagnostics: emptyDiag };
    }

    // Keep leading blank column alignment if declared !ref started at column 0 and fits within col limit
    if (declaredRange && declaredRange.s.c === 0 && maxC + 1 <= limits.maxColsPerSheet) {
      minC = 0;
    }

    const actualRows = maxR - minR + 1;
    const actualCols = maxC - minC + 1;

    if (populatedCount > limits.maxParsedCells) {
      throw new ImportValidationError(
        `Worksheet "${sheetName}" is ${actualRows.toLocaleString()} rows × ${actualCols.toLocaleString()} columns (${populatedCount.toLocaleString()}+ populated cells), exceeding the maximum limit of ${limits.maxParsedCells.toLocaleString()} cells and cannot be imported.`
      );
    }
    if (actualRows > limits.maxRowsPerSheet) {
      throw new ImportValidationError(
        `Worksheet "${sheetName}" is ${actualRows.toLocaleString()} rows × ${actualCols.toLocaleString()} columns, exceeding the maximum limit of ${limits.maxRowsPerSheet.toLocaleString()} rows and cannot be imported.`
      );
    }
    if (actualCols > limits.maxColsPerSheet) {
      throw new ImportValidationError(
        `Worksheet "${sheetName}" is ${actualRows.toLocaleString()} rows × ${actualCols.toLocaleString()} columns, exceeding the maximum limit of ${limits.maxColsPerSheet.toLocaleString()} columns and cannot be imported.`
      );
    }
    if (actualRows * actualCols > limits.maxParsedCells) {
      throw new ImportValidationError(
        `Worksheet "${sheetName}" grid size (${actualRows.toLocaleString()} rows × ${actualCols.toLocaleString()} columns = ${(actualRows * actualCols).toLocaleString()} cells) exceeds the maximum limit of ${limits.maxParsedCells.toLocaleString()} cells and cannot be imported.`
      );
    }
  } else {
    minR = declaredRange.s.r;
    minC = declaredRange.s.c;
    maxR = declaredRange.e.r;
    maxC = declaredRange.e.c;
  }

  let formulaCachedCount = 0;
  let formulaWithoutCachedValueCount = 0;
  const formulaWithoutCacheSamples: string[] = [];
  let errorCellCount = 0;
  const errorCellSamples: string[] = [];
  let precisionWarningCount = 0;
  const precisionWarningSamples: string[] = [];

  const matrix: string[][] = [];
  for (let r = minR; r <= maxR; r++) {
    const rowArr: string[] = [];
    for (let c = minC; c <= maxC; c++) {
      const addrStr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addrStr] as XLSXTypes.CellObject | undefined;
      if (!cell || cell.t === 'z') {
        rowArr.push('');
        continue;
      }

      if (isTextDelimited) {
        rowArr.push(String(cell.v ?? cell.w ?? ''));
        continue;
      }

      const hasFormula = typeof cell.f === 'string' && cell.f.length > 0;

      // Formula without any cached value: never import formula syntax or invent 0
      if (hasFormula && (cell.v === undefined || cell.v === null)) {
        formulaWithoutCachedValueCount++;
        if (formulaWithoutCacheSamples.length < 5) {
          formulaWithoutCacheSamples.push(addrStr);
        }
        rowArr.push('');
        continue;
      }

      // Excel error cell (e.g. #DIV/0!, #VALUE!, #REF!, #N/A): never import as a student mark
      if (cell.t === 'e') {
        errorCellCount++;
        const errDisplay = typeof cell.w === 'string' && cell.w ? cell.w : 'Error';
        if (errorCellSamples.length < 5) {
          errorCellSamples.push(`${addrStr} (${errDisplay})`);
        }
        rowArr.push('');
        continue;
      }

      if (hasFormula) {
        formulaCachedCount++;
      }

      if (cell.t === 's') {
        rowArr.push(String(cell.v ?? ''));
      } else if (cell.t === 'b') {
        rowArr.push(cell.v ? 'TRUE' : 'FALSE');
      } else if (cell.t === 'd') {
        if (typeof cell.w === 'string' && cell.w.trim() !== '') {
          rowArr.push(cell.w);
        } else if (cell.v instanceof Date) {
          rowArr.push(cell.v.toISOString().slice(0, 10));
        } else {
          rowArr.push(String(cell.v ?? ''));
        }
      } else if (cell.t === 'n') {
        const numVal = typeof cell.v === 'number' ? cell.v : Number(cell.v);
        if (
          Number.isFinite(numVal) &&
          Math.abs(numVal) > Number.MAX_SAFE_INTEGER
        ) {
          precisionWarningCount++;
          if (precisionWarningSamples.length < 5) {
            precisionWarningSamples.push(addrStr);
          }
        }

        const formatted = typeof cell.w === 'string' ? cell.w.trim() : '';
        const isScientificFormatted = /[eE][+-]?\d+$/.test(formatted);
        if (formatted !== '' && !isScientificFormatted) {
          rowArr.push(formatted);
        } else if (Number.isFinite(numVal)) {
          rowArr.push(formatNumberWithoutScientific(numVal));
        } else {
          rowArr.push(formatted);
        }
      } else {
        rowArr.push(String(cell.v ?? cell.w ?? ''));
      }
    }
    matrix.push(rowArr);
  }

  const trimmed = trimEmptyEdgesWithStats(matrix);
  if (trimmed.rows.length === 0) {
    return { rows: [], diagnostics: emptyDiag };
  }

  // Count merged cell ranges intersecting the preserved table bounds
  const keptStartR = minR + trimmed.trimmedLeadingRows;
  const keptEndR = keptStartR + trimmed.rows.length - 1;
  const keptStartC = minC;
  const keptEndC = keptStartC + (trimmed.rows[0]?.length ?? 1) - 1;
  const merges = Array.isArray(sheet['!merges']) ? sheet['!merges'] : [];
  let mergedCellCount = 0;
  for (const m of merges) {
    if (!m?.s || !m?.e) continue;
    const intersects =
      m.e.r >= keptStartR &&
      m.s.r <= keptEndR &&
      m.e.c >= keptStartC &&
      m.s.c <= keptEndC;
    if (intersects) {
      mergedCellCount++;
    }
  }

  return {
    rows: trimmed.rows,
    diagnostics: {
      trimmedLeadingRows: trimmed.trimmedLeadingRows,
      trimmedTrailingRows: trimmed.trimmedTrailingRows,
      trimmedTrailingCols: trimmed.trimmedTrailingCols,
      internalBlankRows: trimmed.internalBlankRows,
      internalBlankCols: trimmed.internalBlankCols,
      mergedCellCount,
      formulaCachedCount,
      formulaWithoutCachedValueCount,
      formulaWithoutCacheSamples,
      errorCellCount,
      errorCellSamples,
      precisionWarningCount,
      precisionWarningSamples,
    },
  };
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
    const isTextDelimited = ext === 'csv' || ext === 'tsv' || ext === 'txt';

    if (isTextDelimited) {
      const rawText = await file.text();
      if (rawText.includes('\u0000')) {
        throw new ImportValidationError(
          'The selected file contains binary data and is not a valid text/CSV file.'
        );
      }
      const text = rawText.replace(/^\uFEFF/, '');
      if (text.trim().length === 0) {
        throw new ImportValidationError(
          'The selected file does not contain any readable columns or rows.'
        );
      }

      const fs =
        ext === 'tsv'
          ? '\t'
          : ext === 'txt'
            ? detectTxtFieldSeparator(text)
            : undefined;

      workbook = XLSX.read(text, {
        type: 'string',
        raw: true,
        cellFormula: false,
        cellHTML: false,
        cellStyles: false,
        cellNF: false,
        sheetStubs: false,
        ...(fs ? { FS: fs } : {}),
      });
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
      } else if (ext === 'xls') {
        if (
          !hasOleSignature(bytes) &&
          !hasBiffSignature(bytes) &&
          !hasZipSignature(bytes) &&
          !looksLikeTextMarkup(bytes) &&
          containsBinaryControlBytes(bytes)
        ) {
          throw new ImportValidationError(
            'The selected .xls file is malformed or not a valid Excel workbook.'
          );
        }
      }

      workbook = XLSX.read(bytes, {
        type: 'array',
        raw: false,
        cellFormula: true,
        cellHTML: false,
        cellStyles: false,
        cellNF: true,
        sheetStubs: false,
      });
    }

    if (!workbook || !Array.isArray(workbook.SheetNames) || workbook.SheetNames.length === 0) {
      throw new ImportValidationError('No readable worksheets were found in the selected file.');
    }

    if (workbook.SheetNames.length > maxSheets) {
      throw new ImportValidationError(
        `This workbook contains ${workbook.SheetNames.length} worksheets, exceeding the maximum limit of ${maxSheets} worksheets.`
      );
    }

    const sheets: ParsedSheetTable[] = [];
    const skippedEmptySheets: string[] = [];

    for (let i = 0; i < workbook.SheetNames.length; i++) {
      if (i > 0 && file.size >= LARGE_FILE_YIELD_BYTES) {
        await yieldToMainThread();
      }
      const sheetName = workbook.SheetNames[i];
      const sheet = workbook.Sheets?.[sheetName];
      const extracted = extractSheetTable(
        XLSX,
        sheet,
        sheetName,
        {
          maxRowsPerSheet,
          maxColsPerSheet,
          maxParsedCells,
        },
        isTextDelimited
      );
      if (extracted.rows.length > 0) {
        sheets.push({
          sheetName,
          rows: extracted.rows,
          suggestedHasHeader: detectHasHeaderRow(extracted.rows),
          diagnostics: extracted.diagnostics,
        });
      } else {
        skippedEmptySheets.push(sheetName);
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
      ...(skippedEmptySheets.length > 0 ? { skippedEmptySheets } : {}),
    };
  } catch (err) {
    throw new ImportValidationError(normalizeParseErrorMessage(err));
  }
}

export function resolveHeaderRowIndex(
  headerChoice: HeaderRowChoice,
  totalRows: number
): number | null {
  if (headerChoice === false || headerChoice === null) return null;
  if (headerChoice === true) return totalRows > 0 ? 0 : null;
  if (Number.isInteger(headerChoice) && headerChoice >= 0 && headerChoice < totalRows) {
    return headerChoice;
  }
  return null;
}

export function collectSheetWarnings(
  table: ParsedSheetTable,
  headerRowIndex: number | null,
  duplicateHeaders: DuplicateHeaderInfo[],
  missingHeaderCount: number,
  skippedEmptySheets: string[] = []
): string[] {
  const warnings: string[] = [];
  const d = table.diagnostics;

  if (skippedEmptySheets.length > 0) {
    warnings.push(
      `Skipped ${skippedEmptySheets.length} empty ${skippedEmptySheets.length === 1 ? 'worksheet' : 'worksheets'}: ${skippedEmptySheets.join(', ')}.`
    );
  }

  if (headerRowIndex !== null && headerRowIndex > 0) {
    warnings.push(
      `Skipped ${headerRowIndex} ${headerRowIndex === 1 ? 'row' : 'rows'} above header Row ${headerRowIndex + 1}.`
    );
  }

  if (d && d.formulaWithoutCachedValueCount > 0) {
    const sampleText =
      d.formulaWithoutCacheSamples.length > 0
        ? ` (${d.formulaWithoutCacheSamples.join(', ')})`
        : '';
    warnings.push(
      `${d.formulaWithoutCachedValueCount} formula ${d.formulaWithoutCachedValueCount === 1 ? 'cell has' : 'cells have'} no cached value${sampleText} and ${d.formulaWithoutCachedValueCount === 1 ? 'was' : 'were'} left blank. Open and re-save in Excel if calculated values are needed.`
    );
  }

  if (d && d.errorCellCount > 0) {
    const sampleText = d.errorCellSamples.length > 0 ? ` (${d.errorCellSamples.join(', ')})` : '';
    warnings.push(
      `${d.errorCellCount} formula error ${d.errorCellCount === 1 ? 'cell' : 'cells'}${sampleText} ${d.errorCellCount === 1 ? 'was' : 'were'} left blank.`
    );
  }

  if (d && d.precisionWarningCount > 0) {
    const sampleText =
      d.precisionWarningSamples.length > 0
        ? ` (${d.precisionWarningSamples.join(', ')})`
        : '';
    warnings.push(
      `${d.precisionWarningCount} 16+ digit numeric ${d.precisionWarningCount === 1 ? 'cell' : 'cells'}${sampleText} may have lost trailing precision in Excel; format long ID columns as Text in Excel for exact digits.`
    );
  }

  if (d && d.mergedCellCount > 0) {
    warnings.push(
      `${d.mergedCellCount} merged cell ${d.mergedCellCount === 1 ? 'region' : 'regions'} found; only the top-left cell value was kept and spanned cells remain blank.`
    );
  }

  if (duplicateHeaders.length > 0) {
    const dupText = duplicateHeaders
      .map((item) => `"${item.header}" (×${item.count})`)
      .join(', ');
    warnings.push(`Duplicate column headers detected: ${dupText}.`);
  }

  if (missingHeaderCount > 0) {
    warnings.push(
      `${missingHeaderCount} column ${missingHeaderCount === 1 ? 'header is' : 'headers are'} blank — fill ${missingHeaderCount === 1 ? 'it' : 'them'} in Setup below.`
    );
  }

  if (d && d.internalBlankRows > 0) {
    warnings.push(
      `${d.internalBlankRows} internal blank ${d.internalBlankRows === 1 ? 'row' : 'rows'} preserved in place.`
    );
  }

  if (d && d.internalBlankCols > 0) {
    warnings.push(
      `${d.internalBlankCols} entirely blank ${d.internalBlankCols === 1 ? 'column' : 'columns'} preserved to keep alignment.`
    );
  }

  return warnings;
}

export function buildImportedSession(
  fileName: string,
  table: ParsedSheetTable,
  headerChoice: HeaderRowChoice,
  includeDataRows: boolean,
  existingSession?: SheetSession,
  skippedEmptySheets: string[] = []
): ImportedSessionResult {
  const rawRows = table.rows;
  const colCount = Math.max(1, rawRows[0]?.length ?? 1);
  const headerRowIndex = resolveHeaderRowIndex(headerChoice, rawRows.length);
  const skippedRowsAboveHeader = headerRowIndex !== null ? headerRowIndex : 0;

  const headerValues =
    headerRowIndex !== null
      ? Array.from({ length: colCount }, (_, c) => rawRows[headerRowIndex]?.[c]?.trim() ?? '')
      : Array.from({ length: colCount }, () => '');

  const missingHeaderCount = headerValues.filter((h) => h === '').length;
  const duplicateHeaders = findDuplicateHeaders(headerValues);
  const dataSourceRows =
    headerRowIndex !== null ? rawRows.slice(headerRowIndex + 1) : rawRows;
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
    name: baseName || existingSession?.config.name || 'Imported Sheet',
    columns,
    initialRowCount: finalRows.length,
    rowHeaderMode: 'auto' as const,
    rowHeaderPrefix: existingSession?.config.rowHeaderPrefix || 'SL No.',
    customRowHeaders: [],
    includeRowHeaderInExport: existingSession?.config.includeRowHeaderInExport ?? false,
    skipSequentialInEntry: true,
  };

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

  const warnings = collectSheetWarnings(
    table,
    headerRowIndex,
    duplicateHeaders,
    missingHeaderCount,
    skippedEmptySheets
  );

  const d = table.diagnostics;
  const summaryNotes: string[] = [...warnings];
  if (!includeDataRows && dataSourceRows.length > 0) {
    summaryNotes.push(
      `${dataSourceRows.length} data ${dataSourceRows.length === 1 ? 'row was' : 'rows were'} excluded (headers/template only).`
    );
  }
  if (d && d.formulaCachedCount > 0) {
    summaryNotes.push(
      `Imported cached values for ${d.formulaCachedCount} formula ${d.formulaCachedCount === 1 ? 'cell' : 'cells'}.`
    );
  }
  if (d && (d.trimmedLeadingRows > 0 || d.trimmedTrailingRows > 0 || d.trimmedTrailingCols > 0)) {
    const edgeParts: string[] = [];
    if (d.trimmedLeadingRows > 0) edgeParts.push(`${d.trimmedLeadingRows} leading blank rows`);
    if (d.trimmedTrailingRows > 0) edgeParts.push(`${d.trimmedTrailingRows} trailing blank rows`);
    if (d.trimmedTrailingCols > 0) edgeParts.push(`${d.trimmedTrailingCols} trailing blank columns`);
    summaryNotes.push(`Trimmed outer empty margins (${edgeParts.join(', ')}).`);
  }

  const colWord = colCount === 1 ? 'column' : 'columns';
  const sheetLabel = table.sheetName ? ` (sheet "${table.sheetName}")` : '';
  const rowPart =
    importedRowCount > 0
      ? `${importedRowCount} ${importedRowCount === 1 ? 'entry' : 'entries'} across `
      : 'template with ';
  const actionPart =
    missingHeaderCount > 0
      ? ' Fill in the missing column headers highlighted below before starting Fast Entry.'
      : ' Review column headers or modes below, then start Fast Entry.';
  const notesPart = summaryNotes.length > 0 ? ` Notes: ${summaryNotes.join(' ')}` : '';
  const summaryText = `Imported ${rowPart}${colCount} ${colWord} from ${fileName}${sheetLabel}.${actionPart}${notesPart}`;

  return {
    session,
    missingHeaderCount,
    importedRowCount,
    colCount,
    skippedRowsAboveHeader,
    duplicateHeaders,
    warnings,
    summaryText,
  };
}
