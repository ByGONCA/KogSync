export type EcosystemCategoryId =
  | "engineering"
  | "finance"
  | "communication"
  | "workspace"
  | "analytics"
  | "ai";

export interface EcosystemCategory {
  id: EcosystemCategoryId;
  label: string;
  headline: string;
  items: Array<{
    name: string;
    logoPath: string;
    invertOnDark?: boolean;
    status: "In Development" | "Planned" | "AI Target";
  }>;
}

export const ECOSYSTEM_CATEGORIES: EcosystemCategory[] = [
  {
    id: "engineering",
    label: "Engineering & Product",
    headline: "Sync repositories, pull requests, cycles, and design specs.",
    items: [
      { name: "GitHub", logoPath: "/Logos/github-icon.svg", invertOnDark: true, status: "In Development" },
      { name: "Linear", logoPath: "/Logos/linear-icon.svg", invertOnDark: true, status: "In Development" },
      { name: "Figma", logoPath: "/Logos/figma.svg", status: "In Development" },
      { name: "Jira", logoPath: "/Logos/jira.svg", status: "Planned" },
      { name: "Cursor", logoPath: "/Logos/cursor-icon.svg", invertOnDark: true, status: "Planned" },
      { name: "Supabase", logoPath: "/Logos/supabase-icon.svg", status: "Planned" },
      { name: "Vercel", logoPath: "/Logos/vercel-icon.svg", invertOnDark: true, status: "Planned" },
    ],
  },
  {
    id: "finance",
    label: "Finance, Billing & Accounting",
    headline: "Connect revenue, subscriptions, invoices, and accounting ledgers.",
    items: [
      { name: "Stripe", logoPath: "/Logos/stripe.svg", status: "In Development" },
      { name: "Lemon Squeezy", logoPath: "/Logos/lemon-squeezy.svg", status: "In Development" },
      { name: "Paddle", logoPath: "/Logos/paddle.svg", status: "In Development" },
      { name: "RevenueCat", logoPath: "/Logos/revenuecat.svg", status: "In Development" },
      { name: "QuickBooks", logoPath: "/Logos/quickbooks.svg", status: "In Development" },
      { name: "Xero", logoPath: "/Logos/xero.svg", status: "In Development" },
      { name: "Shopify", logoPath: "/Logos/shopify.svg", status: "In Development" },
      { name: "Whop", logoPath: "/Logos/whop.svg", status: "Planned" },
      { name: "App Store", logoPath: "/Logos/apple-app-store.svg", status: "Planned" },
    ],
  },
  {
    id: "communication",
    label: "Communication",
    headline: "Capture key decisions from team channels and customer threads.",
    items: [
      { name: "Slack", logoPath: "/Logos/slack-icon.svg", status: "In Development" },
      { name: "Discord", logoPath: "/Logos/discord-icon.svg", status: "In Development" },
      { name: "Zoom", logoPath: "/Logos/zoom-icon.svg", status: "Planned" },
      { name: "Microsoft Teams", logoPath: "/Logos/microsoft-teams.svg", status: "Planned" },
    ],
  },
  {
    id: "workspace",
    label: "Docs, Mail & Calendar",
    headline: "Bring together workspace documents, schedules, and native notes.",
    items: [
      { name: "Google Docs", logoPath: "/Logos/google-docs.svg", status: "In Development" },
      { name: "Gmail", logoPath: "/Logos/google-gmail.svg", status: "In Development" },
      { name: "Google Calendar", logoPath: "/Logos/google-calendar.svg", status: "In Development" },
      { name: "OneDrive", logoPath: "/Logos/microsoft-onedrive.svg", status: "Planned" },
    ],
  },
  {
    id: "analytics",
    label: "Analytics, Ads & Automation",
    headline: "Connect product usage, search visibility, error signals, and automated workflows.",
    items: [
      { name: "Google Analytics", logoPath: "/Logos/google-analytics.svg", status: "In Development" },
      { name: "Search Console", logoPath: "/Logos/google-search-console.svg", status: "Planned" },
      { name: "PostHog", logoPath: "/Logos/posthog-icon.svg", status: "Planned" },
      { name: "Sentry", logoPath: "/Logos/sentry-icon.svg", invertOnDark: true, status: "Planned" },
      { name: "Metabase", logoPath: "/Logos/metabase.svg", status: "Planned" },
      { name: "Google Ads", logoPath: "/Logos/google-ads.svg", status: "In Development" },
      { name: "Meta Ads", logoPath: "/Logos/meta-icon.svg", status: "In Development" },
      { name: "TikTok Ads", logoPath: "/Logos/tiktok-icon.svg", status: "Planned" },
      { name: "Webhooks", logoPath: "/Logos/webhooks.svg", status: "In Development" },
      { name: "Zapier", logoPath: "/Logos/zapier.svg", status: "In Development" },
      { name: "n8n", logoPath: "/Logos/n8n-icon.svg", status: "Planned" },
    ],
  },
  {
    id: "ai",
    label: "AI Providers",
    headline: "Route prepared, scoped context to the models you choose.",
    items: [
      { name: "OpenAI", logoPath: "/Logos/openai-icon.svg", invertOnDark: true, status: "AI Target" },
      { name: "Anthropic", logoPath: "/Logos/anthropic-icon.svg", invertOnDark: true, status: "AI Target" },
      { name: "Google Gemini", logoPath: "/Logos/google-gemini-icon.svg", status: "AI Target" },
      { name: "Mistral AI", logoPath: "/Logos/mistral-ai-icon.svg", status: "AI Target" },
      { name: "DeepSeek", logoPath: "/Logos/deepseek-icon.svg", status: "AI Target" },
      { name: "Grok (xAI)", logoPath: "/Logos/x-ai-dark.svg", status: "AI Target" },
    ],
  },
];

export interface CommandConceptExample {
  id: string;
  chipLabel: string;
  query: string;
  contextTitle: string;
  summary: string;
  sources: Array<{
    name: string;
    logoPath: string;
    invertOnDark?: boolean;
    reference: string;
  }>;
  highlights: string[];
}

export const COMMAND_CONCEPT_EXAMPLES: CommandConceptExample[] = [
  {
    id: "blockers",
    chipLabel: "Find project blockers",
    query: "Find project blockers across engineering and billing",
    contextTitle: "Assembled Context Packet · Release Readiness",
    summary:
      "Cross-referenced open dependencies linking an unresolved API review, a stalled sprint issue, and a billing webhook update.",
    sources: [
      {
        name: "Linear",
        logoPath: "/Logos/linear-icon.svg",
        invertOnDark: true,
        reference: "ENG-248 · Beta milestone",
      },
      {
        name: "GitHub",
        logoPath: "/Logos/github-icon.svg",
        invertOnDark: true,
        reference: "PR #412 · Auth boundary",
      },
      {
        name: "Stripe",
        logoPath: "/Logos/stripe.svg",
        reference: "Webhook sync check",
      },
    ],
    highlights: [
      "Migration sign-off blocked pending review in PR #412",
      "Billing event schema aligned with release checklist",
    ],
  },
  {
    id: "summarize",
    chipLabel: "Summarize workspace knowledge",
    query: "Summarize workspace knowledge and revenue signals",
    contextTitle: "Assembled Context Packet · Founder Brief",
    summary:
      "Consolidated native workspace notes, engineering decisions, and subscription metrics into one attributed brief.",
    sources: [
      {
        name: "Stripe",
        logoPath: "/Logos/stripe.svg",
        reference: "MRR & subscription events",
      },
      {
        name: "GitHub",
        logoPath: "/Logos/github-icon.svg",
        invertOnDark: true,
        reference: "ADR-014 · Sync boundaries",
      },
      {
        name: "Slack",
        logoPath: "/Logos/slack-icon.svg",
        reference: "#architecture · Summary",
      },
    ],
    highlights: [
      "Core product and revenue context aligned in one view",
      "Explicit source provenance preserved for every insight",
    ],
  },
  {
    id: "connect",
    chipLabel: "Connect relevant documents",
    query: "Connect relevant context for customer onboarding",
    contextTitle: "Assembled Context Packet · Relationship Map",
    summary:
      "Linked onboarding notes, design specs, and billing flows into a unified context space ready for human or AI review.",
    sources: [
      {
        name: "Figma",
        logoPath: "/Logos/figma.svg",
        reference: "Welcome Flow v3",
      },
      {
        name: "Linear",
        logoPath: "/Logos/linear-icon.svg",
        invertOnDark: true,
        reference: "UX-109 · First-run flow",
      },
      {
        name: "Lemon Squeezy",
        logoPath: "/Logos/lemon-squeezy.svg",
        reference: "Checkout activation",
      },
    ],
    highlights: [
      "Related specs, tasks, and billing events grouped together",
      "Ready to pass as scoped context to your chosen AI provider",
    ],
  },
];
