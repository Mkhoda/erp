-- AlterTable
ALTER TABLE "WorkSchedule" ADD COLUMN "leaveNoticeEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "leaveNoticeDays" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN "leaveNoticePenaltyPerDay" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "leaveNoticePenaltyMax" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN "autoLeaveNeedsRequest" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "autoLeaveRequestDeadlineDays" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "AttendanceRequest" ADD COLUMN "noticeDaysBefore" INTEGER,
ADD COLUMN "noticePenalty" INTEGER NOT NULL DEFAULT 0;
