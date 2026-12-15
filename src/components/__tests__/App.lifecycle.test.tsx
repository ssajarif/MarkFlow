// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { decryptEnvelopeWithPassword } from '../../utils/crypto';
import * as exportData from '../../utils/exportData';
import {
  inspectStoredWorkspace,
  parseDecryptedWorkspacePayload,
  VAULT_SLOT_A_KEY,
  VAULT_SLOT_B_KEY,
} from '../../utils/storage';
import { createDefaultColumn, createInitialSession } from '../../utils/seqAndSuffix';
import {
  serializeWorkspaceBackup,
  WORKSPACE_BACKUP_FORMAT,
} from '../../utils/workspaceBackup';
import * as workspaceBackup from '../../utils/workspaceBackup';

beforeEach(() => {
  Object.defineProperty(globalThis, 'crypto', {
    value: webcrypto,
    configurable: true,
  });
  Object.defineProperty(window, 'crypto', {
    value: webcrypto,
    configurable: true,
  });
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  URL.createObjectURL = vi.fn(() => 'blob:mock-url');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

async function createAndUnlockWorkspace(password = 'teacher-123') {
  fireEvent.click(screen.getByRole('button', { name: /Create a new sheet|New Workspace/i }));
  fireEvent.change(screen.getByLabelText(/^Password \(min/i), {
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
    target: { value: password },
  });
  fireEvent.click(screen.getByRole('button', { name: /Create & Encrypt Workspace/i }));
  await screen.findByRole('button', { name: /Lock workspace/i });
}

describe('App data lifecycle, lock failure safety, and Done export invalidation', () => {
  it('keeps app unlocked with error alert on failed manual/inactivity lock and captures pending SetupView edits on retry', async () => {
    render(<App />);
    await createAndUnlockWorkspace('office-pass-1');

    // Edit sheet title in SetupView (pending until Start Fast Entry or lock commit)
    const sheetTitleInput = await screen.findByLabelText(/Exam \/ Batch Name/i);
    fireEvent.change(sheetTitleInput, { target: { value: 'Chemistry Practical Batch' } });

    // Inject localStorage quota/write error for encrypted vault slots
    const origSetItem = Storage.prototype.setItem;
    let blockVaultWrites = true;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (blockVaultWrites && (key === VAULT_SLOT_A_KEY || key === VAULT_SLOT_B_KEY)) {
        throw new Error('QuotaExceededError');
      }
      return origSetItem.call(this, key, value);
    });

    // Attempt manual lock while storage writes fail -> MUST remain unlocked and display save error
    fireEvent.click(screen.getByRole('button', { name: /Lock workspace/i }));
    const errorBanner = await screen.findByRole('alert');
    expect(errorBanner).toHaveTextContent(/QuotaExceededError|Could not save|storage/i);
    expect(screen.getByRole('button', { name: /Lock workspace/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Protected Workspace/i })).not.toBeInTheDocument();

    // Restore storage, retry Lock -> MUST commit pending SetupView title and lock safely
    blockVaultWrites = false;
    fireEvent.click(screen.getByRole('button', { name: /Lock workspace/i }));
    await screen.findByRole('heading', { name: /Protected Workspace/i });

    const inspected = inspectStoredWorkspace(localStorage);
    expect(inspected.status).toBe('locked');
    const decrypted = await decryptEnvelopeWithPassword(inspected.envelope!, 'office-pass-1');
    const payload = parseDecryptedWorkspacePayload(decrypted.plaintextJson);
    expect(payload.sessions[0].config.name).toBe('Chemistry Practical Batch');
  });

  it('aborts inactivity auto-lock without clearing workspace when save fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    await createAndUnlockWorkspace('timer-pass-1');

    // Configure 2-minute inactivity timeout
    fireEvent.click(screen.getByRole('button', { name: /Password and auto-lock settings/i }));
    fireEvent.change(screen.getByLabelText(/Auto-Lock After Inactivity/i), {
      target: { value: String(2 * 60 * 1000) },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Settings/i }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: /Workspace Privacy/i })).not.toBeInTheDocument()
    );

    // Block subsequent encrypted vault writes
    const origSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === VAULT_SLOT_A_KEY || key === VAULT_SLOT_B_KEY) {
        throw new Error('DiskFull');
      }
      return origSetItem.call(this, key, value);
    });

    // Make a pending edit in SetupView so flushPendingSave tries to write
    fireEvent.change(screen.getByLabelText(/Exam \/ Batch Name/i), {
      target: { value: 'Unsaved Auto-Lock Batch' },
    });

    // Advance past 2-minute inactivity timeout + 5s polling interval
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * 60 * 1000 + 6000);
    });

    // Must remain unlocked with error surfaced
    expect(screen.getByRole('button', { name: /Lock workspace/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Protected Workspace/i })).not.toBeInTheDocument();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('invalidates export status in DoneModal when sheet is edited after CSV, XLSX, or All-Sheets export', async () => {
    vi.spyOn(exportData, 'exportSessionToExcel').mockResolvedValue(undefined);
    vi.spyOn(exportData, 'exportAllSessionsToExcel').mockResolvedValue(undefined);

    render(<App />);
    await createAndUnlockWorkspace('export-pass-1');

    // Complete setup -> enters Fast Entry
    fireEvent.click(screen.getAllByRole('button', { name: /Start Fast Entry/i })[0]);

    // 1. Export CSV via Done modal -> becomes Exported (up to date)
    fireEvent.click(screen.getByRole('button', { name: /Export & Finish/i }));
    let dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /^CSV$/i }));
    expect(await within(dialog).findByText('Exported (up to date)')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Back to Workspace/i }));

    // Edit active cell (Part A) in Full Sheet view -> export status must invalidate
    const gridBtn = screen.getAllByRole('button', { name: /Full Sheet/i })[0];
    fireEvent.click(gridBtn);
    const inputs = await screen.findAllByRole('textbox');
    const partAInput = inputs[1];
    fireEvent.change(partAInput, { target: { value: '19' } });

    fireEvent.click(screen.getByRole('button', { name: /Export & Finish/i }));
    dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Modified since last export')).toBeInTheDocument();

    // 2. Export XLSX via Done modal -> up to date again
    fireEvent.click(within(dialog).getByRole('button', { name: /^XLSX$/i }));
    expect(await within(dialog).findByText('Exported (up to date)')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Back to Workspace/i }));

    // Edit Part A again -> invalidated
    const inputs2 = await screen.findAllByRole('textbox');
    fireEvent.change(inputs2[1], { target: { value: '20' } });

    fireEvent.click(screen.getByRole('button', { name: /Export & Finish/i }));
    dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Modified since last export')).toBeInTheDocument();

    // 3. Export All Sheets (.xlsx) -> up to date again
    fireEvent.click(within(dialog).getByRole('button', { name: /Download All Sheets/i }));
    expect(await within(dialog).findByText('Exported (up to date)')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Back to Workspace/i }));

    // Edit Part B -> invalidated again
    const inputs3 = await screen.findAllByRole('textbox');
    fireEvent.change(inputs3[2], { target: { value: '30' } });

    fireEvent.click(screen.getByRole('button', { name: /Export & Finish/i }));
    dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Modified since last export')).toBeInTheDocument();
  });

  it('shows Save failed (never Saved) on storage quota error and offers full-workspace backup download', async () => {
    const downloadSpy = vi.spyOn(workspaceBackup, 'downloadWorkspaceBackup');
    render(<App />);
    await createAndUnlockWorkspace('quota-pass-1');

    fireEvent.click(screen.getAllByRole('button', { name: /Start Fast Entry/i })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: /Full Sheet/i })[0]);

    const origSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === VAULT_SLOT_A_KEY || key === VAULT_SLOT_B_KEY) {
        throw new Error('QuotaExceededError');
      }
      return origSetItem.call(this, key, value);
    });

    const partAInput = await screen.findByLabelText(/SL No\. 1 Part A/i);
    fireEvent.change(partAInput, { target: { value: '47' } });

    // Wait for debounced save to fail
    expect(await screen.findByText('Save failed')).toBeInTheDocument();
    expect(screen.queryByText(/^Saved$/)).not.toBeInTheDocument();

    const backupBtn = await screen.findByRole('button', {
      name: /Download Full Backup \(\.json\)/i,
    });
    fireEvent.click(backupBtn);
    expect(downloadSpy).toHaveBeenCalledTimes(1);
    const passedPayload = downloadSpy.mock.calls[0][0];
    expect(passedPayload.sessions[0].rows[0][1]).toBe('47');
  });

  it('preserves corrupted local storage if backup restore fails validation or is cancelled, and restores after explicit confirmation', async () => {
    localStorage.setItem(VAULT_SLOT_A_KEY, '{corrupted-vault-data');
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: /Saved Workspace Unreadable/i })
    ).toBeInTheDocument();
    expect(localStorage.getItem(VAULT_SLOT_A_KEY)).toBe('{corrupted-vault-data');

    const fileInput = screen.getByLabelText(/Select workspace backup file/i);
    const badFile = new File(['{bad-json'], 'bad.json', { type: 'application/json' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });

    const badDialog = await screen.findByRole('dialog');
    expect(await within(badDialog).findByText(/not valid JSON/i)).toBeInTheDocument();
    fireEvent.click(within(badDialog).getByRole('button', { name: /^Cancel$/i }));
    // Corrupted storage must still be untouched
    expect(localStorage.getItem(VAULT_SLOT_A_KEY)).toBe('{corrupted-vault-data');

    const restoredSheet = createInitialSession();
    restoredSheet.config.id = 'from-corrupt-1';
    restoredSheet.config.name = 'Recovered Exam Sheet';
    restoredSheet.rows = [['2106001', '81', '19', '100']];
    restoredSheet.setupCompleted = true;

    const validJson = serializeWorkspaceBackup({
      v: 1,
      activeId: 'from-corrupt-1',
      sessions: [restoredSheet],
      echoSettings: { displayMs: 1200, pauseMs: 400, includeSequential: false },
      securitySettings: { inactivityTimeoutMs: 5 * 60 * 1000 },
    });
    const validFile = new File([validJson], 'recovered.marks-backup.json', {
      type: 'application/json',
    });

    fireEvent.change(fileInput, { target: { files: [validFile] } });
    const restoreDialog = await screen.findByRole('dialog');
    expect(await within(restoreDialog).findByText('Recovered Exam Sheet')).toBeInTheDocument();
    fireEvent.click(within(restoreDialog).getByRole('checkbox'));
    fireEvent.click(within(restoreDialog).getByRole('button', { name: /Continue & Set Password/i }));

    // Set workspace password to encrypt restored data
    fireEvent.change(await screen.findByLabelText(/^Password \(min/i), {
      target: { value: 'recover-pass-1' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: 'recover-pass-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create & Encrypt Workspace/i }));

    await screen.findByRole('button', { name: /Lock workspace/i });
    fireEvent.click(screen.getAllByRole('button', { name: /Full Sheet/i })[0]);
    expect(await screen.findByRole('heading', { name: 'Recovered Exam Sheet' })).toBeInTheDocument();
    expect(await screen.findByLabelText(/SL No\. 1 Part A/i)).toHaveValue('81');
  });

  it('validates restore files, leaves current workspace untouched on invalid/failed restore, and restores confirmed multi-sheet backups', async () => {
    render(<App />);
    await createAndUnlockWorkspace('restore-pass-1');

    // Customize current sheet so we can assert it stays untouched if restore fails or is invalid
    fireEvent.change(screen.getByLabelText(/Exam \/ Batch Name/i), {
      target: { value: 'Original Active Batch' },
    });

    const fileInput = screen.getByLabelText(/Select workspace backup file/i);

    // 1. Try restoring an unsupported v2 backup -> must fail validation & leave original batch intact
    const unsupportedFile = new File(
      [
        JSON.stringify({
          format: WORKSPACE_BACKUP_FORMAT,
          version: 2,
          workspace: {},
        }),
      ],
      'future.marks-backup.json',
      { type: 'application/json' }
    );
    fireEvent.change(fileInput, { target: { files: [unsupportedFile] } });
    const badDialog = await screen.findByRole('dialog');
    expect(
      await within(badDialog).findByText(/Unsupported workspace backup version \(v2\)/i)
    ).toBeInTheDocument();
    fireEvent.click(within(badDialog).getByRole('button', { name: /^Cancel$/i }));
    expect(screen.getByLabelText(/Exam \/ Batch Name/i)).toHaveValue('Original Active Batch');

    // 2. Prepare valid multi-sheet backup
    const restoredSheet1 = createInitialSession();
    restoredSheet1.config.id = 'restored-s1';
    restoredSheet1.config.name = 'Restored Physics Batch';
    restoredSheet1.config.columns = [
      createDefaultColumn(0, { header: 'ID', mode: 'standard' }),
      createDefaultColumn(1, { header: 'Score', mode: 'standard' }),
    ];
    restoredSheet1.rows = [['PHY-01', '95']];
    restoredSheet1.rowHeaders = ['Hall B-1'];
    restoredSheet1.setupCompleted = true;

    const restoredSheet2 = createInitialSession();
    restoredSheet2.config.id = 'restored-s2';
    restoredSheet2.config.name = 'Restored Lab Batch';
    restoredSheet2.rows = [['2106001', '15', '25', '40']];
    restoredSheet2.setupCompleted = true;

    const backupJson = serializeWorkspaceBackup({
      v: 1,
      activeId: 'restored-s1',
      sessions: [restoredSheet1, restoredSheet2],
      echoSettings: { displayMs: 1500, pauseMs: 300, includeSequential: false },
      securitySettings: { inactivityTimeoutMs: 10 * 60 * 1000 },
    });
    const validFile = new File([backupJson], 'exam-backup.marks-backup.json', {
      type: 'application/json',
    });

    // 3. Simulate storage write failure during restore -> current workspace MUST remain untouched
    const origSetItem = Storage.prototype.setItem;
    let blockWrites = true;
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (blockWrites && (key === VAULT_SLOT_A_KEY || key === VAULT_SLOT_B_KEY)) {
        throw new Error('QuotaExceededError');
      }
      return origSetItem.call(this, key, value);
    });

    fireEvent.change(fileInput, { target: { files: [validFile] } });
    const previewDialog = await screen.findByRole('dialog');
    expect(await within(previewDialog).findByText('Restored Physics Batch')).toBeInTheDocument();
    expect(within(previewDialog).getByText('Restored Lab Batch')).toBeInTheDocument();

    const restoreSubmitBtn = within(previewDialog).getByRole('button', {
      name: /^Restore Workspace$/i,
    });
    expect(restoreSubmitBtn).toBeDisabled();

    // Must check explicit confirmation first
    fireEvent.click(within(previewDialog).getByRole('checkbox'));
    expect(restoreSubmitBtn).toBeEnabled();

    fireEvent.click(restoreSubmitBtn);
    expect(
      await within(previewDialog).findByText(/Could not save encrypted workspace|storage/i)
    ).toBeInTheDocument();
    // Close modal -> verify original batch is still intact
    fireEvent.click(within(previewDialog).getByRole('button', { name: /^Cancel$/i }));
    expect(screen.getByLabelText(/Exam \/ Batch Name/i)).toHaveValue('Original Active Batch');

    // 4. Unblock storage and confirm restore -> workspace updates and persists
    blockWrites = false;
    setItemSpy.mockRestore();

    fireEvent.change(fileInput, { target: { files: [validFile] } });
    const okDialog = await screen.findByRole('dialog');
    fireEvent.click(await within(okDialog).findByRole('checkbox'));
    fireEvent.click(within(okDialog).getByRole('button', { name: /^Restore Workspace$/i }));

    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: /Restore Workspace Backup/i })).not.toBeInTheDocument()
    );

    // Switch to Full Sheet to verify both restored sheets and values are present
    fireEvent.click(screen.getAllByRole('button', { name: /Full Sheet/i })[0]);
    expect(await screen.findByRole('heading', { name: 'Restored Physics Batch' })).toBeInTheDocument();
    expect(screen.getByText('Hall B-1')).toBeInTheDocument();
    const selector = screen.getByLabelText(/Switch saved exam batch/i);
    expect(within(selector).getByText(/Restored Lab Batch/i)).toBeInTheDocument();
  });
});
