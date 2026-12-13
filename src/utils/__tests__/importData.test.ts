import { describe, expect, it } from 'vitest';
import {
  buildImportedSession,
  detectHasHeaderRow,
  MAX_IMPORT_COLUMNS,
  trimEmptyEdges,
} from '../importData';

describe('importData parsing & session building', () => {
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

  it('counts entries excluding header, flags missing headers as incomplete setup, and reports >32 column truncation', () => {
    const wideHeaders = Array.from({ length: 35 }, (_, i) => `C${i + 1}`);
    const wideRow = Array.from({ length: 35 }, (_, i) => String(i));
    const wideRes = buildImportedSession(
      'wide_sheet.xlsx',
      { sheetName: 'Sheet1', rows: [wideHeaders, wideRow], suggestedHasHeader: true },
      true,
      true
    );

    expect(wideRes.session.config.columns).toHaveLength(MAX_IMPORT_COLUMNS);
    expect(wideRes.truncatedColumnCount).toBe(3);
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
});
