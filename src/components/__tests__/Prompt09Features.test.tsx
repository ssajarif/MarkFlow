// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { DoneModal } from '../DoneModal';
import { FastEntryMonitor } from '../FastEntryMonitor';
import { SetupView } from '../SetupView';
import { SheetSession } from '../../types';
import { createVaultKeyMaterial, encryptWithKeyMaterial } from '../../utils/crypto';
import {
  appendSessionRow,
  createDefaultColumn,
  createInitialSession,
  setSessionCursor,
  updateSessionCellValue,
} from '../../utils/seqAndSuffix';
import {
  DEFAULT_ECHO_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  LEGACY_SESSIONS_KEY,
  THEME_KEY,
  VAULT_SLOT_A_KEY,
  WELCOME_DISMISSED_KEY,
  writeEncryptedVault,
} from '../../utils/storage';

interface MockMediaController {
  setDark: (isDark: boolean) => void;
}

function installMatchMediaMock(initialDark = false): MockMediaController {
  let dark = initialDark;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  const mql = {
    get matches() {
      return dark;
    },
    media: '(prefers-color-scheme: dark)',
    onchange: null as ((this: MediaQueryList, ev: MediaQueryListEvent) => void) | null,
    addListener: vi.fn((cb: (event: MediaQueryListEvent) => void) => listeners.add(cb)),
    removeListener: vi.fn((cb: (event: MediaQueryListEvent) => void) => listeners.delete(cb)),
    addEventListener: vi.fn((_type: string, cb: EventListenerOrEventListenerObject) => {
      if (typeof cb === 'function') listeners.add(cb as (event: MediaQueryListEvent) => void);
    }),
    removeEventListener: vi.fn((_type: string, cb: EventListenerOrEventListenerObject) => {
      if (typeof cb === 'function') listeners.delete(cb as (event: MediaQueryListEvent) => void);
    }),
    dispatchEvent: vi.fn(),
  };

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation(() => mql),
  });

  return {
    setDark(nextDark: boolean) {
      dark = nextDark;
      const evt = { matches: dark, media: '(prefers-color-scheme: dark)' } as MediaQueryListEvent;
      listeners.forEach((cb) => cb(evt));
    },
  };
}

describe('Prompt 09: Theme System/Light/Dark, Custom Keypad Keywords, Latest Button, DoneModal & Welcome', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
    localStorage.clear();
  });

  it('defaults to System theme, responds live to OS changes, persists Light/Dark overrides, and preserves legacy saved themes', async () => {
    const media = installMatchMediaMock(true);

    const { unmount } = render(<App />);

    // Fresh user defaults to System and follows OS dark mode
    const systemBtn = screen.getByRole('button', { name: /System theme/i });
    expect(systemBtn).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // OS theme switches to light while System is active -> app updates live
    act(() => {
      media.setDark(false);
    });
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    // User clicks Dark explicit override -> stays dark even if OS stays light
    fireEvent.click(screen.getByRole('button', { name: /Dark theme/i }));
    expect(screen.getByRole('button', { name: /Dark theme/i })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');

    // OS switches dark -> light while Dark override is active -> stays dark
    act(() => {
      media.setDark(true);
      media.setDark(false);
    });
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // Reloading preserves Dark explicit choice
    unmount();
    render(<App />);
    expect(screen.getByRole('button', { name: /Dark theme/i })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // Ctrl+L cycles Dark -> System -> Light -> Dark
    fireEvent.keyDown(window, { key: 'l', ctrlKey: true });
    expect(screen.getByRole('button', { name: /System theme/i })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    fireEvent.keyDown(window, { key: 'l', ctrlKey: true });
    expect(screen.getByRole('button', { name: /Light theme/i })).toHaveAttribute('aria-pressed', 'true');

    // Existing saved 'light' preference migrates untouched even if OS is dark
    cleanup();
    installMatchMediaMock(true);
    localStorage.setItem(THEME_KEY, 'light');
    render(<App />);
    expect(screen.getByRole('button', { name: /Light theme/i })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('renders First-Run Welcome only on clean workspace, dismisses persistently, never blocks locked/corrupted vaults, and supports Getting started modal', async () => {
    installMatchMediaMock(false);

    // 1. Clean state -> WelcomeView renders with brand name, refined copy, 5 concise steps, & actions
    const { unmount } = render(<App />);
    expect(screen.getByRole('heading', { name: /Welcome to MarkFlow/i })).toBeInTheDocument();
    expect(screen.getByText(/Examination Marks Workspace/i)).toBeInTheDocument();
    expect(
      screen.getByText(
        'Enter examination marks quickly and accurately, with verification checks and optional calculated columns.'
      )
    ).toBeInTheDocument();

    expect(screen.getByText('1. Set Up or Import')).toBeInTheDocument();
    expect(
      screen.getByText('Configure your marksheet or import an existing CSV or Excel file.')
    ).toBeInTheDocument();
    expect(screen.getByText('2. Fast Entry')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Enter examination marks quickly using keyboard-friendly and mobile-friendly controls.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('3. Full Sheet Review')).toBeInTheDocument();
    expect(
      screen.getByText('Review, edit, calculate, and correct marks across the complete marksheet.')
    ).toBeInTheDocument();
    expect(screen.getByText('4. Echo Check & Verification')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Perform final sequential verification of entered values and check for duplicate IDs, invalid marks, missing values, and calculation errors.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('5. Export & Finish')).toBeInTheDocument();
    expect(
      screen.getByText('Export your marksheet to CSV or Excel after reviewing the results.')
    ).toBeInTheDocument();

    expect(screen.getByText('Password-protected local workspace')).toBeInTheDocument();
    expect(screen.getByText('Your marks stay on this device.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'MarkFlow stores your workspace locally in your browser. When you protect it with a password, your saved workspace is encrypted before being stored. Your examination data is not uploaded to a MarkFlow server.'
      )
    ).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /Create a new sheet/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Import a spreadsheet/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Restore workspace backup/i })).toBeInTheDocument();

    // Dismiss via "Skip introduction" -> persists dismissal flag & shows RecoveryScreen
    fireEvent.click(screen.getByRole('button', { name: /Skip introduction/i }));
    expect(localStorage.getItem(WELCOME_DISMISSED_KEY)).toBe('1');
    expect(screen.getByRole('button', { name: /New Workspace/i })).toBeInTheDocument();

    // Reload -> should NOT force welcome back
    unmount();
    render(<App />);
    expect(screen.queryByRole('button', { name: /Skip introduction/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New Workspace/i })).toBeInTheDocument();

    // TopBar "Getting started" opens guide modal and closes without creating sheets
    fireEvent.click(screen.getByRole('button', { name: /Getting started/i }));
    const guideDialog = screen.getByRole('dialog', { name: /Getting started with MarkFlow/i });
    expect(guideDialog).toBeInTheDocument();
    fireEvent.click(within(guideDialog).getByRole('button', { name: /Got it/i }));
    expect(screen.queryByRole('dialog', { name: /Getting started with MarkFlow/i })).not.toBeInTheDocument();

    // 2. Locked encrypted vault without welcome dismissal -> MUST go straight to unlock screen, never Welcome
    cleanup();
    localStorage.clear();
    const material = await createVaultKeyMaterial('pass-lock-1', 100_000, webcrypto as unknown as Crypto);
    const s = createInitialSession();
    const env = await encryptWithKeyMaterial(
      JSON.stringify({
        v: 1,
        sessions: [s],
        activeId: s.config.id,
        echoSettings: DEFAULT_ECHO_SETTINGS,
        securitySettings: DEFAULT_SECURITY_SETTINGS,
      }),
      material,
      webcrypto as unknown as Crypto
    );
    writeEncryptedVault(env, localStorage);

    render(<App />);
    expect(await screen.findByRole('heading', { name: /Protected Workspace/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Skip introduction/i })).not.toBeInTheDocument();

    // 3. Corrupted storage without welcome dismissal -> MUST go straight to Recovery corrupted view
    cleanup();
    localStorage.clear();
    localStorage.setItem(VAULT_SLOT_A_KEY, '{corrupt');
    render(<App />);
    expect(await screen.findByRole('heading', { name: /Saved Workspace Unreadable/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Skip introduction/i })).not.toBeInTheDocument();

    // 4. Legacy migration without welcome dismissal -> MUST go straight to legacy migration screen
    cleanup();
    localStorage.clear();
    const legacy = createInitialSession();
    legacy.setupCompleted = true;
    legacy.rows[0][1] = '77';
    localStorage.setItem(LEGACY_SESSIONS_KEY, JSON.stringify([legacy]));
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: /Unencrypted Previous Workspace Found/i })
    ).toBeInTheDocument();
  });

  it('adds alternating shading in SetupView and reconciles per-column custom keypad keyword checkboxes', () => {
    const session = createInitialSession();
    session.config.columns = [
      createDefaultColumn(0, { header: 'Student ID', mode: 'standard' }),
      createDefaultColumn(1, {
        header: 'Mark',
        mode: 'standard',
        validation: {
          enabled: false,
          min: '0',
          max: '100',
          integerOnly: true,
          blockInvalidAdvance: true,
          allowedKeywords: ['Absent', 'Cancelled', 'Exempt'],
        },
      }),
    ];

    let appliedConfig = session.config;
    render(
      <SetupView
        session={session}
        onApplySetup={(cfg) => {
          appliedConfig = cfg;
        }}
        onResetAllData={vi.fn()}
      />
    );

    // Alternating column shading + distinct row header section markers
    expect(document.querySelector('[data-column-card-index="0"]')).toBeInTheDocument();
    expect(document.querySelector('[data-column-card-index="1"]')).toBeInTheDocument();
    const rowHeaderSection = document.querySelector('[data-row-headers-section="true"]');
    expect(rowHeaderSection).toBeInTheDocument();

    // Validation is disabled on Mark -> keypad keyword selector is hidden
    expect(screen.queryByText(/Fast Entry Keypad Keywords/i)).not.toBeInTheDocument();

    // Enable input validation on Mark (index 1)
    const validationToggles = screen.getAllByLabelText(/Enable input validation/i);
    fireEvent.click(validationToggles[1]);

    // Checkboxes appear inside "Fast Entry keypad keywords for Mark" group — all unchecked by default!
    const keypadGroup = screen.getByRole('group', { name: /Fast Entry keypad keywords for Mark/i });
    const absentCb = within(keypadGroup).getByRole('checkbox', { name: 'Absent' });
    const cancelledCb = within(keypadGroup).getByRole('checkbox', { name: 'Cancelled' });
    const exemptCb = within(keypadGroup).getByRole('checkbox', { name: 'Exempt' });
    expect(absentCb).not.toBeChecked();
    expect(cancelledCb).not.toBeChecked();
    expect(exemptCb).not.toBeChecked();

    // Test Select all and Clear buttons in keypad keyword group
    fireEvent.click(within(keypadGroup).getByRole('button', { name: /Select all/i }));
    expect(absentCb).toBeChecked();
    expect(cancelledCb).toBeChecked();
    expect(exemptCb).toBeChecked();
    fireEvent.click(within(keypadGroup).getByRole('button', { name: /Clear/i }));
    expect(absentCb).not.toBeChecked();

    // Select Absent + Exempt
    fireEvent.click(absentCb);
    fireEvent.click(exemptCb);
    expect(absentCb).toBeChecked();
    expect(exemptCb).toBeChecked();
    expect(cancelledCb).not.toBeChecked();

    // Removing "Exempt" from Allowed Text Keywords automatically drops it from keypadKeywords
    const kwInputs = screen.getAllByPlaceholderText(/e\.g\. Absent, Cancelled, Expelled/i);
    fireEvent.change(kwInputs[0], { target: { value: 'Absent, Cancelled' } });
    expect(within(keypadGroup).queryByRole('checkbox', { name: 'Exempt' })).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /Start Fast Entry/i })[0]);
    expect(appliedConfig.columns[1].validation?.keypadKeywords).toEqual(['Absent']);
  });

  it('renders only selected custom keyword buttons in onscreen keypad (Numpad & ABC), inserts safely in Standard and Suffix modes, and supports Latest row jump', () => {
    installMatchMediaMock(false);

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
        allowedKeywords: ['Absent', 'Withheld'],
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
        allowedKeywords: ['Absent', 'Cancelled'],
        keypadKeywords: [], // NONE selected for Mark
        keywordValues: { absent: 0 },
      },
    });
    const totalCol = createDefaultColumn(2, {
      header: 'Total',
      mode: 'calculated',
      calculation: {
        operation: 'sum',
        sourceColIds: [markCol.id],
      },
    });

    const initialSession: SheetSession = {
      ...createInitialSession(),
      config: {
        ...createInitialSession().config,
        columns: [idCol, markCol, totalCol],
      },
      rows: [
        ['20260001', '85', '85'],
        ['20260002', '90', '90'],
        ['', '', ''],
      ],
      rowHeaders: ['SL No. 1', 'SL No. 2', 'SL No. 3'],
      activeRow: 0,
      activeCol: 0,
      setupCompleted: true,
    };

    function Harness() {
      const [sess, setSess] = useState(initialSession);
      return (
        <FastEntryMonitor
          session={sess}
          onUpdateCell={(r, c, val) => setSess((prev) => updateSessionCellValue(prev, r, c, val))}
          onSetCursor={(r, c) => setSess((prev) => setSessionCursor(prev, r, c))}
          onAddRow={() => setSess((prev) => appendSessionRow(prev, true))}
          onOpenEchoCheck={vi.fn()}
        />
      );
    }

    render(<Harness />);

    const keypadSection = screen.getByRole('region', { name: /Onscreen number pad/i });

    // Column 0 (Student ID, suffix mode) has ONLY 'Absent' selected for keypad (not 'Withheld')
    expect(within(keypadSection).getByRole('button', { name: /^Absent$/i })).toBeInTheDocument();
    expect(within(keypadSection).queryByRole('button', { name: /^Withheld$/i })).not.toBeInTheDocument();

    // Clicking 'Absent' on suffix column writes exact 'Absent' without prefixing or slicing
    fireEvent.click(within(keypadSection).getByRole('button', { name: /^Absent$/i }));
    const studentIdInput = screen.getByLabelText(/Student ID/i) as HTMLInputElement;
    expect(studentIdInput.value).toBe('Absent');

    // Switch to Column 1 (Mark): has allowedKeywords ['Absent', 'Cancelled'], keypadKeywords: [] -> Absent button stays in same slot but disabled!
    const markInput = screen.getByLabelText(/^Mark$/i) as HTMLInputElement;
    fireEvent.focus(markInput);
    const disabledAbsentBtn = within(keypadSection).getByRole('button', { name: /^Absent$/i });
    expect(disabledAbsentBtn).toBeDisabled();
    fireEvent.click(disabledAbsentBtn);
    expect(markInput.value).toBe('85');
    expect(within(keypadSection).queryByRole('button', { name: /^Cancelled$/i })).not.toBeInTheDocument();

    // Test ABC (system keyboard) mode STILL renders selected keypad keywords when active column selects them
    cleanup();
    const markSelectedSession: SheetSession = {
      ...initialSession,
      config: {
        ...initialSession.config,
        columns: [
          idCol,
          {
            ...markCol,
            validation: {
              ...markCol.validation!,
              keypadKeywords: ['Absent'],
            },
          },
          totalCol,
        ],
      },
      activeRow: 0,
      activeCol: 1,
    };

    function HarnessSelected() {
      const [sess, setSess] = useState(markSelectedSession);
      return (
        <div>
          <div data-testid="active-pos">{`${sess.activeRow}:${sess.activeCol}:${sess.rows.length}`}</div>
          <FastEntryMonitor
            session={sess}
            onUpdateCell={(r, c, val) => setSess((prev) => updateSessionCellValue(prev, r, c, val))}
            onSetCursor={(r, c) => setSess((prev) => setSessionCursor(prev, r, c))}
            onAddRow={() => setSess((prev) => appendSessionRow(prev, true))}
            onOpenEchoCheck={vi.fn()}
          />
        </div>
      );
    }

    render(<HarnessSelected />);
    const keypad2 = screen.getByRole('region', { name: /Onscreen number pad/i });

    // Switch mobile keypad to ABC (native text keyboard) via Gear menu -> keyword button stays accessible!
    fireEvent.click(within(keypad2).getByRole('button', { name: /Keyboard settings/i }));
    fireEvent.click(within(keypad2).getByRole('menuitemradio', { name: /ABC/i }));
    const absentKeyBtn = within(keypad2).getByRole('button', { name: /^Absent$/i });
    expect(absentKeyBtn).toBeInTheDocument();

    // Clicking 'Absent' replaces prior numeric mark ('85' -> 'Absent'), stays on Mark, and Total updates to '0' via keywordValues!
    fireEvent.click(absentKeyBtn);
    expect((screen.getByLabelText(/^Mark$/i) as HTMLInputElement).value).toBe('Absent');
    expect((screen.getByLabelText(/^Total$/i) as HTMLInputElement).value).toBe('0');
    expect(screen.getByTestId('active-pos')).toHaveTextContent('0:1:3');

    // 'Latest' row jump buttons exist (desktop + mobile) and jump to incomplete last row (row 3 -> index 2) without adding rows
    const latestButtons = screen.getAllByRole('button', { name: /Jump to latest row/i });
    expect(latestButtons.length).toBeGreaterThanOrEqual(2);
    expect(latestButtons[0]).toBeEnabled();

    fireEvent.click(latestButtons[0]);
    expect(screen.getByTestId('active-pos')).toHaveTextContent('2:1:3');
    expect(screen.getAllByRole('button', { name: /Jump to latest row/i })[0]).toBeDisabled();
  });

  it('defaults Verification Summary collapsed in DoneModal, resets on reopen, and uses clear export terminology', () => {
    const s = createInitialSession();
    s.config.columns = [
      createDefaultColumn(0, { header: 'Student ID', mode: 'standard', required: true }),
      createDefaultColumn(1, { header: 'Score', mode: 'standard' }),
    ];
    s.rows = [
      ['', '80'],
      ['0010', '90'],
    ];

    const { rerender } = render(
      <DoneModal
        open={true}
        sessions={[s]}
        activeId={s.config.id}
        exportedRevisions={{}}
        onExportCSV={vi.fn()}
        onExportExcel={vi.fn()}
        onExportAllExcel={vi.fn()}
        onCancel={vi.fn()}
        onConfirmFinalize={vi.fn().mockResolvedValue({ ok: true, remainingKeys: [] })}
      />
    );

    expect(screen.getByRole('heading', { name: /^Export Examination Sheets$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Erase Local Workspace/i })).toBeDisabled();

    // Summary starts collapsed showing attention count, hiding detailed rows until expanded
    const summaryRegion = screen.getByRole('region', { name: /Pre-export verification summary/i });
    expect(summaryRegion).toHaveTextContent(/1 item needs attention/i);
    expect(within(summaryRegion).queryByText(/Missing required values:/i)).not.toBeInTheDocument();

    // Expand details -> Missing required values wording visible
    fireEvent.click(within(summaryRegion).getByRole('button', { name: /View verification details/i }));
    expect(within(summaryRegion).getByText(/Missing required values:/i)).toBeInTheDocument();

    // Close and re-open -> resets back to collapsed
    rerender(
      <DoneModal
        open={false}
        sessions={[s]}
        activeId={s.config.id}
        exportedRevisions={{}}
        onExportCSV={vi.fn()}
        onExportExcel={vi.fn()}
        onExportAllExcel={vi.fn()}
        onCancel={vi.fn()}
        onConfirmFinalize={vi.fn().mockResolvedValue({ ok: true, remainingKeys: [] })}
      />
    );
    rerender(
      <DoneModal
        open={true}
        sessions={[s]}
        activeId={s.config.id}
        exportedRevisions={{}}
        onExportCSV={vi.fn()}
        onExportExcel={vi.fn()}
        onExportAllExcel={vi.fn()}
        onCancel={vi.fn()}
        onConfirmFinalize={vi.fn().mockResolvedValue({ ok: true, remainingKeys: [] })}
      />
    );
    expect(screen.queryByText(/Missing required values:/i)).not.toBeInTheDocument();
  });

  it('displays concise contextual help near Last Digits, calculation settings, keypad keywords, and mobile ABC toggle', () => {
    installMatchMediaMock(false);

    const idCol = createDefaultColumn(0, {
      header: 'Student ID',
      mode: 'suffix',
      suffixPrefix: '20260',
      suffixDigits: 3,
      suffixZeroPad: true,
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
        keypadKeywords: ['Absent'],
      },
    });
    const totalCol = createDefaultColumn(2, {
      header: 'Total',
      mode: 'calculated',
      calculation: { operation: 'sum', sourceColIds: [markCol.id] },
    });

    const session: SheetSession = {
      ...createInitialSession(),
      config: { ...createInitialSession().config, columns: [idCol, markCol, totalCol] },
      rows: [['20260001', '85', '85']],
      rowHeaders: ['SL No. 1'],
      activeRow: 0,
      activeCol: 0,
      setupCompleted: true,
    };

    const { unmount } = render(
      <SetupView session={session} onApplySetup={vi.fn()} onResetAllData={vi.fn()} />
    );

    expect(
      screen.getByText(/the fixed prefix repeats automatically on every row/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Show on Fast Entry keypad \(checked keywords appear as 1-tap buttons/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/non-numeric keywords require numeric mapping under source column validation/i)
    ).toBeInTheDocument();

    unmount();

    render(
      <FastEntryMonitor
        session={session}
        onUpdateCell={vi.fn()}
        onSetCursor={vi.fn()}
        onAddRow={vi.fn()}
        onOpenEchoCheck={vi.fn()}
      />
    );

    expect(
      screen.getByText(/Enter last 3 digits · prefix "20260" repeats automatically/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Keyboard settings/i })).toBeInTheDocument();
  });
});
