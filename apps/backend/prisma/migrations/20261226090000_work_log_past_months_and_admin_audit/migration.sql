-- AlterTable
ALTER TABLE "WorkLogSettings" ADD COLUMN "pastMonthsWritable" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "WorkLogAdminAudit" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "gregDate" TIMESTAMP(3) NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkLogAdminAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkLogAdminAudit_targetUserId_gregDate_idx" ON "WorkLogAdminAudit"("targetUserId", "gregDate");
