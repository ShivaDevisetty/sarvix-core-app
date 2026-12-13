-- AlterTable
ALTER TABLE "events" ADD COLUMN     "sourceId" TEXT,
ADD COLUMN     "sourceType" TEXT;

-- AlterTable
ALTER TABLE "stored_files" ADD COLUMN     "protected" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "vaults" (
    "userId" TEXT NOT NULL,
    "kdf" JSONB NOT NULL,
    "saltMaster" TEXT NOT NULL,
    "saltView" TEXT NOT NULL,
    "authMasterHash" CHAR(64) NOT NULL,
    "authViewHash" CHAR(64) NOT NULL,
    "browseKeyByMaster" TEXT NOT NULL,
    "secretKeyByView" TEXT NOT NULL,
    "browseKeyByRecovery" TEXT NOT NULL,
    "secretKeyByRecovery" TEXT NOT NULL,
    "recoveryConfirmedAt" TIMESTAMPTZ(3),
    "autoLockMinutes" INTEGER NOT NULL DEFAULT 5,
    "clipboardSeconds" INTEGER NOT NULL DEFAULT 30,
    "historyKeep" INTEGER NOT NULL DEFAULT 5,
    "backupReminderDays" INTEGER NOT NULL DEFAULT 30,
    "lastBackupAt" TIMESTAMPTZ(3),
    "masterFailures" INTEGER NOT NULL DEFAULT 0,
    "viewFailures" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vaults_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "vault_devices" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "credentialId" TEXT,
    "wrappedKey" TEXT,
    "pinFailures" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vault_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vault_collections" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nameBlob" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vault_collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vault_items" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "collectionId" TEXT,
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "browseBlob" TEXT NOT NULL,
    "secretBlob" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "reviewAt" DATE,
    "reviewEveryDays" INTEGER,
    "passwordChangedAt" TIMESTAMPTZ(3),
    "lastOpenedAt" TIMESTAMPTZ(3),
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vault_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "id_documents" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "country" CHAR(2) NOT NULL,
    "label" TEXT NOT NULL,
    "issueDate" DATE,
    "expiryDate" DATE,
    "lifetime" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'active',
    "replacesId" TEXT,
    "relatedIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reminderDays" INTEGER[] DEFAULT ARRAY[90, 30, 7]::INTEGER[],
    "browseBlob" TEXT NOT NULL,
    "secretBlob" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "id_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vault_events" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "recordId" TEXT,
    "detail" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vault_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vault_devices_userId_idx" ON "vault_devices"("userId");

-- CreateIndex
CREATE INDEX "vault_collections_userId_idx" ON "vault_collections"("userId");

-- CreateIndex
CREATE INDEX "vault_items_userId_deletedAt_idx" ON "vault_items"("userId", "deletedAt");

-- CreateIndex
CREATE INDEX "id_documents_userId_deletedAt_expiryDate_idx" ON "id_documents"("userId", "deletedAt", "expiryDate");

-- CreateIndex
CREATE INDEX "vault_events_userId_createdAt_idx" ON "vault_events"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "events_sourceType_sourceId_key" ON "events"("sourceType", "sourceId");

-- AddForeignKey
ALTER TABLE "vaults" ADD CONSTRAINT "vaults_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vault_devices" ADD CONSTRAINT "vault_devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vault_collections" ADD CONSTRAINT "vault_collections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vault_items" ADD CONSTRAINT "vault_items_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vault_items" ADD CONSTRAINT "vault_items_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "vault_collections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "id_documents" ADD CONSTRAINT "id_documents_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vault_events" ADD CONSTRAINT "vault_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

