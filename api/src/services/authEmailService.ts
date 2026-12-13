import { BoundedResend as Resend } from "../utils/boundedResend.js";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

const resend = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;

function sendAuthEmail(input: { to: string; subject: string; text: string }) {
  if (!resend || !env.RESEND_FROM_EMAIL) return Promise.resolve(false);

  return resend.emails
    .send({
      from: env.RESEND_FROM_EMAIL,
      to: input.to,
      replyTo: env.RESEND_REPLY_TO_EMAIL,
      subject: input.subject,
      text: input.text,
    })
    .then((result) => {
      if (result.error || !result.data)
        throw new AppError(
          "Verification email could not be delivered. Please retry shortly.",
          503,
          "AUTH_EMAIL_DELIVERY_FAILED",
        );
      return true;
    });
}

export function authEmailConfigured() {
  return Boolean(resend && env.RESEND_FROM_EMAIL);
}

export function sendVerificationEmail(input: {
  email: string;
  verificationUrl: string;
}) {
  return sendAuthEmail({
    to: input.email,
    subject: "Verify your Skillsroom email",
    text: [
      "Welcome to Skillsroom.",
      "",
      "Verify your email before signing in with this account:",
      input.verificationUrl,
      "",
      "If you did not create this account, you can ignore this message.",
    ].join("\n"),
  });
}

export function sendPasswordResetEmail(input: {
  email: string;
  resetUrl: string;
  label?: string;
}) {
  return sendAuthEmail({
    to: input.email,
    subject: "Set or reset your Skillsroom password",
    text: [
      input.label ?? "Use the link below to choose your Skillsroom password:",
      input.resetUrl,
      "",
      "If you did not request this, you can ignore this message.",
    ].join("\n"),
  });
}
