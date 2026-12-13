import {
  ColumnConfig,
  ColumnMode,
  DecryptedWorkspacePayload,
  EchoSettings,
  EncryptedWorkspaceEnvelope,
  SheetConfig,
  SheetSession,
  StorageCleanupResult,
  ThemeMode,
  VaultInspectionResult,
  WorkspaceSecuritySettings,
} from '../types';
import { validateEnvelope, VaultCorruptedError } from './crypto';
import {
  buildRowHeaders,
  createDefaultColumn,
  createInitialSession,
  makeId,
} from './seqAndSuffix';

export const VAULT_SLOT_A_KEY = 'marks_entry_vault_a_v1';
export const VAULT_SLOT_B_KEY = 'marks_entry_vault_b_v1';
export const VAULT_PTR_KEY = 'marks_entry_vault_ptr_v1';

export const LEGACY_SESSIONS_KEY = 'scriptentry_sessions_v1';
export const LEGACY_ACTIVE_ID_KEY = 'scriptentry_active_id_v1';
export const LEGACY_ECHO_KEY = 'scriptentry_echo_v1';

const THEME_KEY = 'scriptentry_theme';

export const LEGACY_KEYS = [
  LEGACY_SESSIONS_KEY,
  LEGACY_ACTIVE_ID_KEY,
  LEGACY_ECHO_KEY,
] as const;

export const ALL_WORKSPACE_STORAGE_KEYS = [
  VAULT_SLOT_A_KEY,
  VAULT_SLOT_B_KEY,
  VAULT_PTR_KEY,
  ...LEGACY_KEYS,
] as const;

export const DEFAULT_ECHO_SETTINGS: EchoSettings = {
  displayMs: 1200,
  pauseMs: 400,
  includeSequential: false,
};

export const DEFAULT_SECURITY_SETTINGS: WorkspaceSecuritySettings = {
  inactivityTimeoutMs: 5 * 60 * 1000, // 5 minutes
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getSlotKey(slot: 'a' | 'b'): string {
  return slot === 'a' ? VAULT_SLOT_A_KEY : VAULT_SLOT_B_KEY;
}

export function sanitizeEchoSettings(raw: unknown): EchoSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ECHO_SETTINGS };
  }
  const parsed = raw as Partial<EchoSettings>;
  return {
    displayMs:
      typeof parsed.displayMs === 'number' &&
      Number.isFinite(parsed.displayMs) &&
      parsed.displayMs >= 200 &&
      parsed.displayMs <= 10000
        ? parsed.displayMs
        : DEFAULT_ECHO_SETTINGS.displayMs,
    pauseMs:
      typeof parsed.pauseMs === 'number' &&
      Number.isFinite(parsed.pauseMs) &&
      parsed.pauseMs >= 0 &&
      parsed.pauseMs <= 10000
        ? parsed.pauseMs
        : DEFAULT_ECHO_SETTINGS.pauseMs,
    includeSequential:
      typeof parsed.includeSequential === 'boolean'
        ? parsed.includeSequential
        : DEFAULT_ECHO_SETTINGS.includeSequential,
  };
}

export function sanitizeSecuritySettings(raw: unknown): WorkspaceSecuritySettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SECURITY_SETTINGS };
  }
  const parsed = raw as Partial<WorkspaceSecuritySettings>;
  const val = parsed.inactivityTimeoutMs;
  if (val === 0) {
    return { inactivityTimeoutMs: 0 };
  }
  if (typeof val === 'number' && Number.isFinite(val) && val >= 60_000 && val <= 24 * 60 * 60 * 1000) {
    return { inactivityTimeoutMs: Math.round(val) };
  }
  return { ...DEFAULT_SECURITY_SETTINGS };
}

function sanitizeColumn(raw: unknown, idx: number): ColumnConfig {
  const fallback = createDefaultColumn(idx);
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<ColumnConfig>;
  const mode: ColumnMode =
    obj.mode === 'sequential' || obj.mode === 'suffix' || obj.mode === 'standard'
      ? obj.mode
      : 'standard';

  const rawValidation = obj.validation;
  const validation = rawValidation
    ? {
        enabled: Boolean(rawValidation.enabled),
        min: typeof rawValidation.min === 'string' ? rawValidation.min : '',
        max: typeof rawValidation.max === 'string' ? rawValidation.max : '',
        integerOnly: Boolean(rawValidation.integerOnly),
        blockInvalidAdvance:
          typeof rawValidation.blockInvalidAdvance === 'boolean'
            ? rawValidation.blockInvalidAdvance
            : true,
        allowedKeywords: Array.isArray(rawValidation.allowedKeywords)
          ? rawValidation.allowedKeywords.map((k) => String(k ?? '').trim()).filter(Boolean)
          : [],
      }
    : fallback.validation;

  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : fallback.id,
    header: typeof obj.header === 'string' ? obj.header : fallback.header,
    mode,
    seqPrefix: typeof obj.seqPrefix === 'string' ? obj.seqPrefix : fallback.seqPrefix,
    seqStart:
      typeof obj.seqStart === 'number' && Number.isFinite(obj.seqStart)
        ? obj.seqStart
        : fallback.seqStart,
    seqStep:
      typeof obj.seqStep === 'number' && Number.isFinite(obj.seqStep)
        ? obj.seqStep
        : fallback.seqStep,
    seqPadLength:
      typeof obj.seqPadLength === 'number' && Number.isFinite(obj.seqPadLength)
        ? Math.max(0, Math.min(12, Math.trunc(obj.seqPadLength)))
        : fallback.seqPadLength,
    suffixPrefix: typeof obj.suffixPrefix === 'string' ? obj.suffixPrefix : fallback.suffixPrefix,
    suffixDigits:
      typeof obj.suffixDigits === 'number' && Number.isFinite(obj.suffixDigits)
        ? Math.max(1, Math.min(10, Math.trunc(obj.suffixDigits)))
        : fallback.suffixDigits,
    suffixZeroPad:
      typeof obj.suffixZeroPad === 'boolean' ? obj.suffixZeroPad : fallback.suffixZeroPad,
    autoAdvanceOnDigits:
      typeof obj.autoAdvanceOnDigits === 'boolean'
        ? obj.autoAdvanceOnDigits
        : fallback.autoAdvanceOnDigits,
    validation,
  };
}

export function sanitizeSession(raw: unknown): SheetSession {
  const fallback = createInitialSession();
  if (!raw || typeof raw !== 'object') {
    return fallback;
  }

  const obj = raw as Partial<SheetSession>;
  const rawCfg = (obj.config ?? {}) as Partial<SheetConfig>;
  // Preserve all imported/configured columns without arbitrary truncation
  const rawCols = Array.isArray(rawCfg.columns) ? rawCfg.columns : [];
  const columns =
    rawCols.length > 0 ? rawCols.map((c, idx) => sanitizeColumn(c, idx)) : fallback.config.columns;

  const colCount = columns.length;
  const rawRows = Array.isArray(obj.rows) ? obj.rows : [];
  const normalizedRows: string[][] =
    rawRows.length > 0
      ? rawRows.map((row) =>
          Array.isArray(row)
            ? Array.from({ length: colCount }, (_, c) => String(row[c] ?? ''))
            : Array.from({ length: colCount }, () => '')
        )
      : [Array.from({ length: colCount }, () => '')];

  const rowCount = normalizedRows.length;
  const config: SheetConfig = {
    id: typeof rawCfg.id === 'string' && rawCfg.id ? rawCfg.id : makeId(),
    name: typeof rawCfg.name === 'string' && rawCfg.name.trim() ? rawCfg.name : 'Exam Script Batch',
    columns,
    initialRowCount:
      typeof rawCfg.initialRowCount === 'number' && Number.isFinite(rawCfg.initialRowCount)
        ? Math.max(1, Math.trunc(rawCfg.initialRowCount))
        : rowCount,
    rowHeaderMode: rawCfg.rowHeaderMode === 'custom' ? 'custom' : 'auto',
    rowHeaderPrefix:
      typeof rawCfg.rowHeaderPrefix === 'string' ? rawCfg.rowHeaderPrefix : 'SL No.',
    customRowHeaders: Array.isArray(rawCfg.customRowHeaders)
      ? rawCfg.customRowHeaders.map((h) => String(h ?? ''))
      : [],
    includeRowHeaderInExport: Boolean(rawCfg.includeRowHeaderInExport),
    skipSequentialInEntry:
      typeof rawCfg.skipSequentialInEntry === 'boolean' ? rawCfg.skipSequentialInEntry : true,
  };

  const generatedHeaders = buildRowHeaders(config, rowCount);
  const rawRowHeaders = Array.isArray(obj.rowHeaders) ? obj.rowHeaders : [];
  const rowHeaders = Array.from({ length: rowCount }, (_, r) => {
    const h = rawRowHeaders[r];
    return typeof h === 'string' && h.trim() !== '' ? h : generatedHeaders[r];
  });

  const activeRow =
    typeof obj.activeRow === 'number' && Number.isFinite(obj.activeRow)
      ? Math.max(0, Math.min(rowCount - 1, Math.trunc(obj.activeRow)))
      : 0;
  const activeCol =
    typeof obj.activeCol === 'number' && Number.isFinite(obj.activeCol)
      ? Math.max(0, Math.min(colCount - 1, Math.trunc(obj.activeCol)))
      : 0;

  return {
    config,
    rows: normalizedRows,
    rowHeaders,
    activeRow,
    activeCol,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : Date.now(),
    setupCompleted: Boolean(obj.setupCompleted),
    revision:
      typeof obj.revision === 'number' && Number.isFinite(obj.revision) && obj.revision >= 0
        ? Math.trunc(obj.revision)
        : 0,
  };
}

export function sanitizeWorkspacePayload(raw: unknown): DecryptedWorkspacePayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new VaultCorruptedError('Decrypted workspace payload is not an object.');
  }
  const obj = raw as Partial<DecryptedWorkspacePayload>;
  if (!Array.isArray(obj.sessions) || obj.sessions.length === 0) {
    throw new VaultCorruptedError('Decrypted workspace contains no valid sheets.');
  }

  const sessions = obj.sessions.map((s) => sanitizeSession(s));
  const activeId =
    typeof obj.activeId === 'string' && sessions.some((s) => s.config.id === obj.activeId)
      ? obj.activeId
      : sessions[0].config.id;

  return {
    v: 1,
    sessions,
    activeId,
    echoSettings: sanitizeEchoSettings(obj.echoSettings),
    securitySettings: sanitizeSecuritySettings(obj.securitySettings),
  };
}

export function parseDecryptedWorkspacePayload(plaintextJson: string): DecryptedWorkspacePayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintextJson);
  } catch {
    throw new VaultCorruptedError('Decrypted workspace JSON could not be parsed.');
  }
  return sanitizeWorkspacePayload(parsed);
}

export function readAndValidateSlotEnvelope(
  storage: StorageLike,
  slot: 'a' | 'b'
): EncryptedWorkspaceEnvelope | null {
  try {
    const raw = storage.getItem(getSlotKey(slot));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const validated = validateEnvelope(parsed);
    return validated.valid ? validated.envelope : null;
  } catch {
    return null;
  }
}

function isUntouchedDefaultLegacy(rawSessions: unknown): boolean {
  if (!Array.isArray(rawSessions) || rawSessions.length !== 1) return false;
  const first = rawSessions[0] as Partial<SheetSession> | undefined;
  if (!first || first.setupCompleted) return false;
  const cols = first.config?.columns ?? [];
  const rows = first.rows ?? [];
  const hasAnyEntered = rows.some(
    (row) =>
      Array.isArray(row) &&
      row.some((val, cIdx) => {
        if (cols[cIdx]?.mode === 'sequential') return false;
        return String(val ?? '').trim() !== '';
      })
  );
  return !hasAnyEntered;
}

function removeAndVerifyKeys(
  storage: StorageLike | null,
  keys: readonly string[],
  label: string
): StorageCleanupResult {
  if (!storage) {
    return {
      ok: false,
      remainingKeys: [...keys],
      error: `Browser storage is unavailable; could not remove ${label}.`,
    };
  }

  const errors: string[] = [];
  for (const key of keys) {
    try {
      storage.removeItem(key);
    } catch (err) {
      errors.push(
        err instanceof Error ? `${key}: ${err.message}` : `${key}: removal failed`
      );
    }
  }

  const remainingKeys: string[] = [];
  for (const key of keys) {
    try {
      if (storage.getItem(key) !== null) {
        remainingKeys.push(key);
      }
    } catch (err) {
      remainingKeys.push(key);
      errors.push(
        err instanceof Error ? `${key}: ${err.message}` : `${key}: verification failed`
      );
    }
  }

  if (remainingKeys.length > 0 || errors.length > 0) {
    return {
      ok: false,
      remainingKeys,
      error:
        remainingKeys.length > 0
          ? `Could not verify removal of ${label} (${remainingKeys.join(', ')}).`
          : `Storage error while verifying cleanup of ${label}: ${errors.join('; ')}`,
    };
  }

  return { ok: true, remainingKeys: [] };
}

export function clearLegacyPlaintextStorage(
  storage: StorageLike | null = getBrowserStorage()
): StorageCleanupResult {
  return removeAndVerifyKeys(storage, LEGACY_KEYS, 'legacy plaintext keys');
}

export function clearWorkspaceStorage(
  storage: StorageLike | null = getBrowserStorage()
): StorageCleanupResult {
  return removeAndVerifyKeys(
    storage,
    ALL_WORKSPACE_STORAGE_KEYS,
    'encrypted vault and legacy workspace keys'
  );
}

export function inspectStoredWorkspace(
  storage: StorageLike | null = getBrowserStorage()
): VaultInspectionResult {
  if (!storage) {
    return { status: 'none', envelope: null };
  }

  let hasAnyVaultEntry = false;
  let ptr: string | null = null;
  try {
    const rawA = storage.getItem(VAULT_SLOT_A_KEY);
    const rawB = storage.getItem(VAULT_SLOT_B_KEY);
    ptr = storage.getItem(VAULT_PTR_KEY);
    hasAnyVaultEntry = Boolean(rawA || rawB || ptr);
  } catch {
    return {
      status: 'corrupted',
      envelope: null,
      corruptedReason: 'Browser storage could not be accessed safely.',
    };
  }

  if (hasAnyVaultEntry) {
    const primarySlot: 'a' | 'b' = ptr === 'b' ? 'b' : 'a';
    const backupSlot: 'a' | 'b' = primarySlot === 'a' ? 'b' : 'a';

    const primaryEnv = readAndValidateSlotEnvelope(storage, primarySlot);
    if (primaryEnv) {
      return { status: 'locked', envelope: primaryEnv };
    }

    const backupEnv = readAndValidateSlotEnvelope(storage, backupSlot);
    if (backupEnv) {
      try {
        storage.setItem(VAULT_PTR_KEY, backupSlot);
      } catch {
        // Pointer repair is best-effort; recovery still works from backupEnv
      }
      return { status: 'locked', envelope: backupEnv };
    }

    return {
      status: 'corrupted',
      envelope: null,
      corruptedReason:
        'An encrypted workspace was found, but its envelope is corrupted or unreadable.',
    };
  }

  // Check for pre-encryption legacy localStorage data
  try {
    const legacyRaw = storage.getItem(LEGACY_SESSIONS_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        if (isUntouchedDefaultLegacy(parsed)) {
          const clean = clearLegacyPlaintextStorage(storage);
          if (!clean.ok) {
            return { status: 'legacy_migration', envelope: null };
          }
          return { status: 'none', envelope: null };
        }
        return { status: 'legacy_migration', envelope: null };
      }
      clearLegacyPlaintextStorage(storage);
    }
  } catch {
    return {
      status: 'corrupted',
      envelope: null,
      corruptedReason: 'Legacy saved workspace data is corrupted and cannot be parsed.',
    };
  }

  return { status: 'none', envelope: null };
}

export function readAndValidateLegacyWorkspace(
  storage: StorageLike | null = getBrowserStorage()
): DecryptedWorkspacePayload {
  if (!storage) {
    throw new VaultCorruptedError('Browser storage is unavailable.');
  }
  const rawSessionsStr = storage.getItem(LEGACY_SESSIONS_KEY);
  if (!rawSessionsStr) {
    throw new VaultCorruptedError('Legacy workspace data is no longer present.');
  }

  let parsedSessions: unknown;
  try {
    parsedSessions = JSON.parse(rawSessionsStr);
  } catch {
    throw new VaultCorruptedError('Legacy workspace JSON is invalid.');
  }

  if (!Array.isArray(parsedSessions) || parsedSessions.length === 0) {
    throw new VaultCorruptedError('Legacy workspace contains no sheets.');
  }

  const sessions = parsedSessions.map((s) => sanitizeSession(s));
  const savedActiveId = storage.getItem(LEGACY_ACTIVE_ID_KEY);
  const activeId =
    savedActiveId && sessions.some((s) => s.config.id === savedActiveId)
      ? savedActiveId
      : sessions[0].config.id;

  let echoSettings = { ...DEFAULT_ECHO_SETTINGS };
  try {
    const rawEcho = storage.getItem(LEGACY_ECHO_KEY);
    if (rawEcho) {
      echoSettings = sanitizeEchoSettings(JSON.parse(rawEcho));
    }
  } catch {
    echoSettings = { ...DEFAULT_ECHO_SETTINGS };
  }

  return {
    v: 1,
    sessions,
    activeId,
    echoSettings,
    securitySettings: { ...DEFAULT_SECURITY_SETTINGS },
  };
}

export function writeSlotAndVerify(
  slot: 'a' | 'b',
  envelope: EncryptedWorkspaceEnvelope,
  storage: StorageLike | null = getBrowserStorage(),
  updatePointer = true
): { ok: true; envelope: EncryptedWorkspaceEnvelope } | { ok: false; error: string } {
  const validated = validateEnvelope(envelope);
  if (!validated.valid) {
    return { ok: false, error: `Refused to save invalid encrypted envelope: ${validated.reason}` };
  }
  if (!storage) {
    return {
      ok: false,
      error: 'Browser localStorage is unavailable. Export your sheets manually before closing.',
    };
  }

  const slotKey = getSlotKey(slot);
  const serialized = JSON.stringify(validated.envelope);

  try {
    storage.setItem(slotKey, serialized);
    if (storage.getItem(slotKey) !== serialized) {
      return {
        ok: false,
        error: 'Storage verification failed after writing encrypted slot.',
      };
    }

    const readEnv = readAndValidateSlotEnvelope(storage, slot);
    if (!readEnv || readEnv.ct !== validated.envelope.ct || readEnv.iv !== validated.envelope.iv) {
      return {
        ok: false,
        error: 'Encrypted envelope validation failed on readback.',
      };
    }

    if (updatePointer) {
      storage.setItem(VAULT_PTR_KEY, slot);
      if (storage.getItem(VAULT_PTR_KEY) !== slot) {
        return {
          ok: false,
          error: 'Could not update active vault pointer after writing slot.',
        };
      }
    }

    return { ok: true, envelope: readEnv };
  } catch {
    return {
      ok: false,
      error:
        'Could not save encrypted workspace (storage full or blocked). Previous valid recovery snapshot was preserved — export a backup.',
    };
  }
}

export function writeEncryptedVault(
  envelope: EncryptedWorkspaceEnvelope,
  storage: StorageLike | null = getBrowserStorage()
): { ok: true; slot: 'a' | 'b' } | { ok: false; error: string } {
  if (!storage) {
    return {
      ok: false,
      error: 'Browser localStorage is unavailable. Export your sheets manually before closing.',
    };
  }

  let currentPtr: string | null = null;
  try {
    currentPtr = storage.getItem(VAULT_PTR_KEY);
  } catch {
    return {
      ok: false,
      error: 'Browser localStorage could not be read.',
    };
  }

  const targetSlot: 'a' | 'b' = currentPtr === 'a' ? 'b' : 'a';
  const res = writeSlotAndVerify(targetSlot, envelope, storage, true);
  if (!res.ok) {
    return res;
  }
  return { ok: true, slot: targetSlot };
}

export function loadTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // ignore
  }
  return 'light';
}

export function saveTheme(theme: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch {
    // ignore
  }
}
