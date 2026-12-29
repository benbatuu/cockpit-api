import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { VehicleAppsModule } from './vehicle-apps/vehicle-apps.module';
import { VehicleCatalogModule } from './vehicle-catalog/vehicle-catalog.module';
import { VehicleImagesModule } from './vehicle-images/vehicle-images.module';
import { SyncModule } from './sync/sync.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    PrismaModule,
    AuthModule,
    VehiclesModule,
    VehicleAppsModule,
    VehicleCatalogModule,
    VehicleImagesModule,
    SyncModule,
  ],
})
export class AppModule {}