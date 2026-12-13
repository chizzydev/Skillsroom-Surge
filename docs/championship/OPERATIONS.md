# Operating the championship deployment

The release runs independently of the development machine: public HTTPS API, dedicated managed PostgreSQL, private S3-compatible proof storage and a separate worker service. A dedicated payout worker alone holds the fresh release signer in a production secret. The API, ordinary worker and APK have no signer. Cash entry/deposits remain disabled. Autonomous settlement requires the global, treasury, campaign and worker controls to permit it.

## Readiness and recovery

`/health/live` checks the running API; `/health/ready` verifies database access and exact migration compatibility, reports the deployed source digest, and observes durable worker heartbeats. Missing workers are reported as degraded rather than making a transient market-provider failure kill the otherwise healthy API. Worker health checks verify their own loops started. Inspect dispatch, notifications, market, reconciliation, jobs and scheduler individually.

Deploy only an allowlisted, credential-scanned source context. API predeployment executes `node dist/db/release.js`: separate sequential Node subprocesses run migrations and catalog/private-operator bootstrap. Do not rely on shell `&&` interpretation in a platform command. Migration advisory locks use a pinned database session; no API replica migrates implicitly. The worker does not bootstrap or migrate.

For an API/worker restart, wait for readiness and all seven fresh healthy heartbeats, including autonomous settlement, then confirm existing session validity and authenticated proof retrieval. A successful provider receipt means handoff to FCM, not proof the phone displayed a notification; device events and physical evidence are separate.

## Database backups

The current Railway workspace rejected native manual/scheduled snapshots with “only available for Pro workspaces.” No paid-plan upgrade was performed. **Do not assume managed snapshots exist.** Keep the live release database separate from protected historical databases.

For operational logical backups, use a private `PGSERVICE`/`PGPASSFILE` reference to the release database and `pg_dump --format=custom --no-owner --no-acl`, stream into encrypted private storage, and record the digest separately. Keep credentials out of command arguments/logs. Never put dumps in public releases or technical evidence ZIPs. Native volume snapshots can be enabled after an authorized plan upgrade.

Restore a backup only into a new empty recovery database. Apply the appropriate access restrictions, verify migration checksums, compare record counts and economic identities, and test authenticated object references before any cutover. Never restore over the live database or a historical witness environment. Private proof-object retention/backup is separate from the PostgreSQL dump; restore both sides consistently. Managed snapshot/restore qualification has not been claimed.

## Fault handling

- Market timeout/stale/future observations: stop new paid admission. Do not rewrite existing locked quotes.
- Ambiguous delivery: preserve the durable delivery/lease identity; retry eligible work, not a second economic effect.
- Solana RPC failure: keep reconciliation pending; never infer a failed payment solely from an RPC timeout. Only the dedicated worker may authorize a new transfer after every campaign and economic fence passes.
- Storage failure: keep the draft; completion requires successful content validation. Do not attach an uncompleted upload.
- Email failure: show a retryable error. Registration may already exist after a provider rejection; use verification resend rather than creating another account.
- Database unavailable: readiness fails and the shared rate limiter fails closed. Do not silently switch to unlimited process-local limits.

The private qualification archive records which faults were exercised against deployed services and which used deterministic isolated integration tests. Neither category should be relabeled as the other.

## Credentials and signing

API auth/admin/media/metrics, CoinGecko, email and object-store credentials live only in private deployment variables. The Expo/FCM credential is held by the authenticated Expo project. Release signing material stays outside Git and both evidence/public archives. Keep an encrypted offline backup of the release keystore and its separately stored password before public distribution; losing it prevents compatible updates. Never substitute the debug key.

## Autonomous settlement operations

Use existing authenticated operator policy endpoints with admin step-up for campaign/treasury/global controls. `POST /network/operator/settlement/control` accepts the target, its identifier and `enabled`; setting global false immediately fences new broadcast authorization. It does not erase paid outcomes or stop read-only reconciliation of existing signatures. Pause a campaign independently when its admission window or funding is exhausted. Never reset successful AuthUser/wallet counters, release spent allocations, rewrite locked quotes, replace ambiguous transactions, or reuse historical signers.

The original proof campaign is ended with its settlement policy disabled. The continuing campaign uses the same treasury and signing worker; its 0.019 SOL reward ceiling plus 0.001 SOL ancillary reserve keeps total settlement debit within 0.02 SOL. The shared 0.20 SOL allowance, twenty-settlement ceiling, independent one-per-user/one-per-wallet limits and 0.25 SOL maximum hot balance still include the completed proof. No additional funding is required for the continuing configuration.

Automatic receipt observation runs after the settlement loop even while global new payments are paused. It verifies the matching signature, payer, recipient, exact amount and devnet chain before appending the receipt. The player fee display prefers the matching finalized chain observation. RPC failure preserves the paid job and reservation identities for a later read-only retry.
