import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  buildCombinedWorkbookBuffer,
  buildExportMatrix,
  buildUniqueExcelSheetNames,
  exportSessionToExcel,
  generateCSVString,
  neutralizeSpreadsheetFormula,
  parseCellForExcel,
} from '../exportData';
import { createDefaultColumn, createInitialSession } from '../seqAndSuffix';

describe('exportData formatting, formula injection protection & combined workbook', () => {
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

  it('normalizes duplicate, case-colliding, forbidden-character, and >31-char Excel sheet names uniquely', () => {
    const names = buildUniqueExcelSheetNames([
      'Exam:Batch/1?*[Test]',
      'exam:batch/1?*[test]',
      'VeryLongExaminationBatchTitleExceeding31Chars A',
      'VeryLongExaminationBatchTitleExceeding31Chars B',
      '',
    ]);

    expect(names).toHaveLength(5);
    // All unique case-insensitively
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(5);
    for (const name of names) {
      expect(name.length).toBeLessThanOrEqual(31);
      expect(name.length).toBeGreaterThan(0);
      expect(name).not.toMatch(/[:\\/?*[\]]/);
    }
  });

  it('builds a multi-sheet .xlsx workbook buffer containing every sheet accurately', async () => {
    const s1 = createInitialSession();
    s1.config.name = 'Physics MidTerm [Batch 1]';
    s1.rows = [['2106001', '15', '25', '40']];

    const s2 = createInitialSession();
    s2.config.name = 'Physics MidTerm [Batch 1]'; // intentional duplicate
    s2.rows = [['2106001', '19', '28', '47']];

    const buffer = await buildCombinedWorkbookBuffer([s1, s2]);
    const wb = XLSX.read(new Uint8Array(buffer), { type: 'array' });

    expect(wb.SheetNames).toHaveLength(2);
    expect(new Set(wb.SheetNames.map((n) => n.toLowerCase())).size).toBe(2);

    const rowsSheet1 = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 }) as unknown[][];
    const rowsSheet2 = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[1]], { header: 1 }) as unknown[][];

    expect(rowsSheet1[1]).toEqual([2106001, 15, 25, 40]);
    expect(rowsSheet2[1]).toEqual([2106001, 19, 28, 47]);
  });

  it('throws loudly when exporting >256 columns to legacy .xls format', async () => {
    const wide = createInitialSession();
    wide.config.columns = Array.from({ length: 260 }, (_, i) =>
      createDefaultColumn(i, { header: `C${i + 1}` })
    );
    wide.rows = [Array.from({ length: 260 }, () => '1')];

    await expect(exportSessionToExcel(wide, 'xls')).rejects.toThrow(/256/);
  });
});
