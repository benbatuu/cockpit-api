/*
  Warnings:

  - You are about to drop the `DashboardSlot` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "DashboardSlot" DROP CONSTRAINT "DashboardSlot_entitlementId_fkey";

-- DropForeignKey
ALTER TABLE "DashboardSlot" DROP CONSTRAINT "DashboardSlot_vehicleId_fkey";

-- DropTable
DROP TABLE "DashboardSlot";

-- CreateTable
CREATE TABLE "VehicleApp" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "entitlementId" TEXT,
    "appIdentifier" TEXT NOT NULL,
    "appName" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleApp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VehicleApp_vehicleId_sortOrder_idx" ON "VehicleApp"("vehicleId", "sortOrder");

-- CreateIndex
CREATE INDEX "VehicleApp_entitlementId_idx" ON "VehicleApp"("entitlementId");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleApp_vehicleId_appIdentifier_key" ON "VehicleApp"("vehicleId", "appIdentifier");

-- AddForeignKey
ALTER TABLE "VehicleApp" ADD CONSTRAINT "VehicleApp_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleApp" ADD CONSTRAINT "VehicleApp_entitlementId_fkey" FOREIGN KEY ("entitlementId") REFERENCES "Entitlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
