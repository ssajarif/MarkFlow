import { ColumnConfig, ColumnMode, SheetConfig, SheetSession } from '../types';
import { recalculateSessionCalculatedColumns } from './calculations';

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

/**
 * Reconciles selected onscreen keypad keywords against the column's canonical `allowedKeywords`.
 * Case-insensitive matching preserves order/deduplication while adopting the current canonical spelling.
 */
export function reconcileKeypadKeywords(
  allowedKeywords: readonly string[] | undefined,
  currentKeypadKeywords: readonly string[] | undefined
): string[] {
  if (!allowedKeywords || allowedKeywords.length === 0) return [];
  if (!currentKeypadKeywords || currentKeypadKeywords.length === 0) return [];

  const canonicalByLower = new Map<string, string>();
  for (const kw of allowedKeywords) {
    const trimmed = String(kw ?? '').trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (!canonicalByLower.has(lower)) {
      canonicalByLower.set(lower, trimmed);
    }
  }

  const result: string[] = [];
  const seen = new Set<string>();
  for (const kw of currentKeypadKeywords) {
    const lower = String(kw ?? '').trim().toLowerCase();
    if (!lower || seen.has(lower)) continue;
    const canonical = canonicalByLower.get(lower);
    if (canonical) {
      seen.add(lower);
      result.push(canonical);
    }
  }
  return result;
}

export function validateCellValue(col: ColumnConfig, rawInput: string): ValidationResult {
  if (col.mode === 'calculated') {
    return { valid: true, message: null };
  }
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
    if (col.mode === 'calculated') {
      return '';
    }
    if (col.mode === 'sequential') {
      if (existing !== undefined && existing !== '') {
        return existing;
      }
      return generateSequentialValue(col, rowIndex);
    }
    return existing ?? '';
  });
}

export interface ColumnDataStats {
  count: number;
  isAutoGeneratedOnly: boolean;
}

export function getColumnDataStats(session: SheetSession, colIndex: number): ColumnDataStats {
  const col = session.config.columns[colIndex];
  if (!col) return { count: 0, isAutoGeneratedOnly: true };

  let count = 0;
  let allMatchSequential = true;

  for (let r = 0; r < session.rows.length; r++) {
    const val = (session.rows[r]?.[colIndex] ?? '').trim();
    if (val !== '') {
      count++;
      if (
        col.mode !== 'calculated' &&
        (col.mode !== 'sequential' || val !== generateSequentialValue(col, r))
      ) {
        allMatchSequential = false;
      }
    }
  }

  return {
    count,
    isAutoGeneratedOnly:
      count === 0 ||
      col.mode === 'calculated' ||
      (col.mode === 'sequential' && allMatchSequential),
  };
}

export function getColumnDataStatsById(session: SheetSession, colId: string): ColumnDataStats {
  const idx = session.config.columns.findIndex((c) => c.id === colId);
  if (idx < 0) return { count: 0, isAutoGeneratedOnly: true };
  return getColumnDataStats(session, idx);
}

export function hasSheetEnteredData(session: SheetSession): boolean {
  return session.config.columns.some((col, idx) => {
    if (col.mode === 'calculated') return false;
    const stats = getColumnDataStats(session, idx);
    return stats.count > 0 && !stats.isAutoGeneratedOnly;
  });
}

export function columnHasEnteredData(session: SheetSession, colIndex: number): boolean {
  const col = session.config.columns[colIndex];
  if (!col || col.mode === 'calculated') return false;
  const stats = getColumnDataStats(session, colIndex);
  return stats.count > 0 && !stats.isAutoGeneratedOnly;
}

export function moveColumnInList(
  columns: ColumnConfig[],
  fromIndex: number,
  toIndex: number
): ColumnConfig[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= columns.length ||
    toIndex >= columns.length ||
    fromIndex === toIndex
  ) {
    return columns;
  }
  const next = [...columns];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function describeModeChangeEffect(
  header: string,
  fromMode: ColumnConfig['mode'],
  toMode: ColumnConfig['mode'],
  valueCount: number
): string {
  const label = header.trim() || 'this column';
  const entryLabel = `${valueCount} existing ${valueCount === 1 ? 'value' : 'values'}`;

  if (toMode === 'calculated') {
    return `Changing "${label}" to Calculated will replace its ${entryLabel} with automatic read-only calculation results.`;
  }
  if (fromMode === 'calculated') {
    const targetName =
      toMode === 'sequential' ? 'Sequential' : toMode === 'suffix' ? 'Last Digits' : 'Standard';
    return `Changing "${label}" from Calculated to ${targetName} will stop automatic recalculation and keep its ${entryLabel} as editable entries.`;
  }
  if (toMode === 'sequential') {
    return `Changing "${label}" to Sequential will preserve its ${entryLabel} and only auto-fill blank cells. Existing entries will not be overwritten.`;
  }
  if (fromMode === 'sequential' && toMode === 'standard') {
    return `Changing "${label}" from Sequential to Standard will preserve its ${entryLabel} as editable entries and stop auto-filling new rows.`;
  }
  if (fromMode === 'sequential' && toMode === 'suffix') {
    return `Changing "${label}" from Sequential to Last Digits will preserve its ${entryLabel}; new or edited entries will apply the fixed prefix automatically.`;
  }
  if (fromMode === 'standard' && toMode === 'suffix') {
    return `Changing "${label}" from Standard to Last Digits will keep its ${entryLabel} untouched; new or edited entries will combine with the fixed prefix.`;
  }
  return `Changing "${label}" from Last Digits to Standard will keep its ${entryLabel} untouched as standard editable entries.`;
}

export type PresetId = 'id-score' | 'seq-multi' | 'suffix-score';

export interface PresetPreservedColumn {
  colId: string;
  fromHeader: string;
  toHeader: string;
  fromMode: ColumnConfig['mode'];
  toMode: ColumnConfig['mode'];
  valueCount: number;
  modeChanged: boolean;
  headerChanged: boolean;
  isAutoGeneratedOnly: boolean;
}

export interface PresetDroppedColumn {
  colId: string;
  header: string;
  valueCount: number;
  isAutoGeneratedOnly: boolean;
}

export interface PresetApplicationPlan {
  preset: PresetId;
  presetLabel: string;
  nextColumns: ColumnConfig[];
  preserved: PresetPreservedColumn[];
  dropped: PresetDroppedColumn[];
  requiresConfirmation: boolean;
  defaultForceRefill: boolean;
}

function normalizeColHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function isIdLikeHeader(header: string): boolean {
  const trimmed = header.trim();
  if (!trimmed) return false;
  return /^(student\s*id|id|roll(\s*no\.?|\s*number)?|reg(\s*no\.?|\s*number)?|registration(\s*no\.?|\s*number)?|candidate\s*id|index(\s*no\.?|\s*number)?|matric(\s*no\.?|\s*number)?)$/i.test(
    trimmed
  );
}

interface PresetTemplateCol {
  kind: 'id' | 'score';
  overrides: Partial<ColumnConfig>;
}

function getPresetDefinition(preset: PresetId): { label: string; templates: PresetTemplateCol[] } {
  if (preset === 'id-score') {
    return {
      label: 'Preset: ID + Score',
      templates: [
        {
          kind: 'id',
          overrides: {
            header: 'Student ID',
            mode: 'sequential',
            seqPrefix: '2106',
            seqStart: 1,
            seqStep: 1,
            seqPadLength: 3,
          },
        },
        {
          kind: 'score',
          overrides: { header: 'Score', mode: 'standard' },
        },
      ],
    };
  }
  if (preset === 'seq-multi') {
    return {
      label: 'Preset: ID + Q1–Q4',
      templates: [
        {
          kind: 'id',
          overrides: {
            header: 'Student ID',
            mode: 'sequential',
            seqPrefix: '2106',
            seqStart: 1,
            seqStep: 1,
            seqPadLength: 3,
          },
        },
        { kind: 'score', overrides: { header: 'Q1', mode: 'standard' } },
        { kind: 'score', overrides: { header: 'Q2', mode: 'standard' } },
        { kind: 'score', overrides: { header: 'Q3', mode: 'standard' } },
        { kind: 'score', overrides: { header: 'Q4', mode: 'standard' } },
      ],
    };
  }
  return {
    label: 'Preset: Last-Digits ID',
    templates: [
      {
        kind: 'id',
        overrides: {
          header: 'Student ID',
          mode: 'suffix',
          suffixPrefix: '20260',
          suffixDigits: 3,
          suffixZeroPad: true,
          autoAdvanceOnDigits: false,
        },
      },
      {
        kind: 'score',
        overrides: { header: 'Score', mode: 'standard' },
      },
    ],
  };
}

export const PRESET_OPTIONS: { id: PresetId; label: string }[] = [
  { id: 'id-score', label: 'Preset: ID + Score' },
  { id: 'seq-multi', label: 'Preset: ID + Q1–Q4' },
  { id: 'suffix-score', label: 'Preset: Last-Digits ID' },
];

function columnMatchesPresetTemplate(col: ColumnConfig, tpl: PresetTemplateCol): boolean {
  const ov = tpl.overrides;
  if (col.header.trim() !== (ov.header ?? '').trim()) return false;
  if (col.mode !== ov.mode) return false;
  if (col.validation?.enabled) return false;
  if (col.required) return false;
  if (tpl.kind === 'id' ? col.isIdentifier === false : Boolean(col.isIdentifier)) return false;

  if (col.mode === 'sequential') {
    return (
      (col.seqPrefix ?? '') === (ov.seqPrefix ?? '') &&
      col.seqStart === ov.seqStart &&
      col.seqStep === ov.seqStep &&
      col.seqPadLength === ov.seqPadLength
    );
  }

  if (col.mode === 'suffix') {
    return (
      (col.suffixPrefix ?? '') === (ov.suffixPrefix ?? '') &&
      col.suffixDigits === ov.suffixDigits &&
      Boolean(col.suffixZeroPad) === Boolean(ov.suffixZeroPad) &&
      Boolean(col.autoAdvanceOnDigits) === Boolean(ov.autoAdvanceOnDigits)
    );
  }

  return true;
}

export function detectActivePreset(config: SheetConfig): PresetId | null {
  for (const { id } of PRESET_OPTIONS) {
    const { templates } = getPresetDefinition(id);
    if (config.columns.length !== templates.length) continue;
    if (templates.every((tpl, idx) => columnMatchesPresetTemplate(config.columns[idx], tpl))) {
      return id;
    }
  }
  return null;
}

export function planPresetApplication(
  currentConfig: SheetConfig,
  session: SheetSession,
  preset: PresetId
): PresetApplicationPlan {
  const { label, templates } = getPresetDefinition(preset);
  const sheetHasUserData = hasSheetEnteredData(session);

  // Check if the sheet is effectively blank/untouched (e.g. default initial sheet with no user data)
  const hasAnyPopulatedCol = currentConfig.columns.some((col) => {
    const stats = getColumnDataStatsById(session, col.id);
    return stats.count > 0 && (!stats.isAutoGeneratedOnly || sheetHasUserData || session.setupCompleted);
  });

  if (!hasAnyPopulatedCol) {
    const nextColumns = templates.map((t, idx) =>
      createDefaultColumn(idx, { ...t.overrides, id: makeId() })
    );
    const hasSeq = nextColumns.some((c) => c.mode === 'sequential');
    return {
      preset,
      presetLabel: label,
      nextColumns,
      preserved: [],
      dropped: [],
      requiresConfirmation: false,
      defaultForceRefill: hasSeq,
    };
  }

  const usedColIds = new Set<string>();
  const preserved: PresetPreservedColumn[] = [];
  let anyMatchedHasExistingValues = false;

  const nextColumns: ColumnConfig[] = templates.map((tpl, idx) => {
    let matched: ColumnConfig | undefined;

    if (tpl.kind === 'id') {
      matched = currentConfig.columns.find((col) => {
        if (usedColIds.has(col.id)) return false;
        if (col.isIdentifier === true) return true;
        if (col.isIdentifier === false) return false;
        if (isIdLikeHeader(col.header)) return true;
        return col.header.trim() === '' && (col.mode === 'sequential' || col.mode === 'suffix');
      });
    } else {
      const targetNorm = normalizeColHeader(tpl.overrides.header ?? '');
      matched = currentConfig.columns.find((col) => {
        if (usedColIds.has(col.id)) return false;
        if (col.mode !== 'standard') return false;
        return normalizeColHeader(col.header) === targetNorm;
      });
    }

    if (matched) {
      usedColIds.add(matched.id);
      const stats = getColumnDataStatsById(session, matched.id);
      const toHeader = tpl.overrides.header ?? matched.header;
      const toMode = tpl.overrides.mode ?? 'standard';
      const modeChanged = matched.mode !== toMode;
      const headerChanged = normalizeColHeader(matched.header) !== normalizeColHeader(toHeader);
      if (stats.count > 0) {
        anyMatchedHasExistingValues = true;
      }
      preserved.push({
        colId: matched.id,
        fromHeader: matched.header.trim() || `Column ${idx + 1}`,
        toHeader,
        fromMode: matched.mode,
        toMode,
        valueCount: stats.count,
        modeChanged,
        headerChanged,
        isAutoGeneratedOnly: stats.isAutoGeneratedOnly,
      });
      return createDefaultColumn(idx, { ...tpl.overrides, id: matched.id });
    }

    return createDefaultColumn(idx, { ...tpl.overrides, id: makeId() });
  });

  const dropped: PresetDroppedColumn[] = [];
  for (let i = 0; i < currentConfig.columns.length; i++) {
    const col = currentConfig.columns[i];
    if (usedColIds.has(col.id)) continue;
    const stats = getColumnDataStatsById(session, col.id);
    if (stats.count > 0 && (!stats.isAutoGeneratedOnly || sheetHasUserData || session.setupCompleted)) {
      dropped.push({
        colId: col.id,
        header: col.header.trim() || `Column ${i + 1}`,
        valueCount: stats.count,
        isAutoGeneratedOnly: stats.isAutoGeneratedOnly,
      });
    }
  }

  const hasAffectedPreservedModeOrHeader = preserved.some(
    (p) =>
      p.valueCount > 0 &&
      (p.modeChanged || p.headerChanged) &&
      (!p.isAutoGeneratedOnly || sheetHasUserData || session.setupCompleted)
  );

  const requiresConfirmation = dropped.length > 0 || hasAffectedPreservedModeOrHeader;

  return {
    preset,
    presetLabel: label,
    nextColumns,
    preserved,
    dropped,
    requiresConfirmation,
    // Never overwrite existing ID/column values automatically when applying a preset to populated columns
    defaultForceRefill: !anyMatchedHasExistingValues && nextColumns.some((c) => c.mode === 'sequential'),
  };
}

export function applyConfigToSession(
  prevSession: SheetSession,
  nextConfig: SheetConfig,
  forceRefillSequential: boolean
): SheetSession {
  let lastEnteredRow = -1;
  for (let r = prevSession.rows.length - 1; r >= 0; r--) {
    const hasEntered = prevSession.rows[r].some((val, cIdx) => {
      const col = prevSession.config.columns[cIdx];
      const trimmed = val.trim();
      if (trimmed === '') return false;
      if (col?.mode === 'calculated') return false;
      if (col?.mode === 'sequential') {
        return trimmed !== generateSequentialValue(col, r);
      }
      return true;
    });
    if (hasEntered) {
      lastEnteredRow = r;
      break;
    }
  }
  const targetRowCount = Math.max(nextConfig.initialRowCount, lastEnteredRow + 1, 1);
  const validColIds = new Set(nextConfig.columns.map((c) => c.id));
  const sanitizedColumns = nextConfig.columns.map((col) => {
    let nextCol = col;
    if (col.validation) {
      const reconciledKeypad = reconcileKeypadKeywords(
        col.validation.allowedKeywords,
        col.validation.keypadKeywords
      );
      if (col.validation.keypadKeywords !== undefined) {
        const { keypadKeywords: _dropped, ...restValidation } = col.validation;
        nextCol = {
          ...nextCol,
          validation: {
            ...restValidation,
            ...(reconciledKeypad.length > 0 ? { keypadKeywords: reconciledKeypad } : {}),
          },
        };
      }
    }
    if (!nextCol.calculation) return nextCol;
    const filteredIds = nextCol.calculation.sourceColIds.filter(
      (id) => id !== nextCol.id && validColIds.has(id)
    );
    const nextWeights = nextCol.calculation.weights
      ? Object.fromEntries(
          Object.entries(nextCol.calculation.weights).filter(([id]) => validColIds.has(id))
        )
      : undefined;
    return {
      ...nextCol,
      calculation: {
        ...nextCol.calculation,
        sourceColIds: filteredIds,
        ...(nextWeights ? { weights: nextWeights } : {}),
      },
    };
  });
  const sanitizedConfig: SheetConfig = { ...nextConfig, columns: sanitizedColumns };

  const draftRows: string[][] = [];
  for (let r = 0; r < targetRowCount; r++) {
    const oldRow = prevSession.rows[r] ?? [];
    const newRow = sanitizedConfig.columns.map((col) => {
      const prevColIdx = prevSession.config.columns.findIndex((c) => c.id === col.id);
      const rawPrevVal = prevColIdx >= 0 ? oldRow[prevColIdx] ?? '' : '';
      if (col.mode === 'sequential') {
        if (forceRefillSequential || rawPrevVal.trim() === '') {
          return generateSequentialValue(col, r);
        }
        return rawPrevVal;
      }
      return rawPrevVal;
    });
    draftRows.push(newRow);
  }

  const nextRowHeaders = buildRowHeaders(sanitizedConfig, targetRowCount);
  const firstEditableCol = getFirstEditableColumnIndex(sanitizedConfig);

  const computedSession = recalculateSessionCalculatedColumns({
    config: sanitizedConfig,
    rows: draftRows,
    rowHeaders: nextRowHeaders,
    activeRow: Math.min(prevSession.activeRow, targetRowCount - 1),
    activeCol: Math.min(firstEditableCol, sanitizedConfig.columns.length - 1),
    updatedAt: prevSession.updatedAt,
    setupCompleted: true,
    revision: prevSession.revision ?? 0,
  });

  const prevSnapshot = JSON.stringify({
    config: prevSession.config,
    rows: prevSession.rows,
    rowHeaders: prevSession.rowHeaders,
    setupCompleted: prevSession.setupCompleted,
  });
  const nextSnapshot = JSON.stringify({
    config: computedSession.config,
    rows: computedSession.rows,
    rowHeaders: computedSession.rowHeaders,
    setupCompleted: true,
  });
  const contentChanged = prevSnapshot !== nextSnapshot;
  const prevRev = prevSession.revision ?? 0;

  return {
    ...computedSession,
    updatedAt: contentChanged ? Date.now() : prevSession.updatedAt,
    revision: contentChanged ? prevRev + 1 : prevRev,
  };
}

export function updateSessionCellValue(
  prev: SheetSession,
  row: number,
  col: number,
  value: string
): SheetSession {
  if (row < 0 || row >= prev.rows.length || col < 0 || col >= prev.config.columns.length) {
    return prev;
  }
  if (prev.config.columns[col]?.mode === 'calculated') {
    return prev;
  }
  if (prev.rows[row]?.[col] === value) {
    return prev;
  }
  const nextRows = prev.rows.map((r, rIdx) => {
    if (rIdx !== row) return r;
    const copy = [...r];
    copy[col] = value;
    return copy;
  });
  return recalculateSessionCalculatedColumns({
    ...prev,
    rows: nextRows,
    updatedAt: Date.now(),
    revision: (prev.revision ?? 0) + 1,
  });
}

export function setSessionCursor(prev: SheetSession, row: number, col: number): SheetSession {
  const clampedRow = Math.max(0, Math.min(prev.rows.length - 1, row));
  const clampedCol = Math.max(0, Math.min(prev.config.columns.length - 1, col));
  if (prev.activeRow === clampedRow && prev.activeCol === clampedCol) {
    return prev;
  }
  return {
    ...prev,
    activeRow: clampedRow,
    activeCol: clampedCol,
  };
}

export function appendSessionRow(
  prev: SheetSession,
  focusNewRow = true,
  targetCol?: number
): SheetSession {
  const nextIndex = prev.rows.length;
  const newRow = createPopulatedRow(prev.config.columns, nextIndex);
  const newHeader = generateRowHeader(prev.config, nextIndex);
  const firstEditable = getFirstEditableColumnIndex(prev.config);
  const resolvedCol =
    targetCol !== undefined &&
    targetCol >= 0 &&
    targetCol < prev.config.columns.length
      ? targetCol
      : firstEditable;
  return recalculateSessionCalculatedColumns({
    ...prev,
    rows: [...prev.rows, newRow],
    rowHeaders: [...prev.rowHeaders, newHeader],
    activeRow: focusNewRow ? nextIndex : prev.activeRow,
    activeCol: focusNewRow ? resolvedCol : prev.activeCol,
    updatedAt: Date.now(),
    revision: (prev.revision ?? 0) + 1,
  });
}

export function resetSessionEnteredData(prev: SheetSession): SheetSession {
  const count = Math.max(1, prev.config.initialRowCount);
  const freshRows = Array.from({ length: count }, (_, r) =>
    createPopulatedRow(prev.config.columns, r)
  );
  return recalculateSessionCalculatedColumns({
    ...prev,
    rows: freshRows,
    rowHeaders: buildRowHeaders(prev.config, count),
    activeRow: 0,
    activeCol: getFirstEditableColumnIndex(prev.config),
    updatedAt: Date.now(),
    revision: (prev.revision ?? 0) + 1,
  });
}

export function isSheetExportCurrent(
  session: SheetSession,
  exportedRevisions: Record<string, number>
): boolean {
  const id = session.config.id;
  if (!Object.prototype.hasOwnProperty.call(exportedRevisions, id)) {
    return false;
  }
  return exportedRevisions[id] === (session.revision ?? 0);
}

export function recordExportedRevisions(
  prev: Record<string, number>,
  sheets: SheetSession[]
): Record<string, number> {
  const next = { ...prev };
  for (const s of sheets) {
    next[s.config.id] = s.revision ?? 0;
  }
  return next;
}

export function getEditableColumnIndices(config: SheetConfig): number[] {
  const editable = config.columns
    .map((c, i) => {
      if (c.mode === 'calculated') return -1;
      if (config.skipSequentialInEntry && c.mode === 'sequential') return -1;
      return i;
    })
    .filter((i) => i >= 0);
  if (editable.length > 0) return editable;

  // Fallback to non-calculated columns if skipSequentialInEntry excluded everything else
  const nonCalculated = config.columns
    .map((c, i) => (c.mode !== 'calculated' ? i : -1))
    .filter((i) => i >= 0);
  return nonCalculated.length > 0 ? nonCalculated : config.columns.map((_, i) => i);
}

export function getFirstEditableColumnIndex(config: SheetConfig): number {
  const indices = getEditableColumnIndices(config);
  return indices[0] ?? 0;
}

export interface FastEntryColumnSelectionOverride {
  selected: boolean;
  modeWhenSet: ColumnMode;
}

export type FastEntrySelectionOverrides = Record<string, FastEntryColumnSelectionOverride>;
export type ColumnSelectionOverride = FastEntryColumnSelectionOverride;
export type ColumnSelectionOverrides = FastEntrySelectionOverrides;

export function isColumnEligibleForSelection(
  col: ColumnConfig,
  includeCalculated = false
): boolean {
  return includeCalculated ? true : col.mode !== 'calculated';
}

export function getDefaultColumnSelection(col: ColumnConfig): boolean {
  return col.mode !== 'sequential';
}

export function isColumnSelected(
  col: ColumnConfig,
  overrides: ColumnSelectionOverrides = {},
  includeCalculated = false
): boolean {
  if (!isColumnEligibleForSelection(col, includeCalculated)) return false;
  const override = overrides[col.id];
  if (!override) {
    return getDefaultColumnSelection(col);
  }
  return override.selected;
}

export function reconcileColumnSelectionOverrides(
  columns: ColumnConfig[],
  prev: ColumnSelectionOverrides,
  includeCalculated = false
): ColumnSelectionOverrides {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const next: ColumnSelectionOverrides = {};
  for (const [colId, override] of Object.entries(prev)) {
    const col = byId.get(colId);
    if (!col || !isColumnEligibleForSelection(col, includeCalculated)) continue;
    // Preserve explicit overrides; if column switched FROM sequential without opting in, drop stale sequential state
    if (override.modeWhenSet === 'sequential' && col.mode !== 'sequential' && !override.selected) {
      continue;
    }
    // If column returned to the current mode's natural default after switching modes, drop redundant entry
    if (override.selected === getDefaultColumnSelection(col) && override.modeWhenSet === col.mode) {
      continue;
    }
    next[colId] = override;
  }
  return next;
}

export function toggleColumnSelection(
  prev: ColumnSelectionOverrides,
  col: ColumnConfig,
  includeCalculated = false
): ColumnSelectionOverrides {
  if (!isColumnEligibleForSelection(col, includeCalculated)) return prev;
  const currentlySelected = isColumnSelected(col, prev, includeCalculated);
  const nextSelected = !currentlySelected;
  const defaultSelected = getDefaultColumnSelection(col);
  const next = { ...prev };
  if (nextSelected === defaultSelected) {
    delete next[col.id];
  } else {
    next[col.id] = {
      selected: nextSelected,
      modeWhenSet: col.mode,
    };
  }
  return next;
}

export function getSelectedColumnIndices(
  config: SheetConfig,
  overrides: ColumnSelectionOverrides = {},
  includeCalculated = false
): number[] {
  const indices: number[] = [];
  config.columns.forEach((col, idx) => {
    if (isColumnSelected(col, overrides, includeCalculated)) {
      indices.push(idx);
    }
  });
  return indices;
}

export function isColumnEligibleForFastEntry(col: ColumnConfig): boolean {
  return isColumnEligibleForSelection(col, false);
}

export function getDefaultColumnSelectionForFastEntry(col: ColumnConfig): boolean {
  return getDefaultColumnSelection(col);
}

export function isColumnSelectedForFastEntry(
  col: ColumnConfig,
  overrides: FastEntrySelectionOverrides = {}
): boolean {
  return isColumnSelected(col, overrides, false);
}

export function reconcileFastEntrySelectionOverrides(
  columns: ColumnConfig[],
  prev: FastEntrySelectionOverrides
): FastEntrySelectionOverrides {
  return reconcileColumnSelectionOverrides(columns, prev, false);
}

export function toggleFastEntryColumnSelection(
  prev: FastEntrySelectionOverrides,
  col: ColumnConfig
): FastEntrySelectionOverrides {
  return toggleColumnSelection(prev, col, false);
}

export function getSelectedFastEntryColumnIndices(
  config: SheetConfig,
  overrides: FastEntrySelectionOverrides = {}
): number[] {
  return getSelectedColumnIndices(config, overrides, false);
}

export function isColumnEligibleForEchoCheck(col: ColumnConfig): boolean {
  return isColumnEligibleForSelection(col, true);
}

export function getDefaultColumnSelectionForEchoCheck(col: ColumnConfig): boolean {
  return getDefaultColumnSelection(col);
}

export function isColumnSelectedForEchoCheck(
  col: ColumnConfig,
  overrides: ColumnSelectionOverrides = {}
): boolean {
  return isColumnSelected(col, overrides, true);
}

export function reconcileEchoCheckSelectionOverrides(
  columns: ColumnConfig[],
  prev: ColumnSelectionOverrides
): ColumnSelectionOverrides {
  return reconcileColumnSelectionOverrides(columns, prev, true);
}

export function toggleEchoCheckColumnSelection(
  prev: ColumnSelectionOverrides,
  col: ColumnConfig
): ColumnSelectionOverrides {
  return toggleColumnSelection(prev, col, true);
}

export function getSelectedEchoCheckColumnIndices(
  config: SheetConfig,
  overrides: ColumnSelectionOverrides = {}
): number[] {
  return getSelectedColumnIndices(config, overrides, true);
}

export type MobileKeyboardMode = 'custom' | 'native_text' | 'native_numeric';

/**
 * Resolves the HTML inputMode for a Fast Entry cell given viewport and keyboard mode.
 * - Custom numpad suppresses OS keyboard ('none').
 * - ABC activates native alphabetic keyboard ('text').
 * - 123 activates native numeric ('numeric' for IDs/integers, 'decimal' for fractional values).
 */
export function getMobileCellInputMode(
  col: ColumnConfig | undefined,
  isMobile: boolean,
  keyboardMode: MobileKeyboardMode
): 'none' | 'text' | 'numeric' | 'decimal' {
  if (!isMobile) return 'text';
  if (keyboardMode === 'custom') return 'none';
  if (keyboardMode === 'native_text') return 'text';
  if (!col) return 'decimal';
  if (
    col.mode === 'suffix' ||
    col.mode === 'sequential' ||
    (col.validation?.enabled && col.validation.integerOnly)
  ) {
    return 'numeric';
  }
  return 'decimal';
}

/**
 * Builds the deduplicated shared custom keypad keyword list across all non-calculated
 * columns in a sheet, preserving configured spelling/capitalization and removing
 * exact duplicates while ignoring validation keywords not enabled as custom buttons.
 */
export function getUniqueSheetKeypadKeywords(columns: readonly ColumnConfig[]): string[] {
  const out: string[] = [];
  const seenExact = new Set<string>();
  for (const col of columns) {
    if (col.mode === 'calculated' || !col.validation?.enabled) continue;
    const colKeywords = reconcileKeypadKeywords(
      col.validation.allowedKeywords,
      col.validation.keypadKeywords
    );
    for (const kw of colKeywords) {
      if (!seenExact.has(kw)) {
        seenExact.add(kw);
        out.push(kw);
      }
    }
  }
  return out;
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
    revision: 0,
  };
}
