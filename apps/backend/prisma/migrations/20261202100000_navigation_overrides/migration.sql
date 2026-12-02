-- CreateTable
CREATE TABLE "NavigationOverride" (
    "itemId" TEXT NOT NULL,
    "label" TEXT,
    "icon" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "NavigationOverride_pkey" PRIMARY KEY ("itemId")
);
