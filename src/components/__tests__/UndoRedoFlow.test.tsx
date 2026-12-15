// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { webcrypto } from 'node:crypto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';

function clearAllStorage() {
  localStorage.clear();
  sessionStorage.clear();
}

describe('App Undo/Redo Integration & Shortcut Boundaries', () => {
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
    clearAllStorage();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearAllStorage();
  });

  async function unlockFreshWorkspace() {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Create a new sheet|New Workspace/i }));
    fireEvent.change(screen.getByLabelText(/^Password \(min/i), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create & Encrypt Workspace/i }));
    await screen.findByRole('button', { name: /Lock workspace/i });
  }

  it('supports undo/redo via TopBar and keyboard shortcuts, while ignoring unrelated text inputs and clearing after reset', async () => {
    await unlockFreshWorkspace();

    const undoBtn = screen.getByRole('button', { name: /^Undo$/i });
    const redoBtn = screen.getByRole('button', { name: /^Redo$/i });
    expect(undoBtn).toBeDisabled();
    expect(redoBtn).toBeDisabled();

    // Go to Fast Entry (default sheet has Student ID (seq), Part A, Part B, Total and 1 row)
    fireEvent.click(screen.getAllByRole('button', { name: /Start Fast Entry/i })[0]);
    const partAInput = (await screen.findByLabelText(/^Part A$/i)) as HTMLInputElement;
    partAInput.focus();

    // Rapid typing in same cell coalesces into 1 undo step
    fireEvent.change(partAInput, { target: { value: '1' } });
    fireEvent.change(partAInput, { target: { value: '18' } });

    expect(partAInput.value).toBe('18');
    expect(undoBtn).toBeEnabled();
    expect(redoBtn).toBeDisabled();

    // Pressing Ctrl+Z inside a data cell editor triggers app Undo
    fireEvent.keyDown(partAInput, { key: 'z', ctrlKey: true });
    expect((screen.getByLabelText(/^Part A$/i) as HTMLInputElement).value).toBe('');
    expect(undoBtn).toBeDisabled();
    expect(redoBtn).toBeEnabled();

    // Pressing Ctrl+Shift+Z restores the undone value
    fireEvent.keyDown(partAInput, { key: 'z', ctrlKey: true, shiftKey: true });
    expect((screen.getByLabelText(/^Part A$/i) as HTMLInputElement).value).toBe('18');
    expect(undoBtn).toBeEnabled();
    expect(redoBtn).toBeDisabled();

    // Undo via TopBar button then Redo via Ctrl+Y
    fireEvent.click(undoBtn);
    expect((screen.getByLabelText(/^Part A$/i) as HTMLInputElement).value).toBe('');
    fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true });
    expect((screen.getByLabelText(/^Part A$/i) as HTMLInputElement).value).toBe('18');

    // Switch to Full Sheet and test unrelated search input does NOT hijack Ctrl+Z
    fireEvent.click(screen.getAllByRole('button', { name: /^Full Sheet$/i })[0]);
    const searchInput = (await screen.findByPlaceholderText(/Filter rows or IDs/i)) as HTMLInputElement;
    searchInput.focus();
    fireEvent.change(searchInput, { target: { value: '18' } });
    fireEvent.keyDown(searchInput, { key: 'z', ctrlKey: true });
    // Part A entry on row 1 must STILL be '18'
    expect((screen.getByLabelText(/SL No\. 1 Part A/i) as HTMLInputElement).value).toBe('18');
    fireEvent.change(searchInput, { target: { value: '' } });

    // Add Row records an undoable step (adds row 2)
    fireEvent.click(screen.getByRole('button', { name: /Append Row/i }));
    expect(screen.getByLabelText(/SL No\. 2 Part A/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Undo$/i }));
    expect(screen.queryByLabelText(/SL No\. 2 Part A/i)).not.toBeInTheDocument();

    // Switch to Setup and check Ctrl+Z in Exam/Batch Name input does NOT undo sheet data
    fireEvent.click(screen.getAllByRole('button', { name: /^Setup$/i })[0]);
    const sheetNameInput = (await screen.findByLabelText(/Exam \/ Batch Name/i)) as HTMLInputElement;
    sheetNameInput.focus();
    fireEvent.keyDown(sheetNameInput, { key: 'z', ctrlKey: true });

    // Clear all entered data -> Confirm clears Undo/Redo history cleanly
    fireEvent.click(screen.getByRole('button', { name: /Clear all entered data/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Confirm$/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Undo$/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /^Redo$/i })).toBeDisabled();
    });
  });
});
