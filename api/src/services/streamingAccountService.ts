import crypto from "node:crypto";
import { dbPool } from "../config/db.js";
import { streamingAccountQueries } from "../db/queries/streamingAccountQueries.js";
import { tournamentQueries } from "../db/queries/tournamentQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import type { StreamingConnectedAccount, StreamingProvider } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { securityEventService } from "./securityEventService.js";

type SafeStreamingAccount = Omit<StreamingConnectedAccount, "access_token_encrypted" | "refresh_token_encrypted"> & {
  has_token: boolean;
};

const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const TWITCH_SCOPE = "user:read:email";
const KICK_SCOPE = "user:read channel:read";

function isOperator(actor: AuthenticatedUser) {
  return ["support", "moderator", "admin", "owner"].includes(actor.role);
}

function publicOrigin() {
  return (
    process.env.SKILLSROOM_PUBLIC_ORIGIN ||
    process.env.WEB_APP_URL ||
    process.env.FRONTEND_URL ||
    process.env.APP_URL ||
    "https://skillsroom.xyz"
  ).replace(/\/+$/, "");
}

function callbackUrl(provider: StreamingProvider, override?: string | null) {
  if (override) return override;
  if (provider === "youtube" && process.env.YOUTUBE_STREAM_REDIRECT_URI) return process.env.YOUTUBE_STREAM_REDIRECT_URI;
  if (provider === "twitch" && process.env.TWITCH_REDIRECT_URI) return process.env.TWITCH_REDIRECT_URI;
  if (provider === "kick" && process.env.KICK_REDIRECT_URI) return process.env.KICK_REDIRECT_URI;
  return `${publicOrigin()}/api/streaming/oauth/callback`;
}

function twitchClientId() {
  return process.env.TWITCH_CLIENT_ID ?? process.env.TWITCH_STREAM_CLIENT_ID ?? "";
}

function twitchClientSecret() {
  return process.env.TWITCH_CLIENT_SECRET ?? process.env.TWITCH_STREAM_CLIENT_SECRET ?? "";
}

function kickClientId() {
  return process.env.KICK_CLIENT_ID ?? process.env.KICK_STREAM_CLIENT_ID ?? "";
}

function kickClientSecret() {
  return process.env.KICK_CLIENT_SECRET ?? process.env.KICK_STREAM_CLIENT_SECRET ?? "";
}

function providerConfigured(provider: StreamingProvider) {
  if (provider === "youtube") {
    return Boolean(process.env.YOUTUBE_STREAM_CLIENT_ID && process.env.YOUTUBE_STREAM_CLIENT_SECRET);
  }
  if (provider === "twitch") return Boolean(twitchClientId() && twitchClientSecret());
  return Boolean(kickClientId() && kickClientSecret());
}

function encryptionKey() {
  const secret = process.env.STREAMING_TOKEN_ENCRYPTION_KEY;
  if (!secret || secret.length < 24) {
    throw new AppError(
      "Streaming account encryption is not configured yet.",
      503,
      "STREAMING_TOKEN_ENCRYPTION_NOT_CONFIGURED"
    );
  }
  return crypto.createHash("sha256").update(secret).digest();
}

function encryptToken(token: string | null | undefined) {
  if (!token) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

function decryptToken(payload: string | null | undefined) {
  if (!payload) return null;
  const [version, iv, tag, encrypted] = payload.split(":");
  if (version !== "v1" || !iv || !tag || !encrypted) {
    throw new AppError("Streaming account token could not be read.", 500, "STREAMING_TOKEN_INVALID");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, "base64url")),
    decipher.final()
  ]).toString("utf8");
}

function safeAccount(account: StreamingConnectedAccount): SafeStreamingAccount {
  const { access_token_encrypted: accessToken, refresh_token_encrypted: refreshToken, ...rest } = account;
  return {
    ...rest,
    has_token: Boolean(accessToken || refreshToken)
  };
}

function normalizeRedirectPath(value?: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/profile";
  return value.slice(0, 240);
}

function normalizeOauthRedirectUri(value?: string | null) {
  if (!value) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new AppError("Streaming OAuth redirect URI is invalid.", 400, "STREAMING_OAUTH_REDIRECT_INVALID");
  }

  if (parsed.protocol === "https:") return parsed.toString();
  if (parsed.protocol === "skillsroom:" && parsed.hostname === "oauth" && parsed.pathname === "/streaming") {
    return parsed.toString();
  }

  throw new AppError("Streaming OAuth redirect URI is not allowed for this app.", 400, "STREAMING_OAUTH_REDIRECT_NOT_ALLOWED");
}

function assertHttpsUrl(value: string) {
  const parsed = new URL(value);
  if (parsed.protocol !== "https:") {
    throw new AppError("Use a secure HTTPS stream channel link.", 400, "STREAMING_ACCOUNT_HTTPS_REQUIRED");
  }
  return parsed;
}

export function manualStreamingAccountIdentity(provider: StreamingProvider, channelUrl: string, userId: string, providerAccountId?: string | null) {
  if (providerAccountId) return providerAccountId;
  const parsed = assertHttpsUrl(channelUrl);
  const slug = parsed.pathname.split("/").filter(Boolean)[0];
  const channelIdentity = slug ? slug.toLowerCase() : crypto.createHash("sha256").update(parsed.toString()).digest("hex").slice(0, 24);
  return `manual:${userId}:${channelIdentity}`;
}

function validateManualProviderUrl(provider: StreamingProvider, channelUrl: string) {
  const parsed = assertHttpsUrl(channelUrl);
  const host = parsed.hostname.toLowerCase();
  if (provider === "youtube" && !(host === "youtu.be" || host.endsWith("youtube.com"))) {
    throw new AppError("Paste a YouTube channel link for YouTube.", 400, "STREAMING_PROVIDER_MISMATCH");
  }
  if (provider === "twitch" && !host.endsWith("twitch.tv")) {
    throw new AppError("Paste a Twitch channel link for Twitch.", 400, "STREAMING_PROVIDER_MISMATCH");
  }
  if (provider === "kick" && !(host === "kick.com" || host === "www.kick.com" || host === "player.kick.com")) {
    throw new AppError("Paste a Kick channel link for Kick.", 400, "STREAMING_PROVIDER_MISMATCH");
  }
  return parsed.toString();
}

function providerLoginFromUrl(provider: StreamingProvider, channelUrl: string) {
  const parsed = new URL(channelUrl);
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split("/").filter(Boolean);
  if (provider === "twitch" && host.endsWith("twitch.tv")) return segments[0] ?? null;
  if (provider === "kick" && (host === "kick.com" || host === "www.kick.com" || host === "player.kick.com")) return segments[0] ?? null;
  return null;
}

function allowedEmbedParent() {
  try {
    return new URL(publicOrigin()).hostname;
  } catch {
    return "skillsroom.xyz";
  }
}

function twitchEmbedUrl(login: string | null | undefined) {
  if (!login) return null;
  return `https://player.twitch.tv/?channel=${encodeURIComponent(login)}&parent=${encodeURIComponent(allowedEmbedParent())}`;
}

function kickEmbedUrl(login: string | null | undefined) {
  if (!login) return null;
  return `https://player.kick.com/${encodeURIComponent(login)}`;
}

function pkcePair() {
  const codeVerifier = crypto.randomBytes(64).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge };
}

async function postForm<T>(url: string, body: URLSearchParams): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body
  });
  if (!response.ok) {
    throw new AppError("The streaming provider did not accept the connection request.", 502, "STREAMING_PROVIDER_TOKEN_FAILED");
  }
  return response.json() as Promise<T>;
}

async function getJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  const response = await fetch(url, { headers });
  if (response.status === 401 || response.status === 403) {
    throw new AppError("Reconnect this streaming account before checking live status.", 409, "STREAMING_ACCOUNT_REAUTH_REQUIRED");
  }
  if (!response.ok) {
    throw new AppError("The streaming provider could not be reached right now.", 502, "STREAMING_PROVIDER_UNAVAILABLE");
  }
  return response.json() as Promise<T>;
}

async function exchangeYoutubeCode(code: string, redirectUri?: string | null) {
  const token = await postForm<{
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  }>(
    "https://oauth2.googleapis.com/token",
    new URLSearchParams({
      client_id: process.env.YOUTUBE_STREAM_CLIENT_ID ?? "",
      client_secret: process.env.YOUTUBE_STREAM_CLIENT_SECRET ?? "",
      code,
      grant_type: "authorization_code",
      redirect_uri: callbackUrl("youtube", redirectUri)
    })
  );

  const channel = await getJson<{
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { default?: { url?: string } };
      };
    }>;
  }>(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
    { authorization: `Bearer ${token.access_token}` }
  );

  const item = channel.items?.[0];
  if (!item) throw new AppError("No YouTube channel was found for this account.", 409, "STREAMING_YOUTUBE_CHANNEL_NOT_FOUND");
  const handle = item.snippet?.customUrl ?? item.id;
  return {
    providerAccountId: item.id,
    providerLogin: handle,
    displayName: item.snippet?.title || "YouTube channel",
    channelUrl: handle.startsWith("@") ? `https://www.youtube.com/${handle}` : `https://www.youtube.com/channel/${item.id}`,
    avatarUrl: item.snippet?.thumbnails?.default?.url ?? null,
    scopes: token.scope?.split(" ").filter(Boolean) ?? [YOUTUBE_SCOPE],
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? null,
    tokenExpiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000).toISOString() : null
  };
}

async function exchangeTwitchCode(code: string, redirectUri?: string | null) {
  const clientId = twitchClientId();
  const token = await postForm<{
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string[];
  }>(
    "https://id.twitch.tv/oauth2/token",
    new URLSearchParams({
      client_id: clientId,
      client_secret: twitchClientSecret(),
      code,
      grant_type: "authorization_code",
      redirect_uri: callbackUrl("twitch", redirectUri)
    })
  );

  const user = await getJson<{
    data?: Array<{
      id: string;
      login: string;
      display_name: string;
      profile_image_url?: string;
    }>;
  }>(
    "https://api.twitch.tv/helix/users",
    {
      authorization: `Bearer ${token.access_token}`,
      "client-id": clientId
    }
  );
  const item = user.data?.[0];
  if (!item) throw new AppError("No Twitch channel was found for this account.", 409, "STREAMING_TWITCH_CHANNEL_NOT_FOUND");
  return {
    providerAccountId: item.id,
    providerLogin: item.login,
    displayName: item.display_name || item.login,
    channelUrl: `https://www.twitch.tv/${item.login}`,
    avatarUrl: item.profile_image_url ?? null,
    scopes: token.scope ?? [TWITCH_SCOPE],
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? null,
    tokenExpiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000).toISOString() : null
  };
}

async function exchangeKickCode(code: string, redirectUri: string | null | undefined, codeVerifier: string | null | undefined) {
  if (!codeVerifier) {
    throw new AppError("This Kick connection link has expired. Try again.", 400, "STREAMING_OAUTH_STATE_INVALID");
  }
  const token = await postForm<{
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  }>(
    "https://id.kick.com/oauth/token",
    new URLSearchParams({
      client_id: kickClientId(),
      client_secret: kickClientSecret(),
      code,
      code_verifier: codeVerifier,
      grant_type: "authorization_code",
      redirect_uri: callbackUrl("kick", redirectUri)
    })
  );

  const channels = await getJson<{
    data?: Array<{
      broadcaster_user_id?: number;
      slug?: string;
      banner_picture?: string;
      channel_description?: string;
      stream_title?: string;
      stream?: {
        is_live?: boolean;
        thumbnail?: string;
      };
    }>;
  }>(
    "https://api.kick.com/public/v1/channels",
    { authorization: `Bearer ${token.access_token}` }
  );
  const users = await getJson<{
    data?: Array<{
      name?: string;
      profile_picture?: string;
      user_id?: number;
    }>;
  }>(
    "https://api.kick.com/public/v1/users",
    { authorization: `Bearer ${token.access_token}` }
  );

  const channel = channels.data?.[0];
  if (!channel?.broadcaster_user_id || !channel.slug) {
    throw new AppError("No Kick channel was found for this account.", 409, "STREAMING_KICK_CHANNEL_NOT_FOUND");
  }
  const user = users.data?.find((item) => item.user_id === channel.broadcaster_user_id) ?? users.data?.[0];

  return {
    providerAccountId: String(channel.broadcaster_user_id),
    providerLogin: channel.slug,
    displayName: user?.name || channel.slug,
    channelUrl: `https://kick.com/${channel.slug}`,
    avatarUrl: user?.profile_picture ?? channel.stream?.thumbnail ?? channel.banner_picture ?? null,
    scopes: token.scope?.split(" ").filter(Boolean) ?? KICK_SCOPE.split(" "),
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? null,
    tokenExpiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000).toISOString() : null
  };
}

async function exchangeStreamingCode(provider: StreamingProvider, code: string, redirectUri: string | null, codeVerifier: string | null) {
  if (provider === "youtube") return exchangeYoutubeCode(code, redirectUri);
  if (provider === "twitch") return exchangeTwitchCode(code, redirectUri);
  return exchangeKickCode(code, redirectUri, codeVerifier);
}

async function assertTournamentStreamerAccess(actor: AuthenticatedUser, tournamentId: string) {
  if (isOperator(actor)) return;
  const tournament = await tournamentQueries.findById(tournamentId);
  if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
  if (tournament.created_by_user_id === actor.id) return;
  const host = await tournamentQueries.findActiveHostForUser(tournamentId, actor.id);
  if (host && host.role !== "sponsor") return;
  throw new AppError("You do not have access to assign streamers for this tournament.", 403, "TOURNAMENT_STREAMER_FORBIDDEN");
}

export const streamingAccountService = {
  listMine: async (actor: AuthenticatedUser) => ({
    accounts: (await streamingAccountQueries.listForUser(actor.id)).map(safeAccount)
  }),

  startOauth: async (actor: AuthenticatedUser, provider: StreamingProvider, redirectPath?: string | null, redirectUri?: string | null) => {
    if (!providerConfigured(provider)) {
      throw new AppError("This streaming connection is not configured yet.", 503, "STREAMING_PROVIDER_NOT_CONFIGURED");
    }
    encryptionKey();
    const normalizedRedirectUri = normalizeOauthRedirectUri(redirectUri) ?? callbackUrl(provider);
    const state = crypto.randomBytes(32).toString("base64url");
    const pkce = provider === "kick" ? pkcePair() : null;
    await streamingAccountQueries.createOauthState({
      state,
      userId: actor.id,
      provider,
      redirectPath: normalizeRedirectPath(redirectPath),
      redirectUri: normalizedRedirectUri,
      codeVerifier: pkce?.codeVerifier ?? null,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString()
    });

    const url =
      provider === "youtube"
        ? new URL("https://accounts.google.com/o/oauth2/v2/auth")
        : provider === "twitch"
          ? new URL("https://id.twitch.tv/oauth2/authorize")
          : new URL("https://id.kick.com/oauth/authorize");
    url.searchParams.set(
      "client_id",
      provider === "youtube" ? process.env.YOUTUBE_STREAM_CLIENT_ID ?? "" : provider === "twitch" ? twitchClientId() : kickClientId()
    );
    url.searchParams.set("redirect_uri", normalizedRedirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", provider === "youtube" ? YOUTUBE_SCOPE : provider === "twitch" ? TWITCH_SCOPE : KICK_SCOPE);
    url.searchParams.set("state", state);
    if (provider === "youtube") {
      url.searchParams.set("access_type", "offline");
      url.searchParams.set("prompt", "consent");
    }
    if (provider === "kick" && pkce) {
      url.searchParams.set("code_challenge", pkce.codeChallenge);
      url.searchParams.set("code_challenge_method", "S256");
    }

    await securityEventService.record({
      event: "streaming.oauth.started",
      actor,
      message: "Streaming OAuth connection started.",
      metadata: { provider }
    });
    return { authorization_url: url.toString(), redirect_uri: normalizedRedirectUri, state };
  },

  completeOauth: async (state: string, code: string) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const oauthState = await streamingAccountQueries.consumeOauthState(state, client);
      if (!oauthState) throw new AppError("This streaming connection link has expired. Try again.", 400, "STREAMING_OAUTH_STATE_INVALID");
      const redirectUri = typeof oauthState.metadata?.redirect_uri === "string" ? oauthState.metadata.redirect_uri : null;
      const profile = await exchangeStreamingCode(oauthState.provider, code, redirectUri, oauthState.code_verifier);
      const existing = await streamingAccountQueries.findByProviderAccount(oauthState.provider, profile.providerAccountId, client);
      if (existing && existing.user_id !== oauthState.user_id) {
        throw new AppError("That streaming account is already connected to another Skillsroom user.", 409, "STREAMING_ACCOUNT_ALREADY_LINKED");
      }
      const account = await streamingAccountQueries.upsert(
        {
          userId: oauthState.user_id,
          provider: oauthState.provider,
          providerAccountId: profile.providerAccountId,
          providerLogin: profile.providerLogin,
          displayName: profile.displayName,
          channelUrl: profile.channelUrl,
          avatarUrl: profile.avatarUrl,
          status: "connected",
          scopes: profile.scopes,
          accessTokenEncrypted: encryptToken(profile.accessToken),
          refreshTokenEncrypted: encryptToken(profile.refreshToken),
          tokenExpiresAt: profile.tokenExpiresAt,
          metadata: { connected_via: "oauth" }
        },
        client
      );
      await client.query("COMMIT");
      return { account: safeAccount(account), redirect_path: oauthState.redirect_path ?? "/profile" };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  connectManual: async (
    actor: AuthenticatedUser,
    input: { provider: StreamingProvider; channelUrl: string; displayName: string; providerAccountId?: string | null; providerLogin?: string | null }
  ) => {
    const channelUrl = validateManualProviderUrl(input.provider, input.channelUrl);
    const providerAccountId = manualStreamingAccountIdentity(input.provider, channelUrl, actor.id, input.providerAccountId);
    const account = await streamingAccountQueries.upsert({
      userId: actor.id,
      provider: input.provider,
      providerAccountId,
      providerLogin: input.providerLogin ?? providerLoginFromUrl(input.provider, channelUrl),
      displayName: input.displayName,
      channelUrl,
      status: "manual",
      metadata: { connected_via: "manual" }
    });
    await securityEventService.record({
      event: "streaming.manual.connected",
      actor,
      message: "Manual streaming channel connected.",
      metadata: { provider: input.provider, streaming_account_id: account.id }
    });
    return { account: safeAccount(account) };
  },

  disconnect: async (actor: AuthenticatedUser, accountId: string) => {
    const account = await streamingAccountQueries.revoke(accountId, actor.id);
    await securityEventService.record({
      event: "streaming.account.revoked",
      actor,
      message: "Streaming account disconnected.",
      metadata: { provider: account.provider, streaming_account_id: account.id }
    });
    return { account: safeAccount(account) };
  },

  syncLiveStatus: async (actor: AuthenticatedUser, accountId: string) => {
    const account = await streamingAccountQueries.findById(accountId);
    if (!account || account.user_id !== actor.id) {
      throw new AppError("Streaming account was not found.", 404, "STREAMING_ACCOUNT_NOT_FOUND");
    }
    if (account.status === "manual" || !account.access_token_encrypted) {
      const isEmbeddableManualChannel = account.provider === "twitch" || account.provider === "kick";
      const updated = await streamingAccountQueries.updateLiveStatus(account.id, {
        liveStatus: "unknown",
        liveStreamUrl: isEmbeddableManualChannel ? account.channel_url : null,
        liveEmbedUrl: account.provider === "twitch" ? twitchEmbedUrl(account.provider_login) : account.provider === "kick" ? kickEmbedUrl(account.provider_login) : null,
        metadata: { live_sync: "manual_account" }
      });
      return { account: safeAccount(updated) };
    }

    try {
      const token = decryptToken(account.access_token_encrypted);
      if (account.provider === "youtube") {
        const live = await getJson<{
          items?: Array<{ id: string; snippet?: { title?: string } }>;
        }>(
          "https://www.googleapis.com/youtube/v3/liveBroadcasts?part=id,snippet,status&mine=true&broadcastStatus=active&maxResults=1",
          { authorization: `Bearer ${token}` }
        );
        const item = live.items?.[0];
        const updated = await streamingAccountQueries.updateLiveStatus(account.id, {
          liveStatus: item ? "live" : "offline",
          liveStreamUrl: item ? `https://www.youtube.com/watch?v=${item.id}` : account.channel_url,
          liveEmbedUrl: item ? `https://www.youtube.com/embed/${item.id}` : null,
          liveTitle: item?.snippet?.title ?? null
        });
        return { account: safeAccount(updated) };
      }

      if (account.provider === "kick") {
        const live = await getJson<{
          data?: Array<{ title?: string; channel?: { slug?: string } }>;
        }>(
          `https://api.kick.com/public/v1/users/livestreams?user_id=${encodeURIComponent(account.provider_account_id)}`,
          { authorization: `Bearer ${token}` }
        );
        const item = live.data?.[0];
        const login = item?.channel?.slug ?? account.provider_login;
        const updated = await streamingAccountQueries.updateLiveStatus(account.id, {
          liveStatus: item ? "live" : "offline",
          liveStreamUrl: login ? `https://kick.com/${login}` : account.channel_url,
          liveEmbedUrl: item ? kickEmbedUrl(login) : null,
          liveTitle: item?.title ?? null
        });
        return { account: safeAccount(updated) };
      }

      const live = await getJson<{
        data?: Array<{ title?: string; user_login?: string }>;
      }>(
        `https://api.twitch.tv/helix/streams?user_id=${encodeURIComponent(account.provider_account_id)}`,
        { authorization: `Bearer ${token}`, "client-id": twitchClientId() }
      );
      const item = live.data?.[0];
      const login = item?.user_login ?? account.provider_login;
      const updated = await streamingAccountQueries.updateLiveStatus(account.id, {
        liveStatus: item ? "live" : "offline",
        liveStreamUrl: item && login ? `https://www.twitch.tv/${login}` : account.channel_url,
        liveEmbedUrl: item ? twitchEmbedUrl(login) : null,
        liveTitle: item?.title ?? null
      });
      return { account: safeAccount(updated) };
    } catch (error) {
      if (error instanceof AppError && error.code === "STREAMING_ACCOUNT_REAUTH_REQUIRED") {
        const updated = await streamingAccountQueries.updateLiveStatus(account.id, {
          liveStatus: "unavailable",
          status: "needs_reauth",
          metadata: { live_sync: "reauth_required" }
        });
        return { account: safeAccount(updated) };
      }
      throw error;
    }
  },

  assignTournamentStreamer: async (
    actor: AuthenticatedUser,
    tournamentId: string,
    input: { streamingAccountId: string; label?: string; isPrimary?: boolean }
  ) => {
    await assertTournamentStreamerAccess(actor, tournamentId);
    const account = await streamingAccountQueries.findById(input.streamingAccountId);
    if (!account || account.status === "revoked") {
      throw new AppError("Streaming account was not found.", 404, "STREAMING_ACCOUNT_NOT_FOUND");
    }
    const assignment = await streamingAccountQueries.assignOfficialStreamer({
      tournamentId,
      streamingAccountId: account.id,
      assignedByUserId: actor.id,
      label: input.label || account.display_name,
      isPrimary: input.isPrimary ?? false,
      metadata: { provider: account.provider }
    });
    await securityEventService.record({
      event: "tournament.streaming.assigned",
      actor,
      message: "Tournament official streamer assigned.",
      metadata: { tournament_id: tournamentId, streaming_account_id: account.id }
    });
    return { assignment, account: safeAccount(account) };
  },

  listTournamentStreamers: async (tournamentId: string) => ({
    streamers: (await streamingAccountQueries.listOfficialStreamers(tournamentId)).map((item) => safeAccount(item))
  })
};
