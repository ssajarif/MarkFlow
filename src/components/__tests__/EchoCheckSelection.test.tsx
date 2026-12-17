// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { webcrypto } from 'node:crypto';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { EchoCheckMonitor } from '../EchoCheckMonitor';
import { SheetSession } from '../../types';
import { buildExportMatrix } from '../../utils/exportData';
import {
  createDefaultColumn,
  createInitialSession,
  getDefaultColumnSelectionForEchoCheck,
  getSelectedEchoCheckColumnIndices,
  reconcileEchoCheckSelectionOverrides,
  toggleEchoCheckColumnSelection,
} from '../../utils/seqAndSuffix';
import { DEFAULT_ECHO_SETTINGS } from '../../utils/storage';

describe('Echo Check Per-Column Selection', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  function createSampleSession(): SheetSession {
    const idSeq = createDefaultColumn(0, {
      header: 'Student ID',
      mode: 'sequential',
      seqPrefix: '2106',
      seqStart: 1,
      seqStep: 1,
      seqPadLength: 3,
      isIdentifier: true,
    });
    const partA = createDefaultColumn(1, {
      header: 'Part A',
      mode: 'standard',
      validation: {
        enabled: true,
        min: '0',
        max: '20',
        integerOnly: true,
        blockInvalidAdvance: false,
        allowedKeywords: [],
      },
    });
    const partB = createDefaultColumn(2, {
      header: 'Part B',
      mode: 'standard',
      validation: {
        enabled: true,
        min: '0',
        max: '20',
        integerOnly: true,
        blockInvalidAdvance: false,
        allowedKeywords: [],
      },
    });
    const total = createDefaultColumn(3, {
      header: 'Total',
      mode: 'calculated',
      calculation: {
        operation: 'sum',
        sourceColIds: [partA.id, partB.id],
      },
    });

    const base = createInitialSession();
    return {
      ...base,
      config: {
        ...base.config,
        name: 'Selection Exam',
        columns: [idSeq, partA, partB, total],
      },
      rows: [
        ['2106001', '12', '8', '20'],
        ['2106002', '99', '5', '104'], // Part A = 99 invalid (>20)
        ['2106003', '', '', ''], // Trailing sequential-only row
      ],
      rowHeaders: ['SL No. 1', 'SL No. 2', 'SL No. 3'],
      setupCompleted: true,
    };
  }

  it('defaults auto-sequential unchecked and all other columns (standard, suffix, calculated) checked, supporting single, partial, all, and empty selection', () => {
    const session = createSampleSession();

    render(
      <EchoCheckMonitor
        session={session}
        settings={DEFAULT_ECHO_SETTINGS}
        onUpdateSettings={vi.fn()}
        onUpdateCell={vi.fn()}
      />
    );

    const colPanel = screen.getByRole('region', { name: /Echo check column selection/i });
    const idCb = within(colPanel).getByRole('checkbox', { name: /Student ID/i });
    const partACb = within(colPanel).getByRole('checkbox', { name: /Part A/i });
    const partBCb = within(colPanel).getByRole('checkbox', { name: /Part B/i });
    const totalCb = within(colPanel).getByRole('checkbox', { name: /Total/i });

    // Default state: 3 of 4 selected (Student ID sequential unchecked)
    expect(idCb).not.toBeChecked();
    expect(partACb).toBeChecked();
    expect(partBCb).toBeChecked();
    expect(totalCb).toBeChecked();
    expect(within(colPanel).getByText(/3 of 4 selected · Unchecked columns are skipped/i)).toBeInTheDocument();

    // Sequential-only row 3 excluded -> 2 rows * 3 selected columns = 6 items; Part A invalid caught
    expect(screen.getByText(/Item 1 of 6/i)).toBeInTheDocument();
    expect(screen.getByText(/2 rows entered/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Next invalid \(1\)/i })).toBeInTheDocument();

    // 1. All eligible columns selected (check Student ID)
    fireEvent.click(idCb);
    expect(idCb).toBeChecked();
    expect(within(colPanel).getByText(/4 of 4 selected/i)).toBeInTheDocument();
    // Row 3 has '2106003' -> 3 rows * 4 cols = 12 items, starting with '2106001'
    expect(screen.getByText(/Item 1 of 12/i)).toBeInTheDocument();
    expect(screen.getByText(/3 rows entered/i)).toBeInTheDocument();
    expect(screen.getAllByText('2106001').length).toBeGreaterThanOrEqual(1);

    // 5. Sequential ID column excluded again
    fireEvent.click(idCb);
    expect(idCb).not.toBeChecked();
    expect(screen.getByText(/Item 1 of 6/i)).toBeInTheDocument();

    // 6. Calculated column excluded (uncheck Total)
    fireEvent.click(totalCb);
    expect(totalCb).not.toBeChecked();
    expect(within(colPanel).getByText(/2 of 4 selected/i)).toBeInTheDocument();
    expect(screen.getByText(/Item 1 of 4/i)).toBeInTheDocument();
    // Total is also skipped in the context strip
    expect(screen.queryByRole('button', { name: /^Total/i })).not.toBeInTheDocument();

    // 2. Only one column selected (uncheck Part A -> only Part B remains)
    fireEvent.click(partACb);
    expect(within(colPanel).getByText(/1 of 4 selected/i)).toBeInTheDocument();
    expect(screen.getByText(/Item 1 of 2/i)).toBeInTheDocument();
    // Invalid '99' is in skipped Part A -> 0 invalid items reported in Echo Check
    expect(screen.queryByRole('button', { name: /Next invalid/i })).not.toBeInTheDocument();
    expect(screen.getAllByText('8').length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    expect(screen.getByText(/Item 2 of 2/i)).toBeInTheDocument();
    expect(screen.getAllByText('5').length).toBeGreaterThanOrEqual(1);

    // 4. No columns selected (uncheck Part B)
    fireEvent.click(partBCb);
    expect(within(colPanel).getByText(/0 of 4 selected/i)).toBeInTheDocument();
    expect(
      within(colPanel).getByText(/No columns selected for Echo Check\. Please select at least one column before starting Echo Check\./i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Select at least one column above before starting Echo Check\./i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start Echo Check/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Restart/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Prev$/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Next$/i })).toBeDisabled();
  });

  it('scopes duplicate ID badges and invalid/calculated indicators strictly to selected Echo Check columns', () => {
    const idCol = createDefaultColumn(0, { header: 'Roll ID', mode: 'standard', isIdentifier: true });
    const scoreCol = createDefaultColumn(1, { header: 'Score', mode: 'standard' });
    const totalCol = createDefaultColumn(2, {
      header: 'Total',
      mode: 'calculated',
      calculation: { operation: 'sum', sourceColIds: [scoreCol.id] },
    });

    const base = createInitialSession();
    const session: SheetSession = {
      ...base,
      config: { ...base.config, columns: [idCol, scoreCol, totalCol] },
      rows: [
        ['1001', 'bad', 'bad'], // bad calc + non-numeric mapped keyword -> invalid
        ['1001', '10', '10'], // duplicate ID
      ],
      rowHeaders: ['SL No. 1', 'SL No. 2'],
      setupCompleted: true,
    };

    render(
      <EchoCheckMonitor
        session={session}
        settings={DEFAULT_ECHO_SETTINGS}
        onUpdateSettings={vi.fn()}
        onUpdateCell={vi.fn()}
      />
    );

    const colPanel = screen.getByRole('region', { name: /Echo check column selection/i });

    // All 3 standard/calc columns selected initially -> duplicate badge shown
    expect(screen.getByText(/1 duplicate ID/i)).toBeInTheDocument();
    expect(screen.getByText(/Item 1 of 6/i)).toBeInTheDocument();

    // Uncheck Roll ID -> duplicate ID indicator disappears from Echo Check
    fireEvent.click(within(colPanel).getByRole('checkbox', { name: /Roll ID/i }));
    expect(screen.queryByText(/^\d+ duplicate ID/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Item 1 of 4/i)).toBeInTheDocument();

    // Uncheck Total (calculated) -> only Score remains, preserving row order
    fireEvent.click(within(colPanel).getByRole('checkbox', { name: /Total/i }));
    expect(screen.getByText(/Item 1 of 2/i)).toBeInTheDocument();
    expect(screen.getAllByText('bad').length).toBeGreaterThanOrEqual(1);
  });

  it('keeps Echo Check and Fast Entry selections completely independent while preserving Full Sheet, calculations, validation, and export', async () => {
    render(<App />);

    // Unlock new workspace
    fireEvent.click(screen.getByRole('button', { name: /Create a new sheet/i }));
    fireEvent.change(screen.getByLabelText(/^Password \(min/i), {
      target: { value: 'EchoIndependent1!' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: 'EchoIndependent1!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create & Encrypt Workspace/i }));
    await screen.findByRole('button', { name: /Lock workspace/i });

    // Make Total (col 3) a calculated sum of Part A + Part B
    const calcBtns = screen.getAllByRole('button', { name: /^Calculated$/i });
    fireEvent.click(calcBtns[3]);
    fireEvent.click(screen.getByLabelText('Part A'));
    fireEvent.click(screen.getByLabelText('Part B'));
    fireEvent.click(screen.getAllByRole('button', { name: /Start Fast Entry/i })[0]);

    // Enter scores in Fast Entry: Row 1 Part A = 15, Part B = 20
    fireEvent.change(await screen.findByLabelText(/^Part A$/i), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText(/^Part B$/i), { target: { value: '20' } });

    // Uncheck Part A in Fast Entry
    const feColPanel = screen.getByRole('region', { name: /Fast entry column selection/i });
    const fePartA = within(feColPanel).getByRole('checkbox', { name: /Part A/i });
    const fePartB = within(feColPanel).getByRole('checkbox', { name: /Part B/i });
    const feId = within(feColPanel).getByRole('checkbox', { name: /Student ID/i });
    fireEvent.click(fePartA);
    expect(fePartA).not.toBeChecked();
    expect(fePartB).toBeChecked();
    expect(feId).not.toBeChecked();

    // Switch to Echo Check -> Echo Check starts with ITS OWN defaults (Part A checked, Part B checked, Total checked, Student ID unchecked)
    fireEvent.click(screen.getByRole('button', { name: /^Echo Check$/i }));
    const echoPanel = await screen.findByRole('region', { name: /Echo check column selection/i });
    const echoId = within(echoPanel).getByRole('checkbox', { name: /Student ID/i });
    const echoPartA = within(echoPanel).getByRole('checkbox', { name: /Part A/i });
    const echoPartB = within(echoPanel).getByRole('checkbox', { name: /Part B/i });
    const echoTotal = within(echoPanel).getByRole('checkbox', { name: /Total/i });

    expect(echoPartA).toBeChecked();
    expect(echoPartB).toBeChecked();
    expect(echoTotal).toBeChecked();
    expect(echoId).not.toBeChecked();

    // Change Echo Check selections: check Student ID, uncheck Part B & Total -> leaving Student ID + Part A
    fireEvent.click(echoId);
    fireEvent.click(echoPartB);
    fireEvent.click(echoTotal);
    expect(echoId).toBeChecked();
    expect(echoPartA).toBeChecked();
    expect(echoPartB).not.toBeChecked();
    expect(echoTotal).not.toBeChecked();
    expect(screen.getByText(/2 of 4 selected/i)).toBeInTheDocument();
    expect(screen.getByText(/Item 1 of 2/i)).toBeInTheDocument();
    expect(screen.getAllByText('2106001').length).toBeGreaterThanOrEqual(1);

    // Switch back to Fast Entry -> Fast Entry selections remain untouched (Student ID unchecked, Part A unchecked, Part B checked)!
    fireEvent.click(screen.getByRole('button', { name: /^Fast Entry$/i }));
    const feColPanelAgain = await screen.findByRole('region', { name: /Fast entry column selection/i });
    expect(within(feColPanelAgain).getByRole('checkbox', { name: /Student ID/i })).not.toBeChecked();
    expect(within(feColPanelAgain).getByRole('checkbox', { name: /Part A/i })).not.toBeChecked();
    expect(within(feColPanelAgain).getByRole('checkbox', { name: /Part B/i })).toBeChecked();

    // Switch back to Echo Check -> Echo Check selections persisted across navigation!
    fireEvent.click(screen.getByRole('button', { name: /^Echo Check$/i }));
    const echoPanelAgain = await screen.findByRole('region', { name: /Echo check column selection/i });
    expect(within(echoPanelAgain).getByRole('checkbox', { name: /Student ID/i })).toBeChecked();
    expect(within(echoPanelAgain).getByRole('checkbox', { name: /Part A/i })).toBeChecked();
    expect(within(echoPanelAgain).getByRole('checkbox', { name: /Part B/i })).not.toBeChecked();
    expect(within(echoPanelAgain).getByRole('checkbox', { name: /Total/i })).not.toBeChecked();

    // Full Sheet, calculations, and export remain completely intact with all columns & computed Total = 35
    fireEvent.click(screen.getByRole('button', { name: /^Full Sheet$/i }));
    expect((await screen.findByLabelText(/SL No\. 1 Student ID/i) as HTMLInputElement).value).toBe('2106001');
    expect((screen.getByLabelText(/SL No\. 1 Part A/i) as HTMLInputElement).value).toBe('15');
    expect((screen.getByLabelText(/SL No\. 1 Part B/i) as HTMLInputElement).value).toBe('20');
    expect((screen.getByLabelText(/SL No\. 1 Total \(calculated, read-only\)/i) as HTMLInputElement).value).toBe('35');
  });

  it('keeps Echo Check helper defaults, reconciliation, and CSV export completely consistent', () => {
    const seq = createDefaultColumn(0, { header: 'ID', mode: 'sequential' });
    const std = createDefaultColumn(1, { header: 'Score', mode: 'standard' });
    const calc = createDefaultColumn(2, { header: 'Total', mode: 'calculated' });

    expect(getDefaultColumnSelectionForEchoCheck(seq)).toBe(false);
    expect(getDefaultColumnSelectionForEchoCheck(std)).toBe(true);
    expect(getDefaultColumnSelectionForEchoCheck(calc)).toBe(true);

    let overrides = toggleEchoCheckColumnSelection({}, calc); // exclude calculated
    const cfg = { ...createInitialSession().config, columns: [seq, std, calc] };
    expect(getSelectedEchoCheckColumnIndices(cfg, overrides)).toEqual([1]);

    // Check export matrix still includes all sheet columns regardless of Echo Check selection overrides
    const session: SheetSession = {
      ...createInitialSession(),
      config: cfg,
      rows: [['2106001', '40', '40']],
      rowHeaders: ['SL No. 1'],
    };
    const matrix = buildExportMatrix(session);
    expect(matrix).toEqual([
      ['ID', 'Score', 'Total'],
      ['2106001', '40', '40'],
    ]);

    // Reconcile drops removed column override cleanly
    overrides = reconcileEchoCheckSelectionOverrides([seq, std], overrides);
    expect(overrides[calc.id]).toBeUndefined();
  });
});
