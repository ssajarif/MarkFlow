import { describe, expect, it } from 'vitest';
import {
  appendSessionRow,
  applyConfigToSession,
  columnHasEnteredData,
  combineSuffixValue,
  createDefaultColumn,
  createInitialSession,
  extractRawSuffixInput,
  extractSuffixPart,
  formatSuffixDisplay,
  generateSequentialValue,
  isSheetExportCurrent,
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
});
