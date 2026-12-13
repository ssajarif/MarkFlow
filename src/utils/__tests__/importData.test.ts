import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  buildImportedSession,
  detectHasHeaderRow,
  formatNumberWithoutScientific,
  ImportValidationError,
  parseImportFile,
  trimEmptyEdges,
} from '../importData';

function toArrayBuffer(out: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (out instanceof ArrayBuffer) return out;
  return new Uint8Array(out).slice().buffer;
}

function makeWorkbookFile(
  aoa: unknown[][],
  bookType: 'xlsx' | 'xls',
  fileName: string,
  sheetName = 'Batch1'
): File {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const out = XLSX.write(wb, { bookType, type: 'array' }) as ArrayBuffer | Uint8Array;
  return new File([toArrayBuffer(out)], fileName);
}

describe('importData parsing, data fidelity, limits & session building', () => {
  it('trims leading/trailing empty rows and trailing empty columns while keeping internal blanks', () => {
    const raw = [
      ['', '', ''],
      ['Student ID', '', 'Q1', ''],
      ['', '', '', ''],
      ['2106001', '', '20', ''],
      ['', '', '', ''],
    ];
    expect(trimEmptyEdges(raw)).toEqual([
      ['Student ID', '', 'Q1'],
      ['', '', ''],
      ['2106001', '', '20'],
    ]);
  });

  it('detects headers vs missing headers as a suggestion', () => {
    expect(
      detectHasHeaderRow([
        ['Student ID', 'Q1', 'Q2'],
        ['2106001', '18', '22'],
      ])
    ).toBe(true);

    expect(
      detectHasHeaderRow([
        ['2106001', '18', '22'],
        ['2106002', '15', '20'],
      ])
    ).toBe(false);
  });

  it('parses simple CSV with header and CSV without header accurately', async () => {
    const csvWithHeader = new File(
      ['Student ID,Part A,Part B\n2106001,18,22\n2106002,15,20'],
      'with_header.csv',
      { type: 'text/csv' }
    );
    const parsedWith = await parseImportFile(csvWithHeader);
    expect(parsedWith.sheets[0].suggestedHasHeader).toBe(true);
    expect(parsedWith.sheets[0].rows).toEqual([
      ['Student ID', 'Part A', 'Part B'],
      ['2106001', '18', '22'],
      ['2106002', '15', '20'],
    ]);

    const csvNoHeader = new File(['2106001,18,22\n2106002,15,20'], 'no_header.csv', {
      type: 'text/csv',
    });
    const parsedNo = await parseImportFile(csvNoHeader);
    expect(parsedNo.sheets[0].suggestedHasHeader).toBe(false);
    expect(parsedNo.sheets[0].rows).toEqual([
      ['2106001', '18', '22'],
      ['2106002', '15', '20'],
    ]);

    const built = buildImportedSession('no_header.csv', parsedNo.sheets[0], false, true);
    expect(built.missingHeaderCount).toBe(3);
    expect(built.importedRowCount).toBe(2);
    expect(built.session.setupCompleted).toBe(false);
  });

  it('parses CSV with quoted fields containing commas, newlines, escaped quotes, and UTF-8 BOM + Bengali text', async () => {
    const csvText =
      '\uFEFFনাম,Student ID,মন্তব্য,Marks\r\n' +
      '"আরিফ, হাসান",0042,"লাইন ১\nলাইন ২",88.50\r\n' +
      '"তানভীর ""রাহমান""",123456789012345678,"উপস্থিত, ভালো",91.25';
    const file = new File([csvText], 'bengali_quoted.csv', { type: 'text/csv;charset=utf-8' });
    const parsed = await parseImportFile(file);
    expect(parsed.sheets[0].suggestedHasHeader).toBe(true);
    expect(parsed.sheets[0].rows).toEqual([
      ['নাম', 'Student ID', 'মন্তব্য', 'Marks'],
      ['আরিফ, হাসান', '0042', 'লাইন ১\nলাইন ২', '88.50'],
      ['তানভীর "রাহমান"', '123456789012345678', 'উপস্থিত, ভালো', '91.25'],
    ]);
  });

  it('parses TSV files accurately even when cells contain commas and Bengali text', async () => {
    const tsvText = 'Student ID\tName\tScore\n0042\tRahman, Arif\t88.5\n0043\tনুসরাত\t92.75';
    const file = new File([tsvText], 'marks.tsv', { type: 'text/tab-separated-values' });
    const parsed = await parseImportFile(file);
    expect(parsed.sheets[0].rows).toEqual([
      ['Student ID', 'Name', 'Score'],
      ['0042', 'Rahman, Arif', '88.5'],
      ['0043', 'নুসরাত', '92.75'],
    ]);
  });

  it('parses multi-worksheet XLSX and skips/reports empty worksheets', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([]), 'BlankTab');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Student ID', 'Q1'],
        ['0042', 18],
      ]),
      'Section A'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Student ID', 'Q1'],
        ['0043', 20],
      ]),
      'Section B'
    );
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
    const file = new File([toArrayBuffer(out)], 'multi_sheet.xlsx');

    const parsed = await parseImportFile(file);
    expect(parsed.sheets.map((s) => s.sheetName)).toEqual(['Section A', 'Section B']);
    expect(parsed.skippedEmptySheets).toEqual(['BlankTab']);
  });

  it('preserves leading-zero IDs, long IDs without scientific notation, decimals, and internal blank cells/rows/cols', async () => {
    expect(formatNumberWithoutScientific(21060012345678)).toBe('21060012345678');
    expect(formatNumberWithoutScientific(5e-7)).toBe('0.0000005');

    const ws: XLSX.WorkSheet = {
      '!ref': 'A1:E5',
      A1: { t: 's', v: 'Text ID' },
      B1: { t: 's', v: 'Formatted ID' },
      C1: { t: 's', v: 'Long Numeric ID' },
      D1: { t: 's', v: '' }, // entirely blank internal column
      E1: { t: 's', v: 'Score' },
      A2: { t: 's', v: '0042' },
      B2: { t: 'n', v: 42, z: '0000' },
      C2: { t: 'n', v: 21060012345678 }, // 14-digit numeric ID (SheetJS General w would be 2.106E+13!)
      E2: { t: 'n', v: 88.5 },
      // row 3 is intentionally blank internally
      A4: { t: 's', v: '12345678901234567890' }, // 20-digit text ID
      B4: { t: 's', v: '' }, // blank cell in middle of row
      C4: { t: 's', v: '21060012345679' },
      E4: { t: 'n', v: 0.75 },
    };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'IDs');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
    const file = new File([toArrayBuffer(out)], 'ids_and_blanks.xlsx');

    const parsed = await parseImportFile(file);
    expect(parsed.sheets[0].rows).toEqual([
      ['Text ID', 'Formatted ID', 'Long Numeric ID', '', 'Score'],
      ['0042', '0042', '21060012345678', '', '88.5'],
      ['', '', '', '', ''],
      ['12345678901234567890', '', '21060012345679', '', '0.75'],
    ]);
    expect(parsed.sheets[0].diagnostics?.internalBlankRows).toBe(1);
    expect(parsed.sheets[0].diagnostics?.internalBlankCols).toBe(1);
  });

  it('imports cached formula values, leaves uncached/error formula cells blank with warnings, and reports duplicate headers & merged cells', async () => {
    const ws: XLSX.WorkSheet = {
      '!ref': 'A1:F3',
      A1: { t: 's', v: 'Student ID' },
      B1: { t: 's', v: 'Score' },
      C1: { t: 's', v: 'Score' }, // duplicate header
      D1: { t: 's', v: 'Total' },
      E1: { t: 's', v: 'Uncached' },
      F1: { t: 's', v: 'Group' },
      A2: { t: 's', v: '2106001' },
      B2: { t: 'n', v: 18 },
      C2: { t: 'n', v: 24 },
      D2: { t: 'n', f: 'B2+C2', v: 42 }, // cached formula
      E2: { t: 'n', f: 'SUM(B2:C2)' }, // uncached formula -> blank + warning
      F2: { t: 's', v: 'Group A' },
      A3: { t: 's', v: '2106002' },
      B3: { t: 'n', v: 10 },
      C3: { t: 'n', v: 0 },
      D3: { t: 'e', f: 'B3/C3', v: 7, w: '#DIV/0!' }, // formula error -> blank + warning
      '!merges': [{ s: { r: 1, c: 5 }, e: { r: 2, c: 5 } }], // F2:F3 merged
    };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Formulas');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
    const file = new File([toArrayBuffer(out)], 'formulas_merges.xlsx');

    const parsed = await parseImportFile(file);
    const table = parsed.sheets[0];
    expect(table.rows).toEqual([
      ['Student ID', 'Score', 'Score', 'Total', 'Uncached', 'Group'],
      ['2106001', '18', '24', '42', '', 'Group A'],
      ['2106002', '10', '0', '', '', ''],
    ]);
    expect(table.diagnostics?.formulaCachedCount).toBe(1);
    expect(table.diagnostics?.formulaWithoutCachedValueCount).toBe(1);
    expect(table.diagnostics?.formulaWithoutCacheSamples).toContain('E2');
    expect(table.diagnostics?.errorCellCount).toBe(1);
    expect(table.diagnostics?.mergedCellCount).toBe(1);

    const built = buildImportedSession('formulas_merges.xlsx', table, 0, true);
    expect(built.duplicateHeaders).toEqual([{ header: 'Score', count: 2 }]);
    expect(built.warnings.some((w) => /no cached value/i.test(w))).toBe(true);
    expect(built.warnings.some((w) => /error/i.test(w))).toBe(true);
    expect(built.warnings.some((w) => /merged cell/i.test(w))).toBe(true);
    expect(built.warnings.some((w) => /Duplicate column headers/i.test(w))).toBe(true);
  });

  it('imports legacy XLS and supports choosing a non-first header row cleanly', async () => {
    const xlsFile = makeWorkbookFile(
      [
        ['Department Midterm Sheet', '', ''],
        ['Student ID', 'Part A', 'Part B'],
        ['2106001', 21, 24],
      ],
      'xls',
      'legacy_marks.xls',
      'Legacy'
    );
    const parsedXls = await parseImportFile(xlsFile);
    expect(parsedXls.sheets[0].sheetName).toBe('Legacy');

    const built = buildImportedSession('legacy_marks.xls', parsedXls.sheets[0], 1, true);
    expect(built.skippedRowsAboveHeader).toBe(1);
    expect(built.session.config.columns.map((c) => c.header)).toEqual([
      'Student ID',
      'Part A',
      'Part B',
    ]);
    expect(built.session.rows).toEqual([['2106001', '21', '24']]);
    expect(built.warnings.some((w) => /Skipped 1 row above header Row 2/i.test(w))).toBe(true);
  });

  it('imports wide sheets (>32 columns) without truncation and reports dimensions when exceeding limits', async () => {
    const wideHeaders = Array.from({ length: 45 }, (_, i) => `C${i + 1}`);
    const wideRow = Array.from({ length: 45 }, (_, i) => String(i));
    const wideRes = buildImportedSession(
      'wide_sheet.xlsx',
      { sheetName: 'Sheet1', rows: [wideHeaders, wideRow], suggestedHasHeader: true },
      true,
      true
    );

    expect(wideRes.session.config.columns).toHaveLength(45);
    expect(wideRes.session.rows[0]).toHaveLength(45);
    expect(wideRes.session.config.columns[44].header).toBe('C45');
    expect(wideRes.session.rows[0][44]).toBe('44');

    // Exceeding configured row and column limits reports actual file dimensions
    const overColsCsv = new File(
      ['C1,C2,C3,C4,C5\n1,2,3,4,5'],
      'too_wide.csv'
    );
    await expect(
      parseImportFile(overColsCsv, { maxColsPerSheet: 3 })
    ).rejects.toThrow(/2 rows × 5 columns.*exceeding the maximum limit of 3 columns/i);

    const overRowsCsv = new File(['A,B\n1,2\n3,4\n5,6'], 'too_tall.csv');
    await expect(
      parseImportFile(overRowsCsv, { maxRowsPerSheet: 2 })
    ).rejects.toThrow(/4 rows × 2 columns.*exceeding the maximum limit of 2 rows/i);

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['A']]), 'S1');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['B']]), 'S2');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['C']]), 'S3');
    const multiOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
    const multiFile = new File([toArrayBuffer(multiOut)], 'many_sheets.xlsx');
    await expect(parseImportFile(multiFile, { maxSheets: 2 })).rejects.toThrow(
      /exceeding the maximum limit of 2/i
    );
  });

  it('rejects blank worksheets and malformed/corrupt/encrypted files predictably without crashing', async () => {
    const emptyCsv = new File([], 'empty.csv');
    await expect(parseImportFile(emptyCsv)).rejects.toThrow(/empty/i);

    const blankXlsx = makeWorkbookFile([['', ''], ['', '']], 'xlsx', 'blank_sheet.xlsx', 'Empty');
    await expect(parseImportFile(blankXlsx)).rejects.toThrow(
      /does not contain any readable columns or rows/i
    );

    const unsupportedFile = new File(['%PDF-1.4'], 'scores.pdf');
    await expect(parseImportFile(unsupportedFile)).rejects.toThrow(/Unsupported file type/i);

    const fakeXlsx = new File(['this is not a zip file'], 'broken.xlsx');
    await expect(parseImportFile(fakeXlsx)).rejects.toThrow(ImportValidationError);

    const corruptZip = new File(
      [new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0x12, 0x34])],
      'corrupt.xlsx'
    );
    await expect(parseImportFile(corruptZip)).rejects.toThrow(/corrupted or malformed/i);

    const encryptedOleXlsx = new File(
      [new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00])],
      'protected.xlsx'
    );
    await expect(parseImportFile(encryptedOleXlsx)).rejects.toThrow(/password-protected or encrypted/i);

    const garbageXls = new File(
      [new Uint8Array([0x01, 0x02, 0x7f, 0x80, 0x99, 0xaa, 0xbb, 0xcc])],
      'garbage.xls'
    );
    await expect(parseImportFile(garbageXls)).rejects.toThrow(/malformed/i);

    const binaryCsv = new File(['a,b\u0000c,d'], 'binary.csv');
    await expect(parseImportFile(binaryCsv)).rejects.toThrow(/binary data/i);

    // Sparse inflated !ref DoS still succeeds when populated cells are small
    const sparseSheet: XLSX.WorkSheet = {
      '!ref': 'A1:Z200',
      A1: { t: 's', v: 'Student ID' },
      B1: { t: 's', v: 'Score' },
      A2: { t: 's', v: '2106001' },
      B2: { t: 'n', v: 95 },
    };
    const sparseWb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(sparseWb, sparseSheet, 'Sparse');
    const sparseOut = XLSX.write(sparseWb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
    const sparseFile = new File([toArrayBuffer(sparseOut)], 'sparse_ref.xlsx');
    const parsedSparse = await parseImportFile(sparseFile, {
      maxParsedCells: 100,
      maxRowsPerSheet: 50,
      maxColsPerSheet: 10,
    });
    expect(parsedSparse.sheets[0].rows).toEqual([
      ['Student ID', 'Score'],
      ['2106001', '95'],
    ]);

    const denseSheetFile = makeWorkbookFile(
      Array.from({ length: 12 }, (_, r) => Array.from({ length: 10 }, (__, c) => `${r}-${c}`)),
      'xlsx',
      'dense_cells.xlsx'
    );
    await expect(
      parseImportFile(denseSheetFile, { maxParsedCells: 50 })
    ).rejects.toThrow(/12 rows × 10 columns.*exceeding the maximum limit/i);
  });
});
