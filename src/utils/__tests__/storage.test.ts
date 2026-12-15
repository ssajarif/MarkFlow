import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DecryptedWorkspacePayload } from '../../types';
import { createVaultKeyMaterial, encryptWithKeyMaterial, VaultCorruptedError } from '../crypto';
import { createDefaultColumn, createInitialSession } from '../seqAndSuffix';
import {
  applyThemeToDocument,
  clearLegacyPlaintextStorage,
  clearWorkspaceStorage,
  DEFAULT_ECHO_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  inspectStoredWorkspace,
  LEGACY_ACTIVE_ID_KEY,
  LEGACY_SESSIONS_KEY,
  loadTheme,
  loadWelcomeDismissed,
  parseDecryptedWorkspacePayload,
  readAndValidateLegacyWorkspace,
  resolveEffectiveTheme,
  sanitizeSession,
  saveTheme,
  saveWelcomeDismissed,
  shouldShowFirstRunWelcome,
  StorageLike,
  THEME_KEY,
  VAULT_PTR_KEY,
  VAULT_SLOT_A_KEY,
  VAULT_SLOT_B_KEY,
  WELCOME_DISMISSED_KEY,
  writeEncryptedVault,
} from '../storage';

const testCrypto = webcrypto as unknown as Crypto;

function createMemoryStorage(options?: {
  failSetForKey?: string;
  failRemoveForKey?: string;
  stickyKeys?: string[];
}): StorageLike & {
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
  const sticky = new Set(options?.stickyKeys ?? []);
  return {
    store,
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (options?.failSetForKey && key === options.failSetForKey) {
        throw new Error('QuotaExceededError');
      }
      store.set(key, value);
    },
    removeItem(key: string) {
      if (options?.failRemoveForKey && key === options.failRemoveForKey) {
        throw new Error('StorageRemoveBlocked');
      }
      if (sticky.has(key)) {
        return; // Simulate silent persistence after removeItem
      }
      store.delete(key);
    },
  };
}

describe('encrypted two-slot vault storage & legacy migration', () => {
  it('returns status none on clean storage', () => {
    const storage = createMemoryStorage();
    expect(inspectStoredWorkspace(storage)).toEqual({ status: 'none', envelope: null });
  });

  it('writes alternately to two slots and preserves previous valid slot on write failure', async () => {
    const storage = createMemoryStorage();
    const material = await createVaultKeyMaterial('vault-pass', 100_000, testCrypto);

    const s1 = createInitialSession();
    s1.rows[0][1] = '85';
    const env1 = await encryptWithKeyMaterial(
      JSON.stringify({
        v: 1,
        sessions: [s1],
        activeId: s1.config.id,
        echoSettings: DEFAULT_ECHO_SETTINGS,
        securitySettings: DEFAULT_SECURITY_SETTINGS,
      }),
      material,
      testCrypto
    );

    const w1 = writeEncryptedVault(env1, storage);
    expect(w1).toEqual({ ok: true, slot: 'a' });
    expect(storage.getItem(VAULT_PTR_KEY)).toBe('a');

    // Simulate QuotaExceededError when writing to inactive slot 'b'
    const failingStorage = createMemoryStorage({ failSetForKey: VAULT_SLOT_B_KEY });
    failingStorage.store.set(VAULT_SLOT_A_KEY, storage.store.get(VAULT_SLOT_A_KEY)!);
    failingStorage.store.set(VAULT_PTR_KEY, 'a');

    const env2 = await encryptWithKeyMaterial('{"v":1}', material, testCrypto);
    const w2 = writeEncryptedVault(env2, failingStorage);
    expect(w2.ok).toBe(false);
    // Pointer and slot 'a' remain intact
    expect(failingStorage.getItem(VAULT_PTR_KEY)).toBe('a');
    const inspected = inspectStoredWorkspace(failingStorage);
    expect(inspected.status).toBe('locked');
    expect(inspected.envelope?.ct).toBe(env1.ct);
  });

  it('recovers from backup slot if active slot is corrupted, and reports corrupted if both fail', async () => {
    const storage = createMemoryStorage();
    const material = await createVaultKeyMaterial('vault-pass', 100_000, testCrypto);
    const env1 = await encryptWithKeyMaterial('{"v":1}', material, testCrypto);
    const env2 = await encryptWithKeyMaterial('{"v":1,"n":2}', material, testCrypto);

    expect(writeEncryptedVault(env1, storage)).toEqual({ ok: true, slot: 'a' });
    expect(writeEncryptedVault(env2, storage)).toEqual({ ok: true, slot: 'b' });
    expect(storage.getItem(VAULT_PTR_KEY)).toBe('b');

    // Corrupt active slot 'b'
    storage.store.set(VAULT_SLOT_B_KEY, '{broken-json');
    const recovered = inspectStoredWorkspace(storage);
    expect(recovered.status).toBe('locked');
    expect(recovered.envelope?.ct).toBe(env1.ct);
    expect(storage.getItem(VAULT_PTR_KEY)).toBe('a');

    // Corrupt remaining slot 'a' -> must report corrupted without silent reset
    storage.store.set(VAULT_SLOT_A_KEY, '{"v":999}');
    const failed = inspectStoredWorkspace(storage);
    expect(failed.status).toBe('corrupted');
    expect(failed.envelope).toBeNull();
  });

  it('auto-cleans untouched legacy defaults and flags populated legacy data for migration', () => {
    const emptyStorage = createMemoryStorage();
    const blankLegacy = createInitialSession();
    emptyStorage.setItem(LEGACY_SESSIONS_KEY, JSON.stringify([blankLegacy]));
    emptyStorage.setItem(LEGACY_ACTIVE_ID_KEY, blankLegacy.config.id);

    expect(inspectStoredWorkspace(emptyStorage).status).toBe('none');
    expect(emptyStorage.getItem(LEGACY_SESSIONS_KEY)).toBeNull();

    const populatedStorage = createMemoryStorage();
    const usedLegacy = createInitialSession();
    usedLegacy.setupCompleted = true;
    usedLegacy.rows[0][1] = '92';
    populatedStorage.setItem(LEGACY_SESSIONS_KEY, JSON.stringify([usedLegacy]));
    populatedStorage.setItem(LEGACY_ACTIVE_ID_KEY, usedLegacy.config.id);

    const inspected = inspectStoredWorkspace(populatedStorage);
    expect(inspected.status).toBe('legacy_migration');
    expect(inspected.envelope).toBeNull();

    const migrated = readAndValidateLegacyWorkspace(populatedStorage);
    expect(migrated.sessions[0].rows[0][1]).toBe('92');

    const cleanup = clearLegacyPlaintextStorage(populatedStorage);
    expect(cleanup).toEqual({ ok: true, remainingKeys: [] });
    expect(populatedStorage.getItem(LEGACY_SESSIONS_KEY)).toBeNull();
  });

  it('migrates older legacy sessions missing optional fields and preserves entered marks', () => {
    const storage = createMemoryStorage();
    const olderShape = [
      {
        config: {
          id: 'old-sheet-1',
          name: 'Legacy Exam 2024',
          columns: [
            { id: 'c1', header: 'Student ID', mode: 'standard' },
            { id: 'c2', header: 'Marks' }, // missing mode & validation
          ],
        },
        rows: [
          ['S001', '74'],
          ['S002', '88'],
        ],
        setupCompleted: true,
        // missing rowHeaders, revision, updatedAt, activeRow, activeCol
      },
    ];
    storage.setItem(LEGACY_SESSIONS_KEY, JSON.stringify(olderShape));

    const inspected = inspectStoredWorkspace(storage);
    expect(inspected.status).toBe('legacy_migration');

    const migrated = readAndValidateLegacyWorkspace(storage);
    expect(migrated.v).toBe(1);
    expect(migrated.activeId).toBe('old-sheet-1');
    expect(migrated.sessions[0].config.columns[1].mode).toBe('standard');
    expect(migrated.sessions[0].rows).toEqual([
      ['S001', '74'],
      ['S002', '88'],
    ]);
    expect(migrated.sessions[0].rowHeaders).toEqual(['SL No. 1', 'SL No. 2']);
    expect(migrated.sessions[0].revision).toBe(0);
    expect(migrated.securitySettings).toEqual(DEFAULT_SECURITY_SETTINGS);
  });

  it('handles malformed JSON and unrecognized/invalid legacy storage without overwriting it', () => {
    const malformedStorage = createMemoryStorage();
    malformedStorage.setItem(LEGACY_SESSIONS_KEY, '{broken-legacy-json');
    const badJsonResult = inspectStoredWorkspace(malformedStorage);
    expect(badJsonResult.status).toBe('corrupted');
    expect(malformedStorage.getItem(LEGACY_SESSIONS_KEY)).toBe('{broken-legacy-json');

    const incompatibleStorage = createMemoryStorage();
    const unknownPayload = '{"unexpectedWrapper":true,"count":42}';
    incompatibleStorage.setItem(LEGACY_SESSIONS_KEY, unknownPayload);
    const badShapeResult = inspectStoredWorkspace(incompatibleStorage);
    expect(badShapeResult.status).toBe('corrupted');
    // Crucial: must NOT delete or overwrite unrecognized stored data
    expect(incompatibleStorage.getItem(LEGACY_SESSIONS_KEY)).toBe(unknownPayload);
  });

  it('rejects structurally invalid decrypted payloads instead of fabricating empty defaults', () => {
    expect(() => parseDecryptedWorkspacePayload('not-json')).toThrow(VaultCorruptedError);
    expect(() => parseDecryptedWorkspacePayload('[]')).toThrow(VaultCorruptedError);
    expect(() =>
      parseDecryptedWorkspacePayload(
        JSON.stringify({
          v: 2,
          sessions: [createInitialSession()],
          activeId: 'x',
        })
      )
    ).toThrow(VaultCorruptedError);

    expect(() =>
      parseDecryptedWorkspacePayload(
        JSON.stringify({
          v: 1,
          activeId: 's1',
          sessions: [
            {
              config: { id: 's1', name: 'Corrupt', columns: [] },
              rows: [['10']],
            },
          ],
        })
      )
    ).toThrow(VaultCorruptedError);

    expect(() =>
      parseDecryptedWorkspacePayload(
        JSON.stringify({
          v: 1,
          activeId: 's1',
          sessions: [
            {
              config: { id: 's1', name: 'Corrupt', columns: [{ header: 'Q1', mode: 'standard' }] },
              rows: 'corrupted-rows-string',
            },
          ],
        })
      )
    ).toThrow(VaultCorruptedError);
  });

  it('verifies removal of every key and reports remaining keys when storage cleanup fails', async () => {
    const storage = createMemoryStorage();
    const material = await createVaultKeyMaterial('vault-pass', 100_000, testCrypto);
    const env = await encryptWithKeyMaterial('{"v":1}', material, testCrypto);
    writeEncryptedVault(env, storage);
    storage.setItem('scriptentry_theme', 'dark');

    const okResult = clearWorkspaceStorage(storage);
    expect(okResult).toEqual({ ok: true, remainingKeys: [] });
    expect(storage.getItem(VAULT_SLOT_A_KEY)).toBeNull();
    expect(storage.getItem(VAULT_SLOT_B_KEY)).toBeNull();
    expect(storage.getItem(VAULT_PTR_KEY)).toBeNull();
    expect(storage.getItem('scriptentry_theme')).toBe('dark');

    // Sticky key that refuses deletion silently
    const stickyStorage = createMemoryStorage({ stickyKeys: [VAULT_SLOT_A_KEY] });
    stickyStorage.setItem(VAULT_SLOT_A_KEY, JSON.stringify(env));
    stickyStorage.setItem(VAULT_PTR_KEY, 'a');
    const stickyRes = clearWorkspaceStorage(stickyStorage);
    expect(stickyRes.ok).toBe(false);
    expect(stickyRes.remainingKeys).toContain(VAULT_SLOT_A_KEY);
    expect(stickyRes.error).toContain(VAULT_SLOT_A_KEY);

    // Throwing removeItem on legacy plaintext key
    const blockedLegacyStorage = createMemoryStorage({ failRemoveForKey: LEGACY_SESSIONS_KEY });
    blockedLegacyStorage.setItem(LEGACY_SESSIONS_KEY, '[{"setupCompleted":true}]');
    const legacyFail = clearLegacyPlaintextStorage(blockedLegacyStorage);
    expect(legacyFail.ok).toBe(false);
    expect(legacyFail.remainingKeys).toContain(LEGACY_SESSIONS_KEY);
  });

  it('sanitizes payloads without truncating >32 columns and preserves revision', () => {
    const s = createInitialSession();
    delete s.config.columns[1].validation?.allowedKeywords;
    s.activeRow = 99;
    s.activeCol = 99;
    s.revision = 7;

    const payload: DecryptedWorkspacePayload = {
      v: 1,
      sessions: [s],
      activeId: 'missing-id',
      echoSettings: DEFAULT_ECHO_SETTINGS,
      securitySettings: DEFAULT_SECURITY_SETTINGS,
    };

    const sanitized = parseDecryptedWorkspacePayload(JSON.stringify(payload));
    expect(sanitized.activeId).toBe(s.config.id);
    expect(sanitized.sessions[0].activeRow).toBe(0);
    expect(sanitized.sessions[0].activeCol).toBe(s.config.columns.length - 1);
    expect(sanitized.sessions[0].config.columns[1].validation?.allowedKeywords).toEqual([]);
    expect(sanitized.sessions[0].revision).toBe(7);

    // Wide 45-column session must remain 45 columns after sanitizeSession
    const wideCols = Array.from({ length: 45 }, (_, i) =>
      createDefaultColumn(i, { header: `Q${i + 1}` })
    );
    const wideSession = {
      ...createInitialSession(),
      config: { ...s.config, columns: wideCols },
      rows: [Array.from({ length: 45 }, (_, i) => String(i + 1))],
    };
    const sanitizedWide = sanitizeSession(wideSession);
    expect(sanitizedWide.config.columns).toHaveLength(45);
    expect(sanitizedWide.rows[0]).toHaveLength(45);
    expect(sanitizedWide.rows[0][44]).toBe('45');
  });

  it('defaults theme to system, preserves saved light/dark overrides, and reconciles keypadKeywords', () => {
    const storage = createMemoryStorage();
    expect(loadTheme(storage)).toBe('system');
    expect(resolveEffectiveTheme('system', true)).toBe('dark');
    expect(resolveEffectiveTheme('system', false)).toBe('light');
    expect(resolveEffectiveTheme('light', true)).toBe('light');
    expect(resolveEffectiveTheme('dark', false)).toBe('dark');

    // Existing saved 'light' and 'dark' values remain untouched
    storage.setItem(THEME_KEY, 'light');
    expect(loadTheme(storage)).toBe('light');
    storage.setItem(THEME_KEY, 'dark');
    expect(loadTheme(storage)).toBe('dark');

    // Invalid theme falls back safely to 'system'
    storage.setItem(THEME_KEY, 'sepia');
    expect(loadTheme(storage)).toBe('system');

    saveTheme('system', storage);
    expect(storage.getItem(THEME_KEY)).toBe('system');

    // applyThemeToDocument toggles class="dark" and colorScheme cleanly on documentElement
    if (typeof document !== 'undefined') {
      applyThemeToDocument('dark', false);
      expect(document.documentElement.classList.contains('dark')).toBe(true);
      expect(document.documentElement.style.colorScheme).toBe('dark');
      applyThemeToDocument('light', true);
      expect(document.documentElement.classList.contains('dark')).toBe(false);
      expect(document.documentElement.style.colorScheme).toBe('light');
      applyThemeToDocument('system', true);
      expect(document.documentElement.classList.contains('dark')).toBe(true);
      document.documentElement.classList.remove('dark');
      document.documentElement.style.colorScheme = '';
    }

    // Welcome dismissal gate: only shows for clean ('none') workspace without dismissal
    expect(loadWelcomeDismissed(storage)).toBe(false);
    expect(shouldShowFirstRunWelcome('none', storage)).toBe(true);
    expect(shouldShowFirstRunWelcome('locked', storage)).toBe(false);
    expect(shouldShowFirstRunWelcome('legacy_migration', storage)).toBe(false);
    expect(shouldShowFirstRunWelcome('corrupted', storage)).toBe(false);

    saveWelcomeDismissed(true, storage);
    expect(storage.getItem(WELCOME_DISMISSED_KEY)).toBe('1');
    expect(loadWelcomeDismissed(storage)).toBe(true);
    expect(shouldShowFirstRunWelcome('none', storage)).toBe(false);

    // sanitizeSession reconciles keypadKeywords against allowedKeywords without mutating rows
    const session = createInitialSession();
    session.config.columns[1] = createDefaultColumn(1, {
      header: 'Score',
      validation: {
        enabled: true,
        min: '0',
        max: '100',
        integerOnly: true,
        blockInvalidAdvance: true,
        allowedKeywords: ['Absent', 'Expelled'],
        keypadKeywords: ['absent', 'DeletedKeyword'],
      },
    });
    const sanitized = sanitizeSession(session);
    expect(sanitized.config.columns[1].validation?.keypadKeywords).toEqual(['Absent']);
  });
});
