import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockRpc = vi.fn();
const mockCheckDistributedRateLimit = vi.fn();
const mockVerifyTurnstileToken = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    rpc: mockRpc,
  })),
}));

vi.mock("@/lib/security", () => ({
  getTrustedClientIpFromHeaders: vi.fn(() => "203.0.113.10"),
  checkDistributedRateLimit: (...args: unknown[]) => mockCheckDistributedRateLimit(...args),
  verifyTurnstileToken: (...args: unknown[]) => mockVerifyTurnstileToken(...args),
}));

import { POST } from "@/app/api/waitlist/route";

function makeRequest(body: unknown) {
  return new NextRequest("http://localhost:3000/api/waitlist", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/waitlist", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckDistributedRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    mockVerifyTurnstileToken.mockResolvedValue(true);
    mockRpc.mockResolvedValue({ data: [{ status: "created" }], error: null });
  });

  it("registers a new email and returns 201", async () => {
    const res = await POST(makeRequest({ email: "Alex@Example.com", name: "Alex" }));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.status).toBe("created");
    expect(mockRpc).toHaveBeenCalledWith("join_beta_waitlist", {
      p_email: "alex@example.com",
      p_name: "Alex",
      p_source: "landing",
    });
  });

  it("handles duplicate email honestly with 200", async () => {
    mockRpc.mockResolvedValueOnce({ data: [{ status: "already_registered" }], error: null });
    const res = await POST(makeRequest({ email: "alex@example.com" }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("already_registered");
  });

  it("rejects invalid email addresses with 400", async () => {
    const res = await POST(makeRequest({ email: "not-an-email" }));
    expect(res.status).toBe(400);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("rejects honeypot-filled bot submissions with 400", async () => {
    const res = await POST(
      makeRequest({ email: "bot@example.com", website: "https://spam.example" })
    );
    expect(res.status).toBe(400);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("returns 429 when rate limited", async () => {
    mockCheckDistributedRateLimit.mockResolvedValueOnce({
      allowed: false,
      retryAfterSeconds: 120,
    });
    const res = await POST(makeRequest({ email: "alex@example.com" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("120");
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("returns 400 when Turnstile verification fails", async () => {
    mockVerifyTurnstileToken.mockResolvedValueOnce(false);
    const res = await POST(makeRequest({ email: "alex@example.com" }));
    expect(res.status).toBe(400);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("returns 500 when Supabase RPC fails", async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: "db error" } });
    const res = await POST(makeRequest({ email: "alex@example.com" }));
    expect(res.status).toBe(500);
  });
});
