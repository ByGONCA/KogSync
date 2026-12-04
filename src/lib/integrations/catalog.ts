export const INTEGRATION_CATEGORIES = [
  "All",
  "AI Providers",
  "Microsoft 365",
  "Google Workspace",
  "Communication",
  "Engineering",
  "Project Management",
  "Finance & Payments",
  "E-commerce",
  "Accounting",
  "Automation",
] as const;

export type IntegrationCategory = (typeof INTEGRATION_CATEGORIES)[number];

export type IntegrationAuthMode =
  | "api_key"
  | "oauth2"
  | "oauth2_or_key"
  | "webhook";

export type IntegrationEcosystem = "microsoft365" | "google_workspace";

export interface IntegrationConfigField {
  key: string;
  label: string;
  placeholder: string;
  required?: boolean;
  defaultValue?: string;
}

export interface IntegrationCatalogItem {
  id: string;
  name: string;
  category: Exclude<IntegrationCategory, "All">;
  summary: string;
  description: string;
  badge?: string;
  logoSrc: string;
  darkInvert?: boolean;
  isAiProvider?: boolean;
  authMode: IntegrationAuthMode;
  ecosystem?: IntegrationEcosystem;
  scopes?: string[];
  keyLabel?: string;
  keyPlaceholder?: string;
  configFields?: IntegrationConfigField[];
}

export const INTEGRATION_CATALOG: IntegrationCatalogItem[] = [
  // ── AI Providers (7) ────────────────────────────────────────────────────
  {
    id: "openai",
    name: "OpenAI",
    category: "AI Providers",
    summary: "Bring your own OpenAI API key for GPT models",
    description:
      "Use your organization's OpenAI key for KogAI chat, synthesis, and document workflows.",
    badge: "BYOK",
    logoSrc: "/Logos/openai-icon.svg",
    darkInvert: true,
    isAiProvider: true,
    authMode: "api_key",
    keyLabel: "API Key",
    keyPlaceholder: "sk-proj-...",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    category: "AI Providers",
    summary: "Connect Claude models with your own API key",
    description:
      "Route reasoning, specs, and long-context analysis through your Anthropic account.",
    badge: "BYOK",
    logoSrc: "/Logos/anthropic-icon.svg",
    darkInvert: true,
    isAiProvider: true,
    authMode: "api_key",
    keyLabel: "API Key",
    keyPlaceholder: "sk-ant-...",
  },
  {
    id: "google-gemini",
    name: "Google Gemini",
    category: "AI Providers",
    summary: "Power multimodal & fast retrieval with Gemini",
    description:
      "Configure your Gemini API key for fast workspace queries and document analysis.",
    badge: "BYOK",
    logoSrc: "/Logos/google-gemini-icon.svg",
    isAiProvider: true,
    authMode: "api_key",
    keyLabel: "API Key",
    keyPlaceholder: "AIza...",
  },
  {
    id: "mistral",
    name: "Mistral AI",
    category: "AI Providers",
    summary: "Run European & open-weight Mistral models",
    description:
      "Connect your Mistral API key for coding, summarization, and structured extraction.",
    badge: "BYOK",
    logoSrc: "/Logos/mistral-ai-icon.svg",
    isAiProvider: true,
    authMode: "api_key",
    keyLabel: "API Key",
    keyPlaceholder: "mistral-...",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    category: "AI Providers",
    summary: "Cost-efficient reasoning & coding with DeepSeek models",
    description:
      "Connect your DeepSeek API key for DeepSeek-V3 chat and DeepSeek-R1 reasoning workflows.",
    badge: "BYOK",
    logoSrc: "/Logos/deepseek-icon.svg",
    isAiProvider: true,
    authMode: "api_key",
    keyLabel: "API Key",
    keyPlaceholder: "sk-...",
  },
  {
    id: "grok",
    name: "Grok (xAI)",
    category: "AI Providers",
    summary: "Real-time reasoning & analysis with xAI Grok models",
    description:
      "Configure your xAI API key to run Grok models across your workspace context.",
    badge: "BYOK",
    logoSrc: "/Logos/grok-icon.svg",
    darkInvert: true,
    isAiProvider: true,
    authMode: "api_key",
    keyLabel: "API Key",
    keyPlaceholder: "xai-...",
  },
  {
    id: "vercel-ai",
    name: "Vercel AI Gateway",
    category: "AI Providers",
    summary: "Unified routing across multiple model providers",
    description:
      "Use your Vercel AI Gateway key for centralized rate limits and provider fallback.",
    badge: "BYOK",
    logoSrc: "/Logos/vercel-icon.svg",
    darkInvert: true,
    isAiProvider: true,
    authMode: "api_key",
    keyLabel: "Gateway Key",
    keyPlaceholder: "vck_...",
  },

  // ── Microsoft 365 (5) — Shared Microsoft Entra OAuth ────────────────────
  {
    id: "outlook",
    name: "Outlook",
    category: "Microsoft 365",
    summary: "Read, organize, and reply to Outlook email threads",
    description:
      "Connect your Microsoft 365 mailbox with scoped Mail.ReadWrite and Mail.Send permissions without granting full tenant access.",
    badge: "Microsoft 365",
    logoSrc: "/Logos/outlook.svg",
    authMode: "oauth2",
    ecosystem: "microsoft365",
    scopes: ["offline_access", "User.Read", "Mail.ReadWrite", "Mail.Send"],
  },
  {
    id: "outlook-calendar",
    name: "Outlook Calendar",
    category: "Microsoft 365",
    summary: "Sync Outlook meetings and availability",
    description:
      "Connect Outlook Calendar events with scoped Calendars.Read permissions for meeting prep.",
    badge: "Microsoft 365",
    logoSrc: "/Logos/outlook-calendar.svg",
    authMode: "oauth2",
    ecosystem: "microsoft365",
    scopes: ["offline_access", "User.Read", "Calendars.Read"],
  },
  {
    id: "microsoft-teams",
    name: "Microsoft Teams",
    category: "Microsoft 365",
    summary: "Surface Teams channels and meeting chats",
    description:
      "Connect Microsoft Teams with least-privilege chat and team read scopes.",
    badge: "Microsoft 365",
    logoSrc: "/Logos/microsoft-teams.svg",
    authMode: "oauth2",
    ecosystem: "microsoft365",
    scopes: [
      "offline_access",
      "User.Read",
      "Team.ReadBasic.All",
      "Channel.ReadBasic.All",
      "Chat.Read",
    ],
  },
  {
    id: "onedrive",
    name: "OneDrive",
    category: "Microsoft 365",
    summary: "Reference personal and shared OneDrive files",
    description:
      "Connect OneDrive with scoped Files.Read permissions to link workspace documents.",
    badge: "Microsoft 365",
    logoSrc: "/Logos/microsoft-onedrive.svg",
    authMode: "oauth2",
    ecosystem: "microsoft365",
    scopes: ["offline_access", "User.Read", "Files.Read"],
  },
  {
    id: "sharepoint",
    name: "SharePoint",
    category: "Microsoft 365",
    summary: "Connect SharePoint sites and document libraries",
    description:
      "Access authorized SharePoint sites using scoped Sites.Read.All permissions.",
    badge: "Microsoft 365",
    logoSrc: "/Logos/sharepoint.svg",
    authMode: "oauth2",
    ecosystem: "microsoft365",
    scopes: ["offline_access", "User.Read", "Sites.Read.All"],
  },

  // ── Google Workspace (6) — Shared Google OAuth + Incremental Consent ────
  {
    id: "gmail",
    name: "Gmail",
    category: "Google Workspace",
    summary: "Read, organize, and reply to Gmail threads",
    description:
      "Connect Gmail with scoped gmail.modify and gmail.send permissions via incremental Google consent.",
    badge: "Google",
    logoSrc: "/Logos/google-gmail.svg",
    authMode: "oauth2",
    ecosystem: "google_workspace",
    scopes: [
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/gmail.modify",
      "https://www.googleapis.com/auth/gmail.send",
    ],
  },
  {
    id: "google-calendar",
    name: "Google Calendar",
    category: "Google Workspace",
    summary: "Sync meetings and availability schedules",
    description:
      "Attach calendar context to meeting notes using scoped calendar.readonly access.",
    badge: "Google",
    logoSrc: "/Logos/google-calendar.svg",
    authMode: "oauth2",
    ecosystem: "google_workspace",
    scopes: [
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/calendar.readonly",
    ],
  },
  {
    id: "google-meet",
    name: "Google Meet",
    category: "Google Workspace",
    summary: "Link Google Meet sessions and recordings",
    description:
      "Connect Google Meet spaces with scoped meetings.space.readonly permissions.",
    badge: "Google",
    logoSrc: "/Logos/google-meet.svg",
    authMode: "oauth2",
    ecosystem: "google_workspace",
    scopes: [
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/meetings.space.readonly",
    ],
  },
  {
    id: "google-drive",
    name: "Google Drive",
    category: "Google Workspace",
    summary: "Import docs and shared team files",
    description:
      "Connect Drive folders with scoped drive.readonly permissions to reference specs and decks.",
    badge: "Google",
    logoSrc: "/Logos/google-drive.svg",
    authMode: "oauth2",
    ecosystem: "google_workspace",
    scopes: [
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/drive.readonly",
    ],
  },
  {
    id: "google-docs",
    name: "Google Docs",
    category: "Google Workspace",
    summary: "Read and reference Google Docs documents",
    description:
      "Connect Google Docs independently with scoped documents.readonly permissions.",
    badge: "Google",
    logoSrc: "/Logos/google-docs.svg",
    authMode: "oauth2",
    ecosystem: "google_workspace",
    scopes: [
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/drive.metadata.readonly",
      "https://www.googleapis.com/auth/documents.readonly",
    ],
  },
  {
    id: "google-sheets",
    name: "Google Sheets",
    category: "Google Workspace",
    summary: "Pull structured metrics from Google Sheets",
    description:
      "Connect Google Sheets independently with scoped spreadsheets.readonly permissions.",
    badge: "Google",
    logoSrc: "/Logos/google-sheets.svg",
    authMode: "oauth2",
    ecosystem: "google_workspace",
    scopes: [
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/drive.metadata.readonly",
      "https://www.googleapis.com/auth/spreadsheets.readonly",
    ],
  },

  // ── Communication (3) ───────────────────────────────────────────────────
  {
    id: "slack",
    name: "Slack",
    category: "Communication",
    summary: "Post workspace digests and alerts to channels",
    description:
      "Connect Slack via OAuth 2.0 or a Bot User OAuth Token to route summaries into team channels.",
    badge: "Essential",
    logoSrc: "/Logos/slack-icon.svg",
    authMode: "oauth2_or_key",
    scopes: ["channels:read", "chat:write", "users:read"],
    keyLabel: "Bot OAuth Token",
    keyPlaceholder: "xoxb-...",
  },
  {
    id: "discord",
    name: "Discord",
    category: "Communication",
    summary: "Stream team updates to Discord servers",
    description:
      "Connect Discord via OAuth 2.0 or a Bot Token to deliver release summaries and notifications.",
    logoSrc: "/Logos/discord-icon.svg",
    authMode: "oauth2_or_key",
    scopes: ["identify", "guilds"],
    keyLabel: "Bot Token",
    keyPlaceholder: "MT...",
  },
  {
    id: "zoom",
    name: "Zoom",
    category: "Communication",
    summary: "Sync Zoom meetings and cloud transcripts",
    description:
      "Connect your Zoom account via OAuth 2.0 to attach meeting recordings and transcripts.",
    logoSrc: "/Logos/zoom-icon.svg",
    authMode: "oauth2",
    scopes: ["user:read:user", "meeting:read:list_meetings"],
  },

  // ── Engineering (7) ─────────────────────────────────────────────────────
  {
    id: "github",
    name: "GitHub",
    category: "Engineering",
    summary: "Link GitHub identity and reference repository context",
    description:
      "Connect GitHub via OAuth 2.0 (read:user) or a Personal Access Token.",
    badge: "Workspace",
    logoSrc: "/Logos/github-icon.svg",
    darkInvert: true,
    authMode: "oauth2_or_key",
    scopes: ["read:user"],
    keyLabel: "Personal Access Token",
    keyPlaceholder: "github_pat_... or ghp_...",
    configFields: [
      {
        key: "repos",
        label: "Repositories (optional)",
        placeholder: "owner/repo, owner/repo-2",
      },
      {
        key: "defaultVisibility",
        label: "Visibility (workspace or owner_only)",
        placeholder: "owner_only",
        defaultValue: "owner_only",
      },
    ],
  },
  {
    id: "gitlab",
    name: "GitLab",
    category: "Engineering",
    summary: "Sync merge requests, issues, and pipelines",
    description:
      "Connect GitLab via OAuth 2.0 or a Personal Access Token for engineering traceability.",
    logoSrc: "/Logos/gitlab-icon.svg",
    authMode: "oauth2_or_key",
    scopes: ["read_user", "read_api"],
    keyLabel: "Personal Access Token",
    keyPlaceholder: "glpat-...",
    configFields: [
      {
        key: "host",
        label: "GitLab Host (optional)",
        placeholder: "https://gitlab.com",
        defaultValue: "https://gitlab.com",
      },
      {
        key: "defaultVisibility",
        label: "Visibility (workspace or owner_only)",
        placeholder: "workspace",
        defaultValue: "workspace",
      },
    ],
  },
  {
    id: "linear",
    name: "Linear",
    category: "Engineering",
    summary: "Sync roadmap issues and project milestones",
    description:
      "Connect Linear via OAuth 2.0 or a Personal API Key to keep specs and issues aligned.",
    logoSrc: "/Logos/linear-icon.svg",
    darkInvert: true,
    authMode: "oauth2_or_key",
    scopes: ["read"],
    keyLabel: "Personal API Key",
    keyPlaceholder: "lin_api_...",
    configFields: [
      {
        key: "teamKeys",
        label: "Team Keys (optional)",
        placeholder: "ENG, PROD",
      },
      {
        key: "defaultVisibility",
        label: "Visibility (workspace or owner_only)",
        placeholder: "workspace",
        defaultValue: "workspace",
      },
    ],
  },
  {
    id: "jira",
    name: "Jira",
    category: "Engineering",
    summary: "Connect sprint boards and engineering tickets",
    description:
      "Connect Atlassian Jira via OAuth 2.0 to track ticket progress alongside specs.",
    logoSrc: "/Logos/jira.svg",
    authMode: "oauth2",
    scopes: ["read:jira-work", "read:jira-user", "offline_access"],
    configFields: [
      {
        key: "projectKeys",
        label: "Project Keys (optional)",
        placeholder: "KOG, CORE",
      },
      {
        key: "defaultVisibility",
        label: "Visibility (workspace or owner_only)",
        placeholder: "workspace",
        defaultValue: "workspace",
      },
    ],
  },
  {
    id: "figma",
    name: "Figma",
    category: "Engineering",
    summary: "Embed design files and component specs",
    description:
      "Connect Figma via OAuth 2.0 or a Personal Access Token to link live design frames.",
    logoSrc: "/Logos/figma.svg",
    authMode: "oauth2_or_key",
    scopes: ["file_read"],
    keyLabel: "Personal Access Token",
    keyPlaceholder: "figd_...",
    configFields: [
      {
        key: "fileKeys",
        label: "Figma File Keys (optional)",
        placeholder: "abc123XYZ, def456UVW",
      },
      {
        key: "teamId",
        label: "Team ID (optional)",
        placeholder: "1234567890",
      },
      {
        key: "defaultVisibility",
        label: "Visibility (workspace or owner_only)",
        placeholder: "workspace",
        defaultValue: "workspace",
      },
    ],
  },
  {
    id: "sentry",
    name: "Sentry",
    category: "Engineering",
    summary: "Monitor production errors and release health",
    description:
      "Connect Sentry with an Auth Token and organization slug to surface incident context.",
    logoSrc: "/Logos/sentry-icon.svg",
    darkInvert: true,
    authMode: "api_key",
    keyLabel: "Auth Token",
    keyPlaceholder: "sntrys_...",
    configFields: [
      {
        key: "orgSlug",
        label: "Organization Slug",
        placeholder: "my-org",
        required: true,
      },
      {
        key: "host",
        label: "Sentry Host (optional)",
        placeholder: "https://sentry.io",
        defaultValue: "https://sentry.io",
      },
      {
        key: "projectSlug",
        label: "Project Slug (optional)",
        placeholder: "web-app",
      },
      {
        key: "defaultVisibility",
        label: "Visibility (workspace or owner_only)",
        placeholder: "workspace",
        defaultValue: "workspace",
      },
    ],
  },
  {
    id: "posthog",
    name: "PostHog",
    category: "Engineering",
    summary: "Query product analytics and feature flags",
    description:
      "Connect PostHog using a Personal API Key and your US or EU cloud host.",
    logoSrc: "/Logos/posthog-icon.svg",
    authMode: "api_key",
    keyLabel: "Personal API Key",
    keyPlaceholder: "phx_...",
    configFields: [
      {
        key: "host",
        label: "PostHog Host",
        placeholder: "https://us.posthog.com",
        defaultValue: "https://us.posthog.com",
        required: true,
      },
      {
        key: "projectId",
        label: "Project ID (optional)",
        placeholder: "12345",
      },
      {
        key: "defaultVisibility",
        label: "Visibility (workspace or owner_only)",
        placeholder: "workspace",
        defaultValue: "workspace",
      },
    ],
  },

  // ── Project Management (3) ──────────────────────────────────────────────
  {
    id: "asana",
    name: "Asana",
    category: "Project Management",
    summary: "Sync Asana tasks, projects, and milestones",
    description:
      "Connect Asana via OAuth 2.0 or a Personal Access Token to link project deliverables.",
    logoSrc: "/Logos/asana-icon.svg",
    authMode: "oauth2_or_key",
    scopes: ["default"],
    keyLabel: "Personal Access Token",
    keyPlaceholder: "1/...",
  },
  {
    id: "clickup",
    name: "ClickUp",
    category: "Project Management",
    summary: "Connect ClickUp spaces, lists, and tasks",
    description:
      "Connect ClickUp via OAuth 2.0 or a Personal API Token for cross-team task visibility.",
    logoSrc: "/Logos/clickup-icon.svg",
    authMode: "oauth2_or_key",
    scopes: [],
    keyLabel: "Personal API Token",
    keyPlaceholder: "pk_...",
  },
  {
    id: "trello",
    name: "Trello",
    category: "Project Management",
    summary: "Sync Trello boards, lists, and cards",
    description:
      "Connect Trello with your Power-Up API Key and Token to track board activity.",
    logoSrc: "/Logos/trello.svg",
    authMode: "api_key",
    keyLabel: "API Token",
    keyPlaceholder: "ATTA...",
    configFields: [
      {
        key: "apiKey",
        label: "Trello API Key",
        placeholder: "32-char hex key",
        required: true,
      },
    ],
  },

  // ── Finance & Payments (3) ──────────────────────────────────────────────
  {
    id: "stripe",
    name: "Stripe",
    category: "Finance & Payments",
    summary: "Monitor revenue, invoices, and subscriptions",
    description:
      "Connect Stripe via Connect OAuth 2.0 or a Restricted API Key (rk_live_ / rk_test_).",
    logoSrc: "/Logos/stripe.svg",
    authMode: "oauth2_or_key",
    scopes: ["read_only"],
    keyLabel: "Restricted API Key",
    keyPlaceholder: "rk_live_... or rk_test_...",
  },
  {
    id: "paypal",
    name: "PayPal",
    category: "Finance & Payments",
    summary: "Track PayPal transactions and payouts",
    description:
      "Connect PayPal via OAuth 2.0 to surface merchant settlement and invoice activity.",
    logoSrc: "/Logos/paypal.svg",
    authMode: "oauth2",
    scopes: [
      "openid",
      "email",
      "https://uri.paypal.com/services/reporting/search/read",
      "https://uri.paypal.com/services/invoicing",
    ],
    configFields: [
      {
        key: "environment",
        label: "Environment (live or sandbox)",
        placeholder: "live",
        defaultValue: "live",
      },
    ],
  },
  {
    id: "square",
    name: "Square",
    category: "Finance & Payments",
    summary: "Sync Square payments and merchant orders",
    description:
      "Connect Square via OAuth 2.0 or an Access Token for point-of-sale and invoice reporting.",
    logoSrc: "/Logos/square.svg",
    darkInvert: true,
    authMode: "oauth2_or_key",
    scopes: ["MERCHANT_PROFILE_READ", "PAYMENTS_READ", "ORDERS_READ", "INVOICES_READ"],
    keyLabel: "Access Token",
    keyPlaceholder: "EAAAl...",
    configFields: [
      {
        key: "environment",
        label: "Environment (live or sandbox)",
        placeholder: "live",
        defaultValue: "live",
      },
    ],
  },

  // ── E-commerce (1) ──────────────────────────────────────────────────────
  {
    id: "shopify",
    name: "Shopify",
    category: "E-commerce",
    summary: "Sync Shopify orders, products, and customers",
    description:
      "Connect your Shopify store via OAuth 2.0 using your *.myshopify.com domain.",
    logoSrc: "/Logos/shopify.svg",
    authMode: "oauth2",
    scopes: ["read_orders", "read_products", "read_customers"],
    configFields: [
      {
        key: "shopDomain",
        label: "Shop Domain",
        placeholder: "your-store.myshopify.com",
        required: true,
      },
    ],
  },

  // ── Accounting (2) ──────────────────────────────────────────────────────
  {
    id: "quickbooks",
    name: "QuickBooks",
    category: "Accounting",
    summary: "Connect QuickBooks Online ledgers and invoices",
    description:
      "Connect Intuit QuickBooks Online via OAuth 2.0 for read-only accounting visibility.",
    logoSrc: "/Logos/quickbooks.svg",
    authMode: "oauth2",
    scopes: ["com.intuit.quickbooks.accounting"],
    configFields: [
      {
        key: "environment",
        label: "Environment (live or sandbox)",
        placeholder: "live",
        defaultValue: "live",
      },
    ],
  },
  {
    id: "xero",
    name: "Xero",
    category: "Accounting",
    summary: "Sync Xero invoices, contacts, and reports",
    description:
      "Connect Xero via OAuth 2.0 + PKCE with scoped read-only accounting permissions.",
    logoSrc: "/Logos/xero.svg",
    authMode: "oauth2",
    scopes: [
      "offline_access",
      "accounting.transactions.read",
      "accounting.settings.read",
      "accounting.contacts.read",
      "accounting.reports.read",
    ],
  },

  // ── Automation (2) ──────────────────────────────────────────────────────
  {
    id: "webhooks",
    name: "Webhooks",
    category: "Automation",
    summary: "Trigger signed HTTP endpoints on events",
    description:
      "Send HMAC-SHA256 signed JSON payloads over HTTPS to your verified endpoint.",
    logoSrc: "/Logos/webhooks.svg",
    authMode: "webhook",
    keyLabel: "Signing Secret (optional, auto-generated if blank)",
    keyPlaceholder: "whsec_...",
    configFields: [
      {
        key: "webhookUrl",
        label: "HTTPS Endpoint URL",
        placeholder: "https://api.example.com/webhooks/kogsync",
        required: true,
      },
    ],
  },
  {
    id: "zapier",
    name: "Zapier",
    category: "Automation",
    summary: "Automate workflows across 5,000+ apps",
    description:
      "Send signed KogSync event triggers to your Zapier Catch Hook HTTPS URL.",
    logoSrc: "/Logos/zapier.svg",
    authMode: "webhook",
    keyLabel: "Signing Secret (optional)",
    keyPlaceholder: "whsec_...",
    configFields: [
      {
        key: "webhookUrl",
        label: "Zapier Catch Hook URL",
        placeholder: "https://hooks.zapier.com/hooks/catch/...",
        required: true,
      },
    ],
  },
];

export const INTEGRATION_BY_ID = new Map<string, IntegrationCatalogItem>(
  INTEGRATION_CATALOG.map((item) => [item.id, item])
);
