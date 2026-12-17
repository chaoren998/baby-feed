CREATE TABLE "SystemPushSubscription" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "endpointHash" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "passwordVersion" INTEGER NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "SystemPushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SystemPushSubscription_endpoint_key" ON "SystemPushSubscription"("endpoint");
CREATE UNIQUE INDEX "SystemPushSubscription_endpointHash_key" ON "SystemPushSubscription"("endpointHash");
CREATE INDEX "SystemPushSubscription_userId_enabled_idx" ON "SystemPushSubscription"("userId", "enabled");
CREATE TABLE "SystemPushDelivery" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "subscriptionId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "babyId" TEXT NOT NULL,
  "ruleId" TEXT,
  "title" TEXT NOT NULL,
  "body" TEXT,
  "url" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseToken" TEXT,
  "leaseUntil" DATETIME,
  "sentAt" DATETIME,
  "errorMessage" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "SystemPushDelivery_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "SystemPushSubscription" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SystemPushDelivery_subscriptionId_eventId_key" ON "SystemPushDelivery"("subscriptionId", "eventId");
CREATE INDEX "SystemPushDelivery_status_nextAttemptAt_idx" ON "SystemPushDelivery"("status", "nextAttemptAt");
CREATE INDEX "SystemPushDelivery_createdAt_idx" ON "SystemPushDelivery"("createdAt");
