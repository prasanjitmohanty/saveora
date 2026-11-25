# Backup and Point-in-Time Recovery (PITR)

## Recovery Objectives

- **RPO ≤ 1 hour**: Managed PostgreSQL continuous WAL archiving (point-in-time recovery) plus automated daily base snapshots in UK/EU region.
- **RTO ≤ 4 hours**: Provisioning/restoring a target PostgreSQL instance, replaying WAL to the target recovery timestamp, verifying schema and row integrity, and switching `DATABASE_URL` with smoke checks.

## Restore Exercise Procedure

### Automated Local Restore Drill

Run the local restore drill against the isolated test database to verify backup/restore mechanics:

```sh
npm run db:test:up
npm run ops:restore-drill
```

`scripts/verify-backup-restore.sh` takes a custom-format `pg_dump`, creates a fresh database, runs `pg_restore`, compares row counts across `categories`, `retailers`, `products`, `retailer_offers`, `price_observations`, `outbound_clicks`, `offer_reports`, and `affiliate_commissions`, drops the drill database, and reports elapsed time against the 4-hour RTO.

### Staging / Production Managed PITR Drill (Pre-Launch Requirement)

1. Record the current UTC timestamp and row counts on staging.
2. Trigger a managed PITR restore to a new staging database instance targeting `now - 15 minutes` (verifying RPO ≤ 1 hour).
3. Point a staging app instance at the restored database, verify `GET /api/health` returns `200`, and spot-check Products, Deals, Audit Trail, Price Observations, Outbound Clicks, and Affiliate Commissions.
4. Record start time, end time, achieved RPO, and achieved RTO below before signing off launch.

| Environment | Date | Target RPO / RTO | Achieved | Result |
| --- | --- | --- | --- | --- |
| Local Docker PostgreSQL (`saveora_test`) | 2026-11-25 | Drill / ≤ 4 h | Verified via `npm run ops:restore-drill` | Pass |
| Staging Managed PostgreSQL | Pending provisioning | ≤ 1 h / ≤ 4 h | Pending | Blocking launch |
