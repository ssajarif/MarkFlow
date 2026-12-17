// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SetupView } from '../SetupView';
import { applyConfigToSession, createDefaultColumn, createInitialSession } from '../../utils/seqAndSuffix';
import { SheetConfig, SheetSession } from '../../types';

afterEach(() => {
  cleanup();
});

function renderSetupWithState(initialSession: SheetSession) {
  let latestSession = initialSession;

  function Harness() {
    const [session, setSession] = useState<SheetSession>(initialSession);
    latestSession = session;

    const handleApplySetup = (nextConfig: SheetConfig, forceRefill: boolean) => {
      setSession((prev) => applyConfigToSession(prev, nextConfig, forceRefill));
    };

    return (
      <SetupView
        session={session}
        onApplySetup={handleApplySetup}
        onResetAllData={vi.fn()}
      />
    );
  }

  const utils = render(<Harness />);
  return {
    ...utils,
    getSession: () => latestSession,
  };
}

describe('SetupView safeguards against accidental data loss', () => {
  it('applies each preset directly to a fresh empty sheet', () => {
    for (const [label, expectedHeaders, expectedRow0] of [
      ['Preset: ID + Score', ['Student ID', 'Score'], ['2106001', '']],
      ['Preset: ID + Q1–Q4', ['Student ID', 'Q1', 'Q2', 'Q3', 'Q4'], ['2106001', '', '', '', '']],
      ['Preset: Last-Digits ID', ['Student ID', 'Score'], ['', '']],
    ] as const) {
      cleanup();
      const empty = createInitialSession();
      const { getSession } = renderSetupWithState(empty);

      fireEvent.click(screen.getByRole('button', { name: label }));
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      fireEvent.click(screen.getAllByRole('button', { name: /Start Fast Entry/i })[0]);

      expect(getSession().config.columns.map((c) => c.header)).toEqual([...expectedHeaders]);
      expect(getSession().rows[0]).toEqual([...expectedRow0]);
    }
  });

  it('confirms before applying presets on populated sheets, rejects cancel cleanly, and preserves compatible columns without blind positional guesses', () => {
    // Part A: Conflicting columns (Maths, Physics) must warn for all 3 presets and Cancel leaves data unchanged
    for (const presetLabel of [
      'Preset: ID + Score',
      'Preset: ID + Q1–Q4',
      'Preset: Last-Digits ID',
    ] as const) {
      cleanup();
      const populated = createInitialSession();
      populated.config.columns = [
        createDefaultColumn(0, { header: 'Maths', mode: 'standard' }),
        createDefaultColumn(1, { header: 'Physics', mode: 'standard' }),
      ];
      populated.rows = [
        ['90', '85'],
        ['78', '82'],
      ];
      populated.config.initialRowCount = 2;
      populated.setupCompleted = true;

      const { getSession } = renderSetupWithState(populated);

      fireEvent.click(screen.getByRole('button', { name: presetLabel }));
      const dialog = screen.getByRole('alertdialog');
      expect(dialog).toHaveTextContent('Maths (2 entries)');
      expect(dialog).toHaveTextContent('Physics (2 entries)');

      // Cancel must leave configuration and all entered values unchanged
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Apply & Resume Entry/i }));
      expect(getSession().config.columns.map((c) => c.header)).toEqual(['Maths', 'Physics']);
      expect(getSession().rows).toEqual([
        ['90', '85'],
        ['78', '82'],
      ]);
    }

    // Part B: Compatible columns (Student ID standard + Q1 + Extra) preserve compatible data and only drop unmapped column on Confirm
    cleanup();
    const mixed = createInitialSession();
    mixed.config.columns = [
      createDefaultColumn(0, { header: 'Student ID', mode: 'standard' }),
      createDefaultColumn(1, { header: 'Q1', mode: 'standard' }),
      createDefaultColumn(2, { header: 'Extra', mode: 'standard' }),
    ];
    mixed.rows = [
      ['0091', '18', 'keep-or-drop'],
      ['0092', '20', 'drop-me'],
    ];
    mixed.config.initialRowCount = 2;
    mixed.setupCompleted = true;

    const { getSession } = renderSetupWithState(mixed);
    fireEvent.click(screen.getByRole('button', { name: 'Preset: ID + Q1–Q4' }));

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Extra (2 entries)');
    expect(dialog).toHaveTextContent('Student ID');
    expect(dialog).toHaveTextContent('Q1');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply Preset' }));
    fireEvent.click(screen.getByRole('button', { name: /Apply & Resume Entry/i }));

    expect(getSession().config.columns.map((c) => c.header)).toEqual([
      'Student ID',
      'Q1',
      'Q2',
      'Q3',
      'Q4',
    ]);
    // Preserved imported/entered Student IDs ('0091', '0092') without overwriting them sequentially!
    expect(getSession().rows).toEqual([
      ['0091', '18', '', '', ''],
      ['0092', '20', '', '', ''],
    ]);
  });

  it('warns when reducing columns removes populated data, keeps data on Cancel, and removes empty columns without prompt', () => {
    const session = createInitialSession();
    // Columns: Student ID (seq), Part A (populated), Part B (empty), Total (empty)
    session.rows = [['2106001', '42', '', '']];
    session.setupCompleted = true;

    const { getSession } = renderSetupWithState(session);

    // Reducing 4 -> 3 drops empty 'Total' immediately with no warning
    fireEvent.click(screen.getByRole('button', { name: 'Decrease columns' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Number of Columns')).toHaveValue(3);

    // Reducing 3 -> 2 drops empty 'Part B' immediately
    fireEvent.click(screen.getByRole('button', { name: 'Decrease columns' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Number of Columns')).toHaveValue(2);

    // Reducing 2 -> 1 would drop populated 'Part A' -> MUST warn and require confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Decrease columns' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Confirm column removal' });
    expect(dialog).toHaveTextContent('Part A (1 entry)');

    // Cancel keeps Part A and its entered value '42'
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Number of Columns')).toHaveValue(2);

    // Try again and Confirm -> removes only Part A
    fireEvent.click(screen.getByRole('button', { name: 'Decrease columns' }));
    const confirmDialog = screen.getByRole('alertdialog', { name: 'Confirm column removal' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Remove Column' }));
    fireEvent.click(screen.getByRole('button', { name: /Apply & Resume Entry/i }));

    expect(getSession().config.columns.map((c) => c.header)).toEqual(['Student ID']);
    expect(getSession().rows).toEqual([['2106001']]);
  });

  it('explains mode changes on populated columns, cancels cleanly, and preserves values when confirmed', () => {
    const session = createInitialSession();
    session.config.columns = [
      createDefaultColumn(0, { header: 'Student ID', mode: 'standard' }),
      createDefaultColumn(1, { header: 'Score', mode: 'standard' }),
    ];
    session.rows = [
      ['00101', '88'],
      ['', '91'],
    ];
    session.config.initialRowCount = 2;
    session.setupCompleted = true;

    const { getSession } = renderSetupWithState(session);

    // Column 0: click Sequential -> must explain preservation & confirm
    const seqButtons = screen.getAllByRole('button', { name: 'Sequential' });
    fireEvent.click(seqButtons[0]);

    const dialog = screen.getByRole('alertdialog', {
      name: /Confirm mode change for Student ID/i,
    });
    expect(dialog).toHaveTextContent(/preserve its 1 existing value/i);
    expect(dialog).toHaveTextContent(/not be overwritten/i);

    // Cancel leaves mode as Standard
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    // Confirm mode change to Sequential -> preserves '00101' and fills blank row 2
    fireEvent.click(seqButtons[0]);
    fireEvent.click(
      within(
        screen.getByRole('alertdialog', { name: /Confirm mode change for Student ID/i })
      ).getByRole('button', { name: 'Apply Mode Change' })
    );
    fireEvent.click(screen.getByRole('button', { name: /Apply & Resume Entry/i }));

    expect(getSession().config.columns[0].mode).toBe('sequential');
    expect(getSession().rows).toEqual([
      ['00101', '88'],
      ['2106002', '91'],
    ]);

    // Now switch Student ID (sequential -> standard) and Score (standard -> suffix)
    fireEvent.click(screen.getAllByRole('button', { name: 'Standard' })[0]);
    const seqToStdDialog = screen.getByRole('alertdialog', {
      name: /Confirm mode change for Student ID/i,
    });
    expect(seqToStdDialog).toHaveTextContent(/editable entries/i);
    fireEvent.click(within(seqToStdDialog).getByRole('button', { name: 'Apply Mode Change' }));

    fireEvent.click(screen.getAllByRole('button', { name: 'Last Digits' })[1]);
    const stdToSuffixDialog = screen.getByRole('alertdialog', {
      name: /Confirm mode change for Score/i,
    });
    expect(stdToSuffixDialog).toHaveTextContent(/fixed prefix/i);
    fireEvent.click(within(stdToSuffixDialog).getByRole('button', { name: 'Apply Mode Change' }));

    fireEvent.click(screen.getByRole('button', { name: /Apply & Resume Entry/i }));
    expect(getSession().config.columns[0].mode).toBe('standard');
    expect(getSession().config.columns[1].mode).toBe('suffix');
    expect(getSession().rows).toEqual([
      ['00101', '88'],
      ['2106002', '91'],
    ]);
  });

  it('adds columns without altering existing data and moves values + config together when reordering', () => {
    const session = createInitialSession();
    session.rows = [['2106001', '10', '20', '30']];
    session.setupCompleted = true;

    const { getSession } = renderSetupWithState(session);

    // Add a column (+ button)
    fireEvent.click(screen.getByRole('button', { name: 'Increase columns' }));
    expect(screen.getByLabelText('Number of Columns')).toHaveValue(5);

    // Move 'Part B' up before 'Part A'
    fireEvent.click(screen.getByRole('button', { name: 'Move Part B up' }));

    fireEvent.click(screen.getByRole('button', { name: /Apply & Resume Entry/i }));
    expect(getSession().config.columns.map((c) => c.header)).toEqual([
      'Student ID',
      'Part B',
      'Part A',
      'Total',
      'Q4',
    ]);
    expect(getSession().rows[0]).toEqual(['2106001', '20', '10', '30', '']);
  });

  it('requires explicit confirmation before refilling sequential columns over existing values', () => {
    const session = createInitialSession();
    session.rows = [
      ['CUSTOM-1', '50', '', ''],
      ['CUSTOM-2', '60', '', ''],
    ];
    session.config.initialRowCount = 2;
    session.setupCompleted = true;

    const { getSession } = renderSetupWithState(session);

    const refillCheckbox = screen.getByRole('checkbox', {
      name: /Re-populate sequential columns from start number/i,
    });
    expect(refillCheckbox).not.toBeChecked();

    // Checking box opens confirmation and does NOT check or overwrite on Cancel
    fireEvent.click(refillCheckbox);
    const dialog = screen.getByRole('alertdialog', { name: 'Confirm sequential overwrite' });
    expect(dialog).toHaveTextContent('Student ID (2 entries)');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(refillCheckbox).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /Apply & Resume Entry/i }));
    expect(getSession().rows[0][0]).toBe('CUSTOM-1');
    expect(getSession().rows[1][0]).toBe('CUSTOM-2');

    // Now re-check and explicitly confirm overwrite
    fireEvent.click(refillCheckbox);
    fireEvent.click(
      within(
        screen.getByRole('alertdialog', { name: 'Confirm sequential overwrite' })
      ).getByRole('button', { name: 'Overwrite with Sequence' })
    );
    expect(refillCheckbox).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /Apply & Resume Entry/i }));
    expect(getSession().rows[0][0]).toBe('2106001');
    expect(getSession().rows[1][0]).toBe('2106002');
    expect(getSession().rows[0][1]).toBe('50');
  });

  it('highlights the active preset button cleanly, transfers highlight when switching presets, clears on manual edits, and restores when matching a preset', () => {
    const empty = createInitialSession();
    renderSetupWithState(empty);

    const presetGroup = screen.getByRole('group', { name: /Sheet column presets/i });
    const idScoreBtn = within(presetGroup).getByRole('button', { name: 'Preset: ID + Score' });
    const seqMultiBtn = within(presetGroup).getByRole('button', { name: 'Preset: ID + Q1–Q4' });
    const suffixBtn = within(presetGroup).getByRole('button', { name: 'Preset: Last-Digits ID' });

    // Default 4-col initial session matches no preset -> none highlighted
    expect(idScoreBtn).toHaveAttribute('aria-pressed', 'false');
    expect(seqMultiBtn).toHaveAttribute('aria-pressed', 'false');
    expect(suffixBtn).toHaveAttribute('aria-pressed', 'false');
    expect(idScoreBtn.className).not.toContain('text-blue-700');

    // Selecting Preset: ID + Score highlights only ID + Score with TopBar active styling
    fireEvent.click(idScoreBtn);
    expect(idScoreBtn).toHaveAttribute('aria-pressed', 'true');
    expect(idScoreBtn.className).toContain('bg-[var(--bg-surface)]');
    expect(idScoreBtn.className).toContain('text-blue-700');
    expect(seqMultiBtn).toHaveAttribute('aria-pressed', 'false');
    expect(suffixBtn).toHaveAttribute('aria-pressed', 'false');

    // Switching to Preset: ID + Q1–Q4 transfers highlight cleanly
    fireEvent.click(seqMultiBtn);
    expect(idScoreBtn).toHaveAttribute('aria-pressed', 'false');
    expect(seqMultiBtn).toHaveAttribute('aria-pressed', 'true');
    expect(seqMultiBtn.className).toContain('text-blue-700');
    expect(suffixBtn).toHaveAttribute('aria-pressed', 'false');

    // Switching to Preset: Last-Digits ID transfers highlight cleanly
    fireEvent.click(suffixBtn);
    expect(suffixBtn).toHaveAttribute('aria-pressed', 'true');
    expect(idScoreBtn).toHaveAttribute('aria-pressed', 'false');
    expect(seqMultiBtn).toHaveAttribute('aria-pressed', 'false');

    // Modifying a preset-controlled setting (e.g. Score header -> Marks) clears highlight
    const scoreHeaderInput = screen.getByDisplayValue('Score');
    fireEvent.change(scoreHeaderInput, { target: { value: 'Marks' } });
    expect(suffixBtn).toHaveAttribute('aria-pressed', 'false');
    expect(suffixBtn.className).not.toContain('text-blue-700');

    // Manually changing back to Score restores Last-Digits ID highlight
    fireEvent.change(scoreHeaderInput, { target: { value: 'Score' } });
    expect(suffixBtn).toHaveAttribute('aria-pressed', 'true');

    // Adding a 3rd column clears highlight; removing it back to 2 restores highlight
    fireEvent.click(screen.getByRole('button', { name: 'Increase columns' }));
    expect(suffixBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Decrease columns' }));
    expect(suffixBtn).toHaveAttribute('aria-pressed', 'true');
  });
});
