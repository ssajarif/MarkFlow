import { ColumnConfig, SheetConfig, SheetSession } from '../types';

export function makeId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function createDefaultColumn(index: number, overrides?: Partial<ColumnConfig>): ColumnConfig {
  return {
    id: makeId(),
    header: index === 0 ? 'Student ID' : `Q${index}`,
    mode: 'standard',
    seqPrefix: '2106',
    seqStart: 1,
    seqStep: 1,
    seqPadLength: 3,
    suffixPrefix: '20260',
    suffixDigits: 3,
    suffixZeroPad: true,
    autoAdvanceOnDigits: false,
    validation: {
      enabled: false,
      min: '',
      max: '',
      integerOnly: false,
      blockInvalidAdvance: true,
      allowedKeywords: [],
    },
    ...overrides,
  };
}

export interface ValidationResult {
  valid: boolean;
  message: string | null;
}

export function isAllowedKeyword(col: ColumnConfig, rawInput: string): boolean {
  const rule = col.validation;
  if (!rule || !rule.enabled) return false;
  const trimmed = rawInput.trim();
  if (!trimmed) return false;
  const keywords = (rule.allowedKeywords ?? [])
    .map((kw) => kw.trim())
    .filter((kw) => kw.length > 0);
  return keywords.some((kw) => kw.toLowerCase() === trimmed.toLowerCase());
}

export function validateCellValue(col: ColumnConfig, rawInput: string): ValidationResult {
  const rule = col.validation;
  if (!rule || !rule.enabled) {
    return { valid: true, message: null };
  }

  // For suffix mode, validate the typed suffix digits if rawInput has prefix stripped, or strip prefix if full value passed
  const valueToCheck =
    col.mode === 'suffix' ? extractSuffixPart(col, rawInput).trim() : rawInput.trim();

  // Empty values are allowed so users can skip or clear cells unless they type something invalid
  if (valueToCheck === '') {
    return { valid: true, message: null };
  }

  const keywords = (rule.allowedKeywords ?? [])
    .map((kw) => kw.trim())
    .filter((kw) => kw.length > 0);
  if (keywords.some((kw) => kw.toLowerCase() === valueToCheck.toLowerCase())) {
    return { valid: true, message: null };
  }

  const num = Number(valueToCheck);
  if (!Number.isFinite(num) || !/^-?\d+(\.\d+)?$/.test(valueToCheck)) {
    return {
      valid: false,
      message:
        keywords.length > 0
          ? `Must be a number or: ${keywords.join(', ')}`
          : 'Must be a valid number',
    };
  }

  if (rule.integerOnly && !Number.isInteger(num)) {
    return { valid: false, message: 'Whole numbers only' };
  }

  const hasMin = rule.min.trim() !== '' && Number.isFinite(Number(rule.min));
  const hasMax = rule.max.trim() !== '' && Number.isFinite(Number(rule.max));
  const minVal = hasMin ? Number(rule.min) : -Infinity;
  const maxVal = hasMax ? Number(rule.max) : Infinity;

  if (hasMin && hasMax && (num < minVal || num > maxVal)) {
    return { valid: false, message: `Must be between ${rule.min} and ${rule.max}` };
  }
  if (hasMin && num < minVal) {
    return { valid: false, message: `Must be ≥ ${rule.min}` };
  }
  if (hasMax && num > maxVal) {
    return { valid: false, message: `Must be ≤ ${rule.max}` };
  }

  return { valid: true, message: null };
}

export function generateSequentialValue(col: ColumnConfig, rowIndex: number): string {
  const numericVal =
    (Number.isFinite(col.seqStart) ? col.seqStart : 1) +
    rowIndex * (Number.isFinite(col.seqStep) ? col.seqStep : 1);
  const strNum = String(numericVal);
  const pad = col.seqPadLength > 0 ? strNum.padStart(col.seqPadLength, '0') : strNum;
  return `${col.seqPrefix ?? ''}${pad}`;
}

export function combineSuffixValue(col: ColumnConfig, rawSuffix: string): string {
  const trimmed = rawSuffix.trim();
  if (!trimmed) return '';
  // Preserve allowed keywords (e.g. Absent, Cancelled, Expelled) without prefixing or truncating
  if (isAllowedKeyword(col, trimmed)) {
    return trimmed;
  }
  const maxDigits = Math.max(1, col.suffixDigits || 1);
  const clipped = trimmed.slice(-maxDigits);
  const digitsPart =
    col.suffixZeroPad && col.suffixDigits > 0 && /^\d+$/.test(clipped)
      ? clipped.padStart(col.suffixDigits, '0')
      : clipped;
  return `${col.suffixPrefix ?? ''}${digitsPart}`;
}

export function extractSuffixPart(col: ColumnConfig, fullValue: string): string {
  if (!fullValue) return '';
  if (isAllowedKeyword(col, fullValue)) {
    return fullValue.trim();
  }
  const prefix = col.suffixPrefix ?? '';
  if (prefix && fullValue.startsWith(prefix)) {
    return fullValue.slice(prefix.length);
  }
  return fullValue;
}

export function extractRawSuffixInput(col: ColumnConfig, fullValue: string): string {
  const part = extractSuffixPart(col, fullValue);
  if (!part) return '';
  if (isAllowedKeyword(col, part)) {
    return part;
  }
  const maxDigits = Math.max(1, col.suffixDigits || 1);
  const stripped =
    col.suffixZeroPad && /^\d+$/.test(part) ? part.replace(/^0+(?=\d)/, '') : part;
  return stripped.slice(-maxDigits);
}

export function formatSuffixDisplay(col: ColumnConfig, rawSuffix: string): string {
  if (!rawSuffix) return '';
  if (isAllowedKeyword(col, rawSuffix)) {
    return rawSuffix.trim();
  }
  const maxDigits = Math.max(1, col.suffixDigits || 1);
  const clipped = rawSuffix.slice(-maxDigits);
  if (col.suffixZeroPad && col.suffixDigits > 0 && /^\d+$/.test(clipped)) {
    return clipped.padStart(col.suffixDigits, '0');
  }
  return clipped;
}

export function generateRowHeader(config: SheetConfig, rowIndex: number): string {
  if (config.rowHeaderMode === 'custom') {
    const custom = config.customRowHeaders[rowIndex]?.trim();
    if (custom) return custom;
  }
  const prefix = config.rowHeaderPrefix?.trim() || 'SL No.';
  return `${prefix} ${rowIndex + 1}`;
}

export function buildRowHeaders(config: SheetConfig, rowCount: number): string[] {
  return Array.from({ length: rowCount }, (_, i) => generateRowHeader(config, i));
}

export function createPopulatedRow(
  columns: ColumnConfig[],
  rowIndex: number,
  existingRow?: string[]
): string[] {
  return columns.map((col, colIdx) => {
    const existing = existingRow?.[colIdx];
    if (col.mode === 'sequential') {
      if (existing !== undefined && existing !== '') {
        return existing;
      }
      return generateSequentialValue(col, rowIndex);
    }
    return existing ?? '';
  });
}

export function columnHasEnteredData(session: SheetSession, colIndex: number): boolean {
  const col = session.config.columns[colIndex];
  if (!col || col.mode === 'sequential') return false;
  return session.rows.some((row) => (row[colIndex] ?? '').trim() !== '');
}

export function applyConfigToSession(
  prevSession: SheetSession,
  nextConfig: SheetConfig,
  forceRefillSequential: boolean
): SheetSession {
  let lastEnteredRow = -1;
  for (let r = prevSession.rows.length - 1; r >= 0; r--) {
    const hasEntered = prevSession.rows[r].some((val, cIdx) => {
      if (prevSession.config.columns[cIdx]?.mode === 'sequential') return false;
      return val.trim() !== '';
    });
    if (hasEntered) {
      lastEnteredRow = r;
      break;
    }
  }
  const targetRowCount = Math.max(nextConfig.initialRowCount, lastEnteredRow + 1, 1);
  const nextRows: string[][] = [];

  for (let r = 0; r < targetRowCount; r++) {
    const oldRow = prevSession.rows[r] ?? [];
    const newRow = nextConfig.columns.map((col) => {
      const prevColIdx = prevSession.config.columns.findIndex((c) => c.id === col.id);
      const prevCol = prevColIdx >= 0 ? prevSession.config.columns[prevColIdx] : undefined;
      const rawPrevVal = prevColIdx >= 0 ? oldRow[prevColIdx] ?? '' : '';
      const prevVal =
        prevCol?.mode === 'sequential' && col.mode !== 'sequential' ? '' : rawPrevVal;
      if (col.mode === 'sequential') {
        if (forceRefillSequential || prevVal === '') {
          return generateSequentialValue(col, r);
        }
        return prevVal;
      }
      return prevVal;
    });
    nextRows.push(newRow);
  }

  const nextRowHeaders = buildRowHeaders(nextConfig, targetRowCount);
  const firstEditableCol = getFirstEditableColumnIndex(nextConfig);

  return {
    config: nextConfig,
    rows: nextRows,
    rowHeaders: nextRowHeaders,
    activeRow: Math.min(prevSession.activeRow, targetRowCount - 1),
    activeCol: Math.min(firstEditableCol, nextConfig.columns.length - 1),
    updatedAt: Date.now(),
    setupCompleted: true,
  };
}

export function getFirstEditableColumnIndex(config: SheetConfig): number {
  if (!config.skipSequentialInEntry) return 0;
  const idx = config.columns.findIndex((c) => c.mode !== 'sequential');
  return idx >= 0 ? idx : 0;
}

export function getEditableColumnIndices(config: SheetConfig): number[] {
  if (!config.skipSequentialInEntry) {
    return config.columns.map((_, i) => i);
  }
  const editable = config.columns
    .map((c, i) => (c.mode !== 'sequential' ? i : -1))
    .filter((i) => i >= 0);
  return editable.length > 0 ? editable : config.columns.map((_, i) => i);
}

export function createInitialSession(): SheetSession {
  const config: SheetConfig = {
    id: makeId(),
    name: 'Exam Script Batch 1',
    columns: [
      createDefaultColumn(0, {
        header: 'Student ID',
        mode: 'sequential',
        seqPrefix: '2106',
        seqStart: 1,
        seqStep: 1,
        seqPadLength: 3,
      }),
      createDefaultColumn(1, { header: 'Part A', mode: 'standard' }),
      createDefaultColumn(2, { header: 'Part B', mode: 'standard' }),
      createDefaultColumn(3, { header: 'Total', mode: 'standard' }),
    ],
    initialRowCount: 1,
    rowHeaderMode: 'auto',
    rowHeaderPrefix: 'SL No.',
    customRowHeaders: [],
    includeRowHeaderInExport: false,
    skipSequentialInEntry: true,
  };

  const rows = Array.from({ length: config.initialRowCount }, (_, r) =>
    createPopulatedRow(config.columns, r)
  );

  return {
    config,
    rows,
    rowHeaders: buildRowHeaders(config, config.initialRowCount),
    activeRow: 0,
    activeCol: getFirstEditableColumnIndex(config),
    updatedAt: Date.now(),
    setupCompleted: false,
  };
}
