import { describe, expect, it } from 'vitest';
import {
  applyConfigToSession,
  columnHasEnteredData,
  combineSuffixValue,
  createDefaultColumn,
  createInitialSession,
  extractRawSuffixInput,
  extractSuffixPart,
  formatSuffixDisplay,
  generateSequentialValue,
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
  });
});
