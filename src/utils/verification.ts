import { ColumnConfig, SheetSession } from '../types';
import { CalculationCellError, evaluateSheetCalculations } from './calculations';
import { generateSequentialValue, validateCellValue } from './seqAndSuffix';

const EXPLICIT_ID_HEADER_REGEX =
  /^(student\s*id|student\s*no\.?|student\s*number|id|roll(\s*no\.?|\s*number)?|reg(\s*no\.?|\s*number)?|registration(\s*no\.?|\s*number)?|candidate\s*id|exam\s*id|index(\s*no\.?|\s*number)?|matric(\s*no\.?|\s*number)?|seat\s*no\.?|hall\s*ticket|adm(ission)?\s*no\.?)$/i;

const EXPLICIT_SCORE_HEADER_REGEX =
  /^(q\d+|question\s*\d+|part\s*[a-z0-9]+|score|marks?|total|grade|points?|remarks?)$/i;

/**
 * Determine whether a column acts as a student identifier column.
 * Never assumes column 0 is an ID: honors explicit `col.isIdentifier` first,
 * otherwise infers from configured header or sequential/suffix ID mode.
 */
export function isIdentifierColumn(col: ColumnConfig): boolean {
  if (col.mode === 'calculated') {
    return col.isIdentifier === true;
  }
  if (typeof col.isIdentifier === 'boolean') {
    return col.isIdentifier;
  }
  const trimmed = col.header.trim();
  if (trimmed && EXPLICIT_ID_HEADER_REGEX.test(trimmed)) {
    return true;
  }
  if (trimmed && EXPLICIT_SCORE_HEADER_REGEX.test(trimmed)) {
    return false;
  }
  return col.mode === 'sequential' || col.mode === 'suffix';
}

export function isRequiredColumn(col: ColumnConfig): boolean {
  if (col.mode === 'calculated') return false;
  return col.required === true;
}

/**
 * Normalize a student ID for duplicate comparison:
 * - Trims leading and trailing whitespace.
 * - Case-insensitive matching.
 * - Preserves all leading zeros ("0042" !== "42", "0042" !== "042", " 0042 " === "0042").
 * - Blank/whitespace-only values normalize to "" and are ignored for duplicate detection.
 * Stored/displayed values are never mutated by normalization.
 */
export function normalizeIdentifierValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.toLowerCase();
}

export type VerificationIssueKind = 'invalid' | 'duplicate' | 'blank_required';

export interface VerificationCellIssue {
  kind: VerificationIssueKind;
  row: number;
  col: number;
  colHeader: string;
  value: string;
  message: string;
  isIdentifier?: boolean;
}

export interface DuplicateIdGroup {
  colIndex: number;
  colHeader: string;
  normalizedValue: string;
  displayValues: string[];
  rows: number[]; // 0-based row indices sorted ascending
  count: number;
}

export interface DuplicateCellMeta {
  normalizedValue: string;
  displayValue: string;
  matchingRows: number[]; // all 0-based rows with this ID in this column
  otherRows: number[]; // other 0-based rows sharing this ID
}

export interface ColumnCompletionStat {
  colIndex: number;
  colId: string;
  colHeader: string;
  isIdentifier: boolean;
  required: boolean;
  filledCount: number;
  activeRowCount: number;
  invalidCount: number;
  blankRequiredCount: number;
  duplicateGroupCount: number;
}

export interface SheetVerificationSummary {
  totalRows: number;
  activeRowCount: number;
  populatedRows: number;
  incompleteRows: number;
  incompleteRowIndices: number[];
  identifierColIndices: number[];
  requiredColIndices: number[];
  blankRequiredCells: VerificationCellIssue[];
  missingRequiredIdCells: VerificationCellIssue[];
  invalidCells: VerificationCellIssue[];
  calculationErrors: CalculationCellError[];
  calculationErrorMap: Record<string, CalculationCellError>;
  cyclicCalculationCols: number[];
  duplicateGroups: DuplicateIdGroup[];
  duplicateOccurrenceCount: number;
  duplicateCells: VerificationCellIssue[];
  duplicateCellMap: Record<string, DuplicateCellMeta>;
  columnStats: ColumnCompletionStat[];
  hasExportWarnings: boolean;
  hasAnyIssues: boolean;
  firstIssue: { row: number; col: number } | null;
}

export interface WorkspaceSheetVerificationItem {
  sheetId: string;
  sheetName: string;
  summary: SheetVerificationSummary;
}

export interface WorkspaceVerificationSummary {
  sheets: WorkspaceSheetVerificationItem[];
  totalRows: number;
  populatedRows: number;
  incompleteRows: number;
  blankRequiredCount: number;
  missingRequiredIdCount: number;
  invalidCount: number;
  calculationErrorCount: number;
  duplicateGroupCount: number;
  duplicateOccurrenceCount: number;
  hasExportWarnings: boolean;
  hasAnyIssues: boolean;
  firstIssue: { sheetId: string; sheetName: string; row: number; col: number } | null;
}

export function isRowPopulated(
  row: string[],
  rowIndex: number,
  columns: ColumnConfig[]
): boolean {
  for (let c = 0; c < columns.length; c++) {
    const val = (row[c] ?? '').trim();
    if (val === '') continue;
    const col = columns[c];
    if (col.mode === 'calculated') {
      continue;
    }
    if (col.mode === 'sequential') {
      if (val !== generateSequentialValue(col, rowIndex)) {
        return true;
      }
    } else {
      return true;
    }
  }
  return false;
}

export function getCellIssueKey(row: number, col: number): string {
  return `${row}:${col}`;
}

export function verifySheetSession(session: SheetSession): SheetVerificationSummary {
  const { config, rows } = session;
  const columns = config.columns;
  const totalRows = rows.length;

  const identifierColIndices: number[] = [];
  const requiredColIndices: number[] = [];
  const colHeaders = columns.map((col, idx) => col.header.trim() || `Column ${idx + 1}`);

  columns.forEach((col, idx) => {
    if (isIdentifierColumn(col)) {
      identifierColIndices.push(idx);
    }
    if (isRequiredColumn(col)) {
      requiredColIndices.push(idx);
    }
  });

  // Determine populated rows & active row horizon (excludes trailing untouched blank/auto-seq rows)
  let populatedRows = 0;
  let lastActiveRow = -1;
  for (let r = 0; r < totalRows; r++) {
    const row = rows[r] ?? [];
    if (isRowPopulated(row, r, columns)) {
      populatedRows++;
      lastActiveRow = r;
    }
  }
  const activeRowCount = lastActiveRow >= 0 ? lastActiveRow + 1 : 0;

  // Incomplete rows & blank required cells within active rows [0 .. lastActiveRow]
  const incompleteRowIndices: number[] = [];
  const blankRequiredCells: VerificationCellIssue[] = [];
  const missingRequiredIdCells: VerificationCellIssue[] = [];
  const colFilledCounts = columns.map(() => 0);
  const colBlankRequiredCounts = columns.map(() => 0);
  const colInvalidCounts = columns.map(() => 0);

  const calcEval = evaluateSheetCalculations(session);

  for (let r = 0; r < activeRowCount; r++) {
    const row = calcEval.rows[r] ?? rows[r] ?? [];
    let hasBlank = false;
    for (let c = 0; c < columns.length; c++) {
      const col = columns[c];
      const rawVal = row[c] ?? '';
      const trimmed = rawVal.trim();
      if (trimmed === '') {
        if (col.mode !== 'calculated') {
          hasBlank = true;
        }
        if (isRequiredColumn(col)) {
          const isId = isIdentifierColumn(col);
          colBlankRequiredCounts[c]++;
          const issue: VerificationCellIssue = {
            kind: 'blank_required',
            row: r,
            col: c,
            colHeader: colHeaders[c],
            value: rawVal,
            message: isId
              ? `Missing required ID in ${colHeaders[c]}`
              : `Required value missing in ${colHeaders[c]}`,
            isIdentifier: isId,
          };
          blankRequiredCells.push(issue);
          if (isId) {
            missingRequiredIdCells.push(issue);
          }
        }
      } else {
        colFilledCounts[c]++;
      }
    }
    if (hasBlank) {
      incompleteRowIndices.push(r);
    }
  }

  // Invalid non-empty cells across ALL rows (explicitly distinct from blank cells)
  const invalidCells: VerificationCellIssue[] = [];
  for (let r = 0; r < totalRows; r++) {
    const row = rows[r] ?? [];
    for (let c = 0; c < columns.length; c++) {
      const col = columns[c];
      const rawVal = row[c] ?? '';
      if (rawVal.trim() === '') continue;
      const check = validateCellValue(col, rawVal);
      if (!check.valid) {
        colInvalidCounts[c]++;
        invalidCells.push({
          kind: 'invalid',
          row: r,
          col: c,
          colHeader: colHeaders[c],
          value: rawVal,
          message: check.message || 'Invalid value',
        });
      }
    }
  }

  for (const calcErr of calcEval.cellErrors) {
    colInvalidCounts[calcErr.col]++;
  }

  // Duplicate non-empty student IDs across ALL rows per identifier column
  const duplicateGroups: DuplicateIdGroup[] = [];
  const duplicateCells: VerificationCellIssue[] = [];
  const duplicateCellMap: Record<string, DuplicateCellMeta> = {};
  const colDuplicateGroupCounts = columns.map(() => 0);
  let duplicateOccurrenceCount = 0;

  for (const c of identifierColIndices) {
    const byNorm = new Map<string, { rows: number[]; displaySet: Set<string>; displayList: string[] }>();
    for (let r = 0; r < totalRows; r++) {
      const rawVal = rows[r]?.[c] ?? '';
      const norm = normalizeIdentifierValue(rawVal);
      if (!norm) continue; // Ignore blank IDs for duplicate detection
      const trimmedDisplay = rawVal.trim();
      let bucket = byNorm.get(norm);
      if (!bucket) {
        bucket = { rows: [], displaySet: new Set(), displayList: [] };
        byNorm.set(norm, bucket);
      }
      bucket.rows.push(r);
      if (!bucket.displaySet.has(trimmedDisplay)) {
        bucket.displaySet.add(trimmedDisplay);
        bucket.displayList.push(trimmedDisplay);
      }
    }

    for (const [norm, bucket] of byNorm.entries()) {
      if (bucket.rows.length < 2) continue;
      colDuplicateGroupCounts[c]++;
      duplicateOccurrenceCount += bucket.rows.length;
      duplicateGroups.push({
        colIndex: c,
        colHeader: colHeaders[c],
        normalizedValue: norm,
        displayValues: bucket.displayList,
        rows: bucket.rows,
        count: bucket.rows.length,
      });

      for (const r of bucket.rows) {
        const otherRows = bucket.rows.filter((other) => other !== r);
        const rawVal = rows[r]?.[c] ?? '';
        const otherLabels = otherRows.map((idx) => idx + 1).join(', ');
        duplicateCellMap[getCellIssueKey(r, c)] = {
          normalizedValue: norm,
          displayValue: rawVal.trim(),
          matchingRows: bucket.rows,
          otherRows,
        };
        duplicateCells.push({
          kind: 'duplicate',
          row: r,
          col: c,
          colHeader: colHeaders[c],
          value: rawVal,
          message: `Duplicate ID "${rawVal.trim()}" in ${colHeaders[c]} (also on row ${otherLabels})`,
          isIdentifier: true,
        });
      }
    }
  }

  duplicateCells.sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));

  const columnStats: ColumnCompletionStat[] = columns.map((col, idx) => ({
    colIndex: idx,
    colId: col.id,
    colHeader: colHeaders[idx],
    isIdentifier: isIdentifierColumn(col),
    required: isRequiredColumn(col),
    filledCount: colFilledCounts[idx],
    activeRowCount,
    invalidCount: colInvalidCounts[idx],
    blankRequiredCount: colBlankRequiredCounts[idx],
    duplicateGroupCount: colDuplicateGroupCounts[idx],
  }));

  const hasExportWarnings =
    duplicateGroups.length > 0 ||
    invalidCells.length > 0 ||
    calcEval.cellErrors.length > 0 ||
    blankRequiredCells.length > 0;
  const hasAnyIssues = hasExportWarnings || incompleteRowIndices.length > 0;

  let firstIssue: { row: number; col: number } | null = null;
  if (invalidCells.length > 0) {
    firstIssue = { row: invalidCells[0].row, col: invalidCells[0].col };
  } else if (calcEval.cellErrors.length > 0) {
    firstIssue = { row: calcEval.cellErrors[0].row, col: calcEval.cellErrors[0].col };
  } else if (duplicateCells.length > 0) {
    firstIssue = { row: duplicateCells[0].row, col: duplicateCells[0].col };
  } else if (blankRequiredCells.length > 0) {
    firstIssue = { row: blankRequiredCells[0].row, col: blankRequiredCells[0].col };
  } else if (incompleteRowIndices.length > 0) {
    const r = incompleteRowIndices[0];
    const row = rows[r] ?? [];
    const blankCol = columns.findIndex(
      (col, c) => col.mode !== 'calculated' && (row[c] ?? '').trim() === ''
    );
    firstIssue = { row: r, col: blankCol >= 0 ? blankCol : 0 };
  }

  return {
    totalRows,
    activeRowCount,
    populatedRows,
    incompleteRows: incompleteRowIndices.length,
    incompleteRowIndices,
    identifierColIndices,
    requiredColIndices,
    blankRequiredCells,
    missingRequiredIdCells,
    invalidCells,
    calculationErrors: calcEval.cellErrors,
    calculationErrorMap: calcEval.cellErrorMap,
    cyclicCalculationCols: calcEval.cyclicColIndices,
    duplicateGroups,
    duplicateOccurrenceCount,
    duplicateCells,
    duplicateCellMap,
    columnStats,
    hasExportWarnings,
    hasAnyIssues,
    firstIssue,
  };
}

export function verifyWorkspaceSessions(sessions: SheetSession[]): WorkspaceVerificationSummary {
  const sheets: WorkspaceSheetVerificationItem[] = sessions.map((session) => ({
    sheetId: session.config.id,
    sheetName: session.config.name,
    summary: verifySheetSession(session),
  }));

  let totalRows = 0;
  let populatedRows = 0;
  let incompleteRows = 0;
  let blankRequiredCount = 0;
  let missingRequiredIdCount = 0;
  let invalidCount = 0;
  let calculationErrorCount = 0;
  let duplicateGroupCount = 0;
  let duplicateOccurrenceCount = 0;
  let firstIssue: WorkspaceVerificationSummary['firstIssue'] = null;

  for (const item of sheets) {
    const s = item.summary;
    totalRows += s.totalRows;
    populatedRows += s.populatedRows;
    incompleteRows += s.incompleteRows;
    blankRequiredCount += s.blankRequiredCells.length;
    missingRequiredIdCount += s.missingRequiredIdCells.length;
    invalidCount += s.invalidCells.length;
    calculationErrorCount += s.calculationErrors.length;
    duplicateGroupCount += s.duplicateGroups.length;
    duplicateOccurrenceCount += s.duplicateOccurrenceCount;

    if (!firstIssue && s.hasExportWarnings && s.firstIssue) {
      firstIssue = {
        sheetId: item.sheetId,
        sheetName: item.sheetName,
        row: s.firstIssue.row,
        col: s.firstIssue.col,
      };
    }
  }

  if (!firstIssue) {
    for (const item of sheets) {
      if (item.summary.firstIssue) {
        firstIssue = {
          sheetId: item.sheetId,
          sheetName: item.sheetName,
          row: item.summary.firstIssue.row,
          col: item.summary.firstIssue.col,
        };
        break;
      }
    }
  }

  const hasExportWarnings =
    duplicateGroupCount > 0 ||
    invalidCount > 0 ||
    calculationErrorCount > 0 ||
    blankRequiredCount > 0;
  const hasAnyIssues = hasExportWarnings || incompleteRows > 0;

  return {
    sheets,
    totalRows,
    populatedRows,
    incompleteRows,
    blankRequiredCount,
    missingRequiredIdCount,
    invalidCount,
    calculationErrorCount,
    duplicateGroupCount,
    duplicateOccurrenceCount,
    hasExportWarnings,
    hasAnyIssues,
    firstIssue,
  };
}

export function describeSheetVerificationWarnings(summary: SheetVerificationSummary): string[] {
  const parts: string[] = [];
  if (summary.duplicateGroups.length > 0) {
    parts.push(
      `${summary.duplicateGroups.length} duplicate student ${
        summary.duplicateGroups.length === 1 ? 'ID' : 'IDs'
      } (${summary.duplicateOccurrenceCount} ${
        summary.duplicateOccurrenceCount === 1 ? 'row' : 'rows'
      })`
    );
  }
  if (summary.invalidCells.length > 0) {
    parts.push(
      `${summary.invalidCells.length} invalid ${
        summary.invalidCells.length === 1 ? 'value' : 'values'
      }`
    );
  }
  if (summary.calculationErrors.length > 0) {
    parts.push(
      `${summary.calculationErrors.length} calculation ${
        summary.calculationErrors.length === 1 ? 'error' : 'errors'
      }`
    );
  }
  if (summary.blankRequiredCells.length > 0) {
    const idCount = summary.missingRequiredIdCells.length;
    const otherCount = summary.blankRequiredCells.length - idCount;
    if (idCount > 0 && otherCount > 0) {
      parts.push(
        `${idCount} missing required ${idCount === 1 ? 'ID' : 'IDs'} and ${otherCount} other missing required ${
          otherCount === 1 ? 'value' : 'values'
        }`
      );
    } else if (idCount > 0) {
      parts.push(
        `${idCount} missing required ${idCount === 1 ? 'ID' : 'IDs'}`
      );
    } else {
      parts.push(
        `${otherCount} missing required ${otherCount === 1 ? 'value' : 'values'}`
      );
    }
  }
  return parts;
}
