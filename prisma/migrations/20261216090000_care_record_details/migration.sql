ALTER TABLE "FeedingRecord" ADD COLUMN "leftBreastSeconds" INTEGER;
ALTER TABLE "FeedingRecord" ADD COLUMN "rightBreastSeconds" INTEGER;
ALTER TABLE "FeedingRecord" ADD COLUMN "lastBreastSide" TEXT;
ALTER TABLE "HealthRecord" ADD COLUMN "stoolColor" TEXT;
ALTER TABLE "HealthRecord" ADD COLUMN "stoolShapes" TEXT;
ALTER TABLE "HealthRecord" ADD COLUMN "stoolAmount" TEXT;
ALTER TABLE "HealthRecord" ADD COLUMN "diaperRash" BOOLEAN;
