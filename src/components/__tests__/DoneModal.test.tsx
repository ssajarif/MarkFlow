// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DoneModal } from '../DoneModal';
import { createInitialSession } from '../../utils/seqAndSuffix';

afterEach(() => {
  cleanup();
});

describe('DoneModal separated export & finalization workflow', () => {
  it('separates export from finalization, invalidates when revision changes, and requires save confirmation', async () => {
    const s1 = createInitialSession();
    s1.config.name = 'Physics Paper 1';
    s1.revision = 1;

    const onExportCSV = vi.fn();
    const onExportExcel = vi.fn().mockResolvedValue(undefined);
    const onExportAllExcel = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn();
    const onConfirmFinalize = vi.fn().mockResolvedValue({ ok: true, remainingKeys: [] });

    const { rerender } = render(
      <DoneModal
        open={true}
        sessions={[s1]}
        activeId={s1.config.id}
        exportedRevisions={{}}
        onExportCSV={onExportCSV}
        onExportExcel={onExportExcel}
        onExportAllExcel={onExportAllExcel}
        onCancel={onCancel}
        onConfirmFinalize={onConfirmFinalize}
      />
    );

    expect(screen.getByText('Not yet exported')).toBeInTheDocument();
    const finalizeBtn = screen.getByRole('button', { name: /Finalize & Erase Local Data/i });
    expect(finalizeBtn).toBeDisabled();

    // Trigger combined export — vault must NOT be erased automatically
    fireEvent.click(screen.getByRole('button', { name: /Download All Sheets/i }));
    await waitFor(() => expect(onExportAllExcel).toHaveBeenCalledTimes(1));
    expect(onConfirmFinalize).not.toHaveBeenCalled();

    // Parent records revision 1 as exported
    rerender(
      <DoneModal
        open={true}
        sessions={[s1]}
        activeId={s1.config.id}
        exportedRevisions={{ [s1.config.id]: 1 }}
        onExportCSV={onExportCSV}
        onExportExcel={onExportExcel}
        onExportAllExcel={onExportAllExcel}
        onCancel={onCancel}
        onConfirmFinalize={onConfirmFinalize}
      />
    );

    expect(screen.getByText('Exported (up to date)')).toBeInTheDocument();
    // Still disabled until user checks save confirmation box
    expect(screen.getByRole('button', { name: /Finalize & Erase Local Data/i })).toBeDisabled();

    const saveCheckbox = screen.getByRole('checkbox', {
      name: /I confirm that my exported files have been saved/i,
    });
    fireEvent.click(saveCheckbox);
    expect(screen.getByRole('button', { name: /Finalize & Erase Local Data/i })).toBeEnabled();

    // Simulate user going back and editing the sheet (revision bumps to 2)
    const editedS1 = { ...s1, revision: 2 };
    rerender(
      <DoneModal
        open={true}
        sessions={[editedS1]}
        activeId={editedS1.config.id}
        exportedRevisions={{ [s1.config.id]: 1 }}
        onExportCSV={onExportCSV}
        onExportExcel={onExportExcel}
        onExportAllExcel={onExportAllExcel}
        onCancel={onCancel}
        onConfirmFinalize={onConfirmFinalize}
      />
    );

    expect(screen.getByText('Modified since last export')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Finalize & Erase Local Data/i })).toBeDisabled();

    // Re-export updated revision -> re-enables confirmation flow and erases when confirmed
    rerender(
      <DoneModal
        open={true}
        sessions={[editedS1]}
        activeId={editedS1.config.id}
        exportedRevisions={{ [s1.config.id]: 2 }}
        onExportCSV={onExportCSV}
        onExportExcel={onExportExcel}
        onExportAllExcel={onExportAllExcel}
        onCancel={onCancel}
        onConfirmFinalize={onConfirmFinalize}
      />
    );
    fireEvent.click(
      screen.getByRole('checkbox', { name: /I confirm that my exported files have been saved/i })
    );
    fireEvent.click(screen.getByRole('button', { name: /Finalize & Erase Local Data/i }));
    await waitFor(() => expect(onConfirmFinalize).toHaveBeenCalledTimes(1));
  });

  it('surfaces export failures visibly without erasing or enabling finalization', async () => {
    const s1 = createInitialSession();
    const onExportAllExcel = vi.fn().mockRejectedValue(new Error('Disk write blocked'));
    const onConfirmFinalize = vi.fn().mockResolvedValue({ ok: true, remainingKeys: [] });

    render(
      <DoneModal
        open={true}
        sessions={[s1]}
        activeId={s1.config.id}
        exportedRevisions={{}}
        onExportCSV={vi.fn()}
        onExportExcel={vi.fn()}
        onExportAllExcel={onExportAllExcel}
        onCancel={vi.fn()}
        onConfirmFinalize={onConfirmFinalize}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Download All Sheets/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Disk write blocked');
    expect(onConfirmFinalize).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Finalize & Erase Local Data/i })).toBeDisabled();
  });

  it('supports explicit two-step erase without exporting and surfaces storage cleanup failure', async () => {
    const s1 = createInitialSession();
    const onConfirmFinalize = vi.fn().mockResolvedValue({
      ok: false,
      remainingKeys: ['marks_entry_vault_a_v1'],
      error: 'Could not verify removal of marks_entry_vault_a_v1.',
    });

    render(
      <DoneModal
        open={true}
        sessions={[s1]}
        activeId={s1.config.id}
        exportedRevisions={{}}
        onExportCSV={vi.fn()}
        onExportExcel={vi.fn()}
        onExportAllExcel={vi.fn()}
        onCancel={vi.fn()}
        onConfirmFinalize={onConfirmFinalize}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Erase without exporting/i }));
    fireEvent.click(screen.getByRole('button', { name: /Yes, Erase Without Exporting/i }));

    await waitFor(() => expect(onConfirmFinalize).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('alert')).toHaveTextContent('marks_entry_vault_a_v1');
  });
});
