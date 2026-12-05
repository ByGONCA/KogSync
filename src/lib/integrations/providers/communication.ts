import {
  fetchIntegrationJson,
  IntegrationApiError,
  sanitizeSourceUrl,
  stripHtmlToText,
} from "@/lib/integrations/http";
import { mapWithConcurrency } from "@/lib/integrations/concurrency";
import type {
  NormalizedIntegrationItem,
  ProviderSyncContext,
  SyncBatchResult,
} from "@/lib/integrations/types";

const SLACK_ORIGIN = "https://slack.com";
const DISCORD_ORIGIN = "https://discord.com";
const ZOOM_ORIGIN = "https://api.zoom.us";
const DISCORD_UA = "KogSync (https://kogsync.com, 1.0)";

interface SlackChannel {
  id?: string;
  name?: string;
  is_member?: boolean;
  num_members?: number;
  updated?: number;
  topic?: { value?: string };
  purpose?: { value?: string };
}

interface SlackMessage {
  ts?: string;
  user?: string;
  text?: string;
  reply_count?: number;
}

interface SlackApiBase {
  ok?: boolean;
  error?: string;
  needed?: string;
}

async function fetchSlackJson<T extends SlackApiBase>(
  url: string,
  accessToken: string,
  init?: { method?: "GET" | "POST"; body?: string; headers?: Record<string, string> }
): Promise<T> {
  const data = await fetchIntegrationJson<T>(url, {
    providerName: "Slack",
    accessToken,
    allowedOrigins: [SLACK_ORIGIN],
    ...init,
  });
  if (data.ok === false) {
    const code = data.error || "slack_api_error";
    if (code === "invalid_auth" || code === "token_revoked" || code === "account_inactive") {
      throw new IntegrationApiError({
        message: "Slack authorization expired or was revoked. Please reconnect.",
        status: 401,
        providerName: "Slack",
        reconnectRequired: true,
      });
    }
    if (code === "missing_scope") {
      throw new IntegrationApiError({
        message: `Slack permission restricted (missing_scope${data.needed ? `: ${data.needed}` : ""}).`,
        status: 403,
        providerName: "Slack",
        permissionDenied: true,
      });
    }
    if (code === "not_in_channel") {
      throw new IntegrationApiError({
        message: "Slack bot is not a member of this channel (not_in_channel).",
        status: 403,
        providerName: "Slack",
        permissionDenied: true,
      });
    }
    throw new IntegrationApiError({
      message: `Slack API error: ${code}`,
      status: 400,
      providerName: "Slack",
    });
  }
  return data;
}

export async function syncSlack(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const list = await fetchSlackJson<
    SlackApiBase & { channels?: SlackChannel[]; response_metadata?: { next_cursor?: string } }
  >(
    `${SLACK_ORIGIN}/api/conversations.list?types=public_channel&exclude_archived=true&limit=50`,
    ctx.accessToken
  );

  const items: NormalizedIntegrationItem[] = [];
  let missingHistoryScope = false;

  const channels = (list.channels ?? []).slice(0, 15).filter((ch): ch is SlackChannel & { id: string } => Boolean(ch.id));
  const channelResults = await mapWithConcurrency(channels, 4, async (ch) => {
    const chItems: NormalizedIntegrationItem[] = [];
    const chName = `#${ch.name || ch.id}`;
    const desc = ch.topic?.value || ch.purpose?.value || "Slack channel";

    if (ch.is_member && !missingHistoryScope) {
      try {
        const hist = await fetchSlackJson<SlackApiBase & { messages?: SlackMessage[] }>(
          `${SLACK_ORIGIN}/api/conversations.history?channel=${encodeURIComponent(ch.id)}&limit=10`,
          ctx.accessToken
        );
        const msgs = hist.messages ?? [];
        if (msgs.length > 0) {
          for (const m of msgs.slice(0, 5)) {
            if (!m.ts) continue;
            const ms = Number(m.ts) * 1000;
            chItems.push({
              externalId: `${ch.id}:${m.ts}`,
              resourceType: "chat_message",
              title: stripHtmlToText(`${chName} message`, 500),
              excerpt: stripHtmlToText(m.text || desc, 1400) || "Slack message",
              sourceUrl: null,
              authorOrSender: m.user ?? null,
              occurredAt: Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null,
              visibility: "workspace",
              metadata: { channelId: ch.id, channelName: chName, replyCount: m.reply_count ?? 0 },
            });
          }
          return chItems;
        }
      } catch (err) {
        if (err instanceof IntegrationApiError && err.permissionDenied) {
          if (err.message.includes("missing_scope")) {
            missingHistoryScope = true;
          }
        } else {
          throw err;
        }
      }
    }

    chItems.push({
      externalId: `channel:${ch.id}`,
      resourceType: "chat_message",
      title: stripHtmlToText(chName, 500),
      excerpt: stripHtmlToText(desc, 1400) || "Slack channel",
      sourceUrl: null,
      authorOrSender: null,
      occurredAt:
        typeof ch.updated === "number" && ch.updated > 0
          ? new Date(ch.updated).toISOString()
          : null,
      visibility: "workspace",
      metadata: { channelId: ch.id, memberCount: ch.num_members ?? 0 },
    });
    return chItems;
  });

  for (const res of channelResults) {
    if (res.status === "rejected") throw res.reason;
    items.push(...res.value);
  }

  return {
    items,
    deletedExternalIds: [],
    nextCursor: null,
    ...(missingHistoryScope
      ? {
          partialWarning:
            "Synced Slack channels; reading message history requires the channels:history scope.",
        }
      : {}),
  };
}

export async function postSlackMessage(params: {
  accessToken: string;
  channelId: string;
  text: string;
}): Promise<{ channel: string; ts: string }> {
  const res = await fetchSlackJson<SlackApiBase & { channel?: string; ts?: string }>(
    `${SLACK_ORIGIN}/api/chat.postMessage`,
    params.accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        channel: params.channelId,
        text: params.text.slice(0, 3000),
      }),
    }
  );
  return { channel: res.channel || params.channelId, ts: res.ts || "" };
}

function resolveDiscordAuth(ctx: { accessToken: string; authType?: string }): {
  token: string;
  scheme: "Bearer" | "Bot";
  isBot: boolean;
} {
  if (ctx.accessToken.startsWith("Bot ")) {
    return { token: ctx.accessToken.slice(4), scheme: "Bot", isBot: true };
  }
  if (ctx.accessToken.startsWith("Bearer ")) {
    return { token: ctx.accessToken.slice(7), scheme: "Bearer", isBot: false };
  }
  const isBot = ctx.authType === "api_key";
  return { token: ctx.accessToken, scheme: isBot ? "Bot" : "Bearer", isBot };
}

interface DiscordGuild {
  id?: string;
  name?: string;
  owner?: boolean;
}

interface DiscordChannel {
  id?: string;
  type?: number;
  name?: string;
  topic?: string | null;
}

interface DiscordMessage {
  id?: string;
  content?: string;
  timestamp?: string;
  author?: { username?: string; global_name?: string };
}

export async function syncDiscord(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const auth = resolveDiscordAuth(ctx);
  const guilds = await fetchIntegrationJson<DiscordGuild[]>(
    `${DISCORD_ORIGIN}/api/v10/users/@me/guilds?limit=50`,
    {
      providerName: "Discord",
      accessToken: auth.token,
      authScheme: auth.scheme,
      allowedOrigins: [DISCORD_ORIGIN],
      headers: { "User-Agent": DISCORD_UA },
    }
  );

  const items: NormalizedIntegrationItem[] = [];
  const guildList = Array.isArray(guilds) ? guilds : [];

  if (!auth.isBot) {
    for (const g of guildList.slice(0, 25)) {
      if (!g.id) continue;
      items.push({
        externalId: `guild:${g.id}`,
        resourceType: "chat_message",
        title: stripHtmlToText(g.name || "Discord Server", 500) || "Discord Server",
        excerpt: `Discord server${g.owner ? " (Owner)" : ""}`,
        sourceUrl: sanitizeSourceUrl(`https://discord.com/channels/${encodeURIComponent(g.id)}`),
        authorOrSender: null,
        occurredAt: null,
        visibility: "owner_only",
        metadata: { guildId: g.id },
      });
    }
    return {
      items,
      deletedExternalIds: [],
      nextCursor: null,
      partialWarning:
        "Synced Discord servers via OAuth; reading channel messages requires a Discord Bot Token.",
    };
  }

  const guildResults = await mapWithConcurrency(guildList.slice(0, 5), 3, async (g) => {
    if (!g.id) return [] as NormalizedIntegrationItem[];
    try {
      const channels = await fetchIntegrationJson<DiscordChannel[]>(
        `${DISCORD_ORIGIN}/api/v10/guilds/${encodeURIComponent(g.id)}/channels`,
        {
          providerName: "Discord",
          accessToken: auth.token,
          authScheme: "Bot",
          allowedOrigins: [DISCORD_ORIGIN],
          headers: { "User-Agent": DISCORD_UA },
        }
      );
      const textChannels = (Array.isArray(channels) ? channels : []).filter(
        (c) => c.id && (c.type === 0 || c.type === 5)
      );
      const channelBatches = await mapWithConcurrency(textChannels.slice(0, 5), 4, async (ch) => {
        if (!ch.id) return [] as NormalizedIntegrationItem[];
        try {
          const msgs = await fetchIntegrationJson<DiscordMessage[]>(
            `${DISCORD_ORIGIN}/api/v10/channels/${encodeURIComponent(ch.id)}/messages?limit=10`,
            {
              providerName: "Discord",
              accessToken: auth.token,
              authScheme: "Bot",
              allowedOrigins: [DISCORD_ORIGIN],
              headers: { "User-Agent": DISCORD_UA },
            }
          );
          const batch: NormalizedIntegrationItem[] = [];
          for (const m of Array.isArray(msgs) ? msgs.slice(0, 5) : []) {
            if (!m.id) continue;
            const authorRaw = m.author?.global_name || m.author?.username || null;
            batch.push({
              externalId: `msg:${ch.id}:${m.id}`,
              resourceType: "chat_message",
              title: stripHtmlToText(`${g.name || "Server"} / #${ch.name || "channel"}`, 500) || "Discord channel",
              excerpt: stripHtmlToText(m.content || ch.topic || "Discord message", 1400) || "Discord message",
              sourceUrl: sanitizeSourceUrl(
                `https://discord.com/channels/${encodeURIComponent(g.id!)}/${encodeURIComponent(
                  ch.id
                )}/${encodeURIComponent(m.id)}`
              ),
              authorOrSender: authorRaw ? stripHtmlToText(authorRaw, 320) || null : null,
              occurredAt: m.timestamp ?? null,
              visibility: "workspace",
              metadata: { guildId: g.id ?? null, channelId: ch.id },
            });
          }
          return batch;
        } catch (err) {
          if (!(err instanceof IntegrationApiError && err.permissionDenied)) {
            throw err;
          }
          return [] as NormalizedIntegrationItem[];
        }
      });
      return channelBatches.flatMap((r) => {
        if (r.status === "rejected") throw r.reason;
        return r.value;
      });
    } catch (err) {
      if (!(err instanceof IntegrationApiError && err.permissionDenied)) {
        throw err;
      }
      return [] as NormalizedIntegrationItem[];
    }
  });
  items.push(
    ...guildResults.flatMap((r) => {
      if (r.status === "rejected") throw r.reason;
      return r.value;
    })
  );

  return { items, deletedExternalIds: [], nextCursor: null };
}

export async function postDiscordMessage(params: {
  accessToken: string;
  authType?: string;
  channelId: string;
  content: string;
}): Promise<{ id: string; channelId: string }> {
  const auth = resolveDiscordAuth(params);
  if (!auth.isBot) {
    throw new IntegrationApiError({
      message: "Posting to Discord channels requires a Bot Token.",
      status: 403,
      providerName: "Discord",
      permissionDenied: true,
    });
  }
  const msg = await fetchIntegrationJson<DiscordMessage>(
    `${DISCORD_ORIGIN}/api/v10/channels/${encodeURIComponent(params.channelId)}/messages`,
    {
      providerName: "Discord",
      accessToken: auth.token,
      authScheme: "Bot",
      allowedOrigins: [DISCORD_ORIGIN],
      method: "POST",
      headers: {
        "User-Agent": DISCORD_UA,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content: params.content.slice(0, 2000) }),
    }
  );
  return { id: msg.id || "", channelId: params.channelId };
}

interface ZoomMeeting {
  uuid?: string;
  id?: number;
  topic?: string;
  start_time?: string;
  duration?: number;
  join_url?: string;
  agenda?: string;
}

interface ZoomRecordingMeeting {
  uuid?: string;
  id?: number;
  topic?: string;
  start_time?: string;
  recording_count?: number;
  share_url?: string;
}

export async function syncZoom(ctx: ProviderSyncContext): Promise<SyncBatchResult> {
  const meetingsRes = await fetchIntegrationJson<{ meetings?: ZoomMeeting[] }>(
    `${ZOOM_ORIGIN}/v2/users/me/meetings?type=upcoming&page_size=30`,
    { providerName: "Zoom", accessToken: ctx.accessToken, allowedOrigins: [ZOOM_ORIGIN] }
  );

  const itemsMap = new Map<string, NormalizedIntegrationItem>();
  for (const m of meetingsRes.meetings ?? []) {
    const extId = String(m.uuid || m.id || "");
    if (!extId) continue;
    itemsMap.set(extId, {
      externalId: extId,
      resourceType: "meeting",
      title: stripHtmlToText(m.topic || "Zoom Meeting", 500) || "Zoom Meeting",
      excerpt:
        stripHtmlToText(
          `${m.duration ? `${m.duration} min · ` : ""}${m.agenda || "Scheduled Zoom meeting"}`,
          1400
        ) || "Scheduled Zoom meeting",
      sourceUrl: sanitizeSourceUrl(m.join_url),
      authorOrSender: null,
      occurredAt: m.start_time ?? null,
      visibility: "owner_only",
      metadata: { meetingId: m.id ?? null, duration: m.duration ?? null },
    });
  }

  let partialWarning: string | undefined;
  const toDate = new Date().toISOString().slice(0, 10);
  const fromDate = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  try {
    const recRes = await fetchIntegrationJson<{ meetings?: ZoomRecordingMeeting[] }>(
      `${ZOOM_ORIGIN}/v2/users/me/recordings?from=${fromDate}&to=${toDate}&page_size=30`,
      { providerName: "Zoom", accessToken: ctx.accessToken, allowedOrigins: [ZOOM_ORIGIN] }
    );
    for (const r of recRes.meetings ?? []) {
      const extId = String(r.uuid || r.id || "");
      if (!extId) continue;
      itemsMap.set(extId, {
        externalId: extId,
        resourceType: "meeting",
        title: stripHtmlToText(r.topic || "Zoom Recording", 500) || "Zoom Recording",
        excerpt: `Cloud recording (${r.recording_count ?? 0} file(s))`,
        sourceUrl: sanitizeSourceUrl(r.share_url),
        authorOrSender: null,
        occurredAt: r.start_time ?? null,
        visibility: "owner_only",
        metadata: { recordingCount: r.recording_count ?? 0 },
      });
    }
  } catch (err) {
    const isMissingScope =
      err instanceof IntegrationApiError &&
      (err.permissionDenied ||
        err.status === 400 ||
        (err.reconnectRequired && err.message.toLowerCase().includes("scope")));
    if (isMissingScope) {
      partialWarning =
        "Synced Zoom meetings; cloud recordings require the cloud_recording:read:list_user_recordings scope.";
    } else {
      throw err;
    }
  }

  return {
    items: Array.from(itemsMap.values()),
    deletedExternalIds: [],
    nextCursor: null,
    partialWarning,
  };
}
