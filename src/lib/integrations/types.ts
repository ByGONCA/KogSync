export type IntegrationResourceType =
  | "email_thread"
  | "calendar_event"
  | "meeting"
  | "chat_message"
  | "document"
  | "spreadsheet"
  | "issue"
  | "pull_request"
  | "task"
  | "design"
  | "analytics"
  | "transaction"
  | "order"
  | "invoice"
  | "webhook_event";

export type IntegrationItemVisibility = "owner_only" | "workspace";

export interface NormalizedIntegrationItem {
  externalId: string;
  resourceType: IntegrationResourceType;
  title: string;
  excerpt: string;
  sourceUrl: string | null;
  authorOrSender: string | null;
  occurredAt: string | null;
  visibility: IntegrationItemVisibility;
  /**
   * Optional structured financial keys stored inside `metadata`:
   * - amountMinor: integer minor units (e.g. cents)
   * - amountDecimal: decimal number (e.g. 120.5)
   * - balanceDue: remaining unpaid decimal amount
   * - currency: 3-letter ISO currency code (uppercase)
   * - status: normalized status ("paid" | "open" | "overdue" | "pending" | "refunded" | "void")
   * - direction: "inflow" | "outflow" | "neutral"
   * - subType: "invoice" | "subscription" | "payout" | "payment" | "order" | "bill" | "contact" | "report"
   * - dueAt: ISO timestamp
   * - counterparty: customer or merchant name
   */
  metadata: Record<string, string | number | boolean | null>;
}

export interface SyncBatchResult {
  items: NormalizedIntegrationItem[];
  deletedExternalIds: string[];
  nextCursor: string | null;
  partialWarning?: string;
}

export interface ProviderSyncContext {
  accessToken: string;
  authType?: string;
  cursor: string | null;
  config: Record<string, string>;
}
