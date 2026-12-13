import { BoundedResend as Resend } from "../utils/boundedResend.js";
import { env } from "../config/env.js";
import { internalJobQueries } from "../db/queries/internalJobQueries.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { communityQueries } from "../db/queries/communityQueries.js";
import type {
  NotificationPreference,
  UserNotification,
} from "../types/domain.js";
import { logger } from "../utils/logger.js";

const resend = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;

export type EmailNotificationPayload = Pick<
  UserNotification,
  "user_id" | "title" | "body" | "action_url" | "notification_type"
>;

const highPriorityEmailNotificationTypes = new Set([
  "chat_dm_request",
  "match_payout_queued",
  "match_refund_queued",
  "match_result_more_proof_requested",
  "match_result_response_required",
  "match_result_response_reminder",
  "platform_announcement",
  "room_invite",
  "tournament_announcement",
  "tournament_check_in",
  "tournament_host_access_granted",
  "tournament_match_ready",
  "tournament_payout_queued",
  "tournament_refund_queued",
  "tournament_registration",
  "tournament_wallet_refund",
]);

export function isHighPriorityEmailNotificationType(notificationType: string) {
  if (highPriorityEmailNotificationTypes.has(notificationType)) return true;
  if (notificationType.startsWith("marketing")) return true;
  return false;
}

export function isNotificationTypeAllowedForEmail(
  notificationType: string,
  preferences: NotificationPreference,
) {
  if (!preferences.email_enabled) return false;
  if (!isHighPriorityEmailNotificationType(notificationType)) return false;
  if (notificationType === "room_invite")
    return preferences.room_invites_enabled;
  if (
    notificationType === "platform_announcement" ||
    notificationType === "tournament_announcement"
  )
    return true;
  if (notificationType.startsWith("marketing"))
    return preferences.marketing_enabled;
  return preferences.match_updates_enabled;
}

function emailBody(notification: EmailNotificationPayload) {
  const lines = [notification.title, "", notification.body];

  if (notification.action_url) {
    lines.push(
      "",
      `Open in Skillsroom: ${new URL(notification.action_url, env.WEB_APP_ORIGIN).toString()}`,
    );
  }

  lines.push(
    "",
    "You can manage notification preferences from your Skillsroom inbox.",
  );
  return lines.join("\n");
}

export function emailNotificationsConfigured() {
  return Boolean(resend && env.RESEND_FROM_EMAIL);
}

async function deliverNotificationEmail(
  notification: EmailNotificationPayload,
) {
  if (!resend || !env.RESEND_FROM_EMAIL) return;

  const [user, preferences] = await Promise.all([
    appUserQueries.findById(notification.user_id),
    communityQueries.getPreferences(notification.user_id),
  ]);

  if (!user?.email) return;
  if (
    !isNotificationTypeAllowedForEmail(
      notification.notification_type,
      preferences,
    )
  )
    return;

  await resend.emails.send({
    from: env.RESEND_FROM_EMAIL,
    to: user.email,
    replyTo: env.RESEND_REPLY_TO_EMAIL,
    subject: `Skillsroom: ${notification.title}`,
    text: emailBody(notification),
  });
}

export function scheduleNotificationEmails(notifications: UserNotification[]) {
  const emailWorthyNotifications = notifications.filter((notification) =>
    isHighPriorityEmailNotificationType(notification.notification_type),
  );
  if (!emailWorthyNotifications.length || !emailNotificationsConfigured())
    return;
  void enqueueNotificationEmailBatch(emailWorthyNotifications).catch(
    (error) => {
      logger.warn({ err: error }, "Notification email job enqueue failed.");
    },
  );
}

export function scheduleNotificationEmailPayloads(
  notifications: EmailNotificationPayload[],
) {
  const emailWorthyNotifications = notifications.filter((notification) =>
    isHighPriorityEmailNotificationType(notification.notification_type),
  );
  if (!emailWorthyNotifications.length || !emailNotificationsConfigured())
    return;
  void enqueueNotificationEmailBatch(emailWorthyNotifications).catch(
    (error) => {
      logger.warn({ err: error }, "Notification email job enqueue failed.");
    },
  );
}

export async function enqueueNotificationEmailBatch(
  notifications: EmailNotificationPayload[],
) {
  const emailWorthyNotifications = notifications.filter((notification) =>
    isHighPriorityEmailNotificationType(notification.notification_type),
  );
  if (!emailWorthyNotifications.length || !emailNotificationsConfigured())
    return null;
  return internalJobQueries.enqueue({
    kind: "notification.email_batch",
    payload: { notifications: emailWorthyNotifications },
    priority: 80,
    maxAttempts: 3,
  });
}

export async function deliverNotificationEmailBatch(
  notifications: EmailNotificationPayload[],
) {
  if (!notifications.length || !emailNotificationsConfigured())
    return { sent: 0, failed: 0 };
  const results = await Promise.allSettled(
    notifications.map((notification) => deliverNotificationEmail(notification)),
  );
  const failed = results.filter(
    (result) => result.status === "rejected",
  ).length;
  if (failed) {
    logger.warn({ count: failed }, "Some notification emails failed to send.");
  }
  return { sent: results.length - failed, failed };
}
