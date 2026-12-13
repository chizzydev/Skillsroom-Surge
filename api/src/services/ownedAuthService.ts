import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { env } from "../config/env.js";
import { dbPool } from "../config/db.js";
import { authQueries } from "../db/queries/authQueries.js";
import {
  appUserQueries,
  type AppUserRow,
} from "../db/queries/appUserQueries.js";
import { profileQueries } from "../db/queries/profileQueries.js";
import type { Queryable } from "../db/dbTypes.js";
import { hashPassword, verifyPassword } from "./passwordService.js";
import { verifyGoogleIdToken } from "./googleIdentityService.js";
import { communityReferralService } from "./communityReferralService.js";
import { createStepUpToken, getStepUpExpiresAt } from "./adminStepUpService.js";
import {
  authEmailConfigured,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "./authEmailService.js";
import type {
  AuthAttemptContext,
  AuthenticatedUser,
  AuthSessionResponse,
  AuthSessionSummary,
} from "../types/auth.js";
import type {
  EmailVerificationCompleteRequest,
  EmailVerificationRequest,
  GoogleAuthRequest,
  LoginRequest,
  OwnerSetupRequest,
  PasswordResetCompleteRequest,
  PasswordResetRequest,
  RegisterRequest,
  StepUpRequest,
} from "../validators/authValidator.js";
import { AppError } from "../utils/AppError.js";
import { normalizeUsername } from "../utils/identity.js";

const ACCESS_TOKEN_PREFIX = "skillrooms";
const ACCESS_TOKEN_TYPE = "access";
const REFRESH_TOKEN_BYTES = 48;
const RESET_TOKEN_BYTES = 32;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
const EMAIL_VERIFICATION_TOKEN_BYTES = 32;
const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;

type AccessTokenPayload = {
  sub: string;
  sid: string;
  email?: string;
  role: AuthenticatedUser["role"];
  status: AuthenticatedUser["status"];
  provider: "skill-rooms";
  type: typeof ACCESS_TOKEN_TYPE;
  iat: number;
  exp: number;
};

function toAuthUser(
  row: AppUserRow,
  sessionId?: string,
  payload?: Partial<AccessTokenPayload>,
): AuthenticatedUser {
  return {
    id: row.id,
    email: row.email ?? undefined,
    emailVerified: row.email_verified,
    role: row.role,
    status: row.status,
    provider: "skill-rooms",
    sessionId,
    issuedAt: payload?.iat,
    expiresAt: payload?.exp,
  };
}

function hashOpaqueToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function hashIp(ipAddress?: string) {
  return ipAddress
    ? createHash("sha256").update(ipAddress).digest("hex")
    : undefined;
}

function sign(encodedPayload: string) {
  return createHmac("sha256", env.SKILL_ROOMS_ACCESS_TOKEN_SECRET)
    .update(encodedPayload)
    .digest("base64url");
}

function safeEqual(provided: string, expected: string) {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function encodePayload(payload: AccessTokenPayload) {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodePayload(encodedPayload: string): AccessTokenPayload {
  return JSON.parse(
    Buffer.from(encodedPayload, "base64url").toString("utf8"),
  ) as AccessTokenPayload;
}

function createAccessToken(user: AuthenticatedUser, sessionId: string) {
  const now = Date.now();
  const exp = Math.floor(
    (now + env.SKILL_ROOMS_ACCESS_TOKEN_TTL_MINUTES * 60 * 1000) / 1000,
  );
  const payload: AccessTokenPayload = {
    sub: user.id,
    sid: sessionId,
    email: user.email,
    role: user.role,
    status: user.status,
    provider: "skill-rooms",
    type: ACCESS_TOKEN_TYPE,
    iat: Math.floor(now / 1000),
    exp,
  };
  const encodedPayload = encodePayload(payload);
  return {
    token: `${ACCESS_TOKEN_PREFIX}.${encodedPayload}.${sign(encodedPayload)}`,
    expiresAt: new Date(exp * 1000),
  };
}

function createRefreshToken() {
  return randomBytes(REFRESH_TOKEN_BYTES).toString("base64url");
}

function verificationUrl(token: string) {
  return new URL(
    `/verify-email?token=${encodeURIComponent(token)}`,
    env.WEB_APP_ORIGIN,
  ).toString();
}

function resetPasswordUrl(token: string) {
  return new URL(
    `/reset-password?token=${encodeURIComponent(token)}`,
    env.WEB_APP_ORIGIN,
  ).toString();
}

function cleanUsername(value: string) {
  return value.trim();
}

function usernameFromEmail(email: string) {
  const localPart = email.split("@")[0] ?? "player";
  const normalized = normalizeUsername(localPart.replace(/[.-]/g, "_"));
  return normalized.length >= 3
    ? normalized.slice(0, 18)
    : `player_${randomBytes(2).toString("hex")}`;
}

function usernameFromGoogleAccount(input: {
  displayName?: string;
  email: string;
}) {
  const normalizedDisplayName = normalizeUsername(
    input.displayName?.replace(/\s+/g, "_") ?? "",
  );
  return normalizedDisplayName.length >= 3
    ? normalizedDisplayName.slice(0, 18)
    : usernameFromEmail(input.email);
}

async function createStarterProfile(
  input: {
    userId: string;
    username: string;
    displayName?: string;
    avatarUrl?: string;
    source: string;
  },
  client: Queryable,
) {
  const username = cleanUsername(input.username);
  const usernameNormalized = normalizeUsername(username);
  if (usernameNormalized.length < 3) {
    throw new AppError("Username is not valid.", 400, "INVALID_USERNAME");
  }

  const existingProfile = await profileQueries.findProfileByUsernameNormalized(
    usernameNormalized,
    client,
  );
  if (existingProfile && existingProfile.user_id !== input.userId) {
    throw new AppError(
      "That username is already taken.",
      409,
      "USERNAME_EXISTS",
    );
  }

  return profileQueries.upsertProfile(
    {
      userId: input.userId,
      username,
      usernameNormalized,
      displayName: input.displayName ?? username,
      region: "NG",
      timezone: "Africa/Lagos",
      avatarUrl: input.avatarUrl,
      visibility: "room_participants",
      metadata: { source: input.source },
    },
    client,
  );
}

async function nextAvailableUsername(base: string, db: Queryable) {
  const cleanBase =
    normalizeUsername(base).slice(0, 18) ||
    `player_${randomBytes(2).toString("hex")}`;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate =
      attempt === 0
        ? cleanBase
        : `${cleanBase}_${randomBytes(2).toString("hex")}`;
    const existing = await profileQueries.findProfileByUsernameNormalized(
      candidate,
      db,
    );
    if (!existing) return candidate;
  }
  return `player_${randomBytes(5).toString("hex")}`;
}

// Internal session issuer: callers must authenticate the account before invoking.
export async function buildSessionResponse(
  userRow: AppUserRow,
  context: AuthAttemptContext,
  db: Queryable = dbPool,
): Promise<AuthSessionResponse> {
  if (userRow.status !== "active") {
    throw new AppError(
      "Authenticated account is not active.",
      403,
      "ACCOUNT_NOT_ACTIVE",
    );
  }

  const refreshToken = createRefreshToken();
  const refreshTokenExpiresAt = new Date(
    Date.now() + env.SKILL_ROOMS_REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  );
  const session = await authQueries.createSession(
    {
      userId: userRow.id,
      refreshTokenHash: hashOpaqueToken(refreshToken),
      expiresAt: refreshTokenExpiresAt,
      userAgent: context.userAgent,
      ipHash: hashIp(context.ipAddress),
    },
    db,
  );
  const user = toAuthUser(userRow, session.id);
  const { token, expiresAt } = createAccessToken(user, session.id);

  return {
    user,
    access_token: token,
    refresh_token: refreshToken,
    access_token_expires_at: expiresAt.toISOString(),
    refresh_token_expires_at: refreshTokenExpiresAt.toISOString(),
  };
}

export const ownedAuthService = {
  ownerSetupStatus: async (): Promise<{
    owner_exists: boolean;
    setup_available: boolean;
  }> => {
    const ownerExists = await appUserQueries.hasPlatformOwner();
    return {
      owner_exists: ownerExists,
      setup_available: env.NODE_ENV !== "production" && !ownerExists,
    };
  },

  setupFirstOwner: async (
    input: OwnerSetupRequest,
    context: AuthAttemptContext,
  ): Promise<AuthSessionResponse> => {
    if (env.NODE_ENV === "production")
      throw new AppError(
        "Owner setup is managed during deployment.",
        403,
        "PUBLIC_OWNER_SETUP_DISABLED",
      );
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const ownerExists = await appUserQueries.hasPlatformOwner(client);
      if (ownerExists) {
        throw new AppError(
          "Platform owner has already been configured.",
          409,
          "OWNER_ALREADY_CONFIGURED",
        );
      }

      const existing = await appUserQueries.findByEmail(input.email, client);
      const ownerId = existing?.id ?? randomUUID();
      const user = await appUserQueries.upsert(
        {
          id: ownerId,
          email: input.email,
          displayName: input.display_name ?? "Skillsroom Owner",
          role: "owner",
          status: "active",
        },
        client,
      );

      await authQueries.createCredential(
        user.id,
        await hashPassword(input.password),
        client,
      );
      await client.query(
        `INSERT INTO team_members (user_id, role, status, is_platform_owner, ownership_percentage, activated_at)
         VALUES ($1, 'owner', 'active', TRUE, 100, NOW())
         ON CONFLICT (is_platform_owner) WHERE is_platform_owner = TRUE DO UPDATE
           SET user_id = EXCLUDED.user_id,
               role = 'owner',
               status = 'active',
               ownership_percentage = 100,
               activated_at = COALESCE(team_members.activated_at, NOW()),
               updated_at = NOW()`,
        [user.id],
      );
      await authQueries.recordAuditEvent(
        {
          eventName: "auth.owner_setup_completed",
          userId: user.id,
          email: user.email ?? undefined,
          ipHash: hashIp(context.ipAddress),
          userAgent: context.userAgent,
        },
        client,
      );
      await client.query("COMMIT");
      return buildSessionResponse(user, context);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  register: async (
    input: RegisterRequest,
    context: AuthAttemptContext,
  ): Promise<{
    verification_required: true;
    email: string;
    verification_token?: string;
  }> => {
    if (env.NODE_ENV === "production" && !authEmailConfigured()) {
      throw new AppError(
        "Email verification is not ready right now. Please try again shortly.",
        503,
        "EMAIL_VERIFICATION_UNAVAILABLE",
      );
    }

    const existing = await appUserQueries.findByEmail(input.email);
    if (existing) {
      await authQueries.recordLoginAttempt({
        email: input.email,
        success: false,
        reason: "email_already_exists",
        ipHash: hashIp(context.ipAddress),
        userAgent: context.userAgent,
      });
      throw new AppError(
        "An account with this email already exists.",
        409,
        "EMAIL_EXISTS",
      );
    }

    const usernameNormalized = normalizeUsername(input.username);
    const existingProfile =
      await profileQueries.findProfileByUsernameNormalized(usernameNormalized);
    if (existingProfile) {
      await authQueries.recordLoginAttempt({
        email: input.email,
        success: false,
        reason: "username_already_exists",
        ipHash: hashIp(context.ipAddress),
        userAgent: context.userAgent,
      });
      throw new AppError(
        "That username is already taken.",
        409,
        "USERNAME_EXISTS",
      );
    }

    const verificationToken = randomBytes(
      EMAIL_VERIFICATION_TOKEN_BYTES,
    ).toString("base64url");
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const user = await appUserQueries.upsert(
        {
          id: randomUUID(),
          email: input.email,
          emailVerified: false,
          emailVerifiedAt: null,
          displayName: input.username,
          role: "player",
          status: "active",
        },
        client,
      );
      await authQueries.createCredential(
        user.id,
        await hashPassword(input.password),
        client,
      );
      await createStarterProfile(
        {
          userId: user.id,
          username: input.username,
          displayName: input.username,
          source: "credentials_register",
        },
        client,
      );
      await communityReferralService.ensureCodeForUser(user.id, client);
      await communityReferralService.attributeReferralOnRegistration(
        {
          referredUserId: user.id,
          referralCode: input.referral_code,
          context,
          channel: "credentials_register",
        },
        client,
      );
      await authQueries.recordAuditEvent(
        {
          eventName: "auth.registered",
          userId: user.id,
          email: user.email ?? undefined,
          ipHash: hashIp(context.ipAddress),
          userAgent: context.userAgent,
        },
        client,
      );
      await authQueries.createEmailVerificationToken(
        {
          userId: user.id,
          email: input.email,
          tokenHash: hashOpaqueToken(verificationToken),
          expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
        },
        client,
      );
      await client.query("COMMIT");
      if (authEmailConfigured()) {
        await sendVerificationEmail({
          email: input.email,
          verificationUrl: verificationUrl(verificationToken),
        });
      }
      return {
        verification_required: true,
        email: input.email,
        ...(env.NODE_ENV === "production"
          ? {}
          : { verification_token: verificationToken }),
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  login: async (
    input: LoginRequest,
    context: AuthAttemptContext,
  ): Promise<AuthSessionResponse> => {
    const identifier = input.identifier.trim();
    const user = await appUserQueries.findByEmailOrUsername(identifier);
    const credential = user ? await authQueries.findCredential(user.id) : null;
    const isValid = credential
      ? await verifyPassword(input.password, credential.password_hash)
      : false;

    if (!user || !credential || !isValid) {
      await authQueries.recordLoginAttempt({
        email: identifier,
        userId: user?.id,
        success: false,
        reason: "invalid_credentials",
        ipHash: hashIp(context.ipAddress),
        userAgent: context.userAgent,
      });
      throw new AppError(
        "Invalid email, username, or password.",
        401,
        "INVALID_CREDENTIALS",
      );
    }

    if (user.status !== "active") {
      await authQueries.recordLoginAttempt({
        email: identifier,
        userId: user.id,
        success: false,
        reason: "account_not_active",
        ipHash: hashIp(context.ipAddress),
        userAgent: context.userAgent,
      });
      throw new AppError(
        "This account is not active right now.",
        403,
        "ACCOUNT_NOT_ACTIVE",
      );
    }

    if (!user.email_verified) {
      await authQueries.recordLoginAttempt({
        email: identifier,
        userId: user.id,
        success: false,
        reason: "email_not_verified",
        ipHash: hashIp(context.ipAddress),
        userAgent: context.userAgent,
      });
      throw new AppError(
        "Check your email and confirm your account before signing in.",
        403,
        "EMAIL_NOT_VERIFIED",
      );
    }

    await authQueries.recordLoginAttempt({
      email: identifier,
      userId: user.id,
      success: true,
      ipHash: hashIp(context.ipAddress),
      userAgent: context.userAgent,
    });

    return buildSessionResponse(user, context);
  },

  confirmAdminStepUp: async (
    actor: AuthenticatedUser,
    input: StepUpRequest,
    context: AuthAttemptContext,
  ): Promise<{ step_up_token: string; expires_at: string }> => {
    if (!["support", "moderator", "admin", "owner"].includes(actor.role)) {
      throw new AppError(
        "This action is only available to admin accounts.",
        403,
        "ADMIN_STEP_UP_FORBIDDEN",
      );
    }
    if (!actor.sessionId) {
      throw new AppError(
        "Your session has ended. Sign in again and try once more.",
        401,
        "SESSION_REQUIRED",
      );
    }

    const credential = await authQueries.findCredential(actor.id);
    if (!credential) {
      throw new AppError(
        "This admin account does not have a Skillsroom password yet.",
        409,
        "STEP_UP_PASSWORD_NOT_CONFIGURED",
      );
    }

    const isValid = await verifyPassword(
      input.password,
      credential.password_hash,
    );
    if (!isValid) {
      await authQueries.recordAuditEvent({
        eventName: "auth.step_up_failed",
        userId: actor.id,
        sessionId: actor.sessionId,
        email: actor.email,
        ipHash: hashIp(context.ipAddress),
        userAgent: context.userAgent,
        metadata: { reason: "invalid_password" },
      });
      throw new AppError(
        "That password was not correct.",
        401,
        "STEP_UP_INVALID_CREDENTIALS",
      );
    }

    const issuedAtMs = Date.now();
    const stepUpToken = createStepUpToken(actor, issuedAtMs);
    const expiresAt = getStepUpExpiresAt(issuedAtMs);

    await authQueries.recordAuditEvent({
      eventName: "auth.step_up_confirmed",
      userId: actor.id,
      sessionId: actor.sessionId,
      email: actor.email,
      ipHash: hashIp(context.ipAddress),
      userAgent: context.userAgent,
    });

    return {
      step_up_token: stepUpToken,
      expires_at: expiresAt.toISOString(),
    };
  },

  requestEmailVerification: async (
    input: EmailVerificationRequest,
    context: AuthAttemptContext,
  ): Promise<{
    sent: boolean;
    already_verified?: boolean;
    verification_token?: string;
  }> => {
    if (env.NODE_ENV === "production" && !authEmailConfigured()) {
      throw new AppError(
        "Email verification is not ready right now. Please try again shortly.",
        503,
        "EMAIL_VERIFICATION_UNAVAILABLE",
      );
    }

    const user = await appUserQueries.findByEmail(input.email);
    if (!user) return { sent: true };
    if (user.email_verified) return { sent: true, already_verified: true };

    const token = randomBytes(EMAIL_VERIFICATION_TOKEN_BYTES).toString(
      "base64url",
    );
    await authQueries.createEmailVerificationToken({
      userId: user.id,
      email: input.email,
      tokenHash: hashOpaqueToken(token),
      expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
    });
    await authQueries.recordAuditEvent({
      eventName: "auth.email_verification_requested",
      userId: user.id,
      email: user.email ?? undefined,
      ipHash: hashIp(context.ipAddress),
      userAgent: context.userAgent,
    });

    if (authEmailConfigured()) {
      await sendVerificationEmail({
        email: input.email,
        verificationUrl: verificationUrl(token),
      });
    }

    return {
      sent: true,
      ...(env.NODE_ENV === "production" ? {} : { verification_token: token }),
    };
  },

  completeEmailVerification: async (
    input: EmailVerificationCompleteRequest,
    context: AuthAttemptContext,
  ): Promise<{ email_verified: true }> => {
    const consumed = await authQueries.consumeEmailVerificationToken(
      hashOpaqueToken(input.token),
    );
    if (!consumed) {
      throw new AppError(
        "This verification link is no longer valid.",
        400,
        "INVALID_EMAIL_VERIFICATION_TOKEN",
      );
    }

    await appUserQueries.markEmailVerified(consumed.user_id);
    await authQueries.recordAuditEvent({
      eventName: "auth.email_verified",
      userId: consumed.user_id,
      email: consumed.email,
      ipHash: hashIp(context.ipAddress),
      userAgent: context.userAgent,
    });

    return { email_verified: true };
  },

  google: async (
    input: GoogleAuthRequest,
    context: AuthAttemptContext,
  ): Promise<AuthSessionResponse> => {
    const googleAccount = await verifyGoogleIdToken(input.id_token);
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const existingIdentity = await authQueries.findGoogleIdentityBySub(
        googleAccount.sub,
        client,
      );
      let user = existingIdentity
        ? await appUserQueries.findById(existingIdentity.user_id, client)
        : null;

      if (!user) {
        user = await appUserQueries.findByEmail(googleAccount.email, client);
      }

      if (!user) {
        const username = await nextAvailableUsername(
          usernameFromGoogleAccount(googleAccount),
          client,
        );
        user = await appUserQueries.upsert(
          {
            id: randomUUID(),
            email: googleAccount.email,
            emailVerified: true,
            displayName: username,
            role: "player",
            status: "active",
          },
          client,
        );
        await createStarterProfile(
          {
            userId: user.id,
            username,
            displayName: username,
            avatarUrl: googleAccount.avatarUrl,
            source: "google_register",
          },
          client,
        );
        await communityReferralService.ensureCodeForUser(user.id, client);
        await communityReferralService.attributeReferralOnRegistration(
          {
            referredUserId: user.id,
            referralCode: input.referral_code,
            context,
            channel: "google_register",
          },
          client,
        );
      } else {
        if (!user.email_verified) {
          user =
            (await appUserQueries.markEmailVerified(user.id, client)) ?? user;
        }
        const profile = await profileQueries.findProfileByUserId(
          user.id,
          client,
        );
        if (!profile) {
          const username = await nextAvailableUsername(
            usernameFromGoogleAccount(googleAccount),
            client,
          );
          await createStarterProfile(
            {
              userId: user.id,
              username,
              displayName: username,
              avatarUrl: googleAccount.avatarUrl,
              source: "google_link",
            },
            client,
          );
        }
        await communityReferralService.ensureCodeForUser(user.id, client);
      }

      await authQueries.upsertGoogleIdentity(
        {
          userId: user.id,
          googleSub: googleAccount.sub,
          email: googleAccount.email,
          emailVerified: googleAccount.emailVerified,
          displayName: googleAccount.displayName,
          avatarUrl: googleAccount.avatarUrl,
          metadata: {
            linked_by: existingIdentity ? "google_login" : "google_email_match",
          },
        },
        client,
      );
      await authQueries.recordLoginAttempt(
        {
          email: googleAccount.email,
          userId: user.id,
          success: true,
          ipHash: hashIp(context.ipAddress),
          userAgent: context.userAgent,
        },
        client,
      );
      await authQueries.recordAuditEvent(
        {
          eventName: existingIdentity
            ? "auth.google_login"
            : "auth.google_linked",
          userId: user.id,
          email: googleAccount.email,
          ipHash: hashIp(context.ipAddress),
          userAgent: context.userAgent,
        },
        client,
      );
      await client.query("COMMIT");
      return buildSessionResponse(user, context);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  googleLinkStatus: async (actor: AuthenticatedUser) => {
    const identity = await authQueries.findGoogleIdentityByUserId(actor.id);
    return {
      linked: Boolean(identity),
      email: identity?.email ?? null,
      linked_at: identity?.linked_at
        ? new Date(identity.linked_at).toISOString()
        : null,
      last_login_at: identity?.last_login_at
        ? new Date(identity.last_login_at).toISOString()
        : null,
    };
  },

  linkGoogle: async (
    actor: AuthenticatedUser,
    input: GoogleAuthRequest,
    context: AuthAttemptContext,
  ): Promise<{ linked: true; email: string }> => {
    const googleAccount = await verifyGoogleIdToken(input.id_token);
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const user = await appUserQueries.findById(actor.id, client);
      if (!user || user.status !== "active") {
        throw new AppError(
          "This account is not active right now.",
          403,
          "ACCOUNT_NOT_ACTIVE",
        );
      }

      const existingIdentity = await authQueries.findGoogleIdentityBySub(
        googleAccount.sub,
        client,
      );
      if (existingIdentity && existingIdentity.user_id !== actor.id) {
        throw new AppError(
          "That Google account is already linked to another Skillsroom account.",
          409,
          "GOOGLE_ALREADY_LINKED",
        );
      }

      if (!user.email_verified) {
        await appUserQueries.markEmailVerified(user.id, client);
      }

      await authQueries.upsertGoogleIdentity(
        {
          userId: actor.id,
          googleSub: googleAccount.sub,
          email: googleAccount.email,
          emailVerified: googleAccount.emailVerified,
          displayName: googleAccount.displayName,
          avatarUrl: googleAccount.avatarUrl,
          metadata: { linked_by: "account_settings" },
        },
        client,
      );
      await authQueries.recordAuditEvent(
        {
          eventName: existingIdentity
            ? "auth.google_link_refreshed"
            : "auth.google_linked",
          userId: actor.id,
          sessionId: actor.sessionId,
          email: googleAccount.email,
          ipHash: hashIp(context.ipAddress),
          userAgent: context.userAgent,
        },
        client,
      );
      await client.query("COMMIT");
      return { linked: true, email: googleAccount.email };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  refresh: async (
    refreshToken: string,
    context: AuthAttemptContext,
  ): Promise<AuthSessionResponse> => {
    const session = await authQueries.findActiveSessionByRefreshHash(
      hashOpaqueToken(refreshToken),
    );
    if (!session) {
      throw new AppError(
        "Your sign-in has expired. Please sign in again.",
        401,
        "INVALID_REFRESH_TOKEN",
      );
    }

    const user = await appUserQueries.findById(session.user_id);
    if (!user || user.status !== "active") {
      throw new AppError(
        "This account is not active right now.",
        403,
        "ACCOUNT_NOT_ACTIVE",
      );
    }

    const nextRefreshToken = createRefreshToken();
    const refreshTokenExpiresAt = new Date(
      Date.now() + env.SKILL_ROOMS_REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    );
    const rotated = await authQueries.rotateSession({
      sessionId: session.id,
      refreshTokenHash: hashOpaqueToken(nextRefreshToken),
      expiresAt: refreshTokenExpiresAt,
    });
    if (!rotated) {
      throw new AppError(
        "Your sign-in has expired. Please sign in again.",
        401,
        "INVALID_REFRESH_TOKEN",
      );
    }

    const authUser = toAuthUser(user, rotated.id);
    const { token, expiresAt } = createAccessToken(authUser, rotated.id);
    await authQueries.recordAuditEvent({
      eventName: "auth.session_refreshed",
      userId: user.id,
      sessionId: rotated.id,
      email: user.email ?? undefined,
      ipHash: hashIp(context.ipAddress),
      userAgent: context.userAgent,
    });

    return {
      user: authUser,
      access_token: token,
      refresh_token: nextRefreshToken,
      access_token_expires_at: expiresAt.toISOString(),
      refresh_token_expires_at: refreshTokenExpiresAt.toISOString(),
    };
  },

  logout: async (
    refreshToken: string | undefined,
    context: AuthAttemptContext,
  ): Promise<void> => {
    if (!refreshToken) return;
    const refreshTokenHash = hashOpaqueToken(refreshToken);
    const session =
      await authQueries.findActiveSessionByRefreshHash(refreshTokenHash);
    await authQueries.revokeByRefreshHash(refreshTokenHash);
    if (session) {
      await authQueries.recordAuditEvent({
        eventName: "auth.logged_out",
        userId: session.user_id,
        sessionId: session.id,
        ipHash: hashIp(context.ipAddress),
        userAgent: context.userAgent,
      });
    }
  },

  listSessions: async (
    actor: AuthenticatedUser,
    currentSessionId?: string,
  ): Promise<AuthSessionSummary[]> => {
    const sessions = await authQueries.listActiveSessions(actor.id);
    return sessions.map((session) => ({
      id: session.id,
      created_at: new Date(session.created_at).toISOString(),
      updated_at: new Date(session.updated_at).toISOString(),
      expires_at: new Date(session.expires_at).toISOString(),
      last_used_at: session.last_used_at
        ? new Date(session.last_used_at).toISOString()
        : null,
      revoked_at: session.revoked_at
        ? new Date(session.revoked_at).toISOString()
        : null,
      current: session.id === currentSessionId,
      user_agent: session.user_agent,
    }));
  },

  revokeSession: async (
    actor: AuthenticatedUser,
    sessionId: string,
  ): Promise<{ revoked_current_session: boolean }> => {
    const revoked = await authQueries.revokeSession(sessionId, actor.id);
    if (!revoked) {
      throw new AppError(
        "Session not found or does not belong to this account.",
        404,
        "SESSION_NOT_FOUND",
      );
    }
    return { revoked_current_session: sessionId === actor.sessionId };
  },

  revokeOtherSessions: async (
    actor: AuthenticatedUser,
  ): Promise<{ revoked_count: number }> => ({
    revoked_count: await authQueries.revokeOtherSessions(
      actor.id,
      actor.sessionId,
    ),
  }),

  requestPasswordReset: async (
    input: PasswordResetRequest,
    context: AuthAttemptContext,
  ): Promise<{ reset_token?: string }> => {
    if (env.NODE_ENV === "production" && !authEmailConfigured()) {
      throw new AppError(
        "Password email delivery is not configured yet.",
        503,
        "PASSWORD_EMAIL_UNAVAILABLE",
      );
    }

    const user = await appUserQueries.findByEmail(input.email);
    if (!user) return {};

    const token = randomBytes(RESET_TOKEN_BYTES).toString("base64url");
    await authQueries.createPasswordResetToken({
      userId: user.id,
      tokenHash: hashOpaqueToken(token),
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
    });
    await authQueries.recordAuditEvent({
      eventName: "auth.password_reset_requested",
      userId: user.id,
      email: user.email ?? undefined,
      ipHash: hashIp(context.ipAddress),
      userAgent: context.userAgent,
    });

    if (authEmailConfigured()) {
      await sendPasswordResetEmail({
        email: input.email,
        resetUrl: resetPasswordUrl(token),
        label: "Use the link below to set or reset your Skillsroom password:",
      });
    }

    return env.NODE_ENV === "production" ? {} : { reset_token: token };
  },

  completePasswordReset: async (
    input: PasswordResetCompleteRequest,
    context: AuthAttemptContext,
  ): Promise<void> => {
    const consumed = await authQueries.consumePasswordResetToken(
      hashOpaqueToken(input.token),
    );
    if (!consumed) {
      throw new AppError(
        "This password link is no longer valid.",
        400,
        "INVALID_RESET_TOKEN",
      );
    }

    await authQueries.createCredential(
      consumed.user_id,
      await hashPassword(input.password),
    );
    await authQueries.revokeOtherSessions(consumed.user_id);
    await authQueries.recordAuditEvent({
      eventName: "auth.password_reset_completed",
      userId: consumed.user_id,
      ipHash: hashIp(context.ipAddress),
      userAgent: context.userAgent,
    });
  },

  verifyAccessToken: async (token: string): Promise<AuthenticatedUser> => {
    const [prefix, encodedPayload, providedSignature] = token.split(".");
    if (
      prefix !== ACCESS_TOKEN_PREFIX ||
      !encodedPayload ||
      !providedSignature
    ) {
      throw new AppError(
        "Your sign-in details are not valid.",
        401,
        "INVALID_ACCESS_TOKEN",
      );
    }

    const expectedSignature = sign(encodedPayload);
    if (!safeEqual(providedSignature, expectedSignature)) {
      throw new AppError(
        "Your sign-in details are not valid.",
        401,
        "INVALID_ACCESS_TOKEN",
      );
    }

    const payload = decodePayload(encodedPayload);
    if (
      payload.type !== ACCESS_TOKEN_TYPE ||
      payload.exp <= Math.floor(Date.now() / 1000)
    ) {
      throw new AppError(
        "Your sign-in has expired. Please sign in again.",
        401,
        "ACCESS_TOKEN_EXPIRED",
      );
    }

    const session = await authQueries.findActiveSessionById(payload.sid);
    if (!session || session.user_id !== payload.sub) {
      throw new AppError(
        "This session is no longer active. Please sign in again.",
        401,
        "SESSION_REVOKED",
      );
    }

    const user = await appUserQueries.findById(payload.sub);
    if (!user || user.status !== "active") {
      throw new AppError(
        "This account is not active right now.",
        403,
        "ACCOUNT_NOT_ACTIVE",
      );
    }

    await authQueries.touchSession(session.id);
    return toAuthUser(user, session.id, payload);
  },
};
