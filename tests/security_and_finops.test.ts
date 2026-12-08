import { afterEach, describe, expect, it, vi } from "vitest";
import { mapWithConcurrency } from "@/lib/integrations/concurrency";
import { fetchIntegrationJson } from "@/lib/integrations/http";
import { estimateReservationMicrocredits } from "@/lib/ai/pricing";

describe("Security, Concurrency & FinOps Hardening", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("bounds concurrency in mapWithConcurrency while preserving order and rejections", async () => {
    let active = 0;
    let maxActive = 0;

    const results = await mapWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (n) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 10));
      active -= 1;
      if (n === 4) throw new Error("boom");
      return n * 10;
    });

    expect(maxActive).toBeLessThanOrEqual(2);
    expect(results[0]).toEqual({ status: "fulfilled", value: 10 });
    expect(results[3]).toMatchObject({ status: "rejected" });
    expect(results[5]).toEqual({ status: "fulfilled", value: 60 });
  });

  it("does not retry non-idempotent POST requests on 500 errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "upstream error" }), { status: 500 })
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchIntegrationJson("https://slack.com/api/chat.postMessage", {
        providerName: "Slack",
        method: "POST",
        accessToken: "test-token",
        body: JSON.stringify({ channel: "C1", text: "hello" }),
      })
    ).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reserves conservative micro-credits for dense/non-English input (~2.5 chars/token)", () => {
    const reserve = estimateReservationMicrocredits({
      providerId: "openai",
      modelId: "gpt-4o-mini",
      inputChars: 2500,
      maxOutputTokens: 512,
    });
    expect(reserve).not.toBeNull();
    expect(reserve!).toBeGreaterThan(0n);
  });
});
