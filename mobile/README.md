# Skillsroom Surge Android

The Android app connects players who are ready now with matches and events that need them. Home, Surge, Radar, Activity and Profile cover availability, invitations, evidence and reward receipts.

[Download the signed APK](https://github.com/chizzydev/Skillsroom-Surge/releases/latest/download/Skillsroom-Surge-Championship.apk) · [Product overview](../README.md) · [Getting started](../docs/championship/JUDGE-QUICKSTART.md)

Native capabilities include Mobile Wallet Adapter wallet verification, Seeker Connect and server-checked Genesis Token ownership, push notifications, expiring rescue links, QR scanning, an Android availability widget and wallet-session recovery. Gameplay happens in the game app; image evidence is required, while score and links are optional.

## Develop

Use the locked dependencies with `npm ci`. Configure the public values in `.env.example` in a local ignored environment file. Firebase configuration and release signing credentials are supplied privately. Never include backend API keys or payout signer material in a mobile build.

Run `npm run typecheck` and the scripts in `package.json` for mobile contract checks. Build the signed Android release using the configured Android SDK and private release signing variables. The root README describes the hosted API and deployment requirements.

The hash-locked native MWA correction is documented in [native/mwa](native/mwa/README.md).
