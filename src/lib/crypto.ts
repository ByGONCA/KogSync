import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // 96 bits standard for GCM
const AUTH_TAG_LENGTH = 16; // 128 bits standard for GCM
const PREFIX = "enc:v1:";
const HEX_REGEX = /^[0-9a-fA-F]+$/;

/**
 * Derives or decodes a 32-byte encryption key from environment configuration.
 * Fails closed in production if no key is configured (Decision D6).
 */
export function getEncryptionKey(): Buffer {
  const envKey =
    process.env.INTEGRATION_TOKEN_ENCRYPTION_KEY?.trim() ||
    process.env.KOGSYNC_ENCRYPTION_KEY?.trim();

  if (!envKey) {
    if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") {
      throw new Error(
        "Missing encryption key in production: set INTEGRATION_TOKEN_ENCRYPTION_KEY or KOGSYNC_ENCRYPTION_KEY."
      );
    }
    return crypto
      .createHash("sha256")
      .update("kogsync-default-development-encryption-key-32b!")
      .digest();
  }

  if (envKey.length === 64 && HEX_REGEX.test(envKey)) {
    return Buffer.from(envKey, "hex");
  }

  return crypto.createHash("sha256").update(envKey).digest();
}

/**
 * Encrypts sensitive credentials (such as OAuth/API tokens) using AES-256-GCM.
 * Never stores plaintext tokens in database (Decision D6).
 */
export function encryptToken(plainText: string): string {
  if (!plainText) {
    throw new Error("Cannot encrypt empty token");
  }

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  let encrypted = cipher.update(plainText, "utf8", "hex");
  encrypted += cipher.final("hex");

  const authTag = cipher.getAuthTag();

  // Format: enc:v1:<iv_hex>:<authTag_hex>:<ciphertext_hex>
  return `${PREFIX}${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted}`;
}

/**
 * Decrypts and authenticates AES-256-GCM encrypted tokens.
 * Throws on tampering or invalid key.
 */
export function decryptToken(encryptedString: string): string {
  if (!encryptedString) {
    throw new Error("Cannot decrypt empty string");
  }

  if (!encryptedString.startsWith(PREFIX)) {
    throw new Error("Invalid encrypted token format: missing version prefix");
  }

  const payload = encryptedString.slice(PREFIX.length);
  const parts = payload.split(":");

  if (parts.length !== 3) {
    throw new Error("Malformed encrypted token payload");
  }

  const [ivHex, authTagHex, cipherTextHex] = parts;
  if (
    !ivHex ||
    !authTagHex ||
    !cipherTextHex ||
    !HEX_REGEX.test(ivHex) ||
    !HEX_REGEX.test(authTagHex) ||
    !HEX_REGEX.test(cipherTextHex)
  ) {
    throw new Error("Malformed encrypted token payload: invalid hex encoding");
  }

  const key = getEncryptionKey();
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");

  if (iv.length !== IV_LENGTH) {
    throw new Error("Invalid encrypted token IV length");
  }
  if (authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error("Invalid encrypted token auth tag length");
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(cipherTextHex, "hex", "utf8");
  decrypted += decipher.final("utf8");

  return decrypted;
}

/**
 * Computes deterministic SHA-256 hash of normalized document content for change detection and idempotency (D7).
 */
export function computeContentHash(content: string): string {
  return crypto.createHash("sha256").update(content.trim()).digest("hex");
}
