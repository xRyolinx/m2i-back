-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "TestMethodTemplate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productId" TEXT NOT NULL,
    "linearitySettings" JSONB NOT NULL,
    "accuracySettings" JSONB NOT NULL,
    "preferredMethod" TEXT NOT NULL DEFAULT 'CAS_A',
    CONSTRAINT "TestMethodTemplate_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ValidationTest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productId" TEXT NOT NULL,
    "analystName" TEXT NOT NULL,
    "standardSignal" REAL,
    "standardConc" REAL,
    "labTemperature" REAL,
    "labHumidity" REAL,
    "isOptimized" BOOLEAN NOT NULL DEFAULT false,
    "optimizationNote" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ValidationTest_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TestEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "testId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "levelPercentage" REAL NOT NULL,
    "repetitionIndex" INTEGER NOT NULL,
    "signalYi" REAL NOT NULL,
    "seriesIndex" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "TestEntry_testId_fkey" FOREIGN KEY ("testId") REFERENCES "ValidationTest" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TestLevelConcentration" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "testId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "levelPercentage" REAL NOT NULL,
    "realConcentration" REAL NOT NULL,
    CONSTRAINT "TestLevelConcentration_testId_fkey" FOREIGN KEY ("testId") REFERENCES "ValidationTest" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "TestMethodTemplate_productId_key" ON "TestMethodTemplate"("productId");

-- CreateIndex
CREATE INDEX "TestEntry_testId_type_levelPercentage_idx" ON "TestEntry"("testId", "type", "levelPercentage");

-- CreateIndex
CREATE UNIQUE INDEX "TestLevelConcentration_testId_type_levelPercentage_key" ON "TestLevelConcentration"("testId", "type", "levelPercentage");
