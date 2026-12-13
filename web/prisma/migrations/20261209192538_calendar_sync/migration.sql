-- AlterTable
ALTER TABLE "calendars" ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "externalProvider" TEXT;

-- CreateTable
CREATE TABLE "calendar_connections" (
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'google',
    "accountId" TEXT NOT NULL,
    "accountEmail" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "accessToken" TEXT,
    "accessExpiresAt" TIMESTAMPTZ(3),
    "status" TEXT NOT NULL DEFAULT 'connected',
    "exportCalendarId" TEXT,
    "exportEnabled" BOOLEAN NOT NULL DEFAULT true,
    "exportModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "imports" JSONB NOT NULL DEFAULT '[]',
    "syncedAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "calendar_connections_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "external_event_links" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "externalCalendarId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "etag" TEXT,
    "syncedVersion" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_event_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "external_event_links_provider_eventId_key" ON "external_event_links"("provider", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "external_event_links_userId_provider_externalCalendarId_ext_key" ON "external_event_links"("userId", "provider", "externalCalendarId", "externalId");

-- AddForeignKey
ALTER TABLE "calendar_connections" ADD CONSTRAINT "calendar_connections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_event_links" ADD CONSTRAINT "external_event_links_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
