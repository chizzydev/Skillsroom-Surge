export type UserRole = "player" | "support" | "moderator" | "admin" | "owner";

export type AuthenticatedUser = {
  id: string;
  email?: string;
  emailVerified?: boolean;
  role: UserRole;
  status: "active" | "locked" | "disabled";
  sessionId?: string;
  provider?: string;
  issuedAt?: number;
  expiresAt?: number;
};

export type AuthAttemptContext = {
  requestId?: string;
  ipAddress?: string;
  userAgent?: string;
  method?: string;
  path?: string;
};

export type AuthSessionSummary = {
  id: string;
  created_at: string;
  updated_at: string;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  current: boolean;
  user_agent?: string | null;
};

export type AuthSessionResponse = {
  user: AuthenticatedUser;
  access_token: string;
  refresh_token: string;
  access_token_expires_at: string;
  refresh_token_expires_at: string;
};

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      authUser?: AuthenticatedUser;
    }
  }
}
