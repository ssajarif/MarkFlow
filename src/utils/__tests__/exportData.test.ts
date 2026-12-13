import { describe, expect, it } from 'vitest';
import {
  buildExportMatrix,
  generateCSVString,
  neutralizeSpreadsheetFormula,
  parseCellForExcel,
} from '../exportData';
import { createInitialSession } from '../seqAndSuffix';

describe('exportData formatting & formula injection protection', () => {
  it('neutralizes spreadsheet formula starters while preserving genuine negative scores', () => {
    expect(neutralizeSpreadsheetFormula('-5')).toBe('-5');
    expect(neutralizeSpreadsheetFormula('-2.5')).toBe('-2.5');

    expect(neutralizeSpreadsheetFormula('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(neutralizeSpreadsheetFormula('+cmd|calc')).toBe("'+cmd|calc");
    expect(neutralizeSpreadsheetFormula('@SUM(1,2)')).toBe("'@SUM(1,2)");
    expect(neutralizeSpreadsheetFormula('-1+1')).toBe("'-1+1");
    expect(neutralizeSpreadsheetFormula('\t=1')).toBe("'\t=1");
  });

  it('preserves leading zeros and 12+ digit student IDs in Excel cells while typing numbers', () => {
    expect(parseCellForExcel('0042')).toBe('0042');
    expect(parseCellForExcel('202600010001')).toBe('202600010001');
    expect(parseCellForExcel('87.5')).toBe(87.5);
    expect(parseCellForExcel('-3')).toBe(-3);
    expect(parseCellForExcel('=1+1')).toBe("'=1+1");
  });

  it('builds CSV output with trailing blank rows trimmed and formula cells neutralized', () => {
    const session = createInitialSession();
    session.rows = [
      ['2106001', '18', '-1.5', '=HYPERLINK("http://x")'],
      ['2106002', '', '', ''],
    ];
    session.rowHeaders = ['SL No. 1', 'SL No. 2'];

    const matrix = buildExportMatrix(session, true);
    expect(matrix).toHaveLength(2); // Header + 1 populated row (row 2 is blank)

    const csv = generateCSVString(session);
    expect(csv).toContain('2106001,18,-1.5');
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
  });
});
