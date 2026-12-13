import Constants from "expo-constants";

const trimTrailingSlash = (value: string) => value.replace(/\/+$/, "");

const appVariant = Constants.expoConfig?.extra?.appVariant === "development" ? "development" : "production";
const configuredApiBaseUrl = trimTrailingSlash(process.env.EXPO_PUBLIC_SURGE_API_BASE_URL ?? "");
if (!configuredApiBaseUrl) throw new Error("EXPO_PUBLIC_SURGE_API_BASE_URL must be explicitly configured.");
const apiEndpoint = new URL(configuredApiBaseUrl);
if (appVariant === "production" && (apiEndpoint.protocol !== "https:" || /^(localhost|127\.|\[::1\])/.test(apiEndpoint.hostname)))
  throw new Error("The release app requires a public HTTPS API.");
const appScheme = process.env.EXPO_PUBLIC_SURGE_APP_SCHEME ?? (appVariant === "production" ? "skillsroom-surge-championship" : "skillsroom-surge");
const webAppUrl = trimTrailingSlash(process.env.EXPO_PUBLIC_WEB_APP_URL ?? configuredApiBaseUrl);

export const env = {
  apiBaseUrl: configuredApiBaseUrl,
  appVariant,
  appScheme,
  webAppUrl,
  streamingOauthRedirectUri:
    process.env.EXPO_PUBLIC_STREAMING_OAUTH_REDIRECT_URI ??
    `${configuredApiBaseUrl}/streaming/oauth/mobile-callback`,
  googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  googleAndroidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
  googleIosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
};
