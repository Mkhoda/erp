-- CreateTable
CREATE TABLE "TicketDeptMember" (
    "configId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "canView" BOOLEAN NOT NULL DEFAULT true,
    "canReply" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "TicketDeptMember_pkey" PRIMARY KEY ("configId","userId")
);

-- CreateIndex
CREATE INDEX "TicketDeptMember_userId_idx" ON "TicketDeptMember"("userId");

-- AddForeignKey
ALTER TABLE "TicketDeptMember" ADD CONSTRAINT "TicketDeptMember_configId_fkey" FOREIGN KEY ("configId") REFERENCES "TicketDepartmentConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketDeptMember" ADD CONSTRAINT "TicketDeptMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
