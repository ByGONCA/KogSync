import { describe, it, expect } from "vitest";
import { authCredentialsSchema } from "@/lib/auth/schema";

describe("Milestone 1 Auth & Workspace Application Verification", () => {
  describe("Zod Auth Credentials Validation", () => {
    it("accepts valid email and password format", () => {
      const valid = {
        email: "alice@kogsync.com",
        password: "strong-password-123",
      };

      const result = authCredentialsSchema.safeParse(valid);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.email).toBe("alice@kogsync.com");
      }
    });

    it("rejects passwords under 8 characters and over 128 characters", () => {
      const tooShort = authCredentialsSchema.safeParse({
        email: "alice@kogsync.com",
        password: "123",
      });
      expect(tooShort.success).toBe(false);
      if (!tooShort.success) {
        expect(tooShort.error.issues[0]?.message).toContain("at least 8 characters");
      }

      const tooLong = authCredentialsSchema.safeParse({
        email: "alice@kogsync.com",
        password: "a".repeat(129),
      });
      expect(tooLong.success).toBe(false);
    });

    it("rejects malformed email addresses", () => {
      const invalid = {
        email: "not-an-email",
        password: "securepassword",
      };

      const result = authCredentialsSchema.safeParse(invalid);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toContain("valid email");
      }
    });

    it("trims whitespace from email addresses", () => {
      const untrimmed = {
        email: "   alice@kogsync.com   ",
        password: "securepassword",
      };

      const result = authCredentialsSchema.safeParse(untrimmed);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.email).toBe("alice@kogsync.com");
      }
    });
  });
});
