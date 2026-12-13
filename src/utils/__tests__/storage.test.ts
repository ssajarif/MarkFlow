import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DecryptedWorkspacePayload } from '../../types';
import { createVaultKeyMaterial, encryptWithKeyMaterial } from '../crypto';
import { createInitialSession } from '../seqAndSuffix';
import {
  clearLegacyPlaintextStorage,
  clearWorkspaceStorage,
  DEFAULT_ECHO_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  inspectStoredWorkspace,
  LEGACY_ACTIVE_ID_KEY,
  LEGACY_SESSIONS_KEY,
  parseDecryptedWorkspacePayload,
  readAndValidateLegacyWorkspace,
  StorageLike,
  VAULT_PTR_KEY,
  VAULT_SLOT_A_KEY,
  VAULT_SLOT_B_KEY,
  writeEncryptedVault,
} from '../storage';

const testCrypto = webcrypto as unknown as Crypto;

function createMemoryStorage(options?: { failSetForKey?: string }): StorageLike & {
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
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

    clearLegacyPlaintextStorage(populatedStorage);
    expect(populatedStorage.getItem(LEGACY_SESSIONS_KEY)).toBeNull();
  });

  it('clears all encrypted and legacy workspace keys while leaving theme untouched', async () => {
    const storage = createMemoryStorage();
    const material = await createVaultKeyMaterial('vault-pass', 100_000, testCrypto);
    const env = await encryptWithKeyMaterial('{"v":1}', material, testCrypto);
    writeEncryptedVault(env, storage);
    storage.setItem('scriptentry_theme', 'dark');

    clearWorkspaceStorage(storage);
    expect(storage.getItem(VAULT_SLOT_A_KEY)).toBeNull();
    expect(storage.getItem(VAULT_SLOT_B_KEY)).toBeNull();
    expect(storage.getItem(VAULT_PTR_KEY)).toBeNull();
    expect(storage.getItem('scriptentry_theme')).toBe('dark');
  });

  it('sanitizes older decrypted payloads with missing optional fields and out-of-range cursors', () => {
    const s = createInitialSession();
    // Simulate older validation shape without allowedKeywords & out-of-bounds cursor
    delete s.config.columns[1].validation?.allowedKeywords;
    s.activeRow = 99;
    s.activeCol = 99;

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
  });
});
