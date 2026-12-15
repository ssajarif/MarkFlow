import { CalculationOperation, ColumnCalculation, ColumnConfig, SheetSession } from '../types';

export const STRICT_DECIMAL_REGEX = /^-?\d+(\.\d+)?$/;

export function createDefaultCalculation(overrides?: Partial<ColumnCalculation>): ColumnCalculation {
  return {
    operation: 'sum',
    sourceColIds: [],
    bestCount: 2,
    weights: {},
    decimalPlaces: null,
    ...overrides,
  };
}

export function cloneCalculation(calc?: ColumnCalculation): ColumnCalculation | undefined {
  if (!calc) return undefined;
  return {
    operation: calc.operation,
    sourceColIds: [...calc.sourceColIds],
    ...(typeof calc.bestCount === 'number' ? { bestCount: calc.bestCount } : {}),
    ...(calc.weights ? { weights: { ...calc.weights } } : {}),
    ...(calc.decimalPlaces !== undefined ? { decimalPlaces: calc.decimalPlaces } : {}),
  };
}

export function parseStrictNumericValue(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!STRICT_DECIMAL_REGEX.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function resolveSourceCellNumber(
  col: ColumnConfig,
  rawCell: string,
  colHeader: string
): { value: number | null; errorMessage: string | null } {
  const trimmed = rawCell.trim();
  if (!trimmed) {
    return { value: null, errorMessage: null };
  }

  // Guardrail 1: Always parse strict numbers before checking keyword mappings
  const strict = parseStrictNumericValue(trimmed);
  if (strict !== null) {
    return { value: strict, errorMessage: null };
  }

  // Guardrail 2: Only apply keyword mappings when validation is enabled and keyword is active
  const rule = col.validation;
  const activeKeywords = new Set(
    rule?.enabled
      ? (rule.allowedKeywords ?? [])
          .map((kw) => kw.trim().toLowerCase())
          .filter((kw) => kw.length > 0)
      : []
  );
  const norm = trimmed.toLowerCase();

  if (!rule?.enabled || !activeKeywords.has(norm)) {
    return {
      value: null,
      errorMessage: `Cannot calculate: non-numeric value "${trimmed}" in ${colHeader}. Add it as an Allowed Keyword with a numeric value in Setup if intentional.`,
    };
  }

  const kvMap = rule.keywordValues;
  let mapped: number | undefined;
  if (kvMap) {
    if (Object.prototype.hasOwnProperty.call(kvMap, norm)) {
      mapped = kvMap[norm];
    } else {
      const matchedEntry = Object.entries(kvMap).find(
        ([k]) => k.trim().toLowerCase() === norm
      );
      mapped = matchedEntry?.[1];
    }
  }

  if (typeof mapped === 'number' && Number.isFinite(mapped)) {
    return { value: mapped, errorMessage: null };
  }

  return {
    value: null,
    errorMessage: `Cannot calculate: allowed keyword "${trimmed}" in ${colHeader} has no numeric value for calculations — assign one in Setup.`,
  };
}

export function formatCalculatedNumber(value: number, decimalPlaces?: number | null): string {
  if (!Number.isFinite(value)) return '';
  if (typeof decimalPlaces === 'number' && Number.isInteger(decimalPlaces) && decimalPlaces >= 0 && decimalPlaces <= 6) {
    const factor = 10 ** decimalPlaces;
    const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
    const safe = Math.abs(rounded) < 1e-12 ? 0 : rounded;
    return safe.toFixed(decimalPlaces);
  }
  const cleaned = Math.round((value + Number.EPSILON) * 1e10) / 1e10;
  const safe = Math.abs(cleaned) < 1e-12 ? 0 : cleaned;
  return String(safe);
}

/**
 * Returns true if setting `targetColId` to depend on `candidateSourceId`
 * would introduce a direct or transitive circular dependency.
 */
export function wouldCreateCalculationCycle(
  columns: ColumnConfig[],
  targetColId: string,
  candidateSourceId: string
): boolean {
  if (!targetColId || !candidateSourceId) return false;
  if (targetColId === candidateSourceId) return true;

  const byId = new Map(columns.map((c) => [c.id, c]));
  const visited = new Set<string>();
  const stack = [candidateSourceId];

  while (stack.length > 0) {
    const curId = stack.pop()!;
    if (curId === targetColId) return true;
    if (visited.has(curId)) continue;
    visited.add(curId);

    const col = byId.get(curId);
    if (!col || col.mode !== 'calculated' || !col.calculation) continue;
    for (const nextId of col.calculation.sourceColIds) {
      if (!visited.has(nextId)) {
        stack.push(nextId);
      }
    }
  }

  return false;
}

export interface CalculationOrderResult {
  order: number[]; // indices of calculated columns in safe topological order
  cyclicColIds: Set<string>;
}

export function computeCalculationOrder(columns: ColumnConfig[]): CalculationOrderResult {
  const indexById = new Map<string, number>();
  columns.forEach((c, idx) => indexById.set(c.id, idx));

  const cyclicColIds = new Set<string>();
  const state = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
  const order: number[] = [];

  function visit(colIdx: number, trail: string[]) {
    const col = columns[colIdx];
    if (!col || col.mode !== 'calculated') return;
    const st = state.get(col.id) ?? 0;
    if (st === 2) return;
    if (st === 1) {
      const start = trail.indexOf(col.id);
      const cycleNodes = start >= 0 ? trail.slice(start) : [col.id];
      cycleNodes.forEach((id) => cyclicColIds.add(id));
      return;
    }

    state.set(col.id, 1);
    const nextTrail = [...trail, col.id];
    const sourceIds = col.calculation?.sourceColIds ?? [];

    for (const srcId of sourceIds) {
      if (srcId === col.id) {
        cyclicColIds.add(col.id);
        continue;
      }
      const srcIdx = indexById.get(srcId);
      if (srcIdx === undefined) continue;
      const srcCol = columns[srcIdx];
      if (srcCol.mode === 'calculated') {
        const srcState = state.get(srcCol.id) ?? 0;
        if (srcState === 1) {
          const start = nextTrail.indexOf(srcCol.id);
          const cycleNodes = start >= 0 ? nextTrail.slice(start) : [srcCol.id];
          cycleNodes.forEach((id) => cyclicColIds.add(id));
          cyclicColIds.add(col.id);
        } else if (srcState === 0) {
          visit(srcIdx, nextTrail);
          if (cyclicColIds.has(srcCol.id)) {
            cyclicColIds.add(col.id);
          }
        } else if (cyclicColIds.has(srcCol.id)) {
          cyclicColIds.add(col.id);
        }
      }
    }

    state.set(col.id, 2);
    if (!cyclicColIds.has(col.id)) {
      order.push(colIdx);
    }
  }

  for (let i = 0; i < columns.length; i++) {
    if (columns[i].mode === 'calculated') {
      visit(i, []);
    }
  }

  return { order, cyclicColIds };
}

export type CalculationIssueReason = 'invalid_source' | 'cycle' | 'invalid_config';

export interface CalculationCellError {
  row: number;
  col: number;
  colHeader: string;
  reason: CalculationIssueReason;
  message: string;
}

export interface SheetCalculationEvaluation {
  rows: string[][];
  cellErrors: CalculationCellError[];
  cellErrorMap: Record<string, CalculationCellError>;
  cyclicColIndices: number[];
  configErrors: Array<{ col: number; colHeader: string; message: string }>;
}

function getCalculationConfigProblem(
  col: ColumnConfig,
  cyclicColIds: Set<string>
): { reason: 'cycle' | 'invalid_config'; message: string } | null {
  if (cyclicColIds.has(col.id)) {
    return {
      reason: 'cycle',
      message: 'Circular reference detected in calculation sources',
    };
  }
  const calc = col.calculation;
  if (!calc) return null;
  if (calc.operation === 'best_of') {
    const n = calc.bestCount;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) {
      return {
        reason: 'invalid_config',
        message: 'Best N count must be a whole number of at least 1',
      };
    }
  }
  if (calc.operation === 'weighted_sum') {
    for (const srcId of calc.sourceColIds) {
      const w = calc.weights?.[srcId];
      if (w !== undefined && (typeof w !== 'number' || !Number.isFinite(w))) {
        return {
          reason: 'invalid_config',
          message: 'Weighted sum contains an invalid weight',
        };
      }
    }
  }
  return null;
}

export function evaluateSheetCalculations(session: SheetSession): SheetCalculationEvaluation {
  const { config, rows } = session;
  const columns = config.columns;
  const calculatedIndices = columns
    .map((c, idx) => (c.mode === 'calculated' ? idx : -1))
    .filter((idx) => idx >= 0);

  if (calculatedIndices.length === 0) {
    return {
      rows,
      cellErrors: [],
      cellErrorMap: {},
      cyclicColIndices: [],
      configErrors: [],
    };
  }

  const indexById = new Map<string, number>();
  columns.forEach((c, idx) => indexById.set(c.id, idx));

  const { order, cyclicColIds } = computeCalculationOrder(columns);
  const cyclicColIndices = columns
    .map((c, idx) => (cyclicColIds.has(c.id) ? idx : -1))
    .filter((idx) => idx >= 0);

  const configErrors: Array<{ col: number; colHeader: string; message: string }> = [];
  for (const colIdx of calculatedIndices) {
    const col = columns[colIdx];
    const problem = getCalculationConfigProblem(col, cyclicColIds);
    if (problem) {
      configErrors.push({
        col: colIdx,
        colHeader: col.header.trim() || `Column ${colIdx + 1}`,
        message: problem.message,
      });
    }
  }

  const cellErrors: CalculationCellError[] = [];
  const cellErrorMap: Record<string, CalculationCellError> = {};
  const nextRows = rows.map((r) => [...r]);

  for (let r = 0; r < nextRows.length; r++) {
    const row = nextRows[r];

    // Clear cyclic/broken calculated columns first
    for (const colIdx of cyclicColIndices) {
      const col = columns[colIdx];
      const colHeader = col.header.trim() || `Column ${colIdx + 1}`;
      row[colIdx] = '';
      const err: CalculationCellError = {
        row: r,
        col: colIdx,
        colHeader,
        reason: 'cycle',
        message: 'Circular reference in calculation',
      };
      // Only attach per-cell errors to populated rows or row 0 so empty sheets still warn
      if (r === 0 || row.some((v) => v.trim() !== '')) {
        cellErrors.push(err);
        cellErrorMap[`${r}:${colIdx}`] = err;
      }
    }

    for (const colIdx of order) {
      const col = columns[colIdx];
      const colHeader = col.header.trim() || `Column ${colIdx + 1}`;
      const calc = col.calculation;
      if (!calc || calc.sourceColIds.length === 0) {
        row[colIdx] = '';
        continue;
      }

      const configProblem = getCalculationConfigProblem(col, cyclicColIds);
      if (configProblem) {
        row[colIdx] = '';
        const err: CalculationCellError = {
          row: r,
          col: colIdx,
          colHeader,
          reason: configProblem.reason,
          message: configProblem.message,
        };
        if (r === 0 || row.some((v) => v.trim() !== '')) {
          cellErrors.push(err);
          cellErrorMap[`${r}:${colIdx}`] = err;
        }
        continue;
      }

      const validEntries: Array<{ value: number; srcId: string }> = [];
      let invalidSourceMessage: string | null = null;

      for (const srcId of calc.sourceColIds) {
        const srcIdx = indexById.get(srcId);
        if (srcIdx === undefined) continue;
        const srcCol = columns[srcIdx];
        const srcHeader = srcCol.header.trim() || `Column ${srcIdx + 1}`;
        const upstreamError = cellErrorMap[`${r}:${srcIdx}`];
        if (upstreamError) {
          invalidSourceMessage = `Cannot calculate: "${srcHeader}" has a calculation error`;
          break;
        }

        const rawCell = row[srcIdx] ?? '';
        const resolved = resolveSourceCellNumber(srcCol, rawCell, srcHeader);
        if (resolved.errorMessage) {
          invalidSourceMessage = resolved.errorMessage;
          break;
        }
        if (resolved.value === null) {
          continue; // blank cells do not count as zero
        }
        validEntries.push({ value: resolved.value, srcId });
      }

      if (invalidSourceMessage) {
        row[colIdx] = '';
        const err: CalculationCellError = {
          row: r,
          col: colIdx,
          colHeader,
          reason: 'invalid_source',
          message: invalidSourceMessage,
        };
        cellErrors.push(err);
        cellErrorMap[`${r}:${colIdx}`] = err;
        continue;
      }

      if (validEntries.length === 0) {
        row[colIdx] = '';
        continue;
      }

      let total = 0;
      if (calc.operation === 'sum') {
        total = validEntries.reduce((acc, item) => acc + item.value, 0);
      } else if (calc.operation === 'best_of') {
        const n = Math.max(1, Math.trunc(calc.bestCount ?? 1));
        const sortedDesc = [...validEntries]
          .map((item) => item.value)
          .sort((a, b) => b - a);
        total = sortedDesc.slice(0, n).reduce((acc, v) => acc + v, 0);
      } else if (calc.operation === 'weighted_sum') {
        total = validEntries.reduce((acc, item) => {
          const weight = calc.weights?.[item.srcId];
          const effectiveWeight = typeof weight === 'number' && Number.isFinite(weight) ? weight : 1;
          return acc + item.value * effectiveWeight;
        }, 0);
      }

      row[colIdx] = formatCalculatedNumber(total, calc.decimalPlaces);
    }
  }

  return {
    rows: nextRows,
    cellErrors,
    cellErrorMap,
    cyclicColIndices,
    configErrors,
  };
}

export function recalculateSessionCalculatedColumns(session: SheetSession): SheetSession {
  const hasCalculated = session.config.columns.some((c) => c.mode === 'calculated');
  if (!hasCalculated) return session;
  const evaluated = evaluateSheetCalculations(session);
  return {
    ...session,
    rows: evaluated.rows,
  };
}

export function describeCalculationOperation(op: CalculationOperation): string {
  if (op === 'sum') return 'Sum';
  if (op === 'best_of') return 'Best N';
  return 'Weighted';
}

export function describeCalculationSummary(col: ColumnConfig, allColumns: ColumnConfig[]): string {
  const calc = col.calculation;
  if (!calc || calc.sourceColIds.length === 0) {
    return 'Select numeric source columns in Setup';
  }
  const byId = new Map(allColumns.map((c, idx) => [c.id, c.header.trim() || `Column ${idx + 1}`]));
  const names = calc.sourceColIds
    .map((id) => byId.get(id))
    .filter((name): name is string => Boolean(name));

  if (names.length === 0) {
    return 'Select numeric source columns in Setup';
  }
  if (calc.operation === 'sum') {
    return `Sum of ${names.join(' + ')}`;
  }
  if (calc.operation === 'best_of') {
    const n = Math.max(1, Math.trunc(calc.bestCount ?? 1));
    return `Sum of best ${n} of ${names.join(', ')}`;
  }
  const weightedParts = calc.sourceColIds
    .filter((id) => byId.has(id))
    .map((id) => {
      const name = byId.get(id)!;
      const w = calc.weights?.[id];
      const wVal = typeof w === 'number' && Number.isFinite(w) ? w : 1;
      return `${name}×${wVal}`;
    });
  return `Weighted sum: ${weightedParts.join(' + ')}`;
}
