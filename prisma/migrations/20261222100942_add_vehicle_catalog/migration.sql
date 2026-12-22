-- CreateEnum
CREATE TYPE "VehicleImageStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'NOT_FOUND');

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "modelId" TEXT;

-- CreateTable
CREATE TABLE "VehicleMake" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "type" "VehicleType" NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'VEHICLESDB',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleMake_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleModel" (
    "id" TEXT NOT NULL,
    "makeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'VEHICLESDB',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleModel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleModelYear" (
    "id" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VehicleModelYear_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleImage" (
    "id" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "storageKey" TEXT,
    "publicUrl" TEXT,
    "source" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "sourcePageUrl" TEXT,
    "licenseName" TEXT,
    "licenseUrl" TEXT,
    "attribution" TEXT,
    "status" "VehicleImageStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VehicleMake_name_idx" ON "VehicleMake"("name");

-- CreateIndex
CREATE INDEX "VehicleMake_source_externalId_idx" ON "VehicleMake"("source", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleMake_type_slug_key" ON "VehicleMake"("type", "slug");

-- CreateIndex
CREATE INDEX "VehicleModel_makeId_name_idx" ON "VehicleModel"("makeId", "name");

-- CreateIndex
CREATE INDEX "VehicleModel_source_externalId_idx" ON "VehicleModel"("source", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleModel_makeId_slug_key" ON "VehicleModel"("makeId", "slug");

-- CreateIndex
CREATE INDEX "VehicleModelYear_year_idx" ON "VehicleModelYear"("year");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleModelYear_modelId_year_key" ON "VehicleModelYear"("modelId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleImage_modelId_key" ON "VehicleImage"("modelId");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleImage_storageKey_key" ON "VehicleImage"("storageKey");

-- CreateIndex
CREATE INDEX "VehicleImage_status_idx" ON "VehicleImage"("status");

-- CreateIndex
CREATE INDEX "Vehicle_modelId_idx" ON "Vehicle"("modelId");

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "VehicleModel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleModel" ADD CONSTRAINT "VehicleModel_makeId_fkey" FOREIGN KEY ("makeId") REFERENCES "VehicleMake"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleModelYear" ADD CONSTRAINT "VehicleModelYear_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "VehicleModel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleImage" ADD CONSTRAINT "VehicleImage_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "VehicleModel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
