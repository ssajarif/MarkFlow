import {
  CalculationOperation,
  ColumnCalculation,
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
  VaultStatus,
  WorkspaceSecuritySettings,
} from '../types';
import { recalculateSessionCalculatedColumns } from './calculations';
import { validateEnvelope, VaultCorruptedError } from './crypto';
import {
  buildRowHeaders,
  createDefaultColumn,
  createInitialSession,
  makeId,
  reconcileKeypadKeywords,
} from './seqAndSuffix';

// Historical key names intentionally retained so existing encrypted vaults remain decryptable
// and Export & Finish cleanup can reliably detect and erase all workspace data.
export const VAULT_SLOT_A_KEY = 'marks_entry_vault_a_v1';
export const VAULT_SLOT_B_KEY = 'marks_entry_vault_b_v1';
export const VAULT_PTR_KEY = 'marks_entry_vault_ptr_v1';

// Pre-encryption ScriptEntry keys intentionally retained for safe legacy detection,
// password-protected migration, and verified cleanup.
export const LEGACY_SESSIONS_KEY = 'scriptentry_sessions_v1';
export const LEGACY_ACTIVE_ID_KEY = 'scriptentry_active_id_v1';
export const LEGACY_ECHO_KEY = 'scriptentry_echo_v1';

// Historical theme key intentionally retained (with index.html bootstrap) so existing users keep their theme choice.
export const THEME_KEY = 'scriptentry_theme';
export const WELCOME_DISMISSED_KEY = 'markflow_welcome_dismissed_v1';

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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function sanitizeEchoSettings(raw: unknown): EchoSettings {
  if (!isPlainRecord(raw)) {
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
  if (!isPlainRecord(raw)) {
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

function validateAndMigrateColumn(
  raw: unknown,
  idx: number,
  sheetLabel: string,
  allowMissingMode: boolean
): ColumnConfig {
  if (!isPlainRecord(raw)) {
    throw new VaultCorruptedError(`${sheetLabel}: column ${idx + 1} is malformed.`);
  }
  const fallback = createDefaultColumn(idx);
  const obj = raw as Partial<ColumnConfig>;

  if (obj.id !== undefined && typeof obj.id !== 'string') {
    throw new VaultCorruptedError(`${sheetLabel}: column ${idx + 1} has an invalid ID.`);
  }
  if (obj.header !== undefined && typeof obj.header !== 'string') {
    throw new VaultCorruptedError(`${sheetLabel}: column ${idx + 1} has an invalid header.`);
  }
  if (obj.header === undefined && !allowMissingMode) {
    throw new VaultCorruptedError(`${sheetLabel}: column ${idx + 1} is missing its header.`);
  }

  let mode: ColumnMode;
  if (
    obj.mode === 'sequential' ||
    obj.mode === 'suffix' ||
    obj.mode === 'calculated' ||
    obj.mode === 'standard'
  ) {
    mode = obj.mode;
  } else if (obj.mode === undefined && allowMissingMode) {
    mode = 'standard';
  } else {
    throw new VaultCorruptedError(
      `${sheetLabel}: column ${idx + 1} has unsupported mode "${String(obj.mode)}".`
    );
  }

  const numericChecks: Array<[unknown, string]> = [
    [obj.seqStart, 'seqStart'],
    [obj.seqStep, 'seqStep'],
    [obj.seqPadLength, 'seqPadLength'],
    [obj.suffixDigits, 'suffixDigits'],
  ];
  for (const [val, field] of numericChecks) {
    if (val !== undefined && (typeof val !== 'number' || !Number.isFinite(val))) {
      throw new VaultCorruptedError(
        `${sheetLabel}: column ${idx + 1} has invalid numeric field "${field}".`
      );
    }
  }

  let validation = fallback.validation;
  if (obj.validation !== undefined) {
    if (!isPlainRecord(obj.validation)) {
      throw new VaultCorruptedError(
        `${sheetLabel}: column ${idx + 1} has malformed validation rules.`
      );
    }
    const rawValidation = obj.validation as Partial<NonNullable<ColumnConfig['validation']>>;
    if (
      rawValidation.allowedKeywords !== undefined &&
      !Array.isArray(rawValidation.allowedKeywords)
    ) {
      throw new VaultCorruptedError(
        `${sheetLabel}: column ${idx + 1} has invalid allowedKeywords.`
      );
    }
    let keywordValues: Record<string, number> | undefined;
    if (rawValidation.keywordValues !== undefined) {
      if (!isPlainRecord(rawValidation.keywordValues)) {
        throw new VaultCorruptedError(
          `${sheetLabel}: column ${idx + 1} has invalid keywordValues.`
        );
      }
      const normalizedMap: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawValidation.keywordValues)) {
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          throw new VaultCorruptedError(
            `${sheetLabel}: column ${idx + 1} has invalid numeric value for keyword "${k}".`
          );
        }
        const normKey = k.trim().toLowerCase();
        if (normKey) {
          normalizedMap[normKey] = v;
        }
      }
      if (Object.keys(normalizedMap).length > 0) {
        keywordValues = normalizedMap;
      }
    }
    if (
      rawValidation.keypadKeywords !== undefined &&
      !Array.isArray(rawValidation.keypadKeywords)
    ) {
      throw new VaultCorruptedError(
        `${sheetLabel}: column ${idx + 1} has invalid keypadKeywords.`
      );
    }
    const allowedKeywords = Array.isArray(rawValidation.allowedKeywords)
      ? rawValidation.allowedKeywords.map((k) => String(k ?? '').trim()).filter(Boolean)
      : [];
    const keypadKeywords = Array.isArray(rawValidation.keypadKeywords)
      ? reconcileKeypadKeywords(
          allowedKeywords,
          rawValidation.keypadKeywords.map((k) => String(k ?? '').trim()).filter(Boolean)
        )
      : [];
    validation = {
      enabled: Boolean(rawValidation.enabled),
      min: typeof rawValidation.min === 'string' ? rawValidation.min : '',
      max: typeof rawValidation.max === 'string' ? rawValidation.max : '',
      integerOnly: Boolean(rawValidation.integerOnly),
      blockInvalidAdvance:
        typeof rawValidation.blockInvalidAdvance === 'boolean'
          ? rawValidation.blockInvalidAdvance
          : true,
      allowedKeywords,
      ...(keywordValues ? { keywordValues } : {}),
      ...(keypadKeywords.length > 0 ? { keypadKeywords } : {}),
    };
  }

  let calculation: ColumnCalculation | undefined;
  if (obj.calculation !== undefined) {
    if (!isPlainRecord(obj.calculation)) {
      throw new VaultCorruptedError(
        `${sheetLabel}: column ${idx + 1} has malformed calculation settings.`
      );
    }
    const rawCalc = obj.calculation as Partial<ColumnCalculation>;
    if (
      rawCalc.operation !== 'sum' &&
      rawCalc.operation !== 'best_of' &&
      rawCalc.operation !== 'weighted_sum'
    ) {
      throw new VaultCorruptedError(
        `${sheetLabel}: column ${idx + 1} has unsupported calculation operation "${String(
          rawCalc.operation
        )}".`
      );
    }
    const op: CalculationOperation = rawCalc.operation;
    if (!Array.isArray(rawCalc.sourceColIds) || rawCalc.sourceColIds.some((id) => typeof id !== 'string')) {
      throw new VaultCorruptedError(
        `${sheetLabel}: column ${idx + 1} has invalid calculation sourceColIds.`
      );
    }
    let bestCount: number | undefined;
    if (rawCalc.bestCount !== undefined) {
      if (
        typeof rawCalc.bestCount !== 'number' ||
        !Number.isInteger(rawCalc.bestCount) ||
        rawCalc.bestCount < 1
      ) {
        throw new VaultCorruptedError(
          `${sheetLabel}: column ${idx + 1} has invalid calculation bestCount.`
        );
      }
      bestCount = rawCalc.bestCount;
    }
    let weights: Record<string, number> | undefined;
    if (rawCalc.weights !== undefined) {
      if (!isPlainRecord(rawCalc.weights)) {
        throw new VaultCorruptedError(
          `${sheetLabel}: column ${idx + 1} has invalid calculation weights.`
        );
      }
      const nextWeights: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawCalc.weights)) {
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          throw new VaultCorruptedError(
            `${sheetLabel}: column ${idx + 1} has invalid weight for source "${k}".`
          );
        }
        nextWeights[k] = v;
      }
      weights = nextWeights;
    }
    let decimalPlaces: number | null | undefined = rawCalc.decimalPlaces;
    if (decimalPlaces !== undefined && decimalPlaces !== null) {
      if (
        typeof decimalPlaces !== 'number' ||
        !Number.isInteger(decimalPlaces) ||
        decimalPlaces < 0 ||
        decimalPlaces > 6
      ) {
        throw new VaultCorruptedError(
          `${sheetLabel}: column ${idx + 1} has invalid calculation decimalPlaces.`
        );
      }
    }

    calculation = {
      operation: op,
      sourceColIds: [...rawCalc.sourceColIds],
      ...(bestCount !== undefined ? { bestCount } : {}),
      ...(weights !== undefined ? { weights } : {}),
      ...(decimalPlaces !== undefined ? { decimalPlaces } : {}),
    };
  }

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
    ...(calculation ? { calculation } : {}),
    ...(typeof obj.isIdentifier === 'boolean' ? { isIdentifier: obj.isIdentifier } : {}),
    ...(typeof obj.required === 'boolean' ? { required: obj.required } : {}),
  };
}

export interface SessionValidationOptions {
  allowLegacyDefaults?: boolean;
}

export function sanitizeSession(
  raw: unknown,
  options: SessionValidationOptions = {},
  sheetIndex = 0
): SheetSession {
  const sheetLabel = `Sheet ${sheetIndex + 1}`;
  if (!isPlainRecord(raw)) {
    throw new VaultCorruptedError(`${sheetLabel} is not a valid sheet object.`);
  }

  const obj = raw as Partial<SheetSession>;
  if (!isPlainRecord(obj.config)) {
    throw new VaultCorruptedError(`${sheetLabel} is missing its configuration.`);
  }
  const rawCfg = obj.config as Partial<SheetConfig>;

  if (!Array.isArray(rawCfg.columns) || rawCfg.columns.length === 0) {
    throw new VaultCorruptedError(`${sheetLabel} has no columns configured.`);
  }
  const allowMissingMode = Boolean(options.allowLegacyDefaults);
  const columns = rawCfg.columns.map((c, idx) =>
    validateAndMigrateColumn(c, idx, sheetLabel, allowMissingMode)
  );

  if (!Array.isArray(obj.rows) || obj.rows.length === 0) {
    throw new VaultCorruptedError(`${sheetLabel} has invalid or missing rows.`);
  }

  const colCount = columns.length;
  const normalizedRows: string[][] = obj.rows.map((row, rIdx) => {
    if (!Array.isArray(row)) {
      throw new VaultCorruptedError(`${sheetLabel}: row ${rIdx + 1} is not a valid cell array.`);
    }
    return Array.from({ length: colCount }, (_, cIdx) => {
      const cell = row[cIdx];
      if (cell === undefined || cell === null) return '';
      if (typeof cell === 'object') {
        throw new VaultCorruptedError(
          `${sheetLabel}: row ${rIdx + 1}, column ${cIdx + 1} contains invalid nested data.`
        );
      }
      return String(cell);
    });
  });

  if (rawCfg.customRowHeaders !== undefined && !Array.isArray(rawCfg.customRowHeaders)) {
    throw new VaultCorruptedError(`${sheetLabel} has invalid customRowHeaders.`);
  }
  if (obj.rowHeaders !== undefined && !Array.isArray(obj.rowHeaders)) {
    throw new VaultCorruptedError(`${sheetLabel} has invalid rowHeaders.`);
  }

  const rowCount = normalizedRows.length;
  const config: SheetConfig = {
    id: typeof rawCfg.id === 'string' && rawCfg.id.trim() ? rawCfg.id : makeId(),
    name:
      typeof rawCfg.name === 'string' && rawCfg.name.trim()
        ? rawCfg.name
        : `Exam Script Batch ${sheetIndex + 1}`,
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
    if (h !== undefined && typeof h !== 'string' && typeof h !== 'number') {
      throw new VaultCorruptedError(`${sheetLabel}: row header ${r + 1} is invalid.`);
    }
    const str = h === undefined ? '' : String(h);
    return str.trim() !== '' ? str : generatedHeaders[r];
  });

  const activeRow =
    typeof obj.activeRow === 'number' && Number.isFinite(obj.activeRow)
      ? Math.max(0, Math.min(rowCount - 1, Math.trunc(obj.activeRow)))
      : 0;
  const activeCol =
    typeof obj.activeCol === 'number' && Number.isFinite(obj.activeCol)
      ? Math.max(0, Math.min(colCount - 1, Math.trunc(obj.activeCol)))
      : 0;

  return recalculateSessionCalculatedColumns({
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
  });
}

export function sanitizeWorkspacePayload(
  raw: unknown,
  options: SessionValidationOptions = {}
): DecryptedWorkspacePayload {
  if (!isPlainRecord(raw)) {
    throw new VaultCorruptedError('Workspace payload is not a valid object.');
  }
  const obj = raw as Partial<DecryptedWorkspacePayload>;

  if (obj.v !== undefined && obj.v !== 1) {
    throw new VaultCorruptedError(
      `Unsupported workspace payload version "${String(obj.v)}".`
    );
  }
  if (!Array.isArray(obj.sessions) || obj.sessions.length === 0) {
    throw new VaultCorruptedError('Workspace contains no valid sheets.');
  }

  if (obj.echoSettings !== undefined && !isPlainRecord(obj.echoSettings)) {
    throw new VaultCorruptedError('Workspace Echo Check settings are malformed.');
  }
  if (obj.securitySettings !== undefined && !isPlainRecord(obj.securitySettings)) {
    throw new VaultCorruptedError('Workspace security settings are malformed.');
  }

  const sessions = obj.sessions.map((s, idx) => sanitizeSession(s, options, idx));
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
  return sanitizeWorkspacePayload(parsed, { allowLegacyDefaults: true });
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
  if (!isPlainRecord(first) || !isPlainRecord(first.config)) return false;
  if (first.setupCompleted) return false;
  if (!Array.isArray(first.config.columns) || first.config.columns.length === 0) return false;
  if (!Array.isArray(first.rows)) return false;
  const cols = first.config.columns as Array<Partial<ColumnConfig>>;
  const rows = first.rows;
  const hasAnyEntered = rows.some(
    (row) =>
      Array.isArray(row) &&
      row.some((val, cIdx) => {
        if (cols[cIdx]?.mode === 'sequential' || cols[cIdx]?.mode === 'calculated') return false;
        return String(val ?? '').trim() !== '';
      })
  );
  return !hasAnyEntered;
}

function extractLegacySessionsArray(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) {
    return parsed;
  }
  if (isPlainRecord(parsed) && Array.isArray(parsed.sessions)) {
    return parsed.sessions;
  }
  return null;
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
    if (legacyRaw !== null) {
      if (legacyRaw.trim() === '') {
        return {
          status: 'corrupted',
          envelope: null,
          corruptedReason: 'Legacy saved workspace entry is empty or incomplete.',
        };
      }

      const parsed = JSON.parse(legacyRaw);
      const legacyArray = extractLegacySessionsArray(parsed);

      if (legacyArray && legacyArray.length > 0) {
        if (Array.isArray(parsed) && isUntouchedDefaultLegacy(parsed)) {
          const clean = clearLegacyPlaintextStorage(storage);
          if (!clean.ok) {
            return { status: 'legacy_migration', envelope: null };
          }
          return { status: 'none', envelope: null };
        }
        // Validate structure before offering legacy migration; preserve storage if corrupted
        try {
          legacyArray.forEach((s, idx) =>
            sanitizeSession(s, { allowLegacyDefaults: true }, idx)
          );
          return { status: 'legacy_migration', envelope: null };
        } catch (err) {
          return {
            status: 'corrupted',
            envelope: null,
            corruptedReason:
              err instanceof Error
                ? `Saved legacy workspace is structurally invalid: ${err.message}`
                : 'Saved legacy workspace data is invalid and was left untouched.',
          };
        }
      }

      // Non-empty unrecognized legacy payload: DO NOT clear or overwrite silently
      return {
        status: 'corrupted',
        envelope: null,
        corruptedReason:
          'Saved legacy workspace data has an unrecognized or incomplete structure and was preserved untouched.',
      };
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

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawSessionsStr);
  } catch {
    throw new VaultCorruptedError('Legacy workspace JSON is invalid.');
  }

  const rawSessions = extractLegacySessionsArray(parsed);
  if (!rawSessions || rawSessions.length === 0) {
    throw new VaultCorruptedError('Legacy workspace contains no sheets.');
  }

  const sessions = rawSessions.map((s, idx) =>
    sanitizeSession(s, { allowLegacyDefaults: true }, idx)
  );
  const objMeta = isPlainRecord(parsed) ? parsed : null;
  const savedActiveId =
    storage.getItem(LEGACY_ACTIVE_ID_KEY) ??
    (objMeta && typeof objMeta.activeId === 'string' ? objMeta.activeId : null);
  const activeId =
    savedActiveId && sessions.some((s) => s.config.id === savedActiveId)
      ? savedActiveId
      : sessions[0].config.id;

  let echoSettings = { ...DEFAULT_ECHO_SETTINGS };
  try {
    const rawEcho = storage.getItem(LEGACY_ECHO_KEY);
    if (rawEcho) {
      echoSettings = sanitizeEchoSettings(JSON.parse(rawEcho));
    } else if (objMeta && objMeta.echoSettings !== undefined) {
      echoSettings = sanitizeEchoSettings(objMeta.echoSettings);
    }
  } catch {
    echoSettings = { ...DEFAULT_ECHO_SETTINGS };
  }

  const securitySettings =
    objMeta && objMeta.securitySettings !== undefined
      ? sanitizeSecuritySettings(objMeta.securitySettings)
      : { ...DEFAULT_SECURITY_SETTINGS };

  return {
    v: 1,
    sessions,
    activeId,
    echoSettings,
    securitySettings,
  };
}

export function estimateWorkspaceStorageBytes(
  storage: StorageLike | null = getBrowserStorage()
): number {
  if (!storage) return 0;
  let totalChars = 0;
  for (const key of ALL_WORKSPACE_STORAGE_KEYS) {
    try {
      const val = storage.getItem(key);
      if (val) {
        totalChars += key.length + val.length;
      }
    } catch {
      // ignore read failure in estimator
    }
  }
  // JavaScript UTF-16 strings take ~2 bytes per char in browser localStorage quotas
  return totalChars * 2;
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

export function getSystemPrefersDark(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
  } catch {
    // ignore
  }
  return false;
}

export function resolveEffectiveTheme(
  theme: ThemeMode,
  prefersDark: boolean = getSystemPrefersDark()
): 'light' | 'dark' {
  if (theme === 'dark') return 'dark';
  if (theme === 'light') return 'light';
  return prefersDark ? 'dark' : 'light';
}

export function applyThemeToDocument(
  theme: ThemeMode,
  prefersDark: boolean = getSystemPrefersDark()
): 'light' | 'dark' {
  const effective = resolveEffectiveTheme(theme, prefersDark);
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      if (effective === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      document.documentElement.style.colorScheme = effective;
    }
  } catch {
    // ignore
  }
  return effective;
}

export function loadTheme(storage: StorageLike | null = getBrowserStorage()): ThemeMode {
  try {
    const saved = storage?.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'system') {
      return saved;
    }
  } catch {
    // ignore
  }
  return 'system';
}

export function saveTheme(
  theme: ThemeMode,
  storage: StorageLike | null = getBrowserStorage(),
  prefersDark: boolean = getSystemPrefersDark()
): void {
  try {
    storage?.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
  applyThemeToDocument(theme, prefersDark);
}

export function loadWelcomeDismissed(
  storage: StorageLike | null = getBrowserStorage()
): boolean {
  try {
    return storage?.getItem(WELCOME_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveWelcomeDismissed(
  dismissed: boolean,
  storage: StorageLike | null = getBrowserStorage()
): void {
  try {
    if (!storage) return;
    if (dismissed) {
      storage.setItem(WELCOME_DISMISSED_KEY, '1');
    } else {
      storage.removeItem(WELCOME_DISMISSED_KEY);
    }
  } catch {
    // ignore
  }
}

export function shouldShowFirstRunWelcome(
  vaultStatus: VaultStatus,
  storage: StorageLike | null = getBrowserStorage()
): boolean {
  if (vaultStatus !== 'none') return false;
  return !loadWelcomeDismissed(storage);
}
