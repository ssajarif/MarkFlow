import { SheetConfig, SheetSession } from '../types';
import { cloneCalculation, recalculateSessionCalculatedColumns } from './calculations';

export const DEFAULT_MAX_HISTORY_STEPS = 100;
export const DEFAULT_COALESCE_WINDOW_MS = 1200;

export type HistoryEditKind = 'cell' | 'row_add' | 'config';

export interface SheetSnapshot {
  config: SheetConfig;
  rows: string[][];
  rowHeaders: string[];
  setupCompleted: boolean;
  activeRow: number;
  activeColId: string | null;
}

export interface HistoryEntry {
  kind: HistoryEditKind;
  label: string;
  cellKey?: string;
  timestamp: number;
  before: SheetSnapshot;
  after: SheetSnapshot;
}

export interface SheetHistoryState {
  past: HistoryEntry[];
  future: HistoryEntry[];
  canCoalesce: boolean;
}

export type WorkspaceHistoryMap = Record<string, SheetHistoryState>;

export interface RecordHistoryOptions {
  kind: HistoryEditKind;
  label: string;
  cellKey?: string;
  focusOverride?: { row: number; col: number };
  timestamp?: number;
  maxSteps?: number;
  coalesceWindowMs?: number;
}

export function createEmptySheetHistory(): SheetHistoryState {
  return {
    past: [],
    future: [],
    canCoalesce: false,
  };
}

function cloneConfig(config: SheetConfig): SheetConfig {
  return {
    ...config,
    columns: config.columns.map((c) => ({
      ...c,
      validation: c.validation
        ? {
            ...c.validation,
            allowedKeywords: [...(c.validation.allowedKeywords ?? [])],
            ...(c.validation.keywordValues
              ? { keywordValues: { ...c.validation.keywordValues } }
              : {}),
            ...(c.validation.keypadKeywords && c.validation.keypadKeywords.length > 0
              ? { keypadKeywords: [...c.validation.keypadKeywords] }
              : {}),
          }
        : undefined,
      calculation: cloneCalculation(c.calculation),
    })),
    customRowHeaders: [...config.customRowHeaders],
  };
}

export function captureSheetSnapshot(
  session: SheetSession,
  focusOverride?: { row: number; col: number }
): SheetSnapshot {
  const targetRow = focusOverride ? focusOverride.row : session.activeRow;
  const targetCol = focusOverride ? focusOverride.col : session.activeCol;
  const activeColId = session.config.columns[targetCol]?.id ?? null;
  return {
    config: cloneConfig(session.config),
    rows: session.rows.map((r) => [...r]),
    rowHeaders: [...session.rowHeaders],
    setupCompleted: session.setupCompleted,
    activeRow: Math.max(0, Math.min(Math.max(0, session.rows.length - 1), targetRow)),
    activeColId,
  };
}

export function areSnapshotsEqual(a: SheetSnapshot, b: SheetSnapshot): boolean {
  if (a.rows.length !== b.rows.length) return false;
  for (let r = 0; r < a.rows.length; r++) {
    const rowA = a.rows[r];
    const rowB = b.rows[r];
    if (rowA.length !== rowB.length) return false;
    for (let c = 0; c < rowA.length; c++) {
      if (rowA[c] !== rowB[c]) return false;
    }
  }
  if (a.rowHeaders.length !== b.rowHeaders.length) return false;
  for (let r = 0; r < a.rowHeaders.length; r++) {
    if (a.rowHeaders[r] !== b.rowHeaders[r]) return false;
  }
  return JSON.stringify(a.config) === JSON.stringify(b.config);
}

export function restoreSnapshotToSession(
  currentSession: SheetSession,
  snapshot: SheetSnapshot
): SheetSession {
  const config = cloneConfig(snapshot.config);
  const rows = snapshot.rows.map((r) => [...r]);
  const rowHeaders = [...snapshot.rowHeaders];
  const rowCount = Math.max(1, rows.length);
  const colCount = Math.max(1, config.columns.length);

  const clampedRow = Math.max(0, Math.min(rowCount - 1, snapshot.activeRow));
  let resolvedCol = 0;
  if (snapshot.activeColId) {
    const idxById = config.columns.findIndex((c) => c.id === snapshot.activeColId);
    if (idxById >= 0) {
      resolvedCol = idxById;
    } else {
      resolvedCol = Math.min(colCount - 1, currentSession.activeCol);
    }
  }

  return recalculateSessionCalculatedColumns({
    config,
    rows,
    rowHeaders,
    activeRow: clampedRow,
    activeCol: Math.max(0, Math.min(colCount - 1, resolvedCol)),
    updatedAt: Date.now(),
    setupCompleted: snapshot.setupCompleted,
    revision: (currentSession.revision ?? 0) + 1,
  });
}

export function recordSheetHistory(
  history: SheetHistoryState | undefined,
  beforeSession: SheetSession,
  afterSession: SheetSession,
  options: RecordHistoryOptions
): SheetHistoryState {
  const current = history ?? createEmptySheetHistory();
  const before = captureSheetSnapshot(beforeSession, options.focusOverride);
  const after = captureSheetSnapshot(afterSession, options.focusOverride);

  if (areSnapshotsEqual(before, after)) {
    return current;
  }

  const timestamp = options.timestamp ?? Date.now();
  const maxSteps = Math.max(1, options.maxSteps ?? DEFAULT_MAX_HISTORY_STEPS);
  const coalesceWindowMs = options.coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS;

  const lastEntry = current.past[current.past.length - 1];
  const canGroupWithLast =
    current.canCoalesce &&
    lastEntry !== undefined &&
    options.kind === 'cell' &&
    lastEntry.kind === 'cell' &&
    Boolean(options.cellKey) &&
    lastEntry.cellKey === options.cellKey &&
    timestamp - lastEntry.timestamp <= coalesceWindowMs;

  if (canGroupWithLast) {
    // If rapid typing reverted the cell back to its pre-edit value, collapse the entry cleanly
    if (areSnapshotsEqual(lastEntry.before, after)) {
      return {
        past: current.past.slice(0, -1),
        future: [],
        canCoalesce: false,
      };
    }

    const updatedLast: HistoryEntry = {
      ...lastEntry,
      timestamp,
      after,
    };
    const nextPast = [...current.past.slice(0, -1), updatedLast];
    return {
      past: nextPast,
      future: [],
      canCoalesce: true,
    };
  }

  const nextEntry: HistoryEntry = {
    kind: options.kind,
    label: options.label,
    cellKey: options.cellKey,
    timestamp,
    before,
    after,
  };

  const appended = [...current.past, nextEntry];
  const trimmedPast =
    appended.length > maxSteps ? appended.slice(appended.length - maxSteps) : appended;

  return {
    past: trimmedPast,
    future: [],
    canCoalesce: options.kind === 'cell' && Boolean(options.cellKey),
  };
}

export function undoSheetHistory(
  history: SheetHistoryState | undefined,
  currentSession: SheetSession
): { history: SheetHistoryState; session: SheetSession } | null {
  if (!history || history.past.length === 0) {
    return null;
  }
  const entry = history.past[history.past.length - 1];
  const nextSession = restoreSnapshotToSession(currentSession, entry.before);
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [entry, ...history.future].slice(0, DEFAULT_MAX_HISTORY_STEPS),
      canCoalesce: false,
    },
    session: nextSession,
  };
}

export function redoSheetHistory(
  history: SheetHistoryState | undefined,
  currentSession: SheetSession
): { history: SheetHistoryState; session: SheetSession } | null {
  if (!history || history.future.length === 0) {
    return null;
  }
  const [entry, ...restFuture] = history.future;
  const nextSession = restoreSnapshotToSession(currentSession, entry.after);
  return {
    history: {
      past: [...history.past, entry].slice(-DEFAULT_MAX_HISTORY_STEPS),
      future: restFuture,
      canCoalesce: false,
    },
    session: nextSession,
  };
}

export function getHistoryAvailability(history: SheetHistoryState | undefined): {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
} {
  if (!history) {
    return { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null };
  }
  const lastPast = history.past[history.past.length - 1];
  const nextFuture = history.future[0];
  return {
    canUndo: Boolean(lastPast),
    canRedo: Boolean(nextFuture),
    undoLabel: lastPast ? lastPast.label : null,
    redoLabel: nextFuture ? nextFuture.label : null,
  };
}
