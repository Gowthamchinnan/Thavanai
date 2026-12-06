import crypto from "node:crypto";

export const MAX_CLIENT_LOGO_BYTES = 300 * 1024; // 300 KB max PNG
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_DATA_URL_PREFIX = "data:image/png;base64,";

export interface ValidatedClientLogo {
  dataUrl: string;
  mimeType: "image/png";
  sizeBytes: number;
  sha256: string;
}

export function validateClientLogoPngBuffer(buffer: Buffer): ValidatedClientLogo {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error("Logo file is empty.");
  }
  if (buffer.length > MAX_CLIENT_LOGO_BYTES) {
    throw new Error("Logo PNG must be 300 KB or smaller.");
  }
  if (buffer.length < PNG_MAGIC.length || !buffer.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    throw new Error("Only valid PNG image files (.png) are permitted.");
  }

  return {
    dataUrl: `${PNG_DATA_URL_PREFIX}${buffer.toString("base64")}`,
    mimeType: "image/png",
    sizeBytes: buffer.length,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
  };
}

export function validateClientLogoDataUrl(raw: string): ValidatedClientLogo {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(PNG_DATA_URL_PREFIX)) {
    throw new Error("Logo must be a valid PNG image.");
  }
  const b64 = trimmed.slice(PNG_DATA_URL_PREFIX.length);
  if (!b64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
    throw new Error("Invalid PNG encoding.");
  }
  const buffer = Buffer.from(b64, "base64");
  return validateClientLogoPngBuffer(buffer);
}
