import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COALESCE_WINDOW_MS,
  DEFAULT_MAX_HISTORY_STEPS,
  createEmptySheetHistory,
  getHistoryAvailability,
  recordSheetHistory,
  redoSheetHistory,
  undoSheetHistory,
} from '../history';
import {
  appendSessionRow,
  applyConfigToSession,
  createDefaultColumn,
  createInitialSession,
  updateSessionCellValue,
} from '../seqAndSuffix';
import { SheetSession } from '../../types';

function makeTestSession(): SheetSession {
  const s = createInitialSession();
  s.setupCompleted = true;
  s.config.initialRowCount = 2;
  s.config.columns = [
    createDefaultColumn(0, { id: 'col-id', header: 'Roll No', mode: 'standard' }),
    createDefaultColumn(1, { id: 'col-q1', header: 'Q1', mode: 'standard' }),
    createDefaultColumn(2, { id: 'col-q2', header: 'Q2', mode: 'standard' }),
  ];
  s.rows = [
    ['', '', ''],
    ['', '', ''],
  ];
  s.rowHeaders = ['SL No. 1', 'SL No. 2'];
  s.activeRow = 0;
  s.activeCol = 1;
  return s;
}

describe('history engine (Undo/Redo)', () => {
  it('groups rapid keystrokes in the same cell into a single undo step and preserves cursor identity', () => {
    const s0 = makeTestSession();
    const s1 = updateSessionCellValue(s0, 0, 1, '1');
    const s2 = updateSessionCellValue(s1, 0, 1, '18');
    const s3 = updateSessionCellValue(s2, 0, 1, '18.5');

    let hist = createEmptySheetHistory();
    hist = recordSheetHistory(hist, s0, s1, {
      kind: 'cell',
      label: 'Edit Q1 (Row 1)',
      cellKey: '0:col-q1',
      focusOverride: { row: 0, col: 1 },
      timestamp: 1000,
    });
    hist = recordSheetHistory(hist, s1, s2, {
      kind: 'cell',
      label: 'Edit Q1 (Row 1)',
      cellKey: '0:col-q1',
      focusOverride: { row: 0, col: 1 },
      timestamp: 1200,
    });
    hist = recordSheetHistory(hist, s2, s3, {
      kind: 'cell',
      label: 'Edit Q1 (Row 1)',
      cellKey: '0:col-q1',
      focusOverride: { row: 0, col: 1 },
      timestamp: 1500,
    });

    expect(hist.past).toHaveLength(1);
    expect(getHistoryAvailability(hist)).toEqual({
      canUndo: true,
      canRedo: false,
      undoLabel: 'Edit Q1 (Row 1)',
      redoLabel: null,
    });

    const undone = undoSheetHistory(hist, s3);
    expect(undone).not.toBeNull();
    expect(undone!.session.rows[0][1]).toBe('');
    expect(undone!.history.past).toHaveLength(0);
    expect(undone!.history.future).toHaveLength(1);
    expect(undone!.history.canCoalesce).toBe(false);

    const redone = redoSheetHistory(undone!.history, undone!.session);
    expect(redone).not.toBeNull();
    expect(redone!.session.rows[0][1]).toBe('18.5');
    expect(redone!.history.past).toHaveLength(1);
    expect(redone!.history.future).toHaveLength(0);
  });

  it('breaks coalescing when editing a different cell, after coalesce window, or after undo', () => {
    const s0 = makeTestSession();
    const s1 = updateSessionCellValue(s0, 0, 1, '10');
    const s2 = updateSessionCellValue(s1, 0, 1, '12'); // outside window
    const s3 = updateSessionCellValue(s2, 0, 2, '9'); // different cell

    let hist = createEmptySheetHistory();
    hist = recordSheetHistory(hist, s0, s1, {
      kind: 'cell',
      label: 'Edit Q1 (Row 1)',
      cellKey: '0:col-q1',
      focusOverride: { row: 0, col: 1 },
      timestamp: 1000,
    });
    hist = recordSheetHistory(hist, s1, s2, {
      kind: 'cell',
      label: 'Edit Q1 (Row 1)',
      cellKey: '0:col-q1',
      focusOverride: { row: 0, col: 1 },
      timestamp: 1000 + DEFAULT_COALESCE_WINDOW_MS + 100,
    });
    hist = recordSheetHistory(hist, s2, s3, {
      kind: 'cell',
      label: 'Edit Q2 (Row 1)',
      cellKey: '0:col-q2',
      focusOverride: { row: 0, col: 2 },
      timestamp: 3000,
    });

    expect(hist.past).toHaveLength(3);

    // Undo clears redo on new edit, and does not coalesce back onto old cell entry
    const u1 = undoSheetHistory(hist, s3)!;
    expect(u1.session.rows[0][2]).toBe('');
    const sNew = updateSessionCellValue(u1.session, 0, 1, '15');
    const hNew = recordSheetHistory(u1.history, u1.session, sNew, {
      kind: 'cell',
      label: 'Edit Q1 (Row 1)',
      cellKey: '0:col-q1',
      focusOverride: { row: 0, col: 1 },
      timestamp: 3100,
    });
    expect(hNew.future).toHaveLength(0);
    expect(hNew.past).toHaveLength(3);
  });

  it('collapses a coalesced edit step cleanly if rapid edits return to the initial value', () => {
    const s0 = makeTestSession();
    const s1 = updateSessionCellValue(s0, 0, 1, '5');
    const s2 = updateSessionCellValue(s1, 0, 1, '');

    let hist = createEmptySheetHistory();
    hist = recordSheetHistory(hist, s0, s1, {
      kind: 'cell',
      label: 'Edit Q1',
      cellKey: '0:col-q1',
      focusOverride: { row: 0, col: 1 },
      timestamp: 1000,
    });
    hist = recordSheetHistory(hist, s1, s2, {
      kind: 'cell',
      label: 'Edit Q1',
      cellKey: '0:col-q1',
      focusOverride: { row: 0, col: 1 },
      timestamp: 1200,
    });

    expect(hist.past).toHaveLength(0);
    expect(getHistoryAvailability(hist).canUndo).toBe(false);
  });

  it('preserves column identity and data alignment across configuration reorder and row addition', () => {
    const s0 = makeTestSession();
    const s1 = updateSessionCellValue(s0, 0, 1, '20'); // Q1 = 20
    const s2 = updateSessionCellValue(s1, 0, 2, '15'); // Q2 = 15

    // Reorder columns: [Q2, Roll No, Q1]
    const reorderedConfig = {
      ...s2.config,
      columns: [s2.config.columns[2], s2.config.columns[0], s2.config.columns[1]],
    };
    const s3 = applyConfigToSession({ ...s2, activeRow: 0, activeCol: 1 }, reorderedConfig, false);
    expect(s3.rows[0]).toEqual(['15', '', '20']);

    const s4 = appendSessionRow(s3, true);
    expect(s4.rows).toHaveLength(3);

    // Edit Q1 (now at col index 2!)
    const s5 = updateSessionCellValue(s4, 0, 2, '19');
    expect(s5.rows[0]).toEqual(['15', '', '19']);

    let hist = createEmptySheetHistory();
    hist = recordSheetHistory(hist, s2, s3, { kind: 'config', label: 'Update sheet setup' });
    hist = recordSheetHistory(hist, s3, s4, { kind: 'row_add', label: 'Add row' });
    hist = recordSheetHistory(hist, s4, s5, {
      kind: 'cell',
      label: 'Edit Q1 (Row 1)',
      cellKey: '0:col-q1',
      focusOverride: { row: 0, col: 2 },
    });

    // Undo cell edit in reordered sheet -> Q1 goes back to 20 at index 2 (not index 1!)
    const u1 = undoSheetHistory(hist, s5)!;
    expect(u1.session.rows[0]).toEqual(['15', '', '20']);
    expect(u1.session.activeCol).toBe(2);

    // Undo add row -> back to 2 rows
    const u2 = undoSheetHistory(u1.history, u1.session)!;
    expect(u2.session.rows).toHaveLength(2);

    // Undo column reorder -> columns restored in original order with Q1 at index 1 and Q2 at index 2
    const u3 = undoSheetHistory(u2.history, u2.session)!;
    expect(u3.session.config.columns.map((c) => c.id)).toEqual(['col-id', 'col-q1', 'col-q2']);
    expect(u3.session.rows[0]).toEqual(['', '20', '15']);
    expect(u3.session.activeCol).toBe(1);

    // Redo back through config reorder -> row add -> cell edit
    const r1 = redoSheetHistory(u3.history, u3.session)!;
    expect(r1.session.rows[0]).toEqual(['15', '', '20']);
    const r2 = redoSheetHistory(r1.history, r1.session)!;
    expect(r2.session.rows).toHaveLength(3);
    const r3 = redoSheetHistory(r2.history, r2.session)!;
    expect(r3.session.rows[0]).toEqual(['15', '', '19']);
  });

  it('caps recorded history length at the configured maximum', () => {
    expect(DEFAULT_MAX_HISTORY_STEPS).toBe(100);
    let current = makeTestSession();
    let hist = createEmptySheetHistory();

    for (let i = 1; i <= 15; i++) {
      const next = updateSessionCellValue(current, 0, 1, String(i));
      hist = recordSheetHistory(hist, current, next, {
        kind: 'cell',
        label: `Edit ${i}`,
        cellKey: '0:col-q1',
        timestamp: i * 5000, // outside coalesce window so each counts separately
        maxSteps: 10,
      });
      current = next;
    }

    expect(hist.past).toHaveLength(10);
    expect(hist.past[0].label).toBe('Edit 6');
    expect(hist.past[9].label).toBe('Edit 15');
  });
});
