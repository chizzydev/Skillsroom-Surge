# Deployment infrastructure

`release/Dockerfile` builds the hosted Skillsroom Surge API image. Separate API, business-worker and payout-worker services share the versioned PostgreSQL schema. Evidence objects are private; market ingestion and notifications run in background workers. Only the payout worker receives the settlement signer through a private production secret.

See [deployment and operations](../docs/championship/OPERATIONS.md) and the [root setup guide](../README.md#run-from-source).

Local database data, credentials, proof archives and signing material are excluded from Git.
