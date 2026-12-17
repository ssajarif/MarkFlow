// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { webcrypto } from 'node:crypto';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { FastEntryMonitor } from '../FastEntryMonitor';
import { TopBar } from '../TopBar';
import { SheetSession } from '../../types';
import {
  appendSessionRow,
  createDefaultColumn,
  createInitialSession,
  FastEntrySelectionOverrides,
  getDefaultColumnSelectionForFastEntry,
  getSelectedFastEntryColumnIndices,
  reconcileFastEntrySelectionOverrides,
  setSessionCursor,
  toggleFastEntryColumnSelection,
  updateSessionCellValue,
} from '../../utils/seqAndSuffix';

function mockMobileMatchMedia(isMobile: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('767px') ? isMobile : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('Prompt 11: Header Containers, Native ABC Keyboard, Stable Keywords, Minimizable Keypad, and Per-Column Selection', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
    localStorage.clear();
    sessionStorage.clear();
    mockMobileMatchMedia(true);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('places TopBar identity, wrapped 4-col navigation, and balanced toolbar in distinct rounded containers across mobile, tablet, and desktop', () => {
    const session = createInitialSession();
    render(
      <TopBar
        mode="entry"
        onChangeMode={vi.fn()}
        theme="system"
        onChangeTheme={vi.fn()}
        onOpenGettingStarted={vi.fn()}
        onOpenShortcuts={vi.fn()}
        onOpenDone={vi.fn()}
        onOpenSecurity={vi.fn()}
        onLockWorkspace={vi.fn()}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        canUndo={false}
        canRedo={false}
        onExportCSV={vi.fn()}
        onExportExcel={vi.fn()}
        onBackupWorkspace={vi.fn()}
        onTriggerRestoreBackup={vi.fn()}
        session={session}
        vaultStatus="unlocked"
        saveStatus="saved"
        saveError={null}
      />
    );

    const header = document.querySelector('header')!;
    expect(header).toBeInTheDocument();
    // Sticky on desktop (md:sticky), non-sticky flow on mobile to avoid cramping mobile viewport
    expect(header.className).toContain('md:sticky');
    expect(header.className).not.toMatch(/(^|\s)sticky(\s|$)/);

    const identity = header.querySelector('[data-topbar-section="identity"]') as HTMLElement;
    const navigation = header.querySelector('[data-topbar-section="navigation"]') as HTMLElement;
    const toolbar = header.querySelector('[data-topbar-section="toolbar"]') as HTMLElement;

    expect(identity).toBeInTheDocument();
    expect(navigation).toBeInTheDocument();
    expect(toolbar).toBeInTheDocument();

    expect(identity.className).toContain('rounded-xl');
    expect(navigation.className).toContain('rounded-xl');
    expect(toolbar.className).toContain('rounded-xl');

    // Mobile stacks Identity -> Navigation -> Toolbar; sm+ splits Row 1 50/50 (Identity + Navigation) and puts Toolbar on Row 2
    expect(identity.className).toContain('order-1');
    expect(navigation.className).toContain('order-2');
    expect(toolbar.className).toContain('order-3');

    const innerLayout = identity.parentElement!;
    expect(innerLayout.className).toContain('flex-col');
    expect(innerLayout.className).toContain('sm:grid');
    expect(innerLayout.className).toContain('sm:grid-cols-2');
    expect(innerLayout.className).not.toContain('lg:flex-nowrap');

    // Toolbar always stays on its own dedicated Row 2 across all sm+ / desktop widths
    expect(toolbar.className).toContain('w-full');
    expect(toolbar.className).toContain('sm:col-span-2');

    // Mobile navigation uses single 4-col row (never 2x2) with wrapping; desktop distributes tabs evenly with larger, non-bold text
    expect(navigation.className).toContain('grid-cols-4');
    expect(navigation.className).toContain('items-stretch');
    expect(navigation.className).not.toContain('grid-cols-2');
    const navButtons = within(navigation).getAllByRole('button');
    expect(navButtons).toHaveLength(4);
    expect(navButtons.map((btn) => btn.textContent?.trim())).toEqual([
      'Setup',
      'Fast Entry',
      'Full Sheet',
      'Echo Check',
    ]);
    navButtons.forEach((btn) => {
      expect(btn.className).toContain('whitespace-normal');
      expect(btn.className).toContain('leading-tight');
      expect(btn.className).toContain('min-w-0');
      expect(btn.className).toContain('h-full');
      expect(btn.className).toContain('sm:flex-auto');
      expect(btn.className).toContain('lg:flex-1');
      expect(btn.className).toContain('md:text-[15px]');
      expect(btn.className).not.toContain('font-semibold');
      expect(btn.className).not.toContain('font-bold');
    });

    // Important actions remain clearly labeled and accessible on mobile & desktop
    expect(within(toolbar).getByRole('button', { name: /Lock workspace/i })).toHaveTextContent('Lock');
    expect(within(toolbar).getByRole('button', { name: /Getting started/i })).toHaveTextContent('Guide');
    expect(within(toolbar).getByRole('button', { name: /Export & Finish/i })).toHaveTextContent(
      'Export & Finish'
    );
    expect(within(toolbar).getByRole('button', { name: /^CSV$/i })).toBeInTheDocument();
    const guideBtn = within(toolbar).getByRole('button', { name: /Getting started/i });
    const guideWrapper = guideBtn.parentElement!;
    expect(guideWrapper.className).toContain('shrink-0');
    expect(guideWrapper.className).not.toContain('min-w-0');
  });

  it('keeps pre-unlock TopBar compact on desktop without stretching Identity or collapsing Getting started under Theme controls', () => {
    const session = createInitialSession();
    render(
      <TopBar
        mode="setup"
        onChangeMode={vi.fn()}
        theme="light"
        onChangeTheme={vi.fn()}
        onOpenGettingStarted={vi.fn()}
        onOpenShortcuts={vi.fn()}
        onOpenDone={vi.fn()}
        onOpenSecurity={vi.fn()}
        onLockWorkspace={vi.fn()}
        onExportCSV={vi.fn()}
        onExportExcel={vi.fn()}
        onBackupWorkspace={vi.fn()}
        onTriggerRestoreBackup={vi.fn()}
        session={session}
        vaultStatus="none"
        saveStatus="idle"
        saveError={null}
      />
    );

    const header = document.querySelector('header')!;
    const identity = header.querySelector('[data-topbar-section="identity"]') as HTMLElement;
    const toolbar = header.querySelector('[data-topbar-section="toolbar"]') as HTMLElement;

    expect(identity.className).toContain('sm:w-auto');
    expect(identity.className).toContain('sm:shrink-0');
    expect(toolbar.className).toContain('sm:w-auto');
    expect(toolbar.className).toContain('sm:shrink-0');

    const guideBtn = within(toolbar).getByRole('button', { name: /Getting started/i });
    expect(guideBtn.parentElement?.className).toContain('shrink-0');
    expect(guideBtn.parentElement?.className).not.toContain('min-w-0');
    expect(within(toolbar).getByRole('group', { name: /Color theme/i }).className).toContain('shrink-0');
  });

  it('invokes native alphabetic keyboard on ABC tap without rendering a secondary keypad, and accepts typed text in standard and suffix cells', () => {
    mockMobileMatchMedia(true);

    const idCol = createDefaultColumn(0, {
      header: 'Student ID',
      mode: 'suffix',
      suffixPrefix: '20260',
      suffixDigits: 3,
      suffixZeroPad: true,
      validation: {
        enabled: true,
        min: '',
        max: '',
        integerOnly: false,
        blockInvalidAdvance: true,
        allowedKeywords: ['Absent'],
        keypadKeywords: ['Absent'],
      },
    });
    const markCol = createDefaultColumn(1, {
      header: 'Mark',
      mode: 'standard',
      validation: {
        enabled: true,
        min: '0',
        max: '100',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['Absent'],
        keywordValues: { absent: 0 },
      },
    });
    const totalCol = createDefaultColumn(2, {
      header: 'Total',
      mode: 'calculated',
      calculation: { operation: 'sum', sourceColIds: [markCol.id] },
    });

    const initial: SheetSession = {
      ...createInitialSession(),
      config: { ...createInitialSession().config, columns: [idCol, markCol, totalCol] },
      rows: [['', '', '']],
      rowHeaders: ['SL No. 1'],
      activeRow: 0,
      activeCol: 1, // Mark
      setupCompleted: true,
    };

    function Harness() {
      const [sess, setSess] = useState(initial);
      return (
        <FastEntryMonitor
          session={sess}
          onUpdateCell={(r, c, val) => setSess((prev) => updateSessionCellValue(prev, r, c, val))}
          onSetCursor={(r, c) => setSess((prev) => setSessionCursor(prev, r, c))}
          onAddRow={(focusNew, targetCol) =>
            setSess((prev) => appendSessionRow(prev, focusNew, targetCol))
          }
          onOpenEchoCheck={vi.fn()}
        />
      );
    }

    render(<Harness />);

    const markInput = screen.getByLabelText(/^Mark$/i) as HTMLInputElement;
    // Custom numpad active initially -> native OS keyboard suppressed via inputMode="none"
    expect(markInput).toHaveAttribute('inputmode', 'none');
    expect(screen.getByRole('button', { name: '7' })).toBeInTheDocument();

    // Tap Gear -> ABC -> menu closes, custom numpad hides, no secondary fake keyboard is rendered, and inputMode becomes "text"
    const keypad = screen.getByRole('region', { name: /Onscreen number pad/i });
    fireEvent.click(within(keypad).getByRole('button', { name: /Keyboard settings/i }));
    const menu = within(keypad).getByRole('menu', { name: /Keyboard options/i });
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: /ABC/i }));

    expect(within(keypad).queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '7' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Q$/i })).not.toBeInTheDocument();
    expect(markInput).toHaveAttribute('inputmode', 'text');
    expect(document.activeElement).toBe(markInput);

    // Native keyboard types text "Absent" -> accepted, reflected in cell, and updates calculated Total
    fireEvent.change(markInput, { target: { value: 'Absent' } });
    expect(markInput.value).toBe('Absent');
    expect((screen.getByLabelText(/^Total$/i) as HTMLInputElement).value).toBe('0');

    // Switch to Student ID (suffix mode) in ABC mode -> inputMode is ALSO "text", and typing "Absent" via onChange works without 3-char truncation
    const idInput = screen.getByLabelText(/Student ID/i) as HTMLInputElement;
    fireEvent.focus(idInput);
    expect(idInput).toHaveAttribute('inputmode', 'text');
    fireEvent.change(idInput, { target: { value: 'A' } });
    fireEvent.change(idInput, { target: { value: 'Ab' } });
    fireEvent.change(idInput, { target: { value: 'Abs' } });
    fireEvent.change(idInput, { target: { value: 'Abse' } });
    fireEvent.change(idInput, { target: { value: 'Absen' } });
    fireEvent.change(idInput, { target: { value: 'Absent' } });
    expect(idInput.value).toBe('Absent');

    // Tap Numpad to switch back -> custom numeric keypad returns and inputMode returns to "none"
    fireEvent.click(within(keypad).getByRole('button', { name: /Numpad/i }));
    expect(screen.getByRole('button', { name: '7' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Student ID/i)).toHaveAttribute('inputmode', 'none');
  });

  it('keeps custom keyword button positions stable across columns and disables inapplicable buttons', () => {
    mockMobileMatchMedia(true);

    const colA = createDefaultColumn(0, {
      header: 'Col A',
      mode: 'standard',
      validation: {
        enabled: true,
        min: '0',
        max: '50',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['Absent'],
        keypadKeywords: ['Absent'],
      },
    });
    const colB = createDefaultColumn(1, {
      header: 'Col B',
      mode: 'standard',
      validation: {
        enabled: true,
        min: '0',
        max: '50',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['Absent', 'Cancelled'],
        keypadKeywords: ['Absent', 'Cancelled'],
      },
    });
    const colC = createDefaultColumn(2, {
      header: 'Col C',
      mode: 'standard',
    });

    const initial: SheetSession = {
      ...createInitialSession(),
      config: { ...createInitialSession().config, columns: [colA, colB, colC] },
      rows: [['10', '20', '30']],
      rowHeaders: ['SL No. 1'],
      activeRow: 0,
      activeCol: 0,
      setupCompleted: true,
    };

    function Harness() {
      const [sess, setSess] = useState(initial);
      return (
        <FastEntryMonitor
          session={sess}
          onUpdateCell={(r, c, val) => setSess((prev) => updateSessionCellValue(prev, r, c, val))}
          onSetCursor={(r, c) => setSess((prev) => setSessionCursor(prev, r, c))}
          onAddRow={vi.fn()}
          onOpenEchoCheck={vi.fn()}
        />
      );
    }

    render(<Harness />);

    const keywordBar = screen.getByLabelText(/Onscreen keypad keyword shortcuts/i);

    // On Col A: [Absent (enabled), Cancelled (disabled)]
    let buttons = within(keywordBar).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Absent', 'Cancelled']);
    expect(buttons[0]).toBeEnabled();
    expect(buttons[1]).toBeDisabled();
    fireEvent.click(buttons[1]);
    expect((screen.getByLabelText(/^Col A$/i) as HTMLInputElement).value).toBe('10');

    // Move to Col B: same order [Absent, Cancelled], BOTH enabled
    fireEvent.focus(screen.getByLabelText(/^Col B$/i));
    buttons = within(keywordBar).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Absent', 'Cancelled']);
    expect(buttons[0]).toBeEnabled();
    expect(buttons[1]).toBeEnabled();
    fireEvent.click(buttons[1]);
    expect((screen.getByLabelText(/^Col B$/i) as HTMLInputElement).value).toBe('Cancelled');

    // Move to Col C (no validation/keywords): BOTH stay in exact same positions, BOTH disabled
    fireEvent.focus(screen.getByLabelText(/^Col C$/i));
    buttons = within(keywordBar).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Absent', 'Cancelled']);
    expect(buttons[0]).toBeDisabled();
    expect(buttons[1]).toBeDisabled();
    fireEvent.click(buttons[0]);
    expect((screen.getByLabelText(/^Col C$/i) as HTMLInputElement).value).toBe('30');
  });

  it('uses sticky mobile positioning and allows minimizing/restoring the keypad without disturbing active cell or entry progress', () => {
    mockMobileMatchMedia(true);

    const session = createInitialSession();
    session.rows = [['2106001', '14', '16', '30']];
    session.activeRow = 0;
    session.activeCol = 2; // Part B

    function Harness() {
      const [sess, setSess] = useState(session);
      return (
        <FastEntryMonitor
          session={sess}
          onUpdateCell={(r, c, val) => setSess((prev) => updateSessionCellValue(prev, r, c, val))}
          onSetCursor={(r, c) => setSess((prev) => setSessionCursor(prev, r, c))}
          onAddRow={vi.fn()}
          onOpenEchoCheck={vi.fn()}
        />
      );
    }

    render(<Harness />);

    const keypadSection = screen.getByRole('region', { name: /Onscreen number pad/i });
    expect(keypadSection.className).toContain('sticky');
    expect(keypadSection.className).toContain('bottom-0');

    // Uncheck Part A to confirm column selections are preserved across minimize/restore
    const colSelector = screen.getByRole('region', { name: /Fast entry column selection/i });
    const partACheckbox = within(colSelector).getByRole('checkbox', { name: /Part A/i });
    fireEvent.click(partACheckbox);
    expect(partACheckbox).not.toBeChecked();

    // Minimize keypad via Gear menu
    fireEvent.click(within(keypadSection).getByRole('button', { name: /Keyboard settings/i }));
    fireEvent.click(within(keypadSection).getByRole('menuitem', { name: /Minimize keypad/i }));

    // Numpad keys collapse into compact sticky restore handle
    expect(screen.queryByRole('button', { name: '7' })).not.toBeInTheDocument();
    const restoreBtn = screen.getByRole('button', { name: /Show keypad/i });
    expect(restoreBtn).toBeInTheDocument();
    expect(restoreBtn.closest('section')?.className).toContain('sticky');

    // Active cell, entered values, column selection, and progress remain completely intact
    expect((screen.getByLabelText(/^Part B$/i) as HTMLInputElement).value).toBe('16');
    expect(screen.getByText(/Cell 3 \/ 4/i)).toBeInTheDocument();
    expect(screen.getByText(/1 entered/i)).toBeInTheDocument();
    expect(within(colSelector).getByRole('checkbox', { name: /Part A/i })).not.toBeChecked();

    // Restore keypad
    fireEvent.click(restoreBtn);
    expect(screen.getByRole('button', { name: '7' })).toBeInTheDocument();
    expect((screen.getByLabelText(/^Part B$/i) as HTMLInputElement).value).toBe('16');
  });

  it('defaults sequential columns unchecked and other eligible columns checked, skips unchecked columns in single/multi selection, shows empty-selection alert, and does not touch Full Sheet data', async () => {
    mockMobileMatchMedia(false);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Create a new sheet/i }));
    fireEvent.change(screen.getByLabelText(/^Password \(min/i), {
      target: { value: 'SelectionPass123!' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: 'SelectionPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create & Encrypt Workspace/i }));
    await screen.findByRole('button', { name: /Lock workspace/i });

    // Configure Total (col 3) as Calculated sum(Part A, Part B)
    const calcButtons = screen.getAllByRole('button', { name: /^Calculated$/i });
    fireEvent.click(calcButtons[3]);
    fireEvent.click(screen.getByLabelText('Part A'));
    fireEvent.click(screen.getByLabelText('Part B'));
    fireEvent.click(screen.getAllByRole('button', { name: /Start Fast Entry/i })[0]);

    // Check default column selection checkboxes in Fast Entry
    const colSelector = await screen.findByRole('region', { name: /Fast entry column selection/i });
    const idCb = within(colSelector).getByRole('checkbox', { name: /Student ID/i });
    const partACb = within(colSelector).getByRole('checkbox', { name: /Part A/i });
    const partBCb = within(colSelector).getByRole('checkbox', { name: /Part B/i });

    expect(idCb).not.toBeChecked(); // auto-sequential unchecked by default
    expect(partACb).toBeChecked();
    expect(partBCb).toBeChecked();
    expect(within(colSelector).queryByRole('checkbox', { name: /Total/i })).not.toBeInTheDocument(); // calculated not eligible

    // Uncheck Part A -> leaves ONLY Part B selected, and immediately focuses Part B!
    fireEvent.click(partACb);
    expect(partACb).not.toBeChecked();
    expect(document.activeElement).toBe(screen.getByLabelText(/^Part B$/i));

    // Single-column entry in Part B: enter 25, press Enter -> creates Row 2 and focuses Part B directly (skipping Student ID & Part A!)
    fireEvent.change(screen.getByLabelText(/^Part B$/i), { target: { value: '25' } });
    fireEvent.keyDown(screen.getByLabelText(/^Part B$/i), { key: 'Enter' });
    expect(screen.getByText(/Row 2 of 2/i)).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText(/^Part B$/i));

    // Shift+Enter moves back up to Row 1 Part B
    fireEvent.keyDown(screen.getByLabelText(/^Part B$/i), { key: 'Enter', shiftKey: true });
    expect(screen.getByText(/Row 1 of 2/i)).toBeInTheDocument();
    expect((screen.getByLabelText(/^Part B$/i) as HTMLInputElement).value).toBe('25');

    // Uncheck Part B as well -> 0 columns selected -> shows clear warning message & Next Cell is disabled
    fireEvent.click(partBCb);
    expect(
      within(colSelector).getByText(/Please select at least one column before proceeding/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Next Cell/i })).toBeDisabled();

    // Check Student ID (auto-sequential) + Part A -> both participate in Fast Entry navigation
    fireEvent.click(idCb);
    fireEvent.click(partACb);
    expect(idCb).toBeChecked();
    expect(partACb).toBeChecked();

    // Focus Row 1 Student ID -> Enter moves to Part A -> Enter moves to Row 2 Student ID (skipping unchecked Part B!)
    const idInput = screen.getByLabelText(/^Student ID$/i);
    fireEvent.focus(idInput);
    fireEvent.keyDown(idInput, { key: 'Enter' });
    expect(document.activeElement).toBe(screen.getByLabelText(/^Part A$/i));
    fireEvent.change(screen.getByLabelText(/^Part A$/i), { target: { value: '15' } });
    fireEvent.keyDown(screen.getByLabelText(/^Part A$/i), { key: 'Enter' });
    expect(screen.getByText(/Row 2 of 2/i)).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText(/^Student ID$/i));

    // Switch to Full Sheet -> ALL columns (including skipped Part B and Student ID) and data (15, 25, 40) are intact!
    fireEvent.click(screen.getAllByRole('button', { name: /^Full Sheet$/i })[0]);
    expect((await screen.findByLabelText(/SL No\. 1 Student ID/i) as HTMLInputElement).value).toBe('2106001');
    expect((screen.getByLabelText(/SL No\. 1 Part A/i) as HTMLInputElement).value).toBe('15');
    expect((screen.getByLabelText(/SL No\. 1 Part B/i) as HTMLInputElement).value).toBe('25');
    expect((screen.getByLabelText(/SL No\. 1 Total \(calculated, read-only\)/i) as HTMLInputElement).value).toBe('40');
  });

  it('reconciles selection overrides cleanly when columns are added, removed, or changed to/from sequential without clobbering explicit choices', () => {
    const colSeq = createDefaultColumn(0, { header: 'ID', mode: 'sequential' });
    const colStd = createDefaultColumn(1, { header: 'Score', mode: 'standard' });
    const colAdded = createDefaultColumn(2, { header: 'Bonus', mode: 'standard' });

    let overrides: FastEntrySelectionOverrides = {};

    // Defaults: sequential=false, standard=true
    expect(getDefaultColumnSelectionForFastEntry(colSeq)).toBe(false);
    expect(getDefaultColumnSelectionForFastEntry(colStd)).toBe(true);

    // Explicitly check ID (sequential) and uncheck Score (standard)
    overrides = toggleFastEntryColumnSelection(overrides, colSeq);
    overrides = toggleFastEntryColumnSelection(overrides, colStd);

    const cfg1 = { ...createInitialSession().config, columns: [colSeq, colStd] };
    expect(getSelectedFastEntryColumnIndices(cfg1, overrides)).toEqual([0]);

    // Add Bonus column -> defaults to checked alongside explicit choices
    const cfg2 = { ...cfg1, columns: [colSeq, colStd, colAdded] };
    overrides = reconcileFastEntrySelectionOverrides(cfg2.columns, overrides);
    expect(getSelectedFastEntryColumnIndices(cfg2, overrides)).toEqual([0, 2]);

    // Change untouched Bonus from standard to sequential -> Bonus becomes unchecked automatically, while ID stays checked!
    const colBonusSeq = { ...colAdded, mode: 'sequential' as const };
    const cfg3 = { ...cfg1, columns: [colSeq, colStd, colBonusSeq] };
    overrides = reconcileFastEntrySelectionOverrides(cfg3.columns, overrides);
    expect(getSelectedFastEntryColumnIndices(cfg3, overrides)).toEqual([0]);

    // Change explicitly-checked ID from sequential to standard -> explicit true remains checked; change Score (unchecked) to sequential -> remains unchecked
    const colIdStd = { ...colSeq, mode: 'standard' as const };
    const colStdToSeq = { ...colStd, mode: 'sequential' as const };
    const cfg4 = { ...cfg1, columns: [colIdStd, colStdToSeq, colBonusSeq] };
    overrides = reconcileFastEntrySelectionOverrides(cfg4.columns, overrides);
    expect(getSelectedFastEntryColumnIndices(cfg4, overrides)).toEqual([0]);

    // Remove Score column -> stale override for Score is pruned cleanly
    const cfg5 = { ...cfg1, columns: [colIdStd, colBonusSeq] };
    overrides = reconcileFastEntrySelectionOverrides(cfg5.columns, overrides);
    expect(overrides[colStd.id]).toBeUndefined();
  });

  it('enforces compact 4-column keypad layout (<=50dvh, no row-span-2), single-row nav toolbar, Gear menu 123/ABC mode switching with cursor & value preservation, and scroll clearance', () => {
    mockMobileMatchMedia(true);

    const idCol = createDefaultColumn(0, {
      header: 'ID',
      mode: 'suffix',
      suffixPrefix: '2026',
      suffixDigits: 3,
      suffixZeroPad: true,
    });
    const markCol = createDefaultColumn(1, {
      header: 'Score',
      mode: 'standard',
      validation: {
        enabled: true,
        min: '0',
        max: '100',
        integerOnly: false, // decimals allowed -> 123 uses decimal
        blockInvalidAdvance: true,
        allowedKeywords: ['Abs'],
        keypadKeywords: [],
      },
    });
    const intCol = createDefaultColumn(2, {
      header: 'Bonus',
      mode: 'standard',
      validation: {
        enabled: true,
        min: '0',
        max: '10',
        integerOnly: true, // integer only -> 123 uses numeric
        blockInvalidAdvance: true,
      },
    });

    const initial: SheetSession = {
      ...createInitialSession(),
      config: { ...createInitialSession().config, columns: [idCol, markCol, intCol] },
      rows: [
        ['2026001', '42.5', '3'],
        ['2026002', '', ''],
      ],
      rowHeaders: ['SL No. 1', 'SL No. 2'],
      activeRow: 0,
      activeCol: 1, // Score ('42.5')
      setupCompleted: true,
    };

    function Harness() {
      const [sess, setSess] = useState(initial);
      return (
        <FastEntryMonitor
          session={sess}
          onUpdateCell={(r, c, val) => setSess((prev) => updateSessionCellValue(prev, r, c, val))}
          onSetCursor={(r, c) => setSess((prev) => setSessionCursor(prev, r, c))}
          onAddRow={(focusNew, targetCol) =>
            setSess((prev) => appendSessionRow(prev, focusNew, targetCol))
          }
          onOpenEchoCheck={vi.fn()}
        />
      );
    }

    render(<Harness />);

    const keypad = screen.getByRole('region', { name: /Onscreen number pad/i });

    // 1. Single horizontal 4-column row navigation toolbar: Prev, Next, Latest, Row
    const navBar = within(keypad).getByRole('toolbar', { name: /Fast entry row navigation/i });
    expect(navBar.className).toContain('grid-cols-4');
    const navBtns = within(navBar).getAllByRole('button');
    expect(navBtns.map((b) => b.textContent?.trim())).toEqual(['Prev', 'Next', 'Latest', 'Row']);

    // Latest jumps to final existing row (Row 2 of 2) without adding a 3rd row
    fireEvent.click(within(navBar).getByRole('button', { name: /Jump to latest row/i }));
    expect(screen.getByText(/Row 2 of 2/i)).toBeInTheDocument();
    // Move back to Row 1
    fireEvent.click(within(navBar).getByRole('button', { name: /Prev/i }));
    expect(screen.getByText(/Row 1 of 2/i)).toBeInTheDocument();

    // 2. Numeric keypad area <= 50dvh cap: Backspace is single-row, Enter spans 2 vertical rows, Decimal sits after 0
    const numericArea = within(keypad).getByTestId('mobile-numeric-key-area');
    expect(numericArea.className).toContain('fast-entry-numpad-area');
    const numGrid = numericArea.querySelector('.fast-entry-numpad-grid')!;
    expect(numGrid.className).toContain('grid-cols-4');
    expect(within(keypad).getByRole('button', { name: 'Backspace' }).className).not.toContain('row-span-2');
    const enterBtn = within(keypad).getByRole('button', { name: 'Enter' });
    expect(enterBtn.className).toContain('row-span-2');
    expect(enterBtn.className).not.toContain('col-span-2');
    const allNumButtons = within(numGrid as HTMLElement).getAllByRole('button');
    expect(allNumButtons.map((b) => b.getAttribute('aria-label') || b.textContent?.trim())).toEqual([
      '7', '8', '9', 'Backspace',
      '4', '5', '6', 'Clear cell',
      '1', '2', '3', 'Enter',
      'Keyboard settings', '0', 'Decimal point',
    ]);
    expect(within(keypad).getByRole('button', { name: 'Clear cell' })).toBeInTheDocument();

    // No keywords configured -> keyword row is completely hidden
    expect(within(keypad).queryByLabelText(/Onscreen keypad keyword shortcuts/i)).not.toBeInTheDocument();

    // Scroll protection on active cell card
    const scoreInput = screen.getByLabelText(/^Score$/i) as HTMLInputElement;
    expect(scoreInput.closest('.group')?.className).toContain('scroll-mb-60');

    // Place selection cursor in the middle of '42.5' (pos 2)
    scoreInput.setSelectionRange(2, 2);

    // 3. Open Gear menu -> Escape closes it without changing mode
    const gearBtn = within(keypad).getByRole('button', { name: /Keyboard settings/i });
    fireEvent.click(gearBtn);
    expect(within(keypad).getByRole('menu', { name: /Keyboard options/i })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(within(keypad).queryByRole('menu')).not.toBeInTheDocument();

    // Re-open Gear -> choose 123 (native numeric/decimal keyboard)
    fireEvent.click(gearBtn);
    fireEvent.click(within(keypad).getByRole('menuitemradio', { name: /123/i }));

    // Custom keypad grid disappears; no secondary fake keyboard; inputMode becomes 'decimal' for Score
    expect(screen.queryByRole('button', { name: '7' })).not.toBeInTheDocument();
    expect(scoreInput).toHaveAttribute('inputmode', 'decimal');
    expect(scoreInput.value).toBe('42.5');
    expect(scoreInput.selectionStart).toBe(2);
    expect(document.activeElement).toBe(scoreInput);

    // Focusing integerOnly Bonus column while in 123 mode switches inputMode to 'numeric'
    const bonusInput = screen.getByLabelText(/^Bonus$/i) as HTMLInputElement;
    fireEvent.focus(bonusInput);
    expect(bonusInput).toHaveAttribute('inputmode', 'numeric');

    // Minimizing while in 123 mode preserves 123 mode upon restoration!
    fireEvent.click(within(keypad).getByRole('button', { name: /Keyboard settings/i }));
    fireEvent.click(within(keypad).getByRole('menuitem', { name: /Minimize keypad/i }));
    expect(screen.getByRole('button', { name: /Show keypad/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Show keypad/i }));
    expect(within(keypad).getByTestId('mobile-native-keyboard-bar')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Bonus$/i)).toHaveAttribute('inputmode', 'numeric');

    // Return to Custom Numpad via Gear menu -> Clear resets cell cleanly
    fireEvent.click(within(keypad).getByRole('button', { name: /Keyboard settings/i }));
    fireEvent.click(within(keypad).getByRole('menuitemradio', { name: /Custom Numpad/i }));
    expect(screen.getByRole('button', { name: '7' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Bonus$/i)).toHaveAttribute('inputmode', 'none');
    fireEvent.click(within(keypad).getByRole('button', { name: /Clear cell/i }));
    expect((screen.getByLabelText(/^Bonus$/i) as HTMLInputElement).value).toBe('');
  });

  it('adapts keyword row full-width for 1, 2, and deduplicated multi-column keywords with stable per-column availability', () => {
    mockMobileMatchMedia(true);

    const partA = createDefaultColumn(0, {
      header: 'Part A',
      validation: {
        enabled: true,
        min: '0',
        max: '50',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['Abs', 'Pre'],
        keypadKeywords: ['Abs'],
      },
    });
    const partB = createDefaultColumn(1, {
      header: 'Part B',
      validation: {
        enabled: true,
        min: '0',
        max: '50',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['Abs', 'Ex'],
        keypadKeywords: ['Abs', 'Ex'],
      },
    });
    const partC = createDefaultColumn(2, {
      header: 'Part C',
      validation: {
        enabled: true,
        min: '0',
        max: '50',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['NA'],
        keypadKeywords: ['NA'],
      },
    });

    const singleKeywordSession: SheetSession = {
      ...createInitialSession(),
      config: { ...createInitialSession().config, columns: [partA] },
      rows: [['']],
      rowHeaders: ['SL No. 1'],
      activeRow: 0,
      activeCol: 0,
      setupCompleted: true,
    };

    const { rerender } = render(
      <FastEntryMonitor
        session={singleKeywordSession}
        onUpdateCell={vi.fn()}
        onSetCursor={vi.fn()}
        onAddRow={vi.fn()}
        onOpenEchoCheck={vi.fn()}
      />
    );

    // 1 keyword -> full-width flex-1 button inside w-full row
    let kwBar = screen.getByLabelText(/Onscreen keypad keyword shortcuts/i);
    expect(kwBar.className).toContain('w-full');
    let kwButtons = within(kwBar).getAllByRole('button');
    expect(kwButtons.map((b) => b.textContent)).toEqual(['Abs']);
    expect(kwButtons[0].className).toContain('flex-1');

    // Multi-column with duplicate 'Abs' across Part A & Part B, unconfigured 'Pre' ignored -> [Abs, Ex, NA]
    const multiSession: SheetSession = {
      ...singleKeywordSession,
      config: { ...singleKeywordSession.config, columns: [partA, partB, partC] },
      rows: [['', '', '']],
      activeCol: 0, // Part A
    };

    rerender(
      <FastEntryMonitor
        session={multiSession}
        onUpdateCell={vi.fn()}
        onSetCursor={vi.fn()}
        onAddRow={vi.fn()}
        onOpenEchoCheck={vi.fn()}
      />
    );

    kwBar = screen.getByLabelText(/Onscreen keypad keyword shortcuts/i);
    kwButtons = within(kwBar).getAllByRole('button');
    expect(kwButtons.map((b) => b.textContent)).toEqual(['Abs', 'Ex', 'NA']);
    kwButtons.forEach((b) => expect(b.className).toContain('flex-1'));
    // On Part A: Abs enabled; Ex & NA disabled
    expect(kwButtons[0]).toBeEnabled();
    expect(kwButtons[1]).toBeDisabled();
    expect(kwButtons[2]).toBeDisabled();

    // On Part B: Abs & Ex enabled; NA disabled
    rerender(
      <FastEntryMonitor
        session={{ ...multiSession, activeCol: 1 }}
        onUpdateCell={vi.fn()}
        onSetCursor={vi.fn()}
        onAddRow={vi.fn()}
        onOpenEchoCheck={vi.fn()}
      />
    );
    kwButtons = within(kwBar).getAllByRole('button');
    expect(kwButtons.map((b) => b.textContent)).toEqual(['Abs', 'Ex', 'NA']);
    expect(kwButtons[0]).toBeEnabled();
    expect(kwButtons[1]).toBeEnabled();
    expect(kwButtons[2]).toBeDisabled();

    // On Part C: only NA enabled; Abs & Ex disabled in place
    rerender(
      <FastEntryMonitor
        session={{ ...multiSession, activeCol: 2 }}
        onUpdateCell={vi.fn()}
        onSetCursor={vi.fn()}
        onAddRow={vi.fn()}
        onOpenEchoCheck={vi.fn()}
      />
    );
    kwButtons = within(kwBar).getAllByRole('button');
    expect(kwButtons.map((b) => b.textContent)).toEqual(['Abs', 'Ex', 'NA']);
    expect(kwButtons[0]).toBeDisabled();
    expect(kwButtons[1]).toBeDisabled();
    expect(kwButtons[2]).toBeEnabled();
  });
});
