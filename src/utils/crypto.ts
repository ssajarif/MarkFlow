import { EncryptedWorkspaceEnvelope } from '../types';

export const VAULT_FORMAT_VERSION = 1 as const;
export const PBKDF2_KDF_ID = 'PBKDF2-SHA256' as const;
export const AES_GCM_CIPHER_ID = 'AES-256-GCM' as const;
export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
export const MIN_VALID_PBKDF2_ITERATIONS = 100_000;
export const MAX_VALID_PBKDF2_ITERATIONS = 10_000_000;
export const MIN_PASSWORD_LENGTH = 5;
export const SALT_BYTE_LENGTH = 16;
export const IV_BYTE_LENGTH = 12;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface VaultKeyMaterial {
  key: CryptoKey;
  saltBase64: string;
  iterations: number;
}

export interface PasswordStrengthResult {
  level: 'too-short' | 'weak' | 'fair' | 'strong';
  label: string;
  warning: string | null;
}

export class VaultCorruptedError extends Error {
  constructor(message = 'Stored workspace envelope is invalid or corrupted.') {
    super(message);
    this.name = 'VaultCorruptedError';
  }
}

export class VaultAuthenticationError extends Error {
  constructor(message = 'Incorrect password or unable to decrypt the saved workspace.') {
    super(message);
    this.name = 'VaultAuthenticationError';
  }
}

export function isWebCryptoAvailable(cryptoApi: Crypto | undefined = globalThis.crypto): boolean {
  return Boolean(
    cryptoApi &&
      typeof cryptoApi.getRandomValues === 'function' &&
      cryptoApi.subtle &&
      typeof cryptoApi.subtle.importKey === 'function' &&
      typeof cryptoApi.subtle.deriveKey === 'function' &&
      typeof cryptoApi.subtle.encrypt === 'function' &&
      typeof cryptoApi.subtle.decrypt === 'function'
  );
}

function assertWebCrypto(cryptoApi: Crypto | undefined): Crypto {
  if (!isWebCryptoAvailable(cryptoApi)) {
    throw new Error(
      'Web Crypto API is unavailable in this browser context. Please open the app over HTTPS or localhost.'
    );
  }
  return cryptoApi!;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof base64 !== 'string' || base64.length === 0 || base64.length % 4 !== 0) {
    throw new VaultCorruptedError('Invalid base64 encoding in encrypted workspace.');
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new VaultCorruptedError('Malformed base64 characters in encrypted workspace.');
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

export function assessPasswordStrength(password: string): PasswordStrengthResult {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      level: 'too-short',
      label: 'Too short',
      warning: `Minimum length is ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }

  let classes = 0;
  if (/[a-z]/.test(password)) classes++;
  if (/[A-Z]/.test(password)) classes++;
  if (/\d/.test(password)) classes++;
  if (/[^a-zA-Z0-9]/.test(password)) classes++;

  const lower = password.toLowerCase();
  const isAllSame = /^(.)\1+$/.test(password);
  const isCommonSeq =
    lower === '12345' ||
    lower === '123456' ||
    lower === '12345678' ||
    lower === 'password' ||
    lower === 'qwerty' ||
    lower === 'abcde' ||
    lower === 'admin';

  if (isAllSame || isCommonSeq || password.length < 8 || (password.length < 10 && classes === 1)) {
    return {
      level: 'weak',
      label: 'Weak',
      warning:
        'Easy-to-guess password. You may still use it, or choose a longer passphrase for better privacy on a shared computer.',
    };
  }

  if ((password.length >= 12 && classes >= 2) || password.length >= 16) {
    return {
      level: 'strong',
      label: 'Strong',
      warning: null,
    };
  }

  return {
    level: 'fair',
    label: 'Fair',
    warning: null,
  };
}

export function validatePasswordChoice(
  password: string,
  confirmPassword: string
): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

export function buildCanonicalAad(params: {
  v: number;
  kdf: string;
  iterations: number;
  cipher: string;
  salt: string;
}): string {
  return `${params.v}|${params.kdf}|${params.iterations}|${params.cipher}|${params.salt}`;
}

export function validateEnvelope(
  raw: unknown
): { valid: true; envelope: EncryptedWorkspaceEnvelope } | { valid: false; reason: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, reason: 'Envelope is not an object.' };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.v !== VAULT_FORMAT_VERSION) {
    return { valid: false, reason: `Unsupported vault format version: ${String(obj.v)}` };
  }
  if (obj.kdf !== PBKDF2_KDF_ID) {
    return { valid: false, reason: 'Unsupported key derivation identifier.' };
  }
  if (obj.cipher !== AES_GCM_CIPHER_ID) {
    return { valid: false, reason: 'Unsupported cipher identifier.' };
  }
  if (
    typeof obj.iterations !== 'number' ||
    !Number.isInteger(obj.iterations) ||
    obj.iterations < MIN_VALID_PBKDF2_ITERATIONS ||
    obj.iterations > MAX_VALID_PBKDF2_ITERATIONS
  ) {
    return { valid: false, reason: 'Invalid PBKDF2 iteration count.' };
  }
  if (
    typeof obj.salt !== 'string' ||
    typeof obj.iv !== 'string' ||
    typeof obj.ct !== 'string' ||
    typeof obj.aad !== 'string'
  ) {
    return { valid: false, reason: 'Missing cryptographic envelope fields.' };
  }
  if (typeof obj.updatedAt !== 'number' || !Number.isFinite(obj.updatedAt)) {
    return { valid: false, reason: 'Invalid envelope timestamp.' };
  }

  try {
    const saltBytes = base64ToBytes(obj.salt);
    const ivBytes = base64ToBytes(obj.iv);
    const ctBytes = base64ToBytes(obj.ct);

    if (saltBytes.byteLength < SALT_BYTE_LENGTH) {
      return { valid: false, reason: 'Salt length is shorter than 128 bits.' };
    }
    if (ivBytes.byteLength !== IV_BYTE_LENGTH) {
      return { valid: false, reason: 'IV length must be 96 bits.' };
    }
    if (ctBytes.byteLength < 16) {
      return { valid: false, reason: 'Ciphertext payload is truncated.' };
    }
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : 'Malformed envelope base64.',
    };
  }

  const expectedAad = buildCanonicalAad({
    v: obj.v,
    kdf: obj.kdf,
    iterations: obj.iterations,
    cipher: obj.cipher,
    salt: obj.salt,
  });

  if (obj.aad !== expectedAad) {
    return { valid: false, reason: 'Authenticated metadata header mismatch.' };
  }

  return {
    valid: true,
    envelope: {
      v: VAULT_FORMAT_VERSION,
      kdf: PBKDF2_KDF_ID,
      iterations: obj.iterations,
      salt: obj.salt,
      cipher: AES_GCM_CIPHER_ID,
      iv: obj.iv,
      aad: obj.aad,
      ct: obj.ct,
      updatedAt: obj.updatedAt,
    },
  };
}

export async function deriveWorkspaceKey(
  password: string,
  saltBytes: Uint8Array,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
  cryptoApi: Crypto | undefined = globalThis.crypto
): Promise<CryptoKey> {
  const cryptoRef = assertWebCrypto(cryptoApi);
  const baseKey = await cryptoRef.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return cryptoRef.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(saltBytes),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false, // non-extractable CryptoKey
    ['encrypt', 'decrypt']
  );
}

export async function createVaultKeyMaterial(
  password: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
  cryptoApi: Crypto | undefined = globalThis.crypto
): Promise<VaultKeyMaterial> {
  const cryptoRef = assertWebCrypto(cryptoApi);
  const saltBytes = cryptoRef.getRandomValues(new Uint8Array(SALT_BYTE_LENGTH));
  const key = await deriveWorkspaceKey(password, saltBytes, iterations, cryptoRef);
  return {
    key,
    saltBase64: bytesToBase64(saltBytes),
    iterations,
  };
}

export async function encryptWithKeyMaterial(
  plaintextJson: string,
  material: VaultKeyMaterial,
  cryptoApi: Crypto | undefined = globalThis.crypto
): Promise<EncryptedWorkspaceEnvelope> {
  const cryptoRef = assertWebCrypto(cryptoApi);
  const ivBytes = cryptoRef.getRandomValues(new Uint8Array(IV_BYTE_LENGTH));
  const aad = buildCanonicalAad({
    v: VAULT_FORMAT_VERSION,
    kdf: PBKDF2_KDF_ID,
    iterations: material.iterations,
    cipher: AES_GCM_CIPHER_ID,
    salt: material.saltBase64,
  });

  const cipherBuffer = await cryptoRef.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(ivBytes),
      additionalData: textEncoder.encode(aad),
      tagLength: 128,
    },
    material.key,
    textEncoder.encode(plaintextJson)
  );

  return {
    v: VAULT_FORMAT_VERSION,
    kdf: PBKDF2_KDF_ID,
    iterations: material.iterations,
    salt: material.saltBase64,
    cipher: AES_GCM_CIPHER_ID,
    iv: bytesToBase64(ivBytes),
    aad,
    ct: bytesToBase64(new Uint8Array(cipherBuffer)),
    updatedAt: Date.now(),
  };
}

export async function decryptEnvelopeWithPassword(
  rawEnvelope: unknown,
  password: string,
  cryptoApi: Crypto | undefined = globalThis.crypto
): Promise<{
  plaintextJson: string;
  material: VaultKeyMaterial;
  envelope: EncryptedWorkspaceEnvelope;
}> {
  const cryptoRef = assertWebCrypto(cryptoApi);
  const validation = validateEnvelope(rawEnvelope);
  if (!validation.valid) {
    throw new VaultCorruptedError(validation.reason);
  }

  const { envelope } = validation;
  const saltBytes = base64ToBytes(envelope.salt);
  const ivBytes = base64ToBytes(envelope.iv);
  const ctBytes = base64ToBytes(envelope.ct);

  const key = await deriveWorkspaceKey(password, saltBytes, envelope.iterations, cryptoRef);

  try {
    const plainBuffer = await cryptoRef.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(ivBytes),
        additionalData: textEncoder.encode(envelope.aad),
        tagLength: 128,
      },
      key,
      toArrayBuffer(ctBytes)
    );

    return {
      plaintextJson: textDecoder.decode(plainBuffer),
      material: {
        key,
        saltBase64: envelope.salt,
        iterations: envelope.iterations,
      },
      envelope,
    };
  } catch {
    throw new VaultAuthenticationError();
  }
}
