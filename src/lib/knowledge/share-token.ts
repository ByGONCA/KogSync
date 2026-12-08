import { createHash } from "node:crypto";

export function hashShareToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}
