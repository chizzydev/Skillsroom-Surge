# Skillsroom API

Backend service for Skillsroom: competitive gaming rooms, evidence review, ledger entries, settlement workflows, and admin operations.

## Phase 0 Commands

```bash
npm install
npm run typecheck
npm test
npm run launch:check
```

## Structure

- `src/config`: environment, database, security policy.
- `src/middleware`: request lifecycle, auth gates, validation, errors.
- `src/routes`: HTTP route registration.
- `src/controllers`: request handlers.
- `src/services`: domain logic and state machines.
- `src/db`: migrations, query modules, seed data.
- `src/workers`: launch and operational checks.
- `docs`: architecture, implementation status, runbooks, risks.

## Optional Email Delivery

- In-app notifications are the primary channel.
- Resend-backed notification email delivery becomes available when `RESEND_API_KEY` and `RESEND_FROM_EMAIL` are set.
- For production, use a verified sender such as `notifications@skillsroom.xyz` and a monitored reply-to such as `support@skillsroom.xyz`.

## Chat Push Delivery

- Set `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, and `WEB_PUSH_SUBJECT` to enable browser/mobile chat push.
- Generate the VAPID pair once with `npx web-push generate-vapid-keys`; expose only the public key to browsers.
- Delivery honors each channel's `all`, `mentions`, or `none` preference, the separate DM preference, and the per-channel push toggle.
- Expired browser subscriptions are disabled automatically after a `404` or `410` response from the push service.

## Phase 0 Status

See `docs/implementation-status.md`.

## Prevention Reference

Before building a new auth-heavy product, review `docs/auth-trust-prevention-playbook.md`.
