ALTER TABLE "SystemPushSubscription" ADD COLUMN "platform" TEXT NOT NULL DEFAULT 'IOS';
ALTER TABLE "SystemPushSubscription" ADD COLUMN "getuiClientId" TEXT;
CREATE UNIQUE INDEX "SystemPushSubscription_getuiClientId_key" ON "SystemPushSubscription"("getuiClientId");
CREATE TABLE "AndroidPushChallenge" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "userId" TEXT NOT NULL,
 "deviceId" TEXT NOT NULL,
 "clientId" TEXT NOT NULL,
 "proofHash" TEXT NOT NULL,
 "expiresAt" DATETIME NOT NULL,
 "consumedAt" DATETIME,
 "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "AndroidPushChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AndroidPushChallenge_userId_createdAt_idx" ON "AndroidPushChallenge"("userId","createdAt");
CREATE INDEX "AndroidPushChallenge_expiresAt_idx" ON "AndroidPushChallenge"("expiresAt");
