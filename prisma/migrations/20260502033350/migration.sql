-- AlterTable
ALTER TABLE "TestEntry" ADD COLUMN "peWeight" REAL;

-- AlterTable
ALTER TABLE "ValidationTest" ADD COLUMN "additionalDilutionFactor" REAL;
ALTER TABLE "ValidationTest" ADD COLUMN "purityPercent" REAL;
ALTER TABLE "ValidationTest" ADD COLUMN "volumetricFlaskVolume" REAL;
