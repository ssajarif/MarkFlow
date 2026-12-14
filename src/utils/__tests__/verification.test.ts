import { describe, expect, it } from 'vitest';
import {
  applyConfigToSession,
  createDefaultColumn,
  createInitialSession,
  updateSessionCellValue,
} from '../seqAndSuffix';
import { buildImportedSession } from '../importData';
import {
  isIdentifierColumn,
  normalizeIdentifierValue,
  verifySheetSession,
  verifyWorkspaceSessions,
} from '../verification';

describe('examination verification & duplicate identifier engine', () => {
  it('identifies student identifier columns without assuming column 0 is always an ID', () => {
    const scoreFirst = createDefaultColumn(0, { header: 'Score', mode: 'standard' });
    const q1First = createDefaultColumn(0, { header: 'Q1', mode: 'standard' });
    const rollThird = createDefaultColumn(2, { header: 'Roll No', mode: 'standard' });
    const customFlagged = createDefaultColumn(1, {
      header: 'Code',
      mode: 'standard',
      isIdentifier: true,
    });
    const unflaggedOverride = createDefaultColumn(0, {
      header: 'Student ID',
      mode: 'standard',
      isIdentifier: false,
    });

    expect(isIdentifierColumn(scoreFirst)).toBe(false);
    expect(isIdentifierColumn(q1First)).toBe(false);
    expect(isIdentifierColumn(rollThird)).toBe(true);
    expect(isIdentifierColumn(customFlagged)).toBe(true);
    expect(isIdentifierColumn(unflaggedOverride)).toBe(false);
  });

  it('distinguishes leading zeros ("0042" vs "42" vs "042") while normalizing outer whitespace and case', () => {
    expect(normalizeIdentifierValue('0042')).toBe('0042');
    expect(normalizeIdentifierValue('42')).toBe('42');
    expect(normalizeIdentifierValue('042')).toBe('042');
    expect(normalizeIdentifierValue(' 0042 ')).toBe('0042');
    expect(normalizeIdentifierValue('   ')).toBe('');

    const session = createInitialSession();
    // Put ID column in column 1 (NOT column 0) to verify non-col-0 detection
    session.config.columns = [
      createDefaultColumn(0, { header: 'Q1', mode: 'standard' }),
      createDefaultColumn(1, { header: 'Roll No', mode: 'standard' }),
    ];
    session.rows = [
      ['10', '0042'],
      ['12', '42'],
      ['14', '042'],
      ['15', ' 0042 '],
      ['16', '0042'],
    ];

    const summary = verifySheetSession(session);
    expect(summary.identifierColIndices).toEqual([1]);
    expect(summary.duplicateGroups).toHaveLength(1);
    expect(summary.duplicateGroups[0]).toMatchObject({
      colIndex: 1,
      colHeader: 'Roll No',
      normalizedValue: '0042',
      rows: [0, 3, 4],
      count: 3,
    });
    expect(summary.duplicateOccurrenceCount).toBe(3);

    // Original displayed/stored values must never be altered
    expect(session.rows[0][1]).toBe('0042');
    expect(session.rows[1][1]).toBe('42');
    expect(session.rows[2][1]).toBe('042');
    expect(session.rows[3][1]).toBe(' 0042 ');
    expect(session.rows[4][1]).toBe('0042');
  });

  it('ignores blank IDs for duplicate checks and reports missing IDs separately when required', () => {
    const optionalIdSession = createInitialSession();
    optionalIdSession.config.columns = [
      createDefaultColumn(0, { header: 'Student ID', mode: 'standard', required: false }),
      createDefaultColumn(1, { header: 'Score', mode: 'standard', required: false }),
    ];
    optionalIdSession.rows = [
      ['', '80'],
      ['', '85'],
      ['2106003', '90'],
    ];

    const optSummary = verifySheetSession(optionalIdSession);
    expect(optSummary.duplicateGroups).toHaveLength(0);
    expect(optSummary.blankRequiredCells).toHaveLength(0);
    expect(optSummary.missingRequiredIdCells).toHaveLength(0);
    expect(optSummary.incompleteRows).toBe(2);
    expect(optSummary.hasExportWarnings).toBe(false);

    const requiredIdSession = createInitialSession();
    requiredIdSession.config.columns = [
      createDefaultColumn(0, { header: 'Student ID', mode: 'standard', required: true }),
      createDefaultColumn(1, { header: 'Score', mode: 'standard', required: true }),
    ];
    requiredIdSession.rows = [
      ['', '80'],
      ['  ', '85'],
      ['2106003', ''],
    ];

    const reqSummary = verifySheetSession(requiredIdSession);
    expect(reqSummary.duplicateGroups).toHaveLength(0);
    expect(reqSummary.missingRequiredIdCells.map((c) => c.row)).toEqual([0, 1]);
    expect(reqSummary.blankRequiredCells).toHaveLength(3); // 2 missing IDs + 1 missing Score
    expect(reqSummary.invalidCells).toHaveLength(0); // Blanks are NOT invalid values
    expect(reqSummary.hasExportWarnings).toBe(true);
  });

  it('recalculates when duplicates are resolved via edit or columns are reconfigured', () => {
    let session = createInitialSession();
    session.config.columns = [
      createDefaultColumn(0, { header: 'Student ID', mode: 'standard' }),
      createDefaultColumn(1, { header: 'Score', mode: 'standard' }),
    ];
    session.rows = [
      ['0010', '77'],
      ['0010', '88'],
    ];

    expect(verifySheetSession(session).duplicateGroups).toHaveLength(1);

    // Edit second row ID to resolve duplicate
    session = updateSessionCellValue(session, 1, 0, '0011');
    expect(verifySheetSession(session).duplicateGroups).toHaveLength(0);

    // Reconfigure Score column to allow only 0..50 -> invalid value triggers immediately
    const nextConfig = {
      ...session.config,
      columns: [
        session.config.columns[0],
        {
          ...session.config.columns[1],
          validation: {
            enabled: true,
            min: '0',
            max: '50',
            integerOnly: false,
            blockInvalidAdvance: true,
            allowedKeywords: [],
          },
        },
      ],
    };
    session = applyConfigToSession(session, nextConfig, false);
    const afterReconfig = verifySheetSession(session);
    expect(afterReconfig.invalidCells).toHaveLength(2);
    expect(afterReconfig.invalidCells.map((c) => [c.row, c.col, c.value])).toEqual([
      [0, 1, '77'],
      [1, 1, '88'],
    ]);
  });

  it('detects duplicate IDs and validation failures in imported workbooks without altering marks', () => {
    const imported = buildImportedSession(
      'midterm.csv',
      {
        sheetName: 'Sheet1',
        rows: [
          ['Student ID', 'Mark'],
          ['0007', '18'],
          ['0008', ''],
          [' 0007 ', '999'],
          ['0009', 'Absent'],
        ],
        suggestedHasHeader: true,
      },
      true,
      true
    );

    // Initial import check catches duplicate ID "0007" and incomplete row 2
    const initialSummary = verifySheetSession(imported.session);
    expect(initialSummary.duplicateGroups).toHaveLength(1);
    expect(initialSummary.duplicateGroups[0].rows).toEqual([0, 2]);
    expect(initialSummary.incompleteRows).toBe(1);
    expect(initialSummary.incompleteRowIndices).toEqual([1]);

    // Configure validation rule on imported Mark column (0..20, allow "Absent")
    const configured = applyConfigToSession(
      imported.session,
      {
        ...imported.session.config,
        columns: [
          { ...imported.session.config.columns[0], required: true },
          {
            ...imported.session.config.columns[1],
            validation: {
              enabled: true,
              min: '0',
              max: '20',
              integerOnly: true,
              blockInvalidAdvance: true,
              allowedKeywords: ['Absent'],
            },
          },
        ],
      },
      false
    );

    const validated = verifySheetSession(configured);
    expect(validated.invalidCells).toHaveLength(1);
    expect(validated.invalidCells[0]).toMatchObject({
      row: 2,
      col: 1,
      value: '999',
    });
    expect(validated.blankRequiredCells).toHaveLength(0);
    expect(validated.incompleteRows).toBe(1);
    expect(validated.columnStats.map((c) => `${c.colHeader}:${c.filledCount}/${c.activeRowCount}`)).toEqual([
      'Student ID:4/4',
      'Mark:3/4',
    ]);

    // Stored data stays completely untouched
    expect(configured.rows[2][0]).toBe(' 0007 ');
    expect(configured.rows[2][1]).toBe('999');
  });

  it('aggregates workspace verification across multiple sheets and skips trailing untouched sequential rows', () => {
    const s1 = createInitialSession();
    s1.config.id = 's1';
    s1.config.name = 'Paper 1';
    s1.rows = [
      ['2106001', '10', '20', '30'],
      ['2106002', '', '', ''], // trailing untouched auto-sequential row
    ];

    const s2 = createInitialSession();
    s2.config.id = 's2';
    s2.config.name = 'Paper 2';
    s2.config.columns[0] = { ...s2.config.columns[0], required: true };
    s2.rows = [
      ['005', '11', '12', '23'],
      ['005', '14', '', ''],
    ];

    const ws = verifyWorkspaceSessions([s1, s2]);
    expect(ws.totalRows).toBe(4);
    expect(ws.populatedRows).toBe(3);
    expect(ws.incompleteRows).toBe(1); // Only Paper 2 row 2 (Paper 1 row 2 is untouched auto-seq)
    expect(ws.duplicateGroupCount).toBe(1);
    expect(ws.invalidCount).toBe(0);
    expect(ws.hasExportWarnings).toBe(true);
    expect(ws.firstIssue).toEqual({
      sheetId: 's2',
      sheetName: 'Paper 2',
      row: 0,
      col: 0,
    });
  });
});
