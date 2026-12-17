# Avencia Marketing Studio — Migration & Safe Recovery Procedure

## Migration Overview

- **Migration ID:** `20261217100000_add_marketing_campaigns`
- **File:** `prisma/migrations/20261217100000_add_marketing_campaigns/migration.sql`
- **Nature:** Strictly additive forward-only PostgreSQL DDL.
  - Creates 4 enums: `MarketingCampaignType`, `MarketingCampaignStatus`, `MarketingDestinationType`, `MarketingPlacement`.
  - Creates 1 table: `MarketingCampaign` with primary key, 3 composite indexes, 3 foreign keys (`Business`, `User` creator, `User` updater), and 3 `CHECK` constraints (`priority BETWEEN 1 AND 1000`, `"ctaClicks" >= 0`, `"startsAt" IS NULL OR "endsAt" IS NULL OR "endsAt" > "startsAt"`).
  - Does **not** alter, lock, or drop any existing business, sales, inventory, customer, product, or financial tables.

---

## Pre-Migration Safety Checklist (Preview & Production)

1. **Take a Neon Snapshot / Backup Branch first:**
   - Before running `npx prisma migrate deploy` on any shared Staging, Preview, or Production Neon branch, create a read-zero snapshot branch from the target branch (e.g. `pre-marketing-studio-YYYYMMDD`).
2. **Apply to isolated Preview/Staging first:**
   - Verify `npx prisma migrate deploy` succeeds on the isolated Preview branch and verify storefront & `/marketing` flows before ever approving Production promotion.
3. **Verify Prisma status:**
   - Run `npx prisma migrate status` and confirm `20261217100000_add_marketing_campaigns` is recorded cleanly in `_prisma_migrations`.

---

## Safe Rollback & Recovery Procedure

> **CRITICAL RULE:** Never run `DROP TABLE` or `DROP TYPE` as an automatic rollback if any marketing campaign data or audit references have been created. Dropping populated tables permanently destroys campaign copy, schedules, and click telemetry.

### Case A — Rollback Required *After* Campaigns Have Been Created (Recommended)
1. **Immediate storefront disable without data loss:**
   - Pause all active campaigns from `/marketing` (or execute an emergency `UPDATE "MarketingCampaign" SET "status" = 'PAUSED' WHERE "status" IN ('ACTIVE', 'SCHEDULED');`) so the storefront stops rendering any banners or announcements while preserving every campaign record and click counter.
2. **Point-in-time / Branch Restore (Neon):**
   - If full schema rollback is strictly required after data was written, restore/promote the pre-migration Neon backup branch created in Step 1 (or use Neon Point-in-Time Recovery to a timestamp prior to the migration). Note that restoring a full database branch reverts all database writes across all tables after the snapshot timestamp; coordinate carefully if live POS/sales occurred after migration.

### Case B — Clean Teardown on an Isolated Empty Environment Only
Only on a **non-production** environment where `SELECT COUNT(*) FROM "MarketingCampaign"` is confirmed `0` (zero rows) and no campaign data needs preservation:

```sql
DROP TABLE IF EXISTS "MarketingCampaign";
DROP TYPE IF EXISTS "MarketingPlacement";
DROP TYPE IF EXISTS "MarketingDestinationType";
DROP TYPE IF EXISTS "MarketingCampaignStatus";
DROP TYPE IF EXISTS "MarketingCampaignType";
```

Then remove or mark the failed/reverted migration record in `_prisma_migrations` using `npx prisma migrate resolve --rolled-back 20261217100000_add_marketing_campaigns` as appropriate.
