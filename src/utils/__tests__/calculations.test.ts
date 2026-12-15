import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  computeCalculationOrder,
  createDefaultCalculation,
  evaluateSheetCalculations,
  wouldCreateCalculationCycle,
} from '../calculations';
import { buildCombinedWorkbookBuffer, buildExportMatrix, generateCSVString } from '../exportData';
import { buildImportedSession } from '../importData';
import {
  applyConfigToSession,
  createDefaultColumn,
  createInitialSession,
  updateSessionCellValue,
} from '../seqAndSuffix';
import { DEFAULT_SECURITY_SETTINGS, sanitizeSession } from '../storage';
import { verifySheetSession } from '../verification';
import {
  parseAndValidateWorkspaceBackup,
  serializeWorkspaceBackup,
} from '../workspaceBackup';
import { SheetSession } from '../../types';

function makeCalcTestSession(): SheetSession {
  const s = createInitialSession();
  s.setupCompleted = true;
  s.config.initialRowCount = 4;
  s.config.columns = [
    createDefaultColumn(0, { id: 'col-id', header: 'Student ID', mode: 'standard', required: true, isIdentifier: true }),
    createDefaultColumn(1, { id: 'col-q1', header: 'Q1', mode: 'standard' }),
    createDefaultColumn(2, { id: 'col-q2', header: 'Q2', mode: 'standard' }),
    createDefaultColumn(3, { id: 'col-q3', header: 'Q3', mode: 'standard' }),
    createDefaultColumn(4, {
      id: 'col-total',
      header: 'Total',
      mode: 'calculated',
      calculation: createDefaultCalculation({
        operation: 'sum',
        sourceColIds: ['col-q1', 'col-q2', 'col-q3'],
      }),
    }),
  ];
  s.rows = [
    ['S01', '10', '20', '30', ''],
    ['S02', '12.1', '12.2', '', ''], // partial blank + FP rounding
    ['S03', '', '', '', ''], // all source cells blank
    ['S04', '15', 'Absent', '10', ''], // non-numeric text -> calculation error
  ];
  s.rowHeaders = ['SL No. 1', 'SL No. 2', 'SL No. 3', 'SL No. 4'];
  return s;
}

describe('calculated columns engine & integrations', () => {
  it('evaluates sum with partial blanks, floating-point precision, all-blank rows, and strict numeric errors', () => {
    const base = makeCalcTestSession();
    const res = evaluateSheetCalculations(base);

    expect(res.rows[0][4]).toBe('60');
    expect(res.rows[1][4]).toBe('24.3');
    expect(res.rows[2][4]).toBe('');
    expect(res.rows[3][4]).toBe('');
    expect(res.cellErrors).toHaveLength(1);
    expect(res.cellErrors[0]).toMatchObject({
      row: 3,
      col: 4,
      reason: 'invalid_source',
    });
    expect(res.cellErrors[0].message).toContain('Absent');
  });

  it('evaluates best_of, weighted_sum, negative numbers, and fixed decimalPlaces cleanly', () => {
    const s = makeCalcTestSession();
    s.config.columns[4].calculation = createDefaultCalculation({
      operation: 'best_of',
      sourceColIds: ['col-q1', 'col-q2', 'col-q3'],
      bestCount: 2,
      decimalPlaces: 1,
    });
    s.rows = [
      ['S01', '10', '25', '18', ''],
      ['S02', '14', '', '', ''], // fewer entered values than N=2
      ['S03', '-2', '10', '5', ''], // negative adjustment supported cleanly
    ];
    s.rowHeaders = ['SL No. 1', 'SL No. 2', 'SL No. 3'];

    const bestEval = evaluateSheetCalculations(s);
    expect(bestEval.rows[0][4]).toBe('43.0');
    expect(bestEval.rows[1][4]).toBe('14.0');
    expect(bestEval.rows[2][4]).toBe('15.0');

    s.config.columns[4].calculation = createDefaultCalculation({
      operation: 'weighted_sum',
      sourceColIds: ['col-q1', 'col-q2', 'col-q3'],
      weights: { 'col-q1': 0.5, 'col-q2': 1.5, 'col-q3': 2 },
      decimalPlaces: 2,
    });
    const weightedEval = evaluateSheetCalculations(s);
    // Row 0: 10*0.5 + 25*1.5 + 18*2 = 5 + 37.5 + 36 = 78.50
    expect(weightedEval.rows[0][4]).toBe('78.50');
    // Row 1: 14*0.5 = 7.00
    expect(weightedEval.rows[1][4]).toBe('7.00');
  });

  it('evaluates chained calculated columns regardless of column index order and rejects circular dependencies', () => {
    const s = createInitialSession();
    s.config.initialRowCount = 1;
    // Place Grand Total at index 0 BEFORE Sub Total at index 3
    s.config.columns = [
      createDefaultColumn(0, {
        id: 'col-grand',
        header: 'Grand Total',
        mode: 'calculated',
        calculation: createDefaultCalculation({
          operation: 'sum',
          sourceColIds: ['col-sub', 'col-bonus'],
        }),
      }),
      createDefaultColumn(1, { id: 'col-p1', header: 'Paper 1', mode: 'standard' }),
      createDefaultColumn(2, { id: 'col-p2', header: 'Paper 2', mode: 'standard' }),
      createDefaultColumn(3, {
        id: 'col-sub',
        header: 'Sub Total',
        mode: 'calculated',
        calculation: createDefaultCalculation({
          operation: 'sum',
          sourceColIds: ['col-p1', 'col-p2'],
        }),
      }),
      createDefaultColumn(4, { id: 'col-bonus', header: 'Bonus', mode: 'standard' }),
    ];
    s.rows = [['', '30', '40', '', '5']];
    s.rowHeaders = ['SL No. 1'];

    const res = evaluateSheetCalculations(s);
    expect(res.rows[0][3]).toBe('70');
    expect(res.rows[0][0]).toBe('75');
    expect(wouldCreateCalculationCycle(s.config.columns, 'col-sub', 'col-grand')).toBe(true);
    expect(wouldCreateCalculationCycle(s.config.columns, 'col-sub', 'col-sub')).toBe(true);
    expect(wouldCreateCalculationCycle(s.config.columns, 'col-sub', 'col-bonus')).toBe(false);

    // Force an actual cycle and verify safe detection
    s.config.columns[3].calculation!.sourceColIds.push('col-grand');
    const orderRes = computeCalculationOrder(s.config.columns);
    expect(orderRes.cyclicColIds.has('col-grand')).toBe(true);
    expect(orderRes.cyclicColIds.has('col-sub')).toBe(true);
    const cycEval = evaluateSheetCalculations(s);
    expect(cycEval.rows[0][0]).toBe('');
    expect(cycEval.rows[0][3]).toBe('');
    expect(cycEval.cellErrors.some((e) => e.reason === 'cycle')).toBe(true);
  });

  it('prevents direct manual edits to calculated columns and recalculates when source cells change or config updates', () => {
    let s = makeCalcTestSession();
    s = { ...s, rows: [['S01', '10', '20', '30', '60']] };

    // Attempting manual edit on calculated col 4 leaves session unchanged
    const blocked = updateSessionCellValue(s, 0, 4, '999');
    expect(blocked.rows[0][4]).toBe('60');

    // Editing source col 1 updates col 4 immediately
    const updated = updateSessionCellValue(s, 0, 1, '15');
    expect(updated.rows[0][4]).toBe('65');

    // Dropping a source column cleans up calculation references and recalculates
    const withoutQ3 = applyConfigToSession(
      updated,
      {
        ...updated.config,
        columns: updated.config.columns.filter((c) => c.id !== 'col-q3'),
      },
      false
    );
    expect(withoutQ3.config.columns[3].calculation?.sourceColIds).toEqual(['col-q1', 'col-q2']);
    expect(withoutQ3.rows[0][3]).toBe('35');
  });

  it('does not inflate incomplete rows for blank calculated cells, while surfacing calculation errors in verification', () => {
    const base = makeCalcTestSession();
    // Row 0: complete; Row 1: missing Q3 (incomplete); Row 2: all editable filled but calc has error (""); Row 3: trailing completely blank row
    base.rows = [
      ['S01', '10', '20', '30', ''],
      ['S02', '12.1', '12.2', '', ''],
      ['S04', '15', 'Absent', '10', ''],
      ['', '', '', '', ''],
    ];
    const evalS = { ...base, rows: evaluateSheetCalculations(base).rows };
    const summary = verifySheetSession(evalS);

    expect(summary.calculationErrors).toHaveLength(1);
    expect(summary.hasExportWarnings).toBe(true);
    expect(summary.incompleteRowIndices).toEqual([1]); // Row 2 has blank calculated value "" due to error, not counted as incomplete
  });

  it('exports calculated values accurately to CSV and XLSX and preserves config across storage & backup roundtrips', async () => {
    const base = makeCalcTestSession();
    const clean: SheetSession = {
      ...base,
      config: { ...base.config, initialRowCount: 2 },
      rows: [
        ['S01', '10', '20', '30', ''],
        ['S02', '12.5', '7.5', '', ''],
      ],
      rowHeaders: ['SL No. 1', 'SL No. 2'],
    };
    const evaluated = {
      ...clean,
      rows: evaluateSheetCalculations(clean).rows,
    };

    const matrix = buildExportMatrix(evaluated, true);
    expect(matrix[1][4]).toBe('60');
    expect(matrix[2][4]).toBe('20');

    const csv = generateCSVString(evaluated);
    expect(csv).toContain('S01,10,20,30,60');
    expect(csv).toContain('S02,12.5,7.5,,20');

    const buf = await buildCombinedWorkbookBuffer([evaluated]);
    const wb = XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const sheetRows = XLSX.utils.sheet_to_json<(string | number)[]>(ws, { header: 1 });
    expect(sheetRows[1][4]).toBe(60);
    expect(sheetRows[2][4]).toBe(20);

    // Storage validation & recalculation
    const serialized = JSON.parse(JSON.stringify(evaluated));
    serialized.rows[0][4] = 'stale';
    const sanitized = sanitizeSession(serialized);
    expect(sanitized).not.toBeNull();
    expect(sanitized!.config.columns[4].mode).toBe('calculated');
    expect(sanitized!.rows[0][4]).toBe('60');

    // Invalid calculation op throws VaultCorruptedError instead of silently corrupting or evaluating
    const corrupt = JSON.parse(JSON.stringify(evaluated));
    corrupt.config.columns[4].calculation.operation = 'eval_js';
    expect(() => sanitizeSession(corrupt)).toThrow(/unsupported calculation operation/i);

    // Workspace backup roundtrip
    const json = serializeWorkspaceBackup({
      v: 1,
      sessions: [evaluated],
      activeId: evaluated.config.id,
      echoSettings: { displayMs: 1500, pauseMs: 400, includeSequential: false },
      securitySettings: { ...DEFAULT_SECURITY_SETTINGS },
    });
    const parsed = parseAndValidateWorkspaceBackup(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.sessions[0].config.columns[4].mode).toBe('calculated');
      expect(parsed.payload.sessions[0].rows[0][4]).toBe('60');
    }

    // Imported sheets never turn columns into calculated columns
    const imported = buildImportedSession(
      'Imported.csv',
      {
        sheetName: 'Sheet1',
        rows: [
          ['Student ID', 'Total'],
          ['S01', '60'],
        ],
        suggestedHasHeader: true,
      },
      true,
      true
    );
    expect(imported.session.config.columns.every((c) => c.mode === 'standard')).toBe(true);
  });

  it('resolves active allowed keywords with assigned numeric values while enforcing all guardrails', () => {
    const s = makeCalcTestSession();
    s.config.columns[2].validation = {
      enabled: true,
      min: '0',
      max: '100',
      integerOnly: false,
      blockInvalidAdvance: true,
      allowedKeywords: ['Absent', 'Bonus', 'Cancelled', '10'],
      keywordValues: {
        absent: 0,
        bonus: 5,
        '10': 999, // Guardrail 1: must NEVER shadow real strict number "10"
      },
    };
    s.rows = [
      ['S01', '20', 'ABSENT', '10', ''], // case-insensitive mapped keyword -> 0 => 30
      ['S02', '20', 'Bonus', '10', ''], // mapped keyword -> 5 => 35
      ['S03', '20', '10', '5', ''], // strict number "10" beats keywordValues['10'] => 35
      ['S04', '20', 'Cancelled', '10', ''], // allowed keyword with no numeric value -> error reminder
      ['S05', '20', '12a', '10', ''], // unexpected typo -> error reminder
    ];
    s.rowHeaders = ['SL No. 1', 'SL No. 2', 'SL No. 3', 'SL No. 4', 'SL No. 5'];

    const res = evaluateSheetCalculations(s);
    expect(res.rows[0][4]).toBe('30');
    expect(res.rows[1][4]).toBe('35');
    expect(res.rows[2][4]).toBe('35');
    expect(res.rows[3][4]).toBe('');
    expect(res.rows[4][4]).toBe('');

    expect(res.cellErrors).toHaveLength(2);
    expect(res.cellErrors[0].message).toContain('has no numeric value for calculations');
    expect(res.cellErrors[0].message).toContain('Setup');
    expect(res.cellErrors[1].message).toContain('non-numeric value "12a"');
    expect(res.cellErrors[1].message).toContain('Setup');

    // Guardrail 2a: disabling validation ignores stale keywordValues
    const disabledVal = JSON.parse(JSON.stringify(s)) as SheetSession;
    disabledVal.config.columns[2].validation!.enabled = false;
    const disabledRes = evaluateSheetCalculations(disabledVal);
    expect(disabledRes.rows[0][4]).toBe('');
    expect(disabledRes.cellErrorMap['0:4']?.message).toContain('non-numeric value "ABSENT"');

    // Guardrail 2b: removing keyword from allowedKeywords ignores stale keywordValues
    const removedKw = JSON.parse(JSON.stringify(s)) as SheetSession;
    removedKw.config.columns[2].validation!.allowedKeywords = ['Bonus'];
    const removedRes = evaluateSheetCalculations(removedKw);
    expect(removedRes.rows[0][4]).toBe('');
    expect(removedRes.cellErrorMap['0:4']?.message).toContain('non-numeric value "ABSENT"');

    // Guardrail 3: storage schema validation & normalization + backup roundtrip
    const withUpperKey = JSON.parse(JSON.stringify(s));
    withUpperKey.config.columns[2].validation.keywordValues = { Absent: 0, Bonus: 5 };
    const sanitized = sanitizeSession(withUpperKey);
    expect(sanitized.config.columns[2].validation?.keywordValues).toEqual({
      absent: 0,
      bonus: 5,
    });
    expect(sanitized.rows[0][4]).toBe('30');

    const corruptKv = JSON.parse(JSON.stringify(s));
    corruptKv.config.columns[2].validation.keywordValues = { absent: 'zero' };
    expect(() => sanitizeSession(corruptKv)).toThrow(/invalid numeric value for keyword/i);

    const json = serializeWorkspaceBackup({
      v: 1,
      sessions: [sanitized],
      activeId: sanitized.config.id,
      echoSettings: { displayMs: 1500, pauseMs: 400, includeSequential: false },
      securitySettings: { ...DEFAULT_SECURITY_SETTINGS },
    });
    const parsed = parseAndValidateWorkspaceBackup(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.sessions[0].config.columns[2].validation?.keywordValues).toEqual({
        absent: 0,
        bonus: 5,
      });
    }
  });
});
