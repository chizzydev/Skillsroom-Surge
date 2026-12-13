# Skillsroom Surge API

The championship API combines the mature Skillsroom room/evidence foundation with Surge shortage dispatch, campaign economics, wallet identity and receipts. See the [project README](../README.md) and [operations guide](../docs/championship/OPERATIONS.md) for the current release architecture and explicit devnet/payout policy.

## Checks

```bash
npm ci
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

## Email delivery

- Production credential registration requires a configured, verified email sender. Set private `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and `RESEND_REPLY_TO_EMAIL` references.
- Verification and reset links use the deployment's own HTTPS landing pages. GET never consumes a token; the explicit form action does.
- Delivery failure is retryable and never reported as success. An account can already exist after a delivery failure; resend verification instead of registering a duplicate.

## Deploy API and workers

Use a fresh managed database and private S3-compatible proof storage. Build with `npm run build`, package the SQL migrations alongside compiled code, and run `node dist/db/release.js` before starting the API. Do not migrate in every replica's startup.

Start the API with `npm start` / `SERVICE_ROLE=api`. Run `npm run start:worker` / `SERVICE_ROLE=worker` independently. Explicit worker roles handle notifications, dispatch, market ingestion, reconciliation, jobs and scheduling. `/health/live` and `/health/ready` serve different purposes.

Surge mobile push uses the configured Expo/EAS project and its FCM credential. `EXPO_PUSH_ACCESS_TOKEN` is an optional private server reference for enhanced Expo security. The following VAPID notes concern inherited browser chat functionality, not Android Surge invitations.

## Chat Push Delivery

- Set `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, and `WEB_PUSH_SUBJECT` to enable browser/mobile chat push.
- Generate the VAPID pair once with `npx web-push generate-vapid-keys`; expose only the public key to browsers.
- Delivery honors each channel's `all`, `mentions`, or `none` preference, the separate DM preference, and the per-channel push toggle.
- Expired browser subscriptions are disabled automatically after a `404` or `410` response from the push service.

Never copy historical private configuration or signers into a new deployment. `.env.example` contains names and placeholders only; actual credentials remain outside Git.
