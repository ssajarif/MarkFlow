import {
  DecryptedWorkspacePayload,
  EncryptedWorkspaceEnvelope,
  StorageCleanupResult,
  WorkspaceSecuritySettings,
} from '../types';
import {
  createVaultKeyMaterial,
  decryptEnvelopeWithPassword,
  DEFAULT_PBKDF2_ITERATIONS,
  encryptWithKeyMaterial,
  VaultKeyMaterial,
} from './crypto';
import {
  clearLegacyPlaintextStorage,
  getBrowserStorage,
  getSlotKey,
  inspectStoredWorkspace,
  parseDecryptedWorkspacePayload,
  readAndValidateLegacyWorkspace,
  readAndValidateSlotEnvelope,
  StorageLike,
  VAULT_PTR_KEY,
  writeEncryptedVault,
  writeSlotAndVerify,
} from './storage';

export type RotatePasswordResult =
  | {
      ok: true;
      material: VaultKeyMaterial;
      envelope: EncryptedWorkspaceEnvelope;
    }
  | {
      ok: false;
      stage: 'verify_old' | 'primary_commit' | 'backup_rotation';
      rotatedPrimary: boolean;
      material?: VaultKeyMaterial;
      envelope?: EncryptedWorkspaceEnvelope;
      error: string;
    };

export async function rotateVaultPassword({
  currentPassword,
  newPassword,
  payload,
  storage = getBrowserStorage(),
  iterations = DEFAULT_PBKDF2_ITERATIONS,
  cryptoApi = globalThis.crypto,
}: {
  currentPassword: string;
  newPassword: string;
  payload: DecryptedWorkspacePayload;
  storage?: StorageLike | null;
  iterations?: number;
  cryptoApi?: Crypto;
}): Promise<RotatePasswordResult> {
  if (!storage) {
    return {
      ok: false,
      stage: 'verify_old',
      rotatedPrimary: false,
      error: 'Browser localStorage is unavailable.',
    };
  }

  const inspected = inspectStoredWorkspace(storage);
  if (inspected.status !== 'locked' || !inspected.envelope) {
    return {
      ok: false,
      stage: 'verify_old',
      rotatedPrimary: false,
      error: 'No valid encrypted workspace found to verify current password.',
    };
  }

  // 1. Verify current password against stored vault
  try {
    await decryptEnvelopeWithPassword(inspected.envelope, currentPassword, cryptoApi);
  } catch {
    return {
      ok: false,
      stage: 'verify_old',
      rotatedPrimary: false,
      error: 'Current password is incorrect.',
    };
  }

  // 2. Derive new salt, key, and primary encrypted snapshot using new password
  const newMaterial = await createVaultKeyMaterial(newPassword, iterations, cryptoApi);
  const serializedPayload = JSON.stringify(payload);
  const primaryEnvelope = await encryptWithKeyMaterial(
    serializedPayload,
    newMaterial,
    cryptoApi
  );

  // Determine target inactive slot first so old valid snapshot stays intact during primary write
  let currentPtr: string | null = null;
  try {
    currentPtr = storage.getItem(VAULT_PTR_KEY);
  } catch {
    return {
      ok: false,
      stage: 'primary_commit',
      rotatedPrimary: false,
      error: 'Could not read current vault slot pointer.',
    };
  }

  const primarySlot: 'a' | 'b' = currentPtr === 'a' ? 'b' : 'a';
  const backupSlot: 'a' | 'b' = primarySlot === 'a' ? 'b' : 'a';

  // 3. Commit and verify primary slot + decrypt-check before rotating backup slot
  const writePrimary = writeSlotAndVerify(primarySlot, primaryEnvelope, storage, true);
  if (!writePrimary.ok) {
    return {
      ok: false,
      stage: 'primary_commit',
      rotatedPrimary: false,
      error: writePrimary.error,
    };
  }

  try {
    const checkPrimary = await decryptEnvelopeWithPassword(
      writePrimary.envelope,
      newPassword,
      cryptoApi
    );
    parseDecryptedWorkspacePayload(checkPrimary.plaintextJson);
  } catch {
    return {
      ok: false,
      stage: 'primary_commit',
      rotatedPrimary: false,
      error: 'Verification decrypt of new primary snapshot failed; previous snapshot retained.',
    };
  }

  // 4. Re-encrypt backup slot with a fresh IV under the new key so no old-password snapshot remains
  const backupEnvelope = await encryptWithKeyMaterial(
    serializedPayload,
    newMaterial,
    cryptoApi
  );

  const writeBackup = writeSlotAndVerify(backupSlot, backupEnvelope, storage, false);
  let backupVerified = false;
  if (writeBackup.ok) {
    try {
      const checkBackup = await decryptEnvelopeWithPassword(
        writeBackup.envelope,
        newPassword,
        cryptoApi
      );
      parseDecryptedWorkspacePayload(checkBackup.plaintextJson);
      backupVerified = true;
    } catch {
      backupVerified = false;
    }
  }

  if (!backupVerified) {
    // Primary slot IS verified under new password. Do not leave old-password snapshot recoverable in backupSlot.
    let staleRemoved = false;
    const backupKey = getSlotKey(backupSlot);
    try {
      storage.removeItem(backupKey);
      staleRemoved = storage.getItem(backupKey) === null;
    } catch {
      staleRemoved = false;
    }

    return {
      ok: false,
      stage: 'backup_rotation',
      rotatedPrimary: true,
      material: newMaterial,
      envelope: writePrimary.envelope,
      error: staleRemoved
        ? 'Primary slot updated to your new password and old backup slot was cleared, but writing a redundant backup copy failed.'
        : 'Primary slot updated to your new password, but the previous backup slot could not be overwritten or removed.',
    };
  }

  return {
    ok: true,
    material: newMaterial,
    envelope: writePrimary.envelope,
  };
}

export type LegacyMigrationResult =
  | {
      ok: true;
      material: VaultKeyMaterial;
      envelope: EncryptedWorkspaceEnvelope;
      payload: DecryptedWorkspacePayload;
      cleanup: StorageCleanupResult;
    }
  | {
      ok: false;
      error: string;
    };

export async function migrateLegacyWorkspace({
  password,
  inactivityTimeoutMs,
  storage = getBrowserStorage(),
  iterations = DEFAULT_PBKDF2_ITERATIONS,
  cryptoApi = globalThis.crypto,
}: {
  password: string;
  inactivityTimeoutMs: number;
  storage?: StorageLike | null;
  iterations?: number;
  cryptoApi?: Crypto;
}): Promise<LegacyMigrationResult> {
  if (!storage) {
    return { ok: false, error: 'Browser localStorage is unavailable.' };
  }

  try {
    // 1. Read and validate legacy plaintext data
    const legacy = readAndValidateLegacyWorkspace(storage);
    const securitySettings: WorkspaceSecuritySettings = { inactivityTimeoutMs };
    const payload: DecryptedWorkspacePayload = {
      ...legacy,
      securitySettings,
    };

    // 2. Create new salt, key, and encrypted snapshot
    const material = await createVaultKeyMaterial(password, iterations, cryptoApi);
    const serialized = JSON.stringify(payload);
    const envelope = await encryptWithKeyMaterial(serialized, material, cryptoApi);

    // 3. Write encrypted snapshot
    const writeRes = writeEncryptedVault(envelope, storage);
    if (!writeRes.ok) {
      return { ok: false, error: writeRes.error };
    }

    // 4. Verify the stored envelope on disk
    const storedEnvelope = readAndValidateSlotEnvelope(storage, writeRes.slot);
    if (!storedEnvelope || storedEnvelope.ct !== envelope.ct || storedEnvelope.iv !== envelope.iv) {
      return {
        ok: false,
        error: 'Stored encrypted envelope verification failed. Legacy data was not deleted.',
      };
    }

    // 5. Decrypt & validate the newly stored snapshot using the new password
    const roundtrip = await decryptEnvelopeWithPassword(storedEnvelope, password, cryptoApi);
    const validatedPayload = parseDecryptedWorkspacePayload(roundtrip.plaintextJson);

    // 6 & 7. Only now delete legacy plaintext keys and verify absence
    const cleanup = clearLegacyPlaintextStorage(storage);

    // 8. Return full result (including cleanup verification status)
    return {
      ok: true,
      material: roundtrip.material,
      envelope: storedEnvelope,
      payload: validatedPayload,
      cleanup,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to migrate legacy workspace safely.',
    };
  }
}
