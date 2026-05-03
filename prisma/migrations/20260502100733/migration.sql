-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_TestLevelConcentration" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "testId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "levelPercentage" REAL NOT NULL,
    "realConcentration" REAL,
    CONSTRAINT "TestLevelConcentration_testId_fkey" FOREIGN KEY ("testId") REFERENCES "ValidationTest" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_TestLevelConcentration" ("id", "levelPercentage", "realConcentration", "testId", "type") SELECT "id", "levelPercentage", "realConcentration", "testId", "type" FROM "TestLevelConcentration";
DROP TABLE "TestLevelConcentration";
ALTER TABLE "new_TestLevelConcentration" RENAME TO "TestLevelConcentration";
CREATE UNIQUE INDEX "TestLevelConcentration_testId_type_levelPercentage_key" ON "TestLevelConcentration"("testId", "type", "levelPercentage");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
