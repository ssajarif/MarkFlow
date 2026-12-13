import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DecryptedWorkspacePayload } from '../../types';
import { createVaultKeyMaterial, decryptEnvelopeWithPassword, encryptWithKeyMaterial } from '../crypto';
import { createInitialSession } from '../seqAndSuffix';
import {
  DEFAULT_ECHO_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  inspectStoredWorkspace,
  LEGACY_ACTIVE_ID_KEY,
  LEGACY_SESSIONS_KEY,
  readAndValidateSlotEnvelope,
  StorageLike,
  VAULT_PTR_KEY,
  VAULT_SLOT_A_KEY,
  VAULT_SLOT_B_KEY,
  writeEncryptedVault,
} from '../storage';
import { migrateLegacyWorkspace, rotateVaultPassword } from '../vaultLifecycle';

const testCrypto = webcrypto as unknown as Crypto;

function createControllableStorage(options?: {
  failSetForKeyOnce?: string;
  failSetForKeyAlways?: string;
  failRemoveForKey?: string;
}): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  let onceRemaining = options?.failSetForKeyOnce ?? null;

  return {
    store,
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (onceRemaining && key === onceRemaining) {
        onceRemaining = null;
        throw new Error('SimulatedInterruptedSet');
      }
      if (options?.failSetForKeyAlways && key === options.failSetForKeyAlways) {
        throw new Error('QuotaExceededError');
      }
      store.set(key, value);
    },
    removeItem(key: string) {
      if (options?.failRemoveForKey && key === options.failRemoveForKey) {
        throw new Error('BlockedRemoveError');
      }
      store.delete(key);
    },
  };
}

function makePayload(mark: string): DecryptedWorkspacePayload {
  const s = createInitialSession();
  s.setupCompleted = true;
  s.rows[0][1] = mark;
  s.revision = 2;
  return {
    v: 1,
    sessions: [s],
    activeId: s.config.id,
    echoSettings: DEFAULT_ECHO_SETTINGS,
    securitySettings: DEFAULT_SECURITY_SETTINGS,
  };
}

describe('vaultLifecycle: password rotation & verified legacy migration', () => {
  it('re-encrypts both primary and backup slots on password change so old password fails on both', async () => {
    const storage = createControllableStorage();
    const oldPass = 'old-password-123';
    const newPass = 'new-password-456';
    const oldMat = await createVaultKeyMaterial(oldPass, 100_000, testCrypto);

    const payload1 = makePayload('88');
    const env1 = await encryptWithKeyMaterial(JSON.stringify(payload1), oldMat, testCrypto);
    const payload2 = makePayload('91');
    const env2 = await encryptWithKeyMaterial(JSON.stringify(payload2), oldMat, testCrypto);

    // Populate BOTH slots with old password snapshots
    expect(writeEncryptedVault(env1, storage)).toEqual({ ok: true, slot: 'a' });
    expect(writeEncryptedVault(env2, storage)).toEqual({ ok: true, slot: 'b' });

    const latestPayload = makePayload('95');
    const res = await rotateVaultPassword({
      currentPassword: oldPass,
      newPassword: newPass,
      payload: latestPayload,
      storage,
      iterations: 100_000,
      cryptoApi: testCrypto,
    });

    expect(res.ok).toBe(true);

    const slotA = readAndValidateSlotEnvelope(storage, 'a');
    const slotB = readAndValidateSlotEnvelope(storage, 'b');
    expect(slotA).not.toBeNull();
    expect(slotB).not.toBeNull();
    expect(slotA!.iv).not.toBe(slotB!.iv);

    // Neither slot may be unlocked with old password
    await expect(decryptEnvelopeWithPassword(slotA!, oldPass, testCrypto)).rejects.toThrow();
    await expect(decryptEnvelopeWithPassword(slotB!, oldPass, testCrypto)).rejects.toThrow();

    // Both slots MUST decrypt to latest payload with new password
    const decA = await decryptEnvelopeWithPassword(slotA!, newPass, testCrypto);
    const decB = await decryptEnvelopeWithPassword(slotB!, newPass, testCrypto);
    expect(JSON.parse(decA.plaintextJson).sessions[0].rows[0][1]).toBe('95');
    expect(JSON.parse(decB.plaintextJson).sessions[0].rows[0][1]).toBe('95');
  });

  it('keeps old valid snapshot intact if interrupted before primary commit finishes', async () => {
    const storage = createControllableStorage();
    const oldPass = 'keep-safe-1';
    const newPass = 'new-pass-2';
    const oldMat = await createVaultKeyMaterial(oldPass, 100_000, testCrypto);
    const oldPayload = makePayload('77');
    const oldEnv = await encryptWithKeyMaterial(JSON.stringify(oldPayload), oldMat, testCrypto);

    // Active pointer is 'a', so rotation tries inactive slot 'b' first
    expect(writeEncryptedVault(oldEnv, storage)).toEqual({ ok: true, slot: 'a' });

    const interruptedStorage = createControllableStorage({ failSetForKeyAlways: VAULT_SLOT_B_KEY });
    interruptedStorage.store.set(VAULT_SLOT_A_KEY, storage.store.get(VAULT_SLOT_A_KEY)!);
    interruptedStorage.store.set(VAULT_PTR_KEY, 'a');

    const res = await rotateVaultPassword({
      currentPassword: oldPass,
      newPassword: newPass,
      payload: makePayload('99'),
      storage: interruptedStorage,
      iterations: 100_000,
      cryptoApi: testCrypto,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.stage).toBe('primary_commit');
      expect(res.rotatedPrimary).toBe(false);
    }

    // Old password still unlocks slot 'a' cleanly
    const inspected = inspectStoredWorkspace(interruptedStorage);
    expect(inspected.status).toBe('locked');
    const dec = await decryptEnvelopeWithPassword(inspected.envelope!, oldPass, testCrypto);
    expect(JSON.parse(dec.plaintextJson).sessions[0].rows[0][1]).toBe('77');
  });

  it('clears stale old-password backup slot if primary succeeds under new password but backup write fails', async () => {
    const storage = createControllableStorage();
    const oldPass = 'old-11111';
    const newPass = 'new-22222';
    const oldMat = await createVaultKeyMaterial(oldPass, 100_000, testCrypto);
    const oldEnv = await encryptWithKeyMaterial(JSON.stringify(makePayload('60')), oldMat, testCrypto);
    writeEncryptedVault(oldEnv, storage);

    // Pointer is 'a'. Rotation writes new primary to 'b', then tries to overwrite 'a' -> block 'a'
    const partialStorage = createControllableStorage({ failSetForKeyAlways: VAULT_SLOT_A_KEY });
    partialStorage.store.set(VAULT_SLOT_A_KEY, storage.store.get(VAULT_SLOT_A_KEY)!);
    partialStorage.store.set(VAULT_PTR_KEY, 'a');

    const res = await rotateVaultPassword({
      currentPassword: oldPass,
      newPassword: newPass,
      payload: makePayload('84'),
      storage: partialStorage,
      iterations: 100_000,
      cryptoApi: testCrypto,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.stage).toBe('backup_rotation');
      expect(res.rotatedPrimary).toBe(true);
    }

    // Old backup slot 'a' was cleared so old password cannot recover it, while primary 'b' works with new password
    expect(partialStorage.getItem(VAULT_SLOT_A_KEY)).toBeNull();
    const inspected = inspectStoredWorkspace(partialStorage);
    expect(inspected.status).toBe('locked');
    await expect(decryptEnvelopeWithPassword(inspected.envelope!, oldPass, testCrypto)).rejects.toThrow();
    const unlocked = await decryptEnvelopeWithPassword(inspected.envelope!, newPass, testCrypto);
    expect(JSON.parse(unlocked.plaintextJson).sessions[0].rows[0][1]).toBe('84');
  });

  it('verifies encrypted write & decrypt roundtrip before deleting legacy plaintext keys, and reports failed cleanup', async () => {
    const legacySession = createInitialSession();
    legacySession.setupCompleted = true;
    legacySession.rows[0][1] = '64';

    // Case 1: Clean migration + verified removal
    const cleanStorage = createControllableStorage();
    cleanStorage.setItem(LEGACY_SESSIONS_KEY, JSON.stringify([legacySession]));
    cleanStorage.setItem(LEGACY_ACTIVE_ID_KEY, legacySession.config.id);

    const okRes = await migrateLegacyWorkspace({
      password: 'migrate-password',
      inactivityTimeoutMs: 300_000,
      storage: cleanStorage,
      iterations: 100_000,
      cryptoApi: testCrypto,
    });

    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.cleanup).toEqual({ ok: true, remainingKeys: [] });
      expect(okRes.payload.sessions[0].rows[0][1]).toBe('64');
    }
    expect(cleanStorage.getItem(LEGACY_SESSIONS_KEY)).toBeNull();
    expect(inspectStoredWorkspace(cleanStorage).status).toBe('locked');

    // Case 2: Encrypted write fails -> legacy plaintext MUST stay untouched
    const failWriteStorage = createControllableStorage({ failSetForKeyAlways: VAULT_SLOT_A_KEY });
    failWriteStorage.setItem(LEGACY_SESSIONS_KEY, JSON.stringify([legacySession]));

    const failWriteRes = await migrateLegacyWorkspace({
      password: 'migrate-password',
      inactivityTimeoutMs: 300_000,
      storage: failWriteStorage,
      iterations: 100_000,
      cryptoApi: testCrypto,
    });
    expect(failWriteRes.ok).toBe(false);
    expect(failWriteStorage.getItem(LEGACY_SESSIONS_KEY)).not.toBeNull();

    // Case 3: Encrypted write succeeds, legacy deletion blocked -> encrypted vault stays active AND cleanup warning returned
    const failCleanStorage = createControllableStorage({ failRemoveForKey: LEGACY_SESSIONS_KEY });
    failCleanStorage.setItem(LEGACY_SESSIONS_KEY, JSON.stringify([legacySession]));

    const failCleanRes = await migrateLegacyWorkspace({
      password: 'migrate-password',
      inactivityTimeoutMs: 300_000,
      storage: failCleanStorage,
      iterations: 100_000,
      cryptoApi: testCrypto,
    });
    expect(failCleanRes.ok).toBe(true);
    if (failCleanRes.ok) {
      expect(failCleanRes.cleanup.ok).toBe(false);
      expect(failCleanRes.cleanup.remainingKeys).toContain(LEGACY_SESSIONS_KEY);
    }
    expect(inspectStoredWorkspace(failCleanStorage).status).toBe('locked');
  });
});
