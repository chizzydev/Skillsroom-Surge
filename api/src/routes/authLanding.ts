import { Router, urlencoded } from "express";
import { ownedAuthService } from "../services/ownedAuthService.js";
import { buildRequestContext } from "../utils/requestMeta.js";
import {
  emailVerificationCompleteSchema,
  passwordResetCompleteSchema,
} from "../validators/authValidator.js";
import { sensitiveMutationLimiter } from "../middleware/rateLimiter.js";
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
function page(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Skillsroom Surge</title><style>body{margin:0;padding:32px 20px;background:#edf4f7;color:#102331;font:18px/1.6 system-ui,sans-serif}main{max-width:480px;margin:8vh auto;padding:32px;border-radius:24px;background:white;box-shadow:0 8px 32px #10233112}small{color:#087c78;font-weight:800;letter-spacing:.08em}h1{font-size:30px;line-height:1.2}button{display:block;min-height:52px;padding:12px 24px;border:0;border-radius:14px;background:#12bd91;color:#062333;font:700 18px system-ui;cursor:pointer}input[type=password]{display:block;box-sizing:border-box;width:100%;min-height:48px;margin:12px 0 20px;padding:12px;font:inherit}a{color:#08747e}a:focus,button:focus,input:focus{outline:3px solid #08747e;outline-offset:4px}</style></head><body><main><small>SKILLSROOM SURGE</small><h1>${title}</h1>${body}<p><a href="skillsroom-surge-championship://login">Return to Skillsroom Surge</a></p></main></body></html>`;
}
export const authLandingRouter = Router();
for (const path of ["/verify-email", "/reset-password"]) {
  authLandingRouter.get(path, (req, res) => {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    if (token.length < 32 || token.length > 512) {
      res
        .status(400)
        .type("html")
        .send(
          page("Link unavailable", "<p>Request a fresh link from the app.</p>"),
        );
      return;
    }
    const reset = path === "/reset-password";
    res.setHeader("cache-control", "no-store");
    // Browsers may send Origin:null for a form POST under no-referrer.
    // Retain same-origin provenance for CSRF checks, without disclosing tokens externally.
    res.setHeader("referrer-policy", "same-origin");
    res
      .type("html")
      .send(
        page(
          reset ? "Choose your password" : "Verify your email",
          `<form method="post" action="${path}"><input type="hidden" name="token" value="${escape(token)}">${reset ? '<label>New password <input name="password" type="password" minlength="10" maxlength="128" required autocomplete="new-password"></label>' : ""}<button type="submit">${reset ? "Save password" : "Confirm email"}</button></form><p>No wallet approval or transaction is requested here.</p>`,
        ),
      );
  });
  authLandingRouter.post(
    path,
    urlencoded({ extended: false, limit: "4kb" }),
    sensitiveMutationLimiter,
    (req, res) => {
      const action: () => Promise<unknown> =
        path === "/verify-email"
          ? () =>
              ownedAuthService.completeEmailVerification(
                emailVerificationCompleteSchema.parse(req.body),
                buildRequestContext(req),
              )
          : () =>
              ownedAuthService.completePasswordReset(
                passwordResetCompleteSchema.parse(req.body),
                buildRequestContext(req),
              );
      void Promise.resolve()
        .then(action)
        .then(() =>
          res
            .type("html")
            .send(
              page("You’re all set", "<p>Return to the app and sign in.</p>"),
            ),
        )
        .catch(() =>
          res
            .status(400)
            .type("html")
            .send(
              page(
                "Link unavailable",
                "<p>This link could not be used. Request a fresh link in the app.</p>",
              ),
            ),
        );
    },
  );
}
