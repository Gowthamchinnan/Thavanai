import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

export interface EncryptedCredentialPayload {
  encryptedUrl: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}

const KEY_VERSION = 1;

function decodeKeyMaterial(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  const base64Buf = Buffer.from(trimmed, "base64");
  if (base64Buf.length === 32) {
    return base64Buf;
  }
  return createHash("sha256").update(trimmed, "utf8").digest();
}

function getEncryptionKey(): Buffer {
  const configured = process.env.CLIENT_DB_ENCRYPTION_KEY?.trim();
  if (configured) {
    return decodeKeyMaterial(configured);
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("CLIENT_DB_ENCRYPTION_KEY must be configured in production.");
  }
  const fallbackSeed = process.env.AUTH_SECRET?.trim() || "dev-only-client-db-encryption-seed-do-not-use-in-prod";
  return createHash("sha256").update(`dev-client-db-aes:${fallbackSeed}`).digest();
}

function getFingerprintKey(): Buffer {
  const configured = process.env.CONTROL_FINGERPRINT_KEY?.trim();
  if (configured) {
    return decodeKeyMaterial(configured);
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("CONTROL_FINGERPRINT_KEY must be configured in production.");
  }
  const fallbackSeed = process.env.AUTH_SECRET?.trim() || "dev-only-fingerprint-seed-do-not-use-in-prod";
  return createHash("sha256").update(`dev-fingerprint-hmac:${fallbackSeed}`).digest();
}

/**
 * Encrypts a validated PostgreSQL URL with AES-256-GCM bound to the owning clientId via AAD
 * so encrypted rows cannot be swapped across client rows.
 */
export function encryptClientDatabaseUrl(databaseUrl: string, clientId: string): EncryptedCredentialPayload {
  if (!clientId.trim()) {
    throw new Error("clientId is required as AAD when encrypting client database credentials.");
  }
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(`client:${clientId}`, "utf8"));
  const encrypted = Buffer.concat([cipher.update(databaseUrl, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedUrl: encrypted.toString("base64url"),
    iv: iv.toString("base64url"),
    authTag: authTag.toString("base64url"),
    keyVersion: KEY_VERSION,
  };
}

/**
 * Decrypts a stored AES-256-GCM client database credential in memory, verifying clientId AAD.
 */
export function decryptClientDatabaseUrl(payload: EncryptedCredentialPayload, clientId: string): string {
  const key = getEncryptionKey();
  const iv = Buffer.from(payload.iv, "base64url");
  const authTag = Buffer.from(payload.authTag, "base64url");
  const ciphertext = Buffer.from(payload.encryptedUrl, "base64url");

  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error("Stored client database credential payload is malformed.");
  }

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(`client:${clientId}`, "utf8"));
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

/**
 * Computes a deterministic HMAC-SHA256 fingerprint from canonical {host, port, database, schema}
 * without exposing credentials, enforcing global uniqueness in Control DB.
 */
export function computeConnectionFingerprint(canonicalTarget: {
  host: string;
  port: string;
  database: string;
  schema: string;
}): string {
  const key = getFingerprintKey();
  const input = `${canonicalTarget.host.toLowerCase()}:${canonicalTarget.port}/${canonicalTarget.database}?schema=${canonicalTarget.schema}`;
  return createHmac("sha256", key).update(input, "utf8").digest("hex");
}
