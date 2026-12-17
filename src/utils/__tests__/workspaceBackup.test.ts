// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { DecryptedWorkspacePayload } from '../../types';
import { createDefaultColumn, createInitialSession } from '../seqAndSuffix';
import { DEFAULT_ECHO_SETTINGS, DEFAULT_SECURITY_SETTINGS } from '../storage';
import {
  buildWorkspaceBackupFile,
  downloadWorkspaceBackup,
  parseAndValidateWorkspaceBackup,
  serializeWorkspaceBackup,
  WORKSPACE_BACKUP_FORMAT,
  WORKSPACE_BACKUP_VERSION,
} from '../workspaceBackup';

function makeMultiSheetPayload(): DecryptedWorkspacePayload {
  const sheet1 = createInitialSession();
  sheet1.config.id = 'sheet-cs101';
  sheet1.config.name = 'CS101 Midterm';
  sheet1.config.rowHeaderMode = 'custom';
  sheet1.config.customRowHeaders = ['Hall A-1', 'Hall A-2'];
  sheet1.config.includeRowHeaderInExport = true;
  sheet1.config.columns = [
    createDefaultColumn(0, {
      id: 'col-id',
      header: 'Roll No',
      mode: 'suffix',
      suffixPrefix: '2026-',
      suffixDigits: 3,
      suffixZeroPad: true,
      autoAdvanceOnDigits: true,
    }),
    createDefaultColumn(1, {
      id: 'col-q1',
      header: 'Q1',
      mode: 'standard',
      validation: {
        enabled: true,
        min: '0',
        max: '50',
        integerOnly: false,
        blockInvalidAdvance: true,
        allowedKeywords: ['Absent', 'Expelled'],
      },
    }),
  ];
  sheet1.rows = [
    ['2026-001', '42.5'],
    ['2026-002', 'Absent'],
  ];
  sheet1.rowHeaders = ['Hall A-1', 'Hall A-2'];
  sheet1.activeRow = 1;
  sheet1.activeCol = 1;
  sheet1.setupCompleted = true;
  sheet1.revision = 5;

  const sheet2 = createInitialSession();
  sheet2.config.id = 'sheet-math202';
  sheet2.config.name = 'Math 202 Lab';
  sheet2.rows = [
    ['2106001', '18', '', '18'],
    ['2106002', '20', '25', '45'],
  ];
  sheet2.rowHeaders = ['SL No. 1', 'SL No. 2'];
  sheet2.setupCompleted = true;
  sheet2.revision = 2;

  return {
    v: 1,
    activeId: 'sheet-math202',
    sessions: [sheet1, sheet2],
    echoSettings: {
      displayMs: 1800,
      pauseMs: 600,
      includeSequential: true,
    },
    securitySettings: {
      inactivityTimeoutMs: 10 * 60 * 1000,
    },
  };
}

describe('workspaceBackup versioned format & validation', () => {
  it('backs up and restores multiple sheets with all configurations, values, row headers, and settings', () => {
    const original = makeMultiSheetPayload();
    const json = serializeWorkspaceBackup(original);

    const parsed = parseAndValidateWorkspaceBackup(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.summary.version).toBe(WORKSPACE_BACKUP_VERSION);
    expect(parsed.summary.sheetCount).toBe(2);
    expect(parsed.summary.totalRows).toBe(4);
    expect(parsed.summary.totalEnteredCells).toBe(9);
    expect(parsed.summary.sheets.map((s) => s.name)).toEqual([
      'CS101 Midterm',
      'Math 202 Lab',
    ]);

    expect(parsed.payload.activeId).toBe('sheet-math202');
    expect(parsed.payload.echoSettings).toEqual(original.echoSettings);
    expect(parsed.payload.securitySettings).toEqual(original.securitySettings);

    const [restored1, restored2] = parsed.payload.sessions;
    expect(restored1.config).toEqual(original.sessions[0].config);
    expect(restored1.rows).toEqual(original.sessions[0].rows);
    expect(restored1.rowHeaders).toEqual(['Hall A-1', 'Hall A-2']);
    expect(restored1.activeRow).toBe(1);
    expect(restored1.activeCol).toBe(1);
    expect(restored1.revision).toBe(5);

    expect(restored2.rows).toEqual(original.sessions[1].rows);
    expect(restored2.rows[0][2]).toBe('');
  });

  it('emits MarkFlow branding and filename prefix while preserving format identifier and version', () => {
    const original = makeMultiSheetPayload();
    const built = buildWorkspaceBackupFile(original);
    expect(built.app).toBe('MarkFlow');
    expect(built.format).toBe('marks-entry-workspace-backup');
    expect(built.version).toBe(1);

    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    try {
      const filename = downloadWorkspaceBackup(original);
      expect(filename).toMatch(/^markflow-workspace-\d{4}-\d{2}-\d{2}_\d{4}\.marks-backup\.json$/);
    } finally {
      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
      anchorClickSpy.mockRestore();
    }
  });

  it('restores previously exported legacy Marks Entry backups seamlessly', () => {
    const original = makeMultiSheetPayload();
    const legacyBackupJson = JSON.stringify({
      format: WORKSPACE_BACKUP_FORMAT,
      version: WORKSPACE_BACKUP_VERSION,
      exportedAt: '2026-01-15T10:30:00.000Z',
      app: 'Marks Entry',
      workspace: original,
    });

    const parsed = parseAndValidateWorkspaceBackup(legacyBackupJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.summary.version).toBe(1);
    expect(parsed.summary.sheetCount).toBe(2);
    expect(parsed.summary.totalEnteredCells).toBe(9);
    expect(parsed.payload.activeId).toBe(original.activeId);
    expect(parsed.payload.sessions[0].config.name).toBe('CS101 Midterm');
    expect(parsed.payload.sessions[0].rows).toEqual(original.sessions[0].rows);
    expect(parsed.payload.sessions[1].rows).toEqual(original.sessions[1].rows);
  });

  it('rejects malformed JSON cleanly', () => {
    const res = parseAndValidateWorkspaceBackup('{ not valid json');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/not valid JSON/i);
    }
  });

  it('rejects unsupported backup versions (e.g. v2 or v0)', () => {
    const payload = makeMultiSheetPayload();
    const validObj = buildWorkspaceBackupFile(payload);

    const futureBackup = JSON.stringify({ ...validObj, version: 2 });
    const resFuture = parseAndValidateWorkspaceBackup(futureBackup);
    expect(resFuture.ok).toBe(false);
    if (!resFuture.ok) {
      expect(resFuture.error).toMatch(/Unsupported workspace backup version \(v2\)/i);
    }

    const zeroBackup = JSON.stringify({ ...validObj, version: 0 });
    const resZero = parseAndValidateWorkspaceBackup(zeroBackup);
    expect(resZero.ok).toBe(false);
    if (!resZero.ok) {
      expect(resZero.error).toMatch(/Unsupported workspace backup version \(v0\)/i);
    }
  });

  it('rejects unrelated JSON formats and structurally invalid sheet data', () => {
    const wrongFormat = parseAndValidateWorkspaceBackup(
      JSON.stringify({ format: 'other-app', version: 1, workspace: {} })
    );
    expect(wrongFormat.ok).toBe(false);
    if (!wrongFormat.ok) {
      expect(wrongFormat.error).toMatch(/Unrecognized backup file format/i);
    }

    const brokenRows = parseAndValidateWorkspaceBackup(
      JSON.stringify({
        format: WORKSPACE_BACKUP_FORMAT,
        version: WORKSPACE_BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        app: 'Marks Entry',
        workspace: {
          v: 1,
          activeId: 's1',
          echoSettings: DEFAULT_ECHO_SETTINGS,
          securitySettings: DEFAULT_SECURITY_SETTINGS,
          sessions: [
            {
              config: { id: 's1', name: 'Bad', columns: [{ header: 'Q1', mode: 'standard' }] },
              rows: 'not-an-array',
            },
          ],
        },
      })
    );
    expect(brokenRows.ok).toBe(false);
    if (!brokenRows.ok) {
      expect(brokenRows.error).toMatch(/invalid or missing rows/i);
    }
  });
});
