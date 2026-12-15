import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  assessPasswordStrength,
  bytesToBase64,
  createVaultKeyMaterial,
  decryptEnvelopeWithPassword,
  DEFAULT_PBKDF2_ITERATIONS,
  encryptWithKeyMaterial,
  validateEnvelope,
  validatePasswordChoice,
  VaultAuthenticationError,
  VaultCorruptedError,
} from '../crypto';

const testCrypto = webcrypto as unknown as Crypto;

describe('crypto & password policy', () => {
  it('enforces minimum length 5 without character-class or short max-length limits', () => {
    expect(validatePasswordChoice('1234', '1234')).toMatch(/at least 5/i);
    expect(validatePasswordChoice('12345', '12345')).toBeNull();
    expect(validatePasswordChoice('simple', 'different')).toMatch(/do not match/i);

    const longPass = 'a'.repeat(120);
    expect(validatePasswordChoice(longPass, longPass)).toBeNull();
  });

  it('provides advisory password strength without blocking weak passwords', () => {
    expect(assessPasswordStrength('1234').level).toBe('too-short');
    const weak = assessPasswordStrength('12345');
    expect(weak.level).toBe('weak');
    expect(weak.warning).toBeTruthy();

    expect(assessPasswordStrength('Marks2026').level).toBe('fair');
    expect(assessPasswordStrength('Physics-Batch-2026!').level).toBe('strong');
  });

  it('derives non-extractable AES-256-GCM key with PBKDF2 600k iterations and unique IV per write', async () => {
    const start = performance.now();
    const material = await createVaultKeyMaterial(
      'teacher-pass',
      DEFAULT_PBKDF2_ITERATIONS,
      testCrypto
    );
    const elapsedMs = performance.now() - start;

    expect(material.iterations).toBe(600_000);
    expect(material.key.extractable).toBe(false);
    expect(material.key.algorithm.name).toBe('AES-GCM');
    expect(elapsedMs).toBeGreaterThanOrEqual(0);

    const payload = JSON.stringify({ exam: 'PHY201', score: '88.5', unicode: '✓' });
    const env1 = await encryptWithKeyMaterial(payload, material, testCrypto);
    const env2 = await encryptWithKeyMaterial(payload, material, testCrypto);

    expect(env1.iv).not.toBe(env2.iv);
    expect(env1.ct).not.toBe(env2.ct);
    expect(validateEnvelope(env1).valid).toBe(true);

    const decrypted = await decryptEnvelopeWithPassword(env1, 'teacher-pass', testCrypto);
    expect(decrypted.plaintextJson).toBe(payload);
    expect(decrypted.material.key.extractable).toBe(false);
  });

  it('rejects wrong password with generic VaultAuthenticationError', async () => {
    const material = await createVaultKeyMaterial('correct-horse', 100_000, testCrypto);
    const env = await encryptWithKeyMaterial('{"secret":42}', material, testCrypto);

    await expect(
      decryptEnvelopeWithPassword(env, 'wrong-password', testCrypto)
    ).rejects.toBeInstanceOf(VaultAuthenticationError);
  });

  it('rejects tampered AAD, tampered ciphertext, unsupported version, and low iterations before decrypting', async () => {
    const material = await createVaultKeyMaterial('pass123', 100_000, testCrypto);
    const env = await encryptWithKeyMaterial('{"secret":42}', material, testCrypto);

    expect(validateEnvelope({ ...env, v: 99 }).valid).toBe(false);
    expect(validateEnvelope({ ...env, iterations: 1000 }).valid).toBe(false);
    expect(validateEnvelope({ ...env, aad: 'tampered-aad' }).valid).toBe(false);
    expect(validateEnvelope({ ...env, salt: bytesToBase64(new Uint8Array(8)) }).valid).toBe(false);

    await expect(
      decryptEnvelopeWithPassword({ ...env, aad: 'tampered' }, 'pass123', testCrypto)
    ).rejects.toBeInstanceOf(VaultCorruptedError);

    // Flip first character of valid ciphertext so decoded bytes deterministically change
    const tamperedCt = (env.ct[0] === 'A' ? 'B' : 'A') + env.ct.slice(1);
    await expect(
      decryptEnvelopeWithPassword({ ...env, ct: tamperedCt }, 'pass123', testCrypto)
    ).rejects.toBeInstanceOf(VaultAuthenticationError);
  });
});
