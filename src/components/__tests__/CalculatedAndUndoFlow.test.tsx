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

describe('Calculated Columns + Undo/Redo UI Integration', () => {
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
    fireEvent.click(screen.getByRole('button', { name: /New Workspace/i }));
    fireEvent.change(screen.getByLabelText(/^Password \(min/i), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create & Encrypt Workspace/i }));
    await screen.findByRole('button', { name: /Lock workspace/i });
  }

  it('configures a calculated column safely, keeps it read-only, surfaces source errors, and stays consistent with Undo/Redo', async () => {
    await unlockFreshWorkspace();

    // Default sheet has columns: Student ID (0), Part A (1), Part B (2), Total (3)
    const calcButtons = screen.getAllByRole('button', { name: /^Calculated$/i });
    expect(calcButtons.length).toBeGreaterThanOrEqual(4);

    // Switch column 4 ("Total") to Calculated mode
    fireEvent.click(calcButtons[3]);

    // Select Part A and Part B as sources
    fireEvent.click(screen.getByLabelText('Part A'));
    fireEvent.click(screen.getByLabelText('Part B'));

    // Start Fast Entry
    fireEvent.click(screen.getAllByRole('button', { name: /Start Fast Entry/i })[0]);

    const partAInput = screen.getByLabelText(/Part A/i) as HTMLInputElement;
    const partBInput = screen.getByLabelText(/Part B/i) as HTMLInputElement;
    const totalInput = screen.getByLabelText(/Total/i) as HTMLInputElement;

    expect(totalInput).toHaveAttribute('readonly');
    expect(totalInput).not.toHaveAttribute('data-cell-editor');

    // Enter numeric scores
    fireEvent.change(partAInput, { target: { value: '24.5' } });
    fireEvent.change(partBInput, { target: { value: '15.5' } });
    expect(totalInput.value).toBe('40');

    // Undo Part B edit -> Total recalculates back to 24.5
    fireEvent.click(screen.getByRole('button', { name: /^Undo$/i }));
    expect((screen.getByLabelText(/Part B/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Total/i) as HTMLInputElement).value).toBe('24.5');

    // Redo Part B edit -> Total restores to 40
    fireEvent.click(screen.getByRole('button', { name: /^Redo$/i }));
    expect((screen.getByLabelText(/Part B/i) as HTMLInputElement).value).toBe('15.5');
    expect((screen.getByLabelText(/Total/i) as HTMLInputElement).value).toBe('40');

    // Enter invalid non-numeric value in Part B -> calculation clears Total and raises visible alert
    fireEvent.change(screen.getByLabelText(/Part B/i), { target: { value: 'Absent' } });
    expect((screen.getByLabelText(/Total/i) as HTMLInputElement).value).toBe('');
    expect(
      screen.getByText(/Cannot calculate: non-numeric value "Absent" in Part B/i)
    ).toBeInTheDocument();

    // Check Full Sheet view: Total cell is read-only and Verification Summary shows calc error
    fireEvent.click(screen.getAllByRole('button', { name: /^Full Sheet$/i })[0]);
    await screen.findByText(/Verification Summary/i);
    expect(screen.getByRole('button', { name: /Next Calc Error \(1\)/i })).toBeInTheDocument();
    const gridTotal = screen.getByLabelText(/Total \(calculated, read-only\)/i) as HTMLInputElement;
    expect(gridTotal).toHaveAttribute('readonly');

    // Check Echo Check view: calculated item shows read-only badge and error alert, disables Fix Value (E)
    fireEvent.click(screen.getAllByRole('button', { name: /^Echo Check$/i })[0]);
    await screen.findByText(/Echo Check Sequence/i);
    // Navigate to Total column via context strip button
    const contextTotalBtn = screen.getByRole('button', { name: /^Total/i });
    fireEvent.click(contextTotalBtn);
    await waitFor(() => {
      expect(screen.getByText(/Calculated \(read-only\)/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Fix Value/i })).not.toBeInTheDocument();
    expect(
      screen.getByText(/Cannot calculate: non-numeric value "Absent" in Part B/i)
    ).toBeInTheDocument();
  });

  it('allows inserting a calculated column directly in Full Sheet view and supports Undo/Redo', async () => {
    await unlockFreshWorkspace();

    // Switch directly to Full Sheet and enter scores in Part A and Part B
    fireEvent.click(screen.getAllByRole('button', { name: /^Full Sheet$/i })[0]);
    await screen.findByText(/Verification Summary/i);

    fireEvent.change(screen.getByLabelText(/SL No\. 1 Part A/i), { target: { value: '18' } });
    fireEvent.change(screen.getByLabelText(/SL No\. 1 Part B/i), { target: { value: '22' } });

    // Open Insert Calculated Column dialog
    fireEvent.click(screen.getByRole('button', { name: /Insert Calculated Column/i }));
    const dialog = await screen.findByRole('dialog', { name: /Insert Calculated Column/i });
    expect(dialog).toBeInTheDocument();

    const insertBtn = screen.getByRole('button', { name: /^Insert Column$/i });
    expect(insertBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Column Name/i), {
      target: { value: 'Weighted Bonus' },
    });
    fireEvent.change(screen.getByLabelText(/^Calculation$/i), {
      target: { value: 'weighted_sum' },
    });
    fireEvent.click(screen.getByLabelText('Part A'));
    fireEvent.click(screen.getByLabelText('Part B'));
    fireEvent.change(screen.getByLabelText(/Weight for Part A/i), {
      target: { value: '0.5' },
    });

    expect(insertBtn).toBeEnabled();
    fireEvent.click(insertBtn);

    // 18 * 0.5 + 22 * 1 = 9 + 22 = 31
    const calcInput = (await screen.findByLabelText(
      /SL No\. 1 Weighted Bonus \(calculated, read-only\)/i
    )) as HTMLInputElement;
    expect(calcInput).toHaveAttribute('readonly');
    expect(calcInput.value).toBe('31');

    // Undo removes the newly inserted calculated column cleanly
    fireEvent.click(screen.getByRole('button', { name: /^Undo$/i }));
    expect(
      screen.queryByLabelText(/SL No\. 1 Weighted Bonus \(calculated, read-only\)/i)
    ).not.toBeInTheDocument();

    // Redo restores the inserted calculated column and evaluated result
    fireEvent.click(screen.getByRole('button', { name: /^Redo$/i }));
    const restoredCalcInput = (await screen.findByLabelText(
      /SL No\. 1 Weighted Bonus \(calculated, read-only\)/i
    )) as HTMLInputElement;
    expect(restoredCalcInput.value).toBe('31');
  });
});
