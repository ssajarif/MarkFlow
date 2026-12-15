// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DoneModal } from '../DoneModal';
import { EchoCheckMonitor } from '../EchoCheckMonitor';
import { FastEntryMonitor } from '../FastEntryMonitor';
import { SetupView } from '../SetupView';
import { SheetGridView } from '../SheetGridView';
import { createDefaultColumn, createInitialSession, updateSessionCellValue } from '../../utils/seqAndSuffix';
import { SheetConfig, SheetSession } from '../../types';

afterEach(() => {
  cleanup();
});

describe('Examination Verification UI workflows', () => {
  it('shows verification summary, navigates Prev/Next Invalid & Duplicate, and confirms export without altering values in SheetGridView', async () => {
    const initial = createInitialSession();
    initial.config.columns = [
      createDefaultColumn(0, { header: 'Roll No', mode: 'standard', required: true }),
      createDefaultColumn(1, {
        header: 'Mark',
        mode: 'standard',
        validation: {
          enabled: true,
          min: '0',
          max: '20',
          integerOnly: true,
          blockInvalidAdvance: true,
          allowedKeywords: ['Absent'],
        },
      }),
    ];
    initial.rows = [
      ['0042', '25'],
      ['', '18'],
      ['0042', '12'],
    ];
    initial.rowHeaders = ['SL No. 1', 'SL No. 2', 'SL No. 3'];

    const onExportCSV = vi.fn();
    const onExportExcel = vi.fn().mockResolvedValue(undefined);

    function Harness() {
      const [session, setSession] = useState<SheetSession>(initial);
      return (
        <SheetGridView
          session={session}
          allSessions={[session]}
          onSelectSession={vi.fn()}
          onCreateNewSession={vi.fn()}
          onDeleteSession={vi.fn()}
          onUpdateCell={(r, c, val) => setSession((prev) => updateSessionCellValue(prev, r, c, val))}
          onJumpToEntry={vi.fn()}
          onAddRow={vi.fn()}
          onExportCSV={onExportCSV}
          onExportExcel={onExportExcel}
        />
      );
    }

    render(<Harness />);

    const summarySection = screen.getByRole('region', { name: /Sheet verification summary/i });
    expect(summarySection).toHaveTextContent(/Total rows:\s*3/i);
    expect(summarySection).toHaveTextContent(/Populated rows:\s*3/i);
    expect(summarySection).toHaveTextContent(/Incomplete rows:\s*1/i);
    expect(summarySection).toHaveTextContent(/Missing required values:\s*1/i);
    expect(summarySection).toHaveTextContent(/1 missing ID/i);
    expect(summarySection).toHaveTextContent(/Invalid values:\s*1/i);
    expect(summarySection).toHaveTextContent(/Duplicate IDs:\s*1/i);

    // Jump to invalid value -> focuses Row 1 Mark ('25')
    fireEvent.click(within(summarySection).getByRole('button', { name: /Next Invalid \(1\)/i }));
    const row1Mark = screen.getByLabelText('SL No. 1 Mark') as HTMLInputElement;
    expect(document.activeElement).toBe(row1Mark);

    // Navigate duplicates -> Row 1 Roll No, then Row 3 Roll No, then Prev back to Row 1 Roll No
    fireEvent.click(within(summarySection).getByRole('button', { name: /Next Duplicate \(1\)/i }));
    expect(document.activeElement).toBe(screen.getByLabelText('SL No. 1 Roll No'));

    fireEvent.click(within(summarySection).getByRole('button', { name: /Next Duplicate \(1\)/i }));
    expect(document.activeElement).toBe(screen.getByLabelText('SL No. 3 Roll No'));

    fireEvent.click(within(summarySection).getByRole('button', { name: /Previous duplicate ID/i }));
    expect(document.activeElement).toBe(screen.getByLabelText('SL No. 1 Roll No'));

    // Attempting CSV export warns first instead of silently exporting
    fireEvent.click(screen.getByRole('button', { name: /^CSV$/i }));
    const confirmBanner = screen.getByRole('alertdialog', {
      name: /Confirm export with verification issues/i,
    });
    expect(confirmBanner).toHaveTextContent(/1 duplicate student ID/i);
    expect(confirmBanner).toHaveTextContent(/1 invalid value/i);
    expect(confirmBanner).toHaveTextContent(/1 missing required ID/i);
    expect(onExportCSV).not.toHaveBeenCalled();

    // Confirm Export Anyway -> exports without altering any stored value
    fireEvent.click(within(confirmBanner).getByRole('button', { name: /Export Anyway/i }));
    expect(onExportCSV).toHaveBeenCalledTimes(1);
    expect(onExportCSV.mock.calls[0][0].rows).toEqual([
      ['0042', '25'],
      ['', '18'],
      ['0042', '12'],
    ]);

    // Fixing duplicate & invalid value clears warnings immediately and allows 1-click export
    fireEvent.change(screen.getByLabelText('SL No. 3 Roll No'), { target: { value: '0043' } });
    fireEvent.change(screen.getByLabelText('SL No. 2 Roll No'), { target: { value: '0044' } });
    fireEvent.change(screen.getByLabelText('SL No. 1 Mark'), { target: { value: '20' } });

    expect(summarySection).toHaveTextContent(/No issues detected/i);
    await waitFor(() => {
      fireEvent.click(screen.getByRole('button', { name: /^XLSX$/i }));
    });
    expect(onExportExcel).toHaveBeenCalledTimes(1);
  });

  it('requires informed confirmation before exporting issues in DoneModal and supports Review Issues navigation', async () => {
    const s1 = createInitialSession();
    s1.config.columns = [
      createDefaultColumn(0, { header: 'Student ID', mode: 'standard', required: true }),
      createDefaultColumn(1, { header: 'Score', mode: 'standard' }),
    ];
    s1.rows = [
      ['0042', '10'],
      ['0042', '12'],
    ];

    const onExportAllExcel = vi.fn().mockResolvedValue(undefined);
    const onExportCSV = vi.fn();
    const onReviewIssue = vi.fn();

    render(
      <DoneModal
        open={true}
        sessions={[s1]}
        activeId={s1.config.id}
        exportedRevisions={{}}
        onExportCSV={onExportCSV}
        onExportExcel={vi.fn()}
        onExportAllExcel={onExportAllExcel}
        onReviewIssue={onReviewIssue}
        onCancel={vi.fn()}
        onConfirmFinalize={vi.fn().mockResolvedValue({ ok: true, remainingKeys: [] })}
      />
    );

    const summary = screen.getByRole('region', { name: /Pre-export verification summary/i });
    expect(summary).toHaveTextContent(/1 item needs attention/i);
    fireEvent.click(within(summary).getByRole('button', { name: /View verification details/i }));
    expect(summary).toHaveTextContent(/Duplicate IDs:\s*1/i);

    fireEvent.click(screen.getByRole('button', { name: /Download All Sheets/i }));
    const confirmDialog = screen.getByRole('alertdialog', {
      name: /Confirm export with verification issues/i,
    });
    expect(onExportAllExcel).not.toHaveBeenCalled();

    // Review Issues jumps back to the issue
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Review Issues/i }));
    expect(onReviewIssue).toHaveBeenCalledWith(s1.config.id, 0, 0);

    // Export Anyway proceeds without modifying stored rows
    fireEvent.click(screen.getByRole('button', { name: /^CSV$/i }));
    const csvConfirm = screen.getByRole('alertdialog', {
      name: /Confirm export with verification issues/i,
    });
    fireEvent.click(within(csvConfirm).getByRole('button', { name: /Export Anyway/i }));
    await waitFor(() => expect(onExportCSV).toHaveBeenCalledTimes(1));
    expect(onExportCSV.mock.calls[0][0].rows).toEqual([
      ['0042', '10'],
      ['0042', '12'],
    ]);
  });

  it('surfaces duplicate ID jump links in FastEntryMonitor and Prev/Next invalid in EchoCheckMonitor', () => {
    const session = createInitialSession();
    session.config.columns = [
      createDefaultColumn(0, { header: 'Student ID', mode: 'standard' }),
      createDefaultColumn(1, {
        header: 'Mark',
        mode: 'standard',
        validation: {
          enabled: true,
          min: '0',
          max: '10',
          integerOnly: true,
          blockInvalidAdvance: false,
          allowedKeywords: [],
        },
      }),
    ];
    session.rows = [
      ['0012', '99'],
      ['0012', '88'],
    ];
    session.activeRow = 0;
    session.activeCol = 0;

    const onSetCursor = vi.fn();
    render(
      <FastEntryMonitor
        session={session}
        onUpdateCell={vi.fn()}
        onSetCursor={onSetCursor}
        onAddRow={vi.fn()}
        onOpenEchoCheck={vi.fn()}
      />
    );

    expect(screen.getByText(/Duplicate ID \(also in Row 2\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Go to Row 2/i }));
    expect(onSetCursor).toHaveBeenCalledWith(1, 0);

    cleanup();
    render(
      <EchoCheckMonitor
        session={session}
        settings={{ displayMs: 1200, pauseMs: 300, includeSequential: true }}
        onUpdateSettings={vi.fn()}
        onUpdateCell={vi.fn()}
      />
    );

    expect(screen.getByText(/Duplicate ID [“"]0012[”"] \(also on row 2\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Next invalid \(2\)/i }));
    expect(screen.getByText(/#2 \/ 4/i)).toBeInTheDocument();
    expect(screen.getAllByText('99').length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: /Prev invalid/i }));
    expect(screen.getByText(/#4 \/ 4/i)).toBeInTheDocument();
    expect(screen.getAllByText('88').length).toBeGreaterThanOrEqual(1);
  });

  it('persists Identifier and Required column flags in SetupView', () => {
    const session = createInitialSession();
    session.config.columns = [
      createDefaultColumn(0, { header: 'Tag', mode: 'standard' }),
      createDefaultColumn(1, { header: 'Score', mode: 'standard' }),
    ];

    let appliedConfig: SheetConfig | null = null;
    render(
      <SetupView
        session={session}
        onApplySetup={(cfg) => {
          appliedConfig = cfg;
        }}
        onResetAllData={vi.fn()}
      />
    );

    const idCheckboxes = screen.getAllByRole('checkbox', { name: /Student ID \/ Identifier column/i });
    const reqCheckboxes = screen.getAllByRole('checkbox', { name: /Required \(flag missing values\)/i });

    expect(idCheckboxes[0]).not.toBeChecked();
    fireEvent.click(idCheckboxes[0]);
    fireEvent.click(reqCheckboxes[0]);

    fireEvent.click(screen.getAllByRole('button', { name: /Start Fast Entry/i })[0]);
    expect(appliedConfig!.columns[0].isIdentifier).toBe(true);
    expect(appliedConfig!.columns[0].required).toBe(true);
  });
});
