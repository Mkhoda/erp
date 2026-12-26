-- AlterTable
ALTER TABLE "AttendanceOverride" ADD COLUMN "leaveFrom" TIMESTAMP(3),
ADD COLUMN "leaveTo" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AttendanceDay" ADD COLUMN "hourlyLeaveFrom" TIMESTAMP(3),
ADD COLUMN "hourlyLeaveTo" TIMESTAMP(3);
