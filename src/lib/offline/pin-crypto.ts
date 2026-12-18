import type {
  CachedLoanRecord,
  EncryptedCachedLoanRecord,
  StoredCachedLoanRecord,
} from "@/lib/offline/types";

export const PIN_ALGORITHM = "PBKDF2-SHA256" as const;
export const PBKDF2_ITERATIONS = 310_000;
export const PIN_SALT_BYTES = 16;

function getWebCrypto(): Crypto {
  if (typeof globalThis !== "undefined" && globalThis.crypto?.subtle) {
    return globalThis.crypto;
  }
  throw new Error("Web Crypto API is unavailable in this environment.");
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

const ASCENDING_DIGITS = "01234567890";
const DESCENDING_DIGITS = "09876543210";
const TRIVIAL_PATTERNS = new Set(["2580", "0852", "1004", "2000", "2024", "2025", "2026"]);

/**
 * Validates that a 4-digit PIN is non-trivial:
 * - Exactly 4 ASCII digits
 * - Not all identical digits (0000, 1111, ...)
 * - Not sequential ascending/descending (1234, 4321, 9876, ...)
 * - Not repeated pairs (1212, 1122) or keypad column patterns (2580, 0852)
 */
export function validatePinStrength(pin: string): { valid: true } | { valid: false; message: string } {
  const trimmed = pin.trim();
  if (!/^\d{4}$/.test(trimmed)) {
    return { valid: false, message: "Enter a 4-digit numeric PIN." };
  }
  if (/^(\d)\1{3}$/.test(trimmed)) {
    return { valid: false, message: "Avoid repeated digits like 0000 or 1111." };
  }
  if (ASCENDING_DIGITS.includes(trimmed) || DESCENDING_DIGITS.includes(trimmed)) {
    return { valid: false, message: "Avoid sequential digits like 1234 or 4321." };
  }
  if (
    (trimmed[0] === trimmed[2] && trimmed[1] === trimmed[3]) ||
    (trimmed[0] === trimmed[1] && trimmed[2] === trimmed[3]) ||
    TRIVIAL_PATTERNS.has(trimmed)
  ) {
    return { valid: false, message: "Choose a less predictable 4-digit PIN." };
  }
  return { valid: true };
}

async function derivePinMaterials(
  pin: string,
  saltBytes: Uint8Array,
  iterations: number,
): Promise<{ hashBytes: Uint8Array; dek: CryptoKey }> {
  const cryptoApi = getWebCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await cryptoApi.subtle.importKey(
    "raw",
    toArrayBuffer(encoder.encode(pin)),
    { name: "PBKDF2" },
    false,
    ["deriveBits"],
  );

  // Derive 512 bits once: [0..32) = PBKDF2 verifier hash, [32..64) = AES-256-GCM DEK
  const bits = await cryptoApi.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(saltBytes),
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    512,
  );
  const full = new Uint8Array(bits);
  const hashBytes = full.slice(0, 32);
  const aesBytes = full.slice(32, 64);

  const dek = await cryptoApi.subtle.importKey(
    "raw",
    toArrayBuffer(aesBytes),
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );

  return { hashBytes, dek };
}

export async function hashPinWithPbkdf2(
  pin: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<{
  pinSalt: string;
  pinHash: string;
  pinParams: { algorithm: typeof PIN_ALGORITHM; iterations: number };
  dek: CryptoKey;
}> {
  const cryptoApi = getWebCrypto();
  const saltBytes = cryptoApi.getRandomValues(new Uint8Array(PIN_SALT_BYTES));
  const { hashBytes, dek } = await derivePinMaterials(pin, saltBytes, iterations);
  return {
    pinSalt: bytesToBase64(saltBytes),
    pinHash: bytesToBase64(hashBytes),
    pinParams: { algorithm: PIN_ALGORITHM, iterations },
    dek,
  };
}

export async function verifyPinWithPbkdf2(
  pin: string,
  stored: {
    pinSalt: string;
    pinHash: string;
    pinParams: { algorithm: "PBKDF2-SHA256"; iterations: number };
  },
): Promise<{ ok: boolean; dek: CryptoKey | null }> {
  if (!/^\d{4}$/.test(pin)) {
    return { ok: false, dek: null };
  }
  if (stored.pinParams.algorithm !== PIN_ALGORITHM || stored.pinParams.iterations < PBKDF2_ITERATIONS) {
    return { ok: false, dek: null };
  }
  try {
    const saltBytes = base64ToBytes(stored.pinSalt);
    const expectedHash = base64ToBytes(stored.pinHash);
    const { hashBytes, dek } = await derivePinMaterials(pin, saltBytes, stored.pinParams.iterations);
    const match = constantTimeEqual(hashBytes, expectedHash);
    return { ok: match, dek: match ? dek : null };
  } catch {
    return { ok: false, dek: null };
  }
}

export function isEncryptedCachedLoanRecord(
  record: StoredCachedLoanRecord,
): record is EncryptedCachedLoanRecord {
  return (record as EncryptedCachedLoanRecord).encrypted === true;
}

export async function encryptCachedLoan(
  loan: CachedLoanRecord,
  dek: CryptoKey,
): Promise<EncryptedCachedLoanRecord> {
  const cryptoApi = getWebCrypto();
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(loan));
  const cipherBuffer = await cryptoApi.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(new TextEncoder().encode(`loan:${loan.loanId}`)),
    },
    dek,
    toArrayBuffer(encoded),
  );
  return {
    loanId: loan.loanId,
    encrypted: true,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    lastSyncedAt: loan.lastSyncedAt,
  };
}

export async function decryptCachedLoan(
  record: StoredCachedLoanRecord,
  dek: CryptoKey | null,
): Promise<CachedLoanRecord | null> {
  if (!isEncryptedCachedLoanRecord(record)) {
    return record;
  }
  if (!dek) {
    return null;
  }
  try {
    const cryptoApi = getWebCrypto();
    const plainBuffer = await cryptoApi.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(base64ToBytes(record.iv)),
        additionalData: toArrayBuffer(new TextEncoder().encode(`loan:${record.loanId}`)),
      },
      dek,
      toArrayBuffer(base64ToBytes(record.ciphertext)),
    );
    return JSON.parse(new TextDecoder().decode(plainBuffer)) as CachedLoanRecord;
  } catch {
    return null;
  }
}
