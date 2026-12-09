import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

const googleJwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

type GoogleClaims = {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
};

export async function verifyGoogleIdToken(idToken: string) {
  const audiences = [
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_ANDROID_CLIENT_ID,
    env.GOOGLE_IOS_CLIENT_ID
  ].filter((value): value is string => Boolean(value));

  if (!audiences.length) {
    throw new AppError("Google sign-in is not ready yet.", 503, "GOOGLE_AUTH_NOT_CONFIGURED");
  }

  const { payload } = await jwtVerify(idToken, googleJwks, {
    audience: audiences,
    issuer: ["https://accounts.google.com", "accounts.google.com"]
  });
  const claims = payload as GoogleClaims;

  if (!claims.sub || !claims.email || claims.email_verified !== true) {
    throw new AppError("That Google account could not be verified.", 401, "GOOGLE_ACCOUNT_NOT_VERIFIED");
  }

  return {
    sub: claims.sub,
    email: claims.email.toLowerCase(),
    emailVerified: true,
    displayName: claims.name,
    avatarUrl: claims.picture
  };
}
