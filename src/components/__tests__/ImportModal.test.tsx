// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImportModal } from '../ImportModal';
import { ParsedImportWorkbook } from '../../utils/importData';

afterEach(() => {
  cleanup();
});

const SAMPLE_WORKBOOK: ParsedImportWorkbook = {
  fileName: 'midterm_marks.xlsx',
  skippedEmptySheets: ['EmptyNotes'],
  sheets: [
    {
      sheetName: 'Section A',
      suggestedHasHeader: true,
      rows: [
        ['Student ID', 'Score', 'Score'],
        ['0042', '88.5', ''],
        ['0043', '91', ''],
      ],
      diagnostics: {
        trimmedLeadingRows: 0,
        trimmedTrailingRows: 0,
        trimmedTrailingCols: 0,
        internalBlankRows: 0,
        internalBlankCols: 0,
        mergedCellCount: 1,
        formulaCachedCount: 1,
        formulaWithoutCachedValueCount: 1,
        formulaWithoutCacheSamples: ['C2'],
        errorCellCount: 0,
        errorCellSamples: [],
        precisionWarningCount: 0,
        precisionWarningSamples: [],
      },
    },
    {
      sheetName: 'Section B',
      suggestedHasHeader: false,
      rows: [
        ['2106001', '75'],
        ['2106002', '82'],
      ],
    },
  ],
};

describe('ImportModal transparency, header override, and replacement confirmation', () => {
  it('shows worksheet name, auto-detected header suggestion, diagnostics warnings, and allows manual header-row override', () => {
    const onConfirm = vi.fn();
    render(
      <ImportModal
        open={true}
        workbook={SAMPLE_WORKBOOK}
        error={null}
        hasExistingData={false}
        onChooseFile={vi.fn()}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText(/Auto-detected suggestion:/i)).toBeInTheDocument();
    expect(screen.getByText(/Row 1 looks like column headers/i)).toBeInTheDocument();
    expect(screen.getByText(/Skipped 1 empty worksheet: EmptyNotes/i)).toBeInTheDocument();
    expect(screen.getByText(/1 formula cell has no cached value \(C2\)/i)).toBeInTheDocument();
    expect(screen.getByText(/1 merged cell region found/i)).toBeInTheDocument();
    expect(screen.getByText(/Duplicate column headers detected: "Score" \(×2\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Do you want to import 2 entries\?/i)).toBeInTheDocument();

    // Switch worksheet -> updates header suggestion to "No header row"
    fireEvent.change(screen.getByLabelText(/Select worksheet/i), { target: { value: '1' } });
    expect(screen.getByText(/No header row \(Row 1 contains numeric data\)/i)).toBeInTheDocument();

    // Manually override header row to Row 1
    fireEvent.change(screen.getByLabelText(/Header row/i), { target: { value: '0' } });
    expect(screen.getByText(/Overridden manually/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Import 1 Entry/i }));
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        table: SAMPLE_WORKBOOK.sheets[1],
        headerRowIndex: 0,
        hasHeaderRow: true,
        includeDataRows: true,
        importAsNewSheet: false,
      })
    );
  });

  it('requires explicit confirmation before replacing a populated sheet', () => {
    const onConfirm = vi.fn();
    render(
      <ImportModal
        open={true}
        workbook={SAMPLE_WORKBOOK}
        error={null}
        hasExistingData={true}
        currentSheetInfo={{
          name: 'PHY201 Batch',
          columnCount: 4,
          rowCount: 12,
          enteredCellCount: 28,
        }}
        onChooseFile={vi.fn()}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />
    );

    const importBtn = screen.getByRole('button', { name: /Import 2 Entries/i });
    expect(importBtn).toBeEnabled();

    // Switch to "Replace current"
    fireEvent.click(screen.getByRole('button', { name: /Replace current/i }));
    expect(screen.getByText(/Replace populated sheet .PHY201 Batch./i)).toBeInTheDocument();
    expect(
      screen.getByText(/permanently overwrite 28 entered cells across 12 rows and 4 columns/i)
    ).toBeInTheDocument();
    expect(importBtn).toBeDisabled();

    // Check explicit confirmation box -> button re-enables and confirms replacement
    fireEvent.click(
      screen.getByLabelText(/I understand this will replace .PHY201 Batch./i)
    );
    expect(importBtn).toBeEnabled();

    fireEvent.click(importBtn);
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        importAsNewSheet: false,
        includeDataRows: true,
      })
    );
  });
});
