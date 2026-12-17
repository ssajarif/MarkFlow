import { describe, expect, it } from 'vitest';
import {
  appendSessionRow,
  applyConfigToSession,
  columnHasEnteredData,
  combineSuffixValue,
  createDefaultColumn,
  createInitialSession,
  detectActivePreset,
  extractRawSuffixInput,
  extractSuffixPart,
  formatSuffixDisplay,
  generateSequentialValue,
  getMobileCellInputMode,
  getUniqueSheetKeypadKeywords,
  isSheetExportCurrent,
  moveColumnInList,
  planPresetApplication,
  reconcileKeypadKeywords,
  recordExportedRevisions,
  resetSessionEnteredData,
  setSessionCursor,
  updateSessionCellValue,
  validateCellValue,
} from '../seqAndSuffix';

describe('seqAndSuffix utilities', () => {
  it('uses expected default sequential prefix 2106, start 1, pad 3 and SL No. row header', () => {
    const session = createInitialSession();
    expect(session.config.initialRowCount).toBe(1);
    expect(session.config.rowHeaderPrefix).toBe('SL No.');
    expect(session.rowHeaders[0]).toBe('SL No. 1');
    expect(session.rows[0][0]).toBe('2106001');
    expect(generateSequentialValue(session.config.columns[0], 1)).toBe('2106002');
  });

  it('shifts last-digits input in LSB order and preserves allowed keywords without truncation', () => {
    const col = createDefaultColumn(0, {
      mode: 'suffix',
      suffixPrefix: '20260',
      suffixDigits: 3,
      suffixZeroPad: true,
      validation: {
        enabled: true,
        min: '0',
        max: '999',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['Absent', 'Cancelled', 'Expelled'],
      },
    });

    expect(combineSuffixValue(col, '42')).toBe('20260042');
    expect(combineSuffixValue(col, '1234')).toBe('20260234');
    expect(extractRawSuffixInput(col, '20260042')).toBe('42');

    // Allowed keywords must never be prefixed or sliced to 3 chars
    expect(combineSuffixValue(col, 'Absent')).toBe('Absent');
    expect(extractSuffixPart(col, 'Absent')).toBe('Absent');
    expect(extractRawSuffixInput(col, 'Absent')).toBe('Absent');
    expect(formatSuffixDisplay(col, 'Cancelled')).toBe('Cancelled');
    expect(validateCellValue(col, 'Absent').valid).toBe(true);
    expect(validateCellValue(col, 'expelled').valid).toBe(true);
  });

  it('validates numeric bounds, whole numbers, and custom keywords', () => {
    const scoreCol = createDefaultColumn(1, {
      mode: 'standard',
      validation: {
        enabled: true,
        min: '0',
        max: '100',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['Absent'],
      },
    });

    expect(validateCellValue(scoreCol, '85').valid).toBe(true);
    expect(validateCellValue(scoreCol, 'absent').valid).toBe(true);
    expect(validateCellValue(scoreCol, '').valid).toBe(true);
    expect(validateCellValue(scoreCol, '85.5').valid).toBe(false);
    expect(validateCellValue(scoreCol, '101').valid).toBe(false);
    expect(validateCellValue(scoreCol, '-1').valid).toBe(false);
    expect(validateCellValue(scoreCol, 'abc').valid).toBe(false);
  });

  it('preserves matching column data and removes deleted columns cleanly in applyConfigToSession', () => {
    const session = createInitialSession();
    session.rows[0][1] = '15';
    session.rows[0][2] = '25';
    session.rows[0][3] = '40';

    expect(columnHasEnteredData(session, 0)).toBe(false); // sequential
    expect(columnHasEnteredData(session, 1)).toBe(true);

    const nextConfig = {
      ...session.config,
      columns: [session.config.columns[0], session.config.columns[1], session.config.columns[3]],
    };
    const updated = applyConfigToSession(session, nextConfig, false);
    expect(updated.config.columns).toHaveLength(3);
    expect(updated.rows[0]).toEqual(['2106001', '15', '40']);
    expect(updated.setupCompleted).toBe(true);
    expect(updated.revision).toBe(1);
  });

  it('preserves values on mode changes (including sequential -> standard and standard -> sequential without forceRefill)', () => {
    const session = createInitialSession();
    session.rows = [
      ['2106001', '88', '', ''],
      ['CUSTOM-ID', '', '75', ''],
    ];
    session.config.initialRowCount = 2;

    expect(columnHasEnteredData(session, 0)).toBe(true); // has CUSTOM-ID

    // Switching sequential -> standard preserves existing values
    const seqToStandard = applyConfigToSession(
      session,
      {
        ...session.config,
        columns: session.config.columns.map((c, idx) =>
          idx === 0 ? { ...c, mode: 'standard' } : c
        ),
      },
      false
    );
    expect(seqToStandard.rows[0][0]).toBe('2106001');
    expect(seqToStandard.rows[1][0]).toBe('CUSTOM-ID');

    // Switching standard -> sequential preserves existing non-empty values and only fills blanks
    const standardToSeq = applyConfigToSession(
      seqToStandard,
      {
        ...seqToStandard.config,
        columns: seqToStandard.config.columns.map((c, idx) =>
          idx === 1 ? { ...c, mode: 'sequential', seqPrefix: 'S', seqStart: 10, seqPadLength: 2 } : c
        ),
      },
      false
    );
    expect(standardToSeq.rows[0][1]).toBe('88');
    expect(standardToSeq.rows[1][1]).toBe('S11');

    // Only forceRefillSequential === true overwrites existing values
    const forced = applyConfigToSession(
      standardToSeq,
      standardToSeq.config,
      true
    );
    expect(forced.rows[0][1]).toBe('S10');
  });

  it('moves values and configuration together when columns are reordered and keeps data when columns are added', () => {
    const session = createInitialSession();
    session.rows = [['2106001', '15', '25', '40']];
    const reorderedCols = moveColumnInList(session.config.columns, 1, 3);
    const withAddedCol = [...reorderedCols, createDefaultColumn(4, { header: 'Remarks' })];

    const updated = applyConfigToSession(
      session,
      { ...session.config, columns: withAddedCol },
      false
    );

    expect(updated.config.columns.map((c) => c.header)).toEqual([
      'Student ID',
      'Part B',
      'Total',
      'Part A',
      'Remarks',
    ]);
    expect(updated.rows[0]).toEqual(['2106001', '25', '40', '15', '']);
  });

  it('plans presets safely: skips confirmation on empty sheets, maps compatible headers, and flags conflicts', () => {
    const emptySession = createInitialSession();
    for (const preset of ['id-score', 'seq-multi', 'suffix-score'] as const) {
      const plan = planPresetApplication(emptySession.config, emptySession, preset);
      expect(plan.requiresConfirmation).toBe(false);
    }

    // Compatible populated sheet: Roll No (standard) + Score (standard) -> id-score
    const compatible = createInitialSession();
    const idCol = createDefaultColumn(0, { header: 'Roll No', mode: 'standard' });
    const scoreCol = createDefaultColumn(1, { header: 'Score', mode: 'standard' });
    compatible.config.columns = [idCol, scoreCol];
    compatible.rows = [['00123', '92']];
    compatible.setupCompleted = true;

    const compatPlan = planPresetApplication(compatible.config, compatible, 'id-score');
    expect(compatPlan.requiresConfirmation).toBe(true);
    expect(compatPlan.dropped).toHaveLength(0);
    expect(compatPlan.defaultForceRefill).toBe(false);
    expect(compatPlan.nextColumns[0].id).toBe(idCol.id);
    expect(compatPlan.nextColumns[1].id).toBe(scoreCol.id);

    const applied = applyConfigToSession(
      compatible,
      { ...compatible.config, columns: compatPlan.nextColumns },
      compatPlan.defaultForceRefill
    );
    expect(applied.rows[0]).toEqual(['00123', '92']);

    // Conflicting populated sheet: Maths + Physics -> id-score MUST NOT guess positional mapping
    const conflicting = createInitialSession();
    conflicting.config.columns = [
      createDefaultColumn(0, { header: 'Maths', mode: 'standard' }),
      createDefaultColumn(1, { header: 'Physics', mode: 'standard' }),
    ];
    conflicting.rows = [['90', '85']];
    conflicting.setupCompleted = true;

    const conflictPlan = planPresetApplication(conflicting.config, conflicting, 'id-score');
    expect(conflictPlan.requiresConfirmation).toBe(true);
    expect(conflictPlan.dropped.map((d) => d.header)).toEqual(['Maths', 'Physics']);
    expect(conflictPlan.preserved).toHaveLength(0);
  });

  it('tracks sheet revisions cleanly so edits invalidate exports while cursor navigation does not', () => {
    const s0 = createInitialSession();
    let exported: Record<string, number> = {};
    expect(isSheetExportCurrent(s0, exported)).toBe(false);

    // Record initial export
    exported = recordExportedRevisions(exported, [s0]);
    expect(isSheetExportCurrent(s0, exported)).toBe(true);

    // Cursor navigation alone must NOT invalidate export status
    const movedCursor = setSessionCursor(s0, 0, 2);
    expect(movedCursor.revision).toBe(s0.revision);
    expect(isSheetExportCurrent(movedCursor, exported)).toBe(true);

    // Editing a cell increments revision and invalidates export status
    const edited = updateSessionCellValue(movedCursor, 0, 2, '45');
    expect(edited.revision).toBe(s0.revision + 1);
    expect(isSheetExportCurrent(edited, exported)).toBe(false);

    // Re-export restores current status
    exported = recordExportedRevisions(exported, [edited]);
    expect(isSheetExportCurrent(edited, exported)).toBe(true);

    // Appending a row or changing setup config or resetting invalidates export status
    const added = appendSessionRow(edited, true);
    expect(added.revision).toBe(edited.revision + 1);
    expect(isSheetExportCurrent(added, exported)).toBe(false);

    const reExported = recordExportedRevisions(exported, [added]);
    expect(isSheetExportCurrent(added, reExported)).toBe(true);

    const reconfigured = applyConfigToSession(
      added,
      { ...added.config, name: 'Renamed Batch' },
      false
    );
    expect(reconfigured.revision).toBe(added.revision + 1);
    expect(isSheetExportCurrent(reconfigured, reExported)).toBe(false);

    const reset = resetSessionEnteredData(reconfigured);
    expect(reset.revision).toBe(reconfigured.revision + 1);
    expect(isSheetExportCurrent(reset, recordExportedRevisions({}, [reconfigured]))).toBe(false);
  });

  it('reconciles custom keypadKeywords when allowedKeywords change without altering entered cells', () => {
    expect(reconcileKeypadKeywords(['Absent', 'Cancelled'], ['absent', 'EXEMPT', 'unknown'])).toEqual([
      'Absent',
    ]);
    expect(reconcileKeypadKeywords(['Absent'], ['Missing'])).toEqual([]);
    expect(reconcileKeypadKeywords(['Absent'], [])).toEqual([]);

    const session = createInitialSession();
    session.config.columns[1] = createDefaultColumn(1, {
      header: 'Part A',
      validation: {
        enabled: true,
        min: '0',
        max: '40',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['Absent', 'Cancelled'],
        keypadKeywords: ['Absent', 'Cancelled'],
      },
    });
    session.rows[0][1] = 'Absent';

    const nextCols = session.config.columns.map((c, idx) =>
      idx === 1
        ? {
            ...c,
            validation: {
              ...c.validation!,
              allowedKeywords: ['Cancelled'],
            },
          }
        : c
    );
    const applied = applyConfigToSession(
      session,
      { ...session.config, columns: nextCols },
      false
    );
    expect(applied.config.columns[1].validation?.keypadKeywords).toEqual(['Cancelled']);
    expect(applied.rows[0][1]).toBe('Absent'); // existing cell data remains intact
  });

  it('resolves mobile inputMode for custom, ABC (native_text), and 123 (native_numeric) across column types', () => {
    const suffixCol = createDefaultColumn(0, { mode: 'suffix' });
    const intCol = createDefaultColumn(1, {
      mode: 'standard',
      validation: {
        enabled: true,
        min: '0',
        max: '50',
        integerOnly: true,
        blockInvalidAdvance: true,
      },
    });
    const decCol = createDefaultColumn(2, {
      mode: 'standard',
      validation: {
        enabled: true,
        min: '0',
        max: '50',
        integerOnly: false,
        blockInvalidAdvance: true,
      },
    });

    // Desktop always uses 'text'
    expect(getMobileCellInputMode(suffixCol, false, 'custom')).toBe('text');
    // Custom mobile numpad uses 'none'
    expect(getMobileCellInputMode(suffixCol, true, 'custom')).toBe('none');
    expect(getMobileCellInputMode(decCol, true, 'custom')).toBe('none');
    // ABC activates native alphabetic keyboard ('text')
    expect(getMobileCellInputMode(suffixCol, true, 'native_text')).toBe('text');
    expect(getMobileCellInputMode(decCol, true, 'native_text')).toBe('text');
    // 123 activates 'numeric' for IDs/integers and 'decimal' when decimals are allowed
    expect(getMobileCellInputMode(suffixCol, true, 'native_numeric')).toBe('numeric');
    expect(getMobileCellInputMode(intCol, true, 'native_numeric')).toBe('numeric');
    expect(getMobileCellInputMode(decCol, true, 'native_numeric')).toBe('decimal');
  });

  it('deduplicates shared keypad keywords by exact value across columns and excludes unconfigured allowed keywords', () => {
    const partA = createDefaultColumn(0, {
      header: 'Part A',
      validation: {
        enabled: true,
        min: '0',
        max: '50',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['Abs', 'Pre'],
        keypadKeywords: ['Abs'],
      },
    });
    const partB = createDefaultColumn(1, {
      header: 'Part B',
      validation: {
        enabled: true,
        min: '0',
        max: '50',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['Abs', 'Ex'],
        keypadKeywords: ['Abs', 'Ex'],
      },
    });
    const partC = createDefaultColumn(2, {
      header: 'Part C',
      validation: {
        enabled: true,
        min: '0',
        max: '50',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['NA'],
        keypadKeywords: ['NA'],
      },
    });
    const calcCol = createDefaultColumn(3, {
      header: 'Total',
      mode: 'calculated',
      validation: {
        enabled: true,
        min: '',
        max: '',
        integerOnly: false,
        blockInvalidAdvance: false,
        allowedKeywords: ['IgnoredCalc'],
        keypadKeywords: ['IgnoredCalc'],
      },
    });

    // 'Pre' is NOT enabled as a custom keypad button, 'Abs' appears only once, and calculated columns are ignored
    expect(getUniqueSheetKeypadKeywords([partA, partB, partC, calcCol])).toEqual(['Abs', 'Ex', 'NA']);
  });

  it('detects active preset strictly from current column configuration and restores highlight when manually matched', () => {
    const base = createInitialSession();
    // Default initial 4-column sheet (Student ID, Part A, Part B, Total) matches no preset
    expect(detectActivePreset(base.config)).toBeNull();

    // Matching each preset plan's columns returns its PresetId
    for (const preset of ['id-score', 'seq-multi', 'suffix-score'] as const) {
      const plan = planPresetApplication(base.config, base, preset);
      const presetConfig = { ...base.config, columns: plan.nextColumns };
      expect(detectActivePreset(presetConfig)).toBe(preset);
    }

    // Mutating any preset-controlled field clears active match; changing sheet title does not
    const idScorePlan = planPresetApplication(base.config, base, 'id-score');
    const idScoreCfg = { ...base.config, columns: idScorePlan.nextColumns };
    expect(detectActivePreset({ ...idScoreCfg, name: 'Different Exam Title' })).toBe('id-score');

    expect(
      detectActivePreset({
        ...idScoreCfg,
        columns: [idScoreCfg.columns[0], { ...idScoreCfg.columns[1], header: 'Marks' }],
      })
    ).toBeNull();

    expect(
      detectActivePreset({
        ...idScoreCfg,
        columns: [{ ...idScoreCfg.columns[0], seqPrefix: '2025' }, idScoreCfg.columns[1]],
      })
    ).toBeNull();

    expect(
      detectActivePreset({
        ...idScoreCfg,
        columns: [
          idScoreCfg.columns[0],
          {
            ...idScoreCfg.columns[1],
            validation: {
              ...idScoreCfg.columns[1].validation!,
              enabled: true,
              max: '100',
            },
          },
        ],
      })
    ).toBeNull();

    expect(
      detectActivePreset({
        ...idScoreCfg,
        columns: [...idScoreCfg.columns, createDefaultColumn(2, { header: 'Bonus' })],
      })
    ).toBeNull();

    // Manually building Last-Digits ID columns from scratch matches 'suffix-score'
    const manualSuffixConfig = {
      ...base.config,
      columns: [
        createDefaultColumn(0, {
          header: 'Student ID',
          mode: 'suffix',
          suffixPrefix: '20260',
          suffixDigits: 3,
          suffixZeroPad: true,
          autoAdvanceOnDigits: false,
        }),
        createDefaultColumn(1, { header: 'Score', mode: 'standard' }),
      ],
    };
    expect(detectActivePreset(manualSuffixConfig)).toBe('suffix-score');
  });
});
