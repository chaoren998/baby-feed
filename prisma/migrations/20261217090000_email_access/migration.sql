ALTER TABLE "User" ADD COLUMN "accessEnabled" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE "EmailAccess" (
  "email" TEXT NOT NULL PRIMARY KEY,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL
);
INSERT OR IGNORE INTO "EmailAccess" ("email", "enabled", "createdAt", "updatedAt")
SELECT lower(trim("email")), true, "createdAt", "updatedAt" FROM "User" WHERE "email" IS NOT NULL AND trim("email") <> '';
INSERT OR IGNORE INTO "EmailAccess" ("email", "enabled", "createdAt", "updatedAt") VALUES ('chaoren998@163.com', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
