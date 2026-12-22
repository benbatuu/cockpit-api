-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "lastUsedAt" TIMESTAMP(3),
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "Vehicle_userId_sortOrder_idx" ON "Vehicle"("userId", "sortOrder");
