# Scoped MWA Android results

The locked `@solana-mobile/mobile-wallet-adapter-protocol` 3.0.2 bridge reused Android request code 0 and one mutable result callback. A result from a closing connection could reach the callback for a following signature association. Physical release logs reproduced the sequence: end session → start next session → old cancellation → new association closed while connecting.

The reviewed correction preserves the existing Wallet UI provider, MWA transport and wallet-control challenge. Each association receives its own Android result code and callback. Retiring a session releases only its own headless task, exactly once, and removes its callback before a later result can affect another session. Unrelated activity results are ignored by this bridge. Codes are not recycled during the bridge lifetime. Native logs omit authorization/message parameters.

`scripts/apply-mwa-result-fix.cjs` runs on npm postinstall. It accepts only the locked upstream version and reviewed original/patched source hashes; unknown input fails closed. Gradle also verifies the installed patch and the exact registry source before building. No global dependency cache or donor installation is patched.

`AssociationResultRegistryTest.java` runs against the real compiled registry with the JDK. It exercises retired/duplicate results, real cancellation, unrelated results, callback failure, racing close/result cleanup and code exhaustion. Physical verification of the exact APK remains a separate gate.

The upstream module is part of [Solana Mobile's Mobile Wallet Adapter](https://github.com/solana-mobile/mobile-wallet-adapter), licensed Apache-2.0. This is a narrowly scoped integration correction to the pinned dependency, not a replacement wallet provider. The original and corrected module digests are in `protocol-3.0.2-patch.json`.
