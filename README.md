# Skillsroom Surge

**One missing player. One match worth saving.**

Your team is ready. The room is open. One player never shows up.

Skillsroom Surge finds someone who can play **right now** and gets the match moving again. Players choose their game, platform, region and skill level. Surge reaches the people who fit, handles the invitation, and keeps a clear record of what happened afterward.

A community can fund rewards for filling those gaps. When a player meets the requirements, Surge checks the evidence and settles the legitimate reward automatically within the community’s budget and safety rules.

**You play the game in its own app. Surge brings the people together and handles the proof and reward.**

[Watch final demo](https://youtube.com/shorts/cOkWdJHGWYc?feature=share) · [Download Android APK](https://github.com/chizzydev/Skillsroom-Surge/releases/latest/download/Skillsroom-Surge-Championship.apk) · [Getting started](docs/championship/JUDGE-QUICKSTART.md) · [How automatic rewards work](docs/championship/AUTONOMOUS-SETTLEMENT.md)

## How it works

1. **Say you’re ready.** Choose what you want to play and turn on a short availability window.
2. **Get a useful invitation.** Surge finds a compatible match or event that needs a player. Open it from a notification, Radar, a shared link or a rescue QR.
3. **Accept and play.** Both sides confirm readiness. Gameplay happens outside Skillsroom.
4. **Show the result.** Upload an image as evidence. A score and an external link are optional. The opponent agrees, or a disputed result goes through review.
5. **See your receipt.** A qualifying rescue earns one reward entitlement. If every payment check passes, the system settles it automatically and records the Solana transaction.

An expired invitation stays expired. A disputed result does not become a payout. A campaign that runs out of allowance shows that honestly; the rest of the app keeps working.

## The actual Android app

These are captures from the championship build, with system bars cropped. The rescue and payment screens come from separate, clearly labeled test matches.

| Start from Home | Fill a missing place |
| --- | --- |
| ![Home with Ready now and navigation](docs/championship/assets/home.png) | ![Accepted event rescue with a reserved reward](docs/championship/assets/invitation.png) |
| **See the market behind the reward** | **Follow the payment to its receipt** |
| ![Radar with CoinGecko market context](docs/championship/assets/market.png) | ![Finalized reward with exact SOL amount and network fee](docs/championship/assets/locked-outcome.png) |

Home, Surge, Radar, Activity and Profile connect the whole journey. Targeted notifications reach players when they are away from the app. An Android widget keeps availability close at hand. The camera scanner accepts Skillsroom rescue codes and rejects expired codes and outside URLs. Interrupted wallet requests and network outages have recovery paths.

## Download and play

[**Download Skillsroom Surge for Android**](https://github.com/chizzydev/Skillsroom-Surge/releases/latest/download/Skillsroom-Surge-Championship.apk)

Install the APK, open Skillsroom Surge, and sign in or create an account. The championship build is installed and working on the physical test phone.

The championship app uses a hosted HTTPS backend; it does not need the developer’s computer or Metro running.

- Create an account, confirm your email and complete your player profile.
- Use **Solflare on Solana devnet**. Connect your wallet and approve the separate wallet-control message. An empty wallet is enough for verification.
- Open **Ready now** and choose Free Fire / Mobile / Nigeria / Competitive for the current campaign. Radar shows real current shortages, so an empty list is possible.
- With two accounts, one can create a free challenge in Surge while the other becomes available. Invitations still depend on compatibility, current assignments and server rules.

[Full walkthrough and troubleshooting](docs/championship/JUDGE-QUICKSTART.md) · [Live API health](https://surge-api-production-a90b5e68.up.railway.app/health/live)

The signed Android artifact is available from the download link above. Its SHA-256 is:

```text
c5cc2cec9154e9fec29474b269ae566cd3ebbd281010e45756efc1d2265276a3
```


## Built for the way gamers actually play

| Feature | What it does for you |
| --- | --- |
| **Ready now** | Makes you available for compatible invitations for a limited time, instead of leaving you in an endless recruitment queue. |
| **Match and event rescue** | Finds a replacement when a challenge needs an opponent or an opted-in event has a no-show. |
| **Radar** | Shows current shortages and market context so you can see where you are needed. |
| **Targeted push notifications** | Brings a relevant invitation to your phone, including when the app is in the background. Opening it rechecks current server availability. |
| **QR scanner and rescue links** | Opens a shared Skillsroom rescue quickly. Expired codes and outside URLs are rejected; scanning never skips eligibility checks. |
| **Android widget** | Keeps availability visible from your home screen and opens the app for the current state. |
| **Solana wallet identity** | Uses Mobile Wallet Adapter and a separate signed message to prove control of your reward address. Supports disconnect, revocation and account switching. |
| **Seeker Connect and owner verification** | Connects through Seeker where available and checks Seeker Genesis Token ownership on mainnet for the verified wallet. A standard wallet connection alone never grants Seeker-owner status. |
| **Image evidence and result review** | Requires an uploaded proof image, with optional score and link. Opponent agreement or adjudication establishes a legitimate result. |
| **CoinGecko-backed rewards** | Uses live market data and treasury coverage to support incentives, then locks the exact SOL amount for a qualified reward. |
| **Autonomous settlement** | Pays eligible obligations within campaign policy, with budget reservations, independent account and wallet limits, and recovery after interruption. |
| **Activity and Outcome Receipts** | Keeps matches, qualification, locked amounts and payment status together, with an Explorer link when a real transaction exists. |

## How CoinGecko API is used

A reward may be promised as a **$0.50 reference value**, but it is paid in devnet SOL. Surge needs a trustworthy conversion and enough treasury coverage to support that promise.

Real CoinGecko SOL/USD data helps decide whether an incentive can be offered. The server checks freshness and market conditions, checks campaign budget and SOL coverage, and reserves the obligation. Once a qualified reward has a locked quote, its exact SOL amount cannot drift with the next price update.

Stale or unsafe market data holds settlement. If the full reward exceeds the safety ceiling, Surge holds it and explains why; it never quietly cuts the player’s reward to fit.

**Data provided by [CoinGecko](https://www.coingecko.com/).** The API key stays on the server.

## How Solana Mobile is used

Skillsroom Surge is a native Android app built from the official Solana Mobile Expo template. It uses Mobile Wallet Adapter to connect the player’s wallet, then asks the wallet to sign a separate control message. Our server verifies that signature and binds the verified address as the reward destination. Connecting a wallet alone never authorizes a reward.

A dedicated server worker sends qualified rewards on Solana devnet in exact lamports. The Outcome Receipt shows the locked amount, transaction signature and finality. Wallet cancellation, interrupted app returns, disconnection and authorization revocation have recovery paths.

Where available, Seeker Connect offers the Seeker wallet path, while a separate server check verifies Seeker Genesis Token ownership for the connected wallet. The app also uses native Android push notifications, camera QR scanning, deep links, secure wallet handoff and a home-screen availability widget.

## Automatic rewards, with firm limits

An operator funds a campaign and sets its rules. The operator can pause it, place financial holds, resolve disputes and reconcile problems. **An otherwise-valid reward does not wait for a person to approve each payment.**

The same campaign, entitlement and settlement engine serves ordinary users and the bounded championship campaign. There is no separate judge payout shortcut.

Before paying, Surge requires valid qualification, image-backed eligibility, a current server-verified wallet, an immutable quote, budget and payout reservations, available treasury coverage, and clear revocation and hold checks. It enforces one entitlement and protects against duplicate requests and racing workers.

The championship deployment is **devnet only**. Cash deposits and paid game entry are disabled. Its shared treasury permits at most **0.20 SOL of total settlement exposure and 20 successful payments**, with independent limits of **one payment per Skillsroom account** and **one per verified wallet**. The continuing campaign is stricter: at most 19 further successes and 0.19 SOL within that shared allowance. Its reward ceiling is 0.019 SOL with a further 0.001 SOL reserved for ancillary costs, keeping total per-settlement exposure within 0.02 SOL. The $0.50 reference obligation remains authoritative.

Only the isolated payout worker can access the fresh signer. The mobile app, public API, ordinary workers and repository have no signer material. A campaign pause and a global emergency switch can stop fresh payments. Recovery reconciles an uncertain transaction before deciding what can happen next.

[Policy, reservations and recovery details](docs/championship/AUTONOMOUS-SETTLEMENT.md) · [Operations guide](docs/championship/OPERATIONS.md)

## What we actually proved

The championship API suite passed **481 tests with no skips**, alongside API and mobile static checks, native regressions and physical Android testing. The economic checks cover invalid qualification, revocation, holds, immutable quotes, independent account/wallet limits, concurrency, duplicate payment attempts, signing/broadcast failures and restart recovery.

One real production-path test automatically paid **0.008697486 devnet SOL** with a **0.000005 SOL network fee**. Two broadcast attempts reused the same signed transaction and produced **one payment**. Restart reconciliation retained that payment’s identity and finalized receipt.

[Inspect the finalized championship transaction on Solana Explorer](https://explorer.solana.com/tx/3Q7JNGTnTqhJo7CPgWH1EC9kWxiaBFpktWw8cidAdxxKpb5Q4Dc4vfhgFRTyXWpEmgTFG36ubgmZ9QXDbAaqpRG4?cluster=devnet).

A separate event rescue went through normal event registration, a no-show, replacement acceptance, readiness, image upload, opponent agreement, qualification and exactly one entitlement. The already-paid account was then blocked by its payout limit, with no second transaction. This proved the system could refuse an unsafe repeat while preserving a legitimate match receipt.

**Both were labeled assumed-play labs.** We exercised real application actions and integrations, without claiming that a game was played. Earlier isolated settlement evidence remains preserved separately.

Physical checks also covered email verification and sign-in, wallet message signatures across three witness cycles, account switching and revocation, foreground/background/killed-app push, widget restoration after reboot, valid/expired/unsupported QR codes, image-only evidence and offline recovery.

Testing used a Redmi Android phone. Seeker Connect and Genesis Token capability paths exist in the architecture, but certified Seeker hardware was unavailable; we do not claim positive Seeker hardware validation. The signed championship APK has also been manually installed and confirmed working on the test phone.

## Built during Long Tail

Skillsroom Surge is a separate project created from scratch during the Long Tail hackathon. It draws on an earlier idea I had explored: helping competitive players find the right people at the right time. Long Tail made it possible to reimagine that problem as a mobile competitive-liquidity network, using Solana Mobile for wallet identity and settlement and CoinGecko for market-aware reward economics.

## Under the hood

```mermaid
flowchart LR
  A[Android app] --> B[Public HTTPS API]
  B --> C[(PostgreSQL)]
  B --> D[Private evidence storage]
  W[Business workers] --> C
  W --> E[CoinGecko]
  W --> F[Push notifications]
  F --> A
  P[Isolated payout worker] --> C
  P --> G[Solana devnet]
```

The API handles accounts, matches, evidence and legitimate jobs. Independent workers handle invitations, notifications, market updates, scheduling and recovery. The payout worker alone signs, broadcasts and reconciles payments. Private image storage, durable jobs, shared rate limits, deployment checks and explicit readiness checks support the hosted services.

## Run from source

Use Node 24, PostgreSQL 17+, the Android SDK/JDK supported by this Expo project, and a compatible Android wallet. Install locked dependencies in `api` and `mobile` with `npm ci`. Do not point a development instance at a historical or production database.

Mobile postinstall applies a hash-locked correction to MWA 3.0.2 for late Android results crossing between connection and signature associations. Gradle refuses uncorrected or unknown native source. [The correction and compiled regression tests](mobile/native/mwa/README.md) retain the existing provider and release each association's background task independently.

1. Start with [api/.env.example](api/.env.example) and [mobile/.env.example](mobile/.env.example); copy them to local ignored environment files and supply your own resources. Mobile values are public configuration; backend credentials belong only in private server variables.
2. For the production profile, provision a fresh managed database, private S3-compatible bucket, CoinGecko Pro key, email sender and devnet public treasury. Start settlement disabled and qualify the economic controls before funding or enablement. Supply random auth/admin/media/metrics secrets and a private bootstrap password. Configure the actual number of trusted proxy hops.
3. Build API with `npm run build`; copy `src/db/migrations` to `dist/db/migrations` when packaging. Run `node dist/db/release.js` as a single serialized deployment command. It migrates and bootstraps the legitimate catalog/private initial operator, not gameplay history.
4. Start API with `npm start`, and a separate service with `npm run start:worker` / `SERVICE_ROLE=worker`. Never let every API replica start its own timers. `infra/release/Dockerfile` is the source image definition; its context includes `contracts/network-v1.d.ts` from the shared package.
5. Supply matching Firebase Android configuration privately. Link your Expo/EAS project and its FCM credential for your package. The canonical release identity is `com.skillsroom.surge.championship`, scheme `skillsroom-surge-championship`.
6. Build Android release with host-only `SURGE_RELEASE_STORE_FILE`, `SURGE_RELEASE_STORE_PASSWORD`, `SURGE_RELEASE_KEY_ALIAS`, `SURGE_RELEASE_KEY_PASSWORD`. Release tasks reject missing credentials and Android debug signing. Never commit the keystore or passwords.
7. For autonomous settlement, deploy `npm run start:payout-worker` with `SERVICE_ROLE=payout-worker`. Bind its approved source digest, database identity, treasury resource and fresh public address. Supply its signer only through that worker's private production secret, never through API/business/mobile variables or a repository file. Configure campaign/treasury/global controls through the authenticated operator API. See [operations](docs/championship/OPERATIONS.md) and [policy](docs/championship/AUTONOMOUS-SETTLEMENT.md) before enabling.

`npm run typecheck`, `npm run lint` and `npm test` live in the API package. Database integration tests require a fresh explicitly isolated E5 test database and reject historical boundaries; running without that fixture is not full qualification. Mobile provides `test:e5b`, `test:surge`, `test:network`, `test:mobile-campaign`, and TypeScript checks. Final receipts record the actual qualified counts and exact APK hash.
