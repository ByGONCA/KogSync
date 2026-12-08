export type EmailProviderId = "gmail" | "outlook";

export type EmailFolderFilter = "inbox" | "starred" | "sent" | "drafts" | "archive";

export interface EmailProviderStatus {
  provider: EmailProviderId;
  connected: boolean;
  accountLabel: string | null;
  oauthConfigured: boolean;
  reconnectRequired?: boolean;
  rateLimited?: boolean;
  error?: string | null;
}

export interface EmailThreadSummary {
  id: string;
  provider: EmailProviderId;
  subject: string;
  snippet: string;
  fromName: string;
  fromEmail: string | null;
  receivedAt: string | null;
  isUnread: boolean;
  isStarred: boolean;
  hasAttachments: boolean;
  messageCount: number;
  webUrl: string | null;
}

export interface EmailAttachmentMeta {
  name: string;
  mimeType: string;
  size: number | null;
}

export interface EmailMessageDetail {
  id: string;
  fromName: string;
  fromEmail: string | null;
  to: string[];
  cc: string[];
  sentAt: string | null;
  bodyHtml: string | null;
  bodyText: string;
  attachments: EmailAttachmentMeta[];
  messageIdHeader?: string | null;
}

export interface EmailFeedResponse {
  items: EmailThreadSummary[];
  cursors: {
    gmail: string | null;
    outlook: string | null;
  };
  hasMore: boolean;
  folderCounts?: Partial<Record<EmailFolderFilter, number>>;
  providers: {
    gmail: EmailProviderStatus;
    outlook: EmailProviderStatus;
  };
}

export type EmailActionType =
  | "mark_read"
  | "mark_unread"
  | "star"
  | "unstar"
  | "archive"
  | "trash";
