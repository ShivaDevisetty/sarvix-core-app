-- CreateTable
CREATE TABLE "applied_ops" (
    "userId" TEXT NOT NULL,
    "opId" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "body" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "applied_ops_pkey" PRIMARY KEY ("userId","opId")
);

-- CreateTable
CREATE TABLE "sync_counters" (
    "userId" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_counters_pkey" PRIMARY KEY ("userId","module")
);

-- CreateIndex
CREATE INDEX "applied_ops_createdAt_idx" ON "applied_ops"("createdAt");

-- AddForeignKey
ALTER TABLE "applied_ops" ADD CONSTRAINT "applied_ops_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_counters" ADD CONSTRAINT "sync_counters_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
