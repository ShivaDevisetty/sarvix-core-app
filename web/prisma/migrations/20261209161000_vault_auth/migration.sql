-- AlterTable
ALTER TABLE "vault_devices" ADD COLUMN     "authHash" CHAR(64);

-- AlterTable
ALTER TABLE "vaults" ADD COLUMN     "authRecoveryHash" CHAR(64) NOT NULL,
ADD COLUMN     "idWarningDays" INTEGER NOT NULL DEFAULT 90;

