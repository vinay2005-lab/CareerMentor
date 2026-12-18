# CareerMentor — Production Gaps & Operational Requirements

## 1. Remaining Gaps & Infrastructure Requirements
While CareerMentor is feature-complete and fully tested in single-node environments (`22/22` tests passing), production deployment to enterprise scale requires the following operational infrastructure:

1. **Persistent Database Volume**: Embedded SQLite (`data/careermentor.db`) requires a persistent mounted volume in containerized orchestrators (Kubernetes / Cloud Run) or migration to managed PostgreSQL.
2. **Distributed Redis Cache**: For multi-container horizontal scaling, in-memory session caches and AI output caches should be backed by a shared Redis instance.
3. **Email Delivery Provider**: Outbound email notifications (password resets, institutional invitations) require integration with an SMTP provider (SendGrid / AWS SES) rather than local queue simulation.
4. **Automated Daily Backups**: Cron-based database snapshot and WAL checkpointing scripts should be provisioned in the hosting environment.
