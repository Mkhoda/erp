-- CreateTable
CREATE TABLE "AttendanceLeaveDocument" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gregDate" TIMESTAMP(3) NOT NULL,
    "url" TEXT NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceLeaveDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceLeaveDocument_userId_gregDate_key" ON "AttendanceLeaveDocument"("userId", "gregDate");

-- AddForeignKey
ALTER TABLE "AttendanceLeaveDocument" ADD CONSTRAINT "AttendanceLeaveDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
