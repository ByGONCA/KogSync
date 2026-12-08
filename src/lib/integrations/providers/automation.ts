import { IntegrationApiError } from "@/lib/integrations/http";
import {
  safeOutboundFetch,
  signWebhookPayload,
  validateOutboundUrl,
} from "@/lib/security";

export interface WebhookDispatchResult {
  delivered: boolean;
  status: number;
  host: string;
}

/**
 * Dispatches an HMAC-SHA256 signed JSON event to a configured Webhook or Zapier
 * Catch Hook URL with SSRF pinning and redirect blocking.
 */
export async function dispatchWebhookEvent(params: {
  providerId: "webhooks" | "zapier";
  webhookUrl: string;
  signingSecret: string;
  event: string;
  workspaceId: string;
  data: Record<string, unknown>;
}): Promise<WebhookDispatchResult> {
  const providerName = params.providerId === "zapier" ? "Zapier" : "Webhook";
  const rawUrl = params.webhookUrl.trim();
  const signingSecret = params.signingSecret.trim();
  if (!rawUrl || !signingSecret) {
    throw new IntegrationApiError({
      message: `${providerName} endpoint URL and signing secret are required.`,
      status: 400,
      providerName,
    });
  }

  let validated: URL;
  try {
    validated = await validateOutboundUrl(rawUrl, { allowHttpInDev: true });
  } catch (err) {
    throw new IntegrationApiError({
      message: err instanceof Error ? err.message : `Invalid ${providerName} URL.`,
      status: 400,
      providerName,
    });
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({
    event: params.event,
    provider: params.providerId,
    workspaceId: params.workspaceId,
    timestamp,
    data: params.data,
  });
  const signature = signWebhookPayload(payload, signingSecret, timestamp);

  const res = await safeOutboundFetch(
    validated.toString(),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-KogSync-Event": params.event,
        "X-KogSync-Timestamp": String(timestamp),
        "X-KogSync-Signature-256": signature,
      },
      body: payload,
    },
    { allowHttpInDev: true, allowRedirects: false, timeoutMs: 8000 }
  );
  await res.body?.cancel().catch(() => {});

  if (!res.ok) {
    throw new IntegrationApiError({
      message: `${providerName} endpoint responded with status ${res.status}.`,
      status: res.status < 400 || res.status >= 500 ? 502 : res.status,
      providerName,
    });
  }

  return {
    delivered: true,
    status: res.status,
    host: validated.hostname,
  };
}
