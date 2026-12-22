DROP INDEX IF EXISTS "VehicleApp_vehicleId_sortOrder_idx";

ALTER TABLE "VehicleApp"
ADD COLUMN "slotIndex" INTEGER;

WITH ranked_apps AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "vehicleId"
      ORDER BY "sortOrder" ASC, "createdAt" ASC, "id" ASC
    ) - 1 AS new_slot_index
  FROM "VehicleApp"
)
UPDATE "VehicleApp" AS app
SET "slotIndex" = ranked_apps.new_slot_index
FROM ranked_apps
WHERE app."id" = ranked_apps."id";

ALTER TABLE "VehicleApp"
ALTER COLUMN "slotIndex" SET NOT NULL;

CREATE INDEX "VehicleApp_vehicleId_slotIndex_idx"
ON "VehicleApp"("vehicleId", "slotIndex");

CREATE UNIQUE INDEX "VehicleApp_vehicleId_slotIndex_key"
ON "VehicleApp"("vehicleId", "slotIndex");