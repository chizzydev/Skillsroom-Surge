import { z } from "zod";

const streamingProviderSchema = z.enum(["youtube", "twitch", "kick"]);

export const startStreamingOauthSchema = z.object({
  provider: streamingProviderSchema,
  redirect_path: z.string().trim().min(1).max(240).startsWith("/").optional(),
  redirect_uri: z.string().trim().min(8).max(500).optional()
});

export const completeStreamingOauthSchema = z.object({
  state: z.string().trim().min(24).max(160),
  code: z.string().trim().min(8).max(3000)
});

export const manualStreamingAccountSchema = z.object({
  provider: streamingProviderSchema,
  channel_url: z.string().trim().url().max(500),
  display_name: z.string().trim().min(2).max(120),
  provider_account_id: z.string().trim().min(2).max(180).optional(),
  provider_login: z.string().trim().min(2).max(120).optional()
});

export const streamingAccountParamsSchema = z.object({
  accountId: z.string().uuid()
});

export const tournamentStreamerParamsSchema = z.object({
  tournamentId: z.string().uuid()
});

export const assignTournamentStreamerSchema = z.object({
  streaming_account_id: z.string().uuid(),
  label: z.string().trim().min(2).max(120).optional(),
  is_primary: z.coerce.boolean().default(false)
});
