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
