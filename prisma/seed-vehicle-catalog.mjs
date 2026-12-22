
import { PrismaClient, VehicleType } from '@prisma/client';
import { readFile } from 'node:fs/promises';

const prisma = new PrismaClient();

const DATA_PATH = new URL('../data/vehicles.json', import.meta.url);

const TYPE_MAP = {
  car: VehicleType.CAR,
  motorcycle: VehicleType.MOTORCYCLE,
};

async function main() {
  const raw = await readFile(DATA_PATH, 'utf8');
  const catalog = JSON.parse(raw);

  let makeCount = 0;
  let modelCount = 0;

  for (const make of catalog.makes ?? []) {
    for (const kind of make.kinds ?? []) {
      const vehicleType = TYPE_MAP[kind];

      if (!vehicleType) continue;

      const createdMake = await prisma.vehicleMake.upsert({
        where: {
          type_slug: {
            type: vehicleType,
            slug: make.slug,
          },
        },
        update: {
          name: make.name,
          source: 'VEHICLESDB',
          externalId: make.slug,
        },
        create: {
          name: make.name,
          slug: make.slug,
          type: vehicleType,
          source: 'VEHICLESDB',
          externalId: make.slug,
        },
      });

      makeCount++;

      for (const model of make.models ?? []) {
        if (model.kind !== kind) continue;

        await prisma.vehicleModel.upsert({
          where: {
            makeId_slug: {
              makeId: createdMake.id,
              slug: model.slug,
            },
          },
          update: {
            name: model.name,
            source: 'VEHICLESDB',
            externalId: `${make.slug}/${model.slug}`,
          },
          create: {
            makeId: createdMake.id,
            name: model.name,
            slug: model.slug,
            source: 'VEHICLESDB',
            externalId: `${make.slug}/${model.slug}`,
          },
        });

        modelCount++;
      }
    }
  }

  console.log('Vehicle catalog import completed.');
  console.log(`Makes processed: ${makeCount}`);
  console.log(`Models processed: ${modelCount}`);
}

main()
  .catch((error) => {
    console.error('Vehicle catalog import failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
