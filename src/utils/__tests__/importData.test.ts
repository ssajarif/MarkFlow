import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  buildImportedSession,
  detectHasHeaderRow,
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

describe('importData parsing, defensive limits & session building', () => {
  it('trims leading/trailing empty rows and trailing empty columns', () => {
    const raw = [
      ['', '', ''],
      ['Student ID', 'Q1', '', ''],
      ['2106001', '18', '20', ''],
      ['', '', '', ''],
    ];
    expect(trimEmptyEdges(raw)).toEqual([
      ['Student ID', 'Q1', ''],
      ['2106001', '18', '20'],
    ]);
  });

  it('detects headers vs missing headers when row 0 starts with numbers', () => {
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

  it('imports wide sheets (>32 columns) without truncation and flags missing headers', () => {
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
    expect(wideRes.importedRowCount).toBe(1);
    expect(wideRes.session.setupCompleted).toBe(true);

    const noHeaderRes = buildImportedSession(
      'raw_scores.csv',
      {
        sheetName: 'Sheet1',
        rows: [
          ['2106001', ''],
          ['2106002', ''],
        ],
        suggestedHasHeader: false,
      },
      false,
      true
    );

    expect(noHeaderRes.missingHeaderCount).toBe(2);
    expect(noHeaderRes.importedRowCount).toBe(2);
    expect(noHeaderRes.session.setupCompleted).toBe(false);
    expect(noHeaderRes.session.activeCol).toBe(1);
  });

  it('parses representative CSV, XLSX, and legacy XLS files cleanly with SheetJS 0.20.x', async () => {
    const csvFile = new File(['Student ID,Part A,Part B\n2106001,18,22\n2106002,15,20'], 'marks.csv', {
      type: 'text/csv',
    });
    const parsedCsv = await parseImportFile(csvFile);
    expect(parsedCsv.sheets).toHaveLength(1);
    expect(parsedCsv.sheets[0].rows).toEqual([
      ['Student ID', 'Part A', 'Part B'],
      ['2106001', '18', '22'],
      ['2106002', '15', '20'],
    ]);

    const xlsxFile = makeWorkbookFile(
      [
        ['Student ID', 'Score'],
        ['0042', 88.5],
        ['0043', 'Absent'],
      ],
      'xlsx',
      'midterm.xlsx',
      'Midterm'
    );
    const parsedXlsx = await parseImportFile(xlsxFile);
    expect(parsedXlsx.sheets[0].sheetName).toBe('Midterm');
    expect(parsedXlsx.sheets[0].rows).toEqual([
      ['Student ID', 'Score'],
      ['0042', '88.5'],
      ['0043', 'Absent'],
    ]);

    const xlsFile = makeWorkbookFile(
      [
        ['Student ID', 'Score'],
        ['2106001', 91],
      ],
      'xls',
      'legacy_marks.xls',
      'Legacy'
    );
    const parsedXls = await parseImportFile(xlsFile);
    expect(parsedXls.sheets[0].sheetName).toBe('Legacy');
    expect(parsedXls.sheets[0].rows).toEqual([
      ['Student ID', 'Score'],
      ['2106001', '91'],
    ]);
  });

  it('enforces configurable file-size, sheet-count, and cell-count limits cleanly', async () => {
    const csvFile = new File(['A,B\n1,2\n3,4'], 'large.csv');
    await expect(parseImportFile(csvFile, { maxFileBytes: 5 })).rejects.toMatchObject({
      name: 'ImportValidationError',
      message: expect.stringMatching(/too large/i),
    });

    const emptyFile = new File([], 'empty.csv');
    await expect(parseImportFile(emptyFile)).rejects.toThrow(/empty/i);

    const unsupportedFile = new File(['%PDF-1.4'], 'scores.pdf');
    await expect(parseImportFile(unsupportedFile)).rejects.toThrow(/Unsupported file type/i);

    // Multi-sheet cap
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['A']]), 'S1');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['B']]), 'S2');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['C']]), 'S3');
    const multiOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
    const multiFile = new File([toArrayBuffer(multiOut)], 'many_sheets.xlsx');
    await expect(parseImportFile(multiFile, { maxSheets: 2 })).rejects.toThrow(/exceeding the maximum limit of 2/i);

    // Cell count limit
    const bigCsv = new File(['A,B,C\n1,2,3\n4,5,6\n7,8,9'], 'dense.csv');
    await expect(parseImportFile(bigCsv, { maxRowsPerSheet: 2 })).rejects.toThrow(/exceeding the maximum/i);
  });

  it('handles malformed, corrupted, binary-masquerading, encrypted, and sparse-range workbooks safely', async () => {
    // Plain non-ZIP garbage with .xlsx extension
    const fakeXlsx = new File(['this is not a zip file'], 'broken.xlsx');
    await expect(parseImportFile(fakeXlsx)).rejects.toThrow(ImportValidationError);

    // Corrupted ZIP header (PK..) with truncated/corrupt body
    const corruptZip = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0x12, 0x34])], 'corrupt.xlsx');
    await expect(parseImportFile(corruptZip)).rejects.toThrow(/corrupted or malformed/i);

    // Encrypted OLE2 compound header inside .xlsx
    const encryptedOleXlsx = new File(
      [new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00])],
      'protected.xlsx'
    );
    await expect(parseImportFile(encryptedOleXlsx)).rejects.toThrow(/password-protected or encrypted/i);

    // Corrupted .xls bytes
    const corruptXls = new File(
      [new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x99, 0x99, 0x99])],
      'corrupt.xls'
    );
    await expect(parseImportFile(corruptXls)).rejects.toThrow(ImportValidationError);

    // CSV containing NUL bytes
    const binaryCsv = new File(['a,b\u0000c,d'], 'binary.csv');
    await expect(parseImportFile(binaryCsv)).rejects.toThrow(/binary data/i);

    // Sparse inflated !ref DoS (sheet declares A1:Z200 = 5,200 cells > maxParsedCells=100, but only contains 4 real cells)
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

    // Genuinely dense populated workbook exceeding maxParsedCells must still be rejected cleanly
    const denseSheetFile = makeWorkbookFile(
      Array.from({ length: 12 }, (_, r) => Array.from({ length: 10 }, (__, c) => `${r}-${c}`)),
      'xlsx',
      'dense_cells.xlsx'
    );
    await expect(
      parseImportFile(denseSheetFile, { maxParsedCells: 50 })
    ).rejects.toThrow(/exceeds the maximum limit/i);
  });
});
