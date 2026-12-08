import { describe, it, expect } from "vitest";
import { encryptToken, decryptToken, computeContentHash } from "@/lib/crypto";

describe("Milestone 2 Cryptography & Token Encryption (Decision D6)", () => {
  it("encrypts and decrypts sensitive tokens with AES-256-GCM round-trip", () => {
    const originalToken = "secret_oauth_api_token_sample_1234567890abcdef";
    const encrypted = encryptToken(originalToken);

    expect(encrypted).not.toBe(originalToken);
    expect(encrypted).toContain("enc:v1:");
    expect(encrypted).not.toContain("secret_oauth");

    const decrypted = decryptToken(encrypted);
    expect(decrypted).toBe(originalToken);
  });

  it("produces unique ciphertexts for identical plaintext via random IV", () => {
    const token = "secret_repeated_token_value";
    const enc1 = encryptToken(token);
    const enc2 = encryptToken(token);

    expect(enc1).not.toBe(enc2);
    expect(decryptToken(enc1)).toBe(token);
    expect(decryptToken(enc2)).toBe(token);
  });

  it("rejects tampered ciphertexts and invalid auth tags", () => {
    const token = "sensitive_oauth_refresh_token";
    const encrypted = encryptToken(token);

    // Tamper with the ciphertext segment
    const parts = encrypted.split(":");
    // Swap last character of ciphertext
    const tamperedCipher = parts.slice(0, 4).join(":") + (parts[4].endsWith("0") ? "1" : "0");

    expect(() => decryptToken(tamperedCipher)).toThrow();
  });

  it("rejects malformed payloads missing version prefix", () => {
    expect(() => decryptToken("plain_text_unencrypted_token")).toThrow(
      "Invalid encrypted token format"
    );
  });

  it("rejects truncated auth tags and invalid IV lengths", () => {
    const encrypted = encryptToken("sensitive_token_value");
    const parts = encrypted.split(":");
    // parts = ["enc", "v1", ivHex, authTagHex, cipherTextHex]
    const shortTag = `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3].slice(0, 8)}:${parts[4]}`;
    expect(() => decryptToken(shortTag)).toThrow("Invalid encrypted token auth tag length");

    const shortIv = `${parts[0]}:${parts[1]}:${parts[2].slice(0, 8)}:${parts[3]}:${parts[4]}`;
    expect(() => decryptToken(shortIv)).toThrow("Invalid encrypted token IV length");
  });

  it("fails closed in production when encryption key env vars are missing", () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevKey1 = process.env.INTEGRATION_TOKEN_ENCRYPTION_KEY;
    const prevKey2 = process.env.KOGSYNC_ENCRYPTION_KEY;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      delete process.env.INTEGRATION_TOKEN_ENCRYPTION_KEY;
      delete process.env.KOGSYNC_ENCRYPTION_KEY;

      expect(() => encryptToken("secret")).toThrow("Missing encryption key in production");
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      if (prevKey1 !== undefined) process.env.INTEGRATION_TOKEN_ENCRYPTION_KEY = prevKey1;
      if (prevKey2 !== undefined) process.env.KOGSYNC_ENCRYPTION_KEY = prevKey2;
    }
  });

  it("computes deterministic SHA-256 content hashes for idempotency", () => {
    const text1 = "Hello world document content\nWith multiple lines.";
    const text2 = "Hello world document content\nWith multiple lines.";
    const text3 = "Different document content";

    const hash1 = computeContentHash(text1);
    const hash2 = computeContentHash(text2);
    const hash3 = computeContentHash(text3);

    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hash3);
    expect(hash1).toHaveLength(64); // SHA-256 hex string length
  });
});
