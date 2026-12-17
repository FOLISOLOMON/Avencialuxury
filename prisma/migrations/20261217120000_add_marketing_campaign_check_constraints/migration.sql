-- Add idempotent CHECK constraints to MarketingCampaign for schema/database parity
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'MarketingCampaign_priority_check'
  ) THEN
    ALTER TABLE "MarketingCampaign"
      ADD CONSTRAINT "MarketingCampaign_priority_check"
      CHECK ("priority" >= 1 AND "priority" <= 1000);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'MarketingCampaign_ctaClicks_check'
  ) THEN
    ALTER TABLE "MarketingCampaign"
      ADD CONSTRAINT "MarketingCampaign_ctaClicks_check"
      CHECK ("ctaClicks" >= 0);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'MarketingCampaign_date_window_check'
  ) THEN
    ALTER TABLE "MarketingCampaign"
      ADD CONSTRAINT "MarketingCampaign_date_window_check"
      CHECK ("startsAt" IS NULL OR "endsAt" IS NULL OR "endsAt" > "startsAt");
  END IF;
END $$;
