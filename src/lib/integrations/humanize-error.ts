/**
 * Translates raw upstream API / HTTP error strings into plain, user-friendly messages.
 */
export function humanizeIntegrationError(
  rawMessage: string | null | undefined,
  providerName?: string,
  status?: number
): string {
  const raw = (rawMessage ?? "").trim();
  const lower = raw.toLowerCase();
  const label = providerName || "This integration";

  if (
    lower.includes("msa account") ||
    lower.includes("noaddressurl") ||
    lower.includes("microsoft.fileservices") ||
    lower.includes("spo license") ||
    lower.includes("work or school account")
  ) {
    return `${label} requires a Microsoft 365 Work or School account (personal Microsoft accounts aren't supported).`;
  }

  if (
    lower.includes("accessnotconfigured") ||
    lower.includes("has not been used in project") ||
    lower.includes("is disabled")
  ) {
    return `${label} isn't enabled yet in your Google Cloud project. Enable the API and reconnect.`;
  }

  if (
    status === 401 ||
    lower.includes("credentials expired") ||
    lower.includes("invalid_grant") ||
    lower.includes("unauthorized") ||
    lower.includes("http 401")
  ) {
    return `${label} session expired. Click Reconnect to sign in again.`;
  }

  if (
    status === 403 ||
    lower.includes("denied access") ||
    lower.includes("insufficient") ||
    lower.includes("forbidden") ||
    lower.includes("http 403")
  ) {
    return `${label} needs permission to access your account. Try reconnecting and approving all requested permissions.`;
  }

  if (
    status === 429 ||
    lower.includes("rate limit") ||
    lower.includes("too many requests") ||
    lower.includes("http 429")
  ) {
    return `${label} is temporarily busy (rate limit). Please wait a moment and try again.`;
  }

  if (
    (status !== undefined && status >= 500) ||
    lower.includes("temporarily unavailable") ||
    /http 5\d\d/i.test(raw)
  ) {
    return `${label} is temporarily unavailable. Please try again in a few minutes.`;
  }

  if (/verification failed \(http \d+\)/i.test(raw) || /http 400/i.test(raw)) {
    return `Could not verify ${label}. Check your connection settings or try reconnecting.`;
  }

  return raw || `Something went wrong with ${label}. Please try again.`;
}
