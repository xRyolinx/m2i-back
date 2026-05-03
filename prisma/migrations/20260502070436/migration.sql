-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ConversationMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productId" TEXT,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "proposalState" TEXT,
    "linearitySettings_optimized" BOOLEAN,
    "linearitySettings_risk" TEXT,
    "accuracySettings_optimized" BOOLEAN,
    "accuracySettings_risk" TEXT,
    "preferredMethod" TEXT,
    "explication" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ConversationMessage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ConversationMessage" ("accuracySettings_optimized", "accuracySettings_risk", "content", "createdAt", "explication", "id", "linearitySettings_optimized", "linearitySettings_risk", "preferredMethod", "productId", "proposalState", "role", "updatedAt") SELECT "accuracySettings_optimized", "accuracySettings_risk", "content", "createdAt", "explication", "id", "linearitySettings_optimized", "linearitySettings_risk", "preferredMethod", "productId", "proposalState", "role", "updatedAt" FROM "ConversationMessage";
DROP TABLE "ConversationMessage";
ALTER TABLE "new_ConversationMessage" RENAME TO "ConversationMessage";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
