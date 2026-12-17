import {
  DecryptedWorkspacePayload,
  EchoSettings,
  SheetSession,
  WorkspaceSecuritySettings,
} from '../types';
import { cloneCalculation } from './calculations';
import { VaultCorruptedError } from './crypto';
import { sanitizeWorkspacePayload } from './storage';

// Historical format identifier intentionally preserved so all prior Marks Entry backups remain restorable.
export const WORKSPACE_BACKUP_FORMAT = 'marks-entry-workspace-backup' as const;
export const WORKSPACE_BACKUP_VERSION = 1 as const;
export const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024; // 25 MB safety cap

export interface WorkspaceBackupFileV1 {
  format: typeof WORKSPACE_BACKUP_FORMAT;
  version: typeof WORKSPACE_BACKUP_VERSION;
  exportedAt: string;
  app: 'MarkFlow' | 'Marks Entry';
  workspace: DecryptedWorkspacePayload;
}

export interface WorkspaceBackupSheetSummary {
  id: string;
  name: string;
  rowCount: number;
  columnCount: number;
  enteredCellCount: number;
  setupCompleted: boolean;
}

export interface WorkspaceBackupSummary {
  version: number;
  exportedAt: string | null;
  sheetCount: number;
  totalRows: number;
  totalEnteredCells: number;
  sheets: WorkspaceBackupSheetSummary[];
  echoSettings: EchoSettings;
  securitySettings: WorkspaceSecuritySettings;
}

export type WorkspaceBackupParseResult =
  | {
      ok: true;
      summary: WorkspaceBackupSummary;
      payload: DecryptedWorkspacePayload;
    }
  | {
      ok: false;
      error: string;
    };

function cloneSessions(sessions: SheetSession[]): SheetSession[] {
  return sessions.map((s) => ({
    ...s,
    config: {
      ...s.config,
      columns: s.config.columns.map((c) => ({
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
      customRowHeaders: [...s.config.customRowHeaders],
    },
    rows: s.rows.map((r) => [...r]),
    rowHeaders: [...s.rowHeaders],
  }));
}

export function countEnteredCellsInSession(session: SheetSession): number {
  return session.rows.reduce((sum, row) => {
    return (
      sum +
      row.reduce((rowSum, val, cIdx) => {
        const mode = session.config.columns[cIdx]?.mode;
        if (mode === 'sequential' || mode === 'calculated') return rowSum;
        return String(val ?? '').trim() !== '' ? rowSum + 1 : rowSum;
      }, 0)
    );
  }, 0);
}

export function summarizeWorkspacePayload(
  payload: Pick<
    DecryptedWorkspacePayload,
    'sessions' | 'echoSettings' | 'securitySettings'
  >,
  version: number = WORKSPACE_BACKUP_VERSION,
  exportedAt: string | null = null
): WorkspaceBackupSummary {
  const sheets: WorkspaceBackupSheetSummary[] = payload.sessions.map((s) => ({
    id: s.config.id,
    name: s.config.name,
    rowCount: s.rows.length,
    columnCount: s.config.columns.length,
    enteredCellCount: countEnteredCellsInSession(s),
    setupCompleted: s.setupCompleted,
  }));

  return {
    version,
    exportedAt,
    sheetCount: sheets.length,
    totalRows: sheets.reduce((sum, s) => sum + s.rowCount, 0),
    totalEnteredCells: sheets.reduce((sum, s) => sum + s.enteredCellCount, 0),
    sheets,
    echoSettings: { ...payload.echoSettings },
    securitySettings: { ...payload.securitySettings },
  };
}

export function buildWorkspaceBackupFile(
  payload: DecryptedWorkspacePayload
): WorkspaceBackupFileV1 {
  return {
    format: WORKSPACE_BACKUP_FORMAT,
    version: WORKSPACE_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    app: 'MarkFlow',
    workspace: {
      v: 1,
      activeId: payload.activeId,
      sessions: cloneSessions(payload.sessions),
      echoSettings: { ...payload.echoSettings },
      securitySettings: { ...payload.securitySettings },
    },
  };
}

export function serializeWorkspaceBackup(payload: DecryptedWorkspacePayload): string {
  return JSON.stringify(buildWorkspaceBackupFile(payload), null, 2);
}

function formatBackupFilename(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(
    date.getHours()
  )}${pad(date.getMinutes())}`;
  return `markflow-workspace-${stamp}.marks-backup.json`;
}

export function downloadWorkspaceBackup(payload: DecryptedWorkspacePayload): string {
  const json = serializeWorkspaceBackup(payload);
  const filename = formatBackupFilename();
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return filename;
}

export function parseAndValidateWorkspaceBackup(
  rawText: string
): WorkspaceBackupParseResult {
  if (!rawText || !rawText.trim()) {
    return { ok: false, error: 'The selected backup file is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error:
        'The selected file is not valid JSON. Choose a MarkFlow workspace backup (.marks-backup.json or .json).',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Invalid backup structure: expected a workspace backup object.',
    };
  }

  const root = parsed as Record<string, unknown>;
  if (root.format !== WORKSPACE_BACKUP_FORMAT) {
    return {
      ok: false,
      error:
        'Unrecognized backup file format. Only MarkFlow workspace backup files can be restored here (for spreadsheets, use Import CSV / Excel).',
    };
  }

  if (typeof root.version !== 'number' || !Number.isInteger(root.version)) {
    return {
      ok: false,
      error: 'Backup file is missing a valid version number.',
    };
  }

  if (root.version !== WORKSPACE_BACKUP_VERSION) {
    return {
      ok: false,
      error: `Unsupported workspace backup version (v${root.version}). This application supports backup format v${WORKSPACE_BACKUP_VERSION}.`,
    };
  }

  if (!root.workspace || typeof root.workspace !== 'object' || Array.isArray(root.workspace)) {
    return {
      ok: false,
      error: 'Backup file is missing its workspace payload.',
    };
  }

  const workspaceObj = root.workspace as Record<string, unknown>;
  if (workspaceObj.v !== 1) {
    return {
      ok: false,
      error: `Unsupported internal workspace payload version (${String(workspaceObj.v)}).`,
    };
  }

  if (
    root.exportedAt !== undefined &&
    (typeof root.exportedAt !== 'string' || Number.isNaN(Date.parse(root.exportedAt)))
  ) {
    return {
      ok: false,
      error: 'Backup file has an invalid exportedAt timestamp.',
    };
  }

  try {
    const validatedPayload = sanitizeWorkspacePayload(root.workspace, {
      allowLegacyDefaults: false,
    });
    const summary = summarizeWorkspacePayload(
      validatedPayload,
      root.version,
      typeof root.exportedAt === 'string' ? root.exportedAt : null
    );
    return {
      ok: true,
      summary,
      payload: validatedPayload,
    };
  } catch (err) {
    if (err instanceof VaultCorruptedError) {
      return { ok: false, error: `Backup validation failed: ${err.message}` };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Backup file failed structural validation.',
    };
  }
}

export async function readBackupFileText(file: File): Promise<string> {
  if (file.size === 0) {
    throw new Error('The selected backup file is empty (0 bytes).');
  }
  if (file.size > MAX_BACKUP_FILE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    throw new Error(
      `Backup file is too large (${sizeMb} MB). Maximum supported backup file size is 25 MB.`
    );
  }
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Could not read the selected backup file.'));
    reader.readAsText(file);
  });
}
