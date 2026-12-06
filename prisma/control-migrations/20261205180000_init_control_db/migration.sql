-- CreateEnum
CREATE TYPE "ClientStatus" AS ENUM ('PROVISIONING', 'ACTIVE', 'SUSPENDED', 'FAILED', 'CANCELLED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ProvisioningStep" AS ENUM ('RESERVED', 'CONNECTION_VALIDATED', 'DB_VERIFIED', 'SCHEMA_INITIALIZED', 'OWNER_CREATED', 'BRANDING_VERIFIED', 'FINAL_CHECK_PASSED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('RESERVED', 'ACTIVE');

-- CreateEnum
CREATE TYPE "TrackingRouteStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "PlatformAuditAction" AS ENUM ('CLIENT_PROVISION_RESERVED', 'CLIENT_PROVISION_RESUMED', 'CLIENT_PROVISION_STEP_FAILED', 'CLIENT_PROVISION_COMPLETED', 'CLIENT_PROVISION_CANCELLED', 'CLIENT_ACTIVATED', 'CLIENT_SUSPENDED', 'CLIENT_ARCHIVED', 'CLIENT_BRANDING_UPDATED', 'CLIENT_LOGO_UPDATED', 'CLIENT_FEATURES_UPDATED', 'CLIENT_DB_ROTATED', 'TRACKING_INDEX_SYNCED', 'TRACKING_INDEX_REVOKED', 'PLATFORM_LOGIN_SUCCESS', 'PLATFORM_LOGIN_FAILED', 'PLATFORM_PASSWORD_CHANGED');

-- CreateTable
CREATE TABLE "PlatformAdmin" (
    "id" TEXT NOT NULL,
    "emailNormalized" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformAdmin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformLoginAttempt" (
    "id" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "emailNormalized" TEXT NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "windowStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformLoginAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Client" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "status" "ClientStatus" NOT NULL DEFAULT 'PROVISIONING',
    "provisioningStep" "ProvisioningStep" NOT NULL DEFAULT 'RESERVED',
    "provisioningIdempotencyKey" TEXT NOT NULL,
    "provisioningStartedById" TEXT NOT NULL,
    "provisioningStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "provisioningHeartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastProvisioningError" TEXT,
    "provisionedAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "suspensionReason" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" TEXT,
    "archivedAt" TIMESTAMP(3),
    "enableThavanai" BOOLEAN NOT NULL DEFAULT true,
    "enableMonthlyVatti" BOOLEAN NOT NULL DEFAULT true,
    "enableWeeklyRunVati" BOOLEAN NOT NULL DEFAULT true,
    "isLegacyProduction" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientOwnerIndex" (
    "id" TEXT NOT NULL,
    "emailNormalized" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "reservationStatus" "ReservationStatus" NOT NULL DEFAULT 'RESERVED',
    "reservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientOwnerIndex_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientDatabaseCredential" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "connectionFingerprint" TEXT NOT NULL,
    "reservationStatus" "ReservationStatus" NOT NULL DEFAULT 'RESERVED',
    "encryptedUrl" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "authTag" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "hostSanitized" TEXT NOT NULL,
    "databaseNameSanitized" TEXT NOT NULL,
    "schemaSanitized" TEXT NOT NULL DEFAULT 'public',
    "lastValidatedAt" TIMESTAMP(3),
    "lastValidatedResolvedIps" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientDatabaseCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientBranding" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "businessDisplayName" TEXT NOT NULL,
    "tagline" TEXT,
    "primaryColor" TEXT NOT NULL DEFAULT '#0f766e',
    "secondaryColor" TEXT NOT NULL DEFAULT '#0b1f26',
    "logoUrl" TEXT,
    "logoBlobPathname" TEXT,
    "logoMimeType" TEXT,
    "logoSizeBytes" INTEGER,
    "logoSha256" TEXT,
    "logoUploadedAt" TIMESTAMP(3),
    "receiptHeader" TEXT,
    "receiptFooter" TEXT,
    "supportPhone" TEXT,
    "supportEmail" TEXT,
    "address" TEXT,
    "updatedByPlatformAdminId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientBranding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicTrackingRouteIndex" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "status" "TrackingRouteStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastSyncEventId" TEXT,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicTrackingRouteIndex_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformAuditLog" (
    "id" TEXT NOT NULL,
    "platformAdminId" TEXT,
    "targetClientId" TEXT,
    "action" "PlatformAuditAction" NOT NULL,
    "metadata" JSONB NOT NULL,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformAdmin_emailNormalized_key" ON "PlatformAdmin"("emailNormalized");

-- CreateIndex
CREATE INDEX "PlatformLoginAttempt_emailNormalized_idx" ON "PlatformLoginAttempt"("emailNormalized");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformLoginAttempt_ipAddress_emailNormalized_key" ON "PlatformLoginAttempt"("ipAddress", "emailNormalized");

-- CreateIndex
CREATE UNIQUE INDEX "Client_slug_key" ON "Client"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Client_provisioningIdempotencyKey_key" ON "Client"("provisioningIdempotencyKey");

-- CreateIndex
CREATE INDEX "Client_status_provisioningHeartbeatAt_idx" ON "Client"("status", "provisioningHeartbeatAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClientOwnerIndex_emailNormalized_key" ON "ClientOwnerIndex"("emailNormalized");

-- CreateIndex
CREATE UNIQUE INDEX "ClientOwnerIndex_clientId_key" ON "ClientOwnerIndex"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "ClientDatabaseCredential_clientId_key" ON "ClientDatabaseCredential"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "ClientDatabaseCredential_connectionFingerprint_key" ON "ClientDatabaseCredential"("connectionFingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "ClientBranding_clientId_key" ON "ClientBranding"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "PublicTrackingRouteIndex_tokenHash_key" ON "PublicTrackingRouteIndex"("tokenHash");

-- CreateIndex
CREATE INDEX "PublicTrackingRouteIndex_clientId_status_idx" ON "PublicTrackingRouteIndex"("clientId", "status");

-- CreateIndex
CREATE INDEX "PlatformAuditLog_targetClientId_createdAt_idx" ON "PlatformAuditLog"("targetClientId", "createdAt");

-- CreateIndex
CREATE INDEX "PlatformAuditLog_action_createdAt_idx" ON "PlatformAuditLog"("action", "createdAt");

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_provisioningStartedById_fkey" FOREIGN KEY ("provisioningStartedById") REFERENCES "PlatformAdmin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientOwnerIndex" ADD CONSTRAINT "ClientOwnerIndex_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientDatabaseCredential" ADD CONSTRAINT "ClientDatabaseCredential_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBranding" ADD CONSTRAINT "ClientBranding_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBranding" ADD CONSTRAINT "ClientBranding_updatedByPlatformAdminId_fkey" FOREIGN KEY ("updatedByPlatformAdminId") REFERENCES "PlatformAdmin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicTrackingRouteIndex" ADD CONSTRAINT "PublicTrackingRouteIndex_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformAuditLog" ADD CONSTRAINT "PlatformAuditLog_platformAdminId_fkey" FOREIGN KEY ("platformAdminId") REFERENCES "PlatformAdmin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformAuditLog" ADD CONSTRAINT "PlatformAuditLog_targetClientId_fkey" FOREIGN KEY ("targetClientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
