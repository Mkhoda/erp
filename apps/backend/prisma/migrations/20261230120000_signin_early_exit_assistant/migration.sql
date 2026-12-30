-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('FEMALE', 'MALE');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "birthDate" TIMESTAMP(3),
ADD COLUMN     "gender" "Gender",
ADD COLUMN     "maxAppSessions" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "AttendanceDay" ADD COLUMN     "excusedMinutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "clientType" TEXT NOT NULL DEFAULT 'WEB';

-- AlterTable
ALTER TABLE "AuthSettings" ADD COLUMN     "appTtlSec" INTEGER NOT NULL DEFAULT 15552000,
ADD COLUMN     "defaultMaxAppSessions" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "defaultMaxSessions" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "gatewayIps" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "mobileTtlSec" INTEGER NOT NULL DEFAULT 2592000,
ADD COLUMN     "otpOutsideEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "trustedRanges" TEXT[] DEFAULT ARRAY['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16']::TEXT[];

-- CreateTable
CREATE TABLE "AiAssistantSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "providerId" TEXT,
    "model" TEXT,
    "allUsers" BOOLEAN NOT NULL DEFAULT false,
    "userIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "departmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "improveText" BOOLEAN NOT NULL DEFAULT true,
    "reportChat" BOOLEAN NOT NULL DEFAULT true,
    "maxTokens" INTEGER NOT NULL DEFAULT 4096,
    "instructions" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAssistantSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EarlyExitRule" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "gender" "Gender",
    "scheduleIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EarlyExitRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "codeExpAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sends" INTEGER NOT NULL DEFAULT 1,
    "rememberMe" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LoginChallenge_userId_createdAt_idx" ON "LoginChallenge"("userId", "createdAt");


-- The app limit starts equal to the limit each person already had, and phones already signed in are labelled.
-- An installed app that is signed in now turns into APP the next time it is opened.
UPDATE "User" SET "maxAppSessions" = "maxSessions";
UPDATE "Session" SET "clientType" = 'MOBILE' WHERE "deviceType" IN ('mobile', 'tablet');
