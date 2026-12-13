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
  fireEvent.click(screen.getByRole('button', { name: /New Workspace/i }));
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
    fireEvent.click(screen.getByRole('button', { name: /^Done$/i }));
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

    fireEvent.click(screen.getByRole('button', { name: /^Done$/i }));
    dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Modified since last export')).toBeInTheDocument();

    // 2. Export XLSX via Done modal -> up to date again
    fireEvent.click(within(dialog).getByRole('button', { name: /^XLSX$/i }));
    expect(await within(dialog).findByText('Exported (up to date)')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Back to Workspace/i }));

    // Edit Part A again -> invalidated
    const inputs2 = await screen.findAllByRole('textbox');
    fireEvent.change(inputs2[1], { target: { value: '20' } });

    fireEvent.click(screen.getByRole('button', { name: /^Done$/i }));
    dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Modified since last export')).toBeInTheDocument();

    // 3. Export All Sheets (.xlsx) -> up to date again
    fireEvent.click(within(dialog).getByRole('button', { name: /Download All Sheets/i }));
    expect(await within(dialog).findByText('Exported (up to date)')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Back to Workspace/i }));

    // Edit Part B -> invalidated again
    const inputs3 = await screen.findAllByRole('textbox');
    fireEvent.change(inputs3[2], { target: { value: '30' } });

    fireEvent.click(screen.getByRole('button', { name: /^Done$/i }));
    dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Modified since last export')).toBeInTheDocument();
  });
});
