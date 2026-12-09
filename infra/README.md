# Infrastructure boundary

Deployment source belongs here in later gates: separate API and workers, managed PostgreSQL backup/PITR, private proof storage, centralized market ingestion, isolated server signer, durable push and reconciliation.

E5A recovery established the separate development PostgreSQL cluster at infra/postgres-e5/data and restored skillsroom_surge_e5_dev. Its data files are ignored and must never be staged. Both recovery clusters were returned stopped. Final closure uses offline evidence only and starts no service, build or migration. See docs/runbooks/DATABASE-BOUNDARY.md for the immutable witness boundary.
