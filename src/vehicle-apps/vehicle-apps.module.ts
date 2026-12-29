
import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { SyncModule } from '../sync/sync.module';
import { VehicleAppsController } from './vehicle-apps.controller';
import { VehicleAppsService } from './vehicle-apps.service';

@Module({
  imports: [PrismaModule, SyncModule],
  controllers: [VehicleAppsController],
  providers: [VehicleAppsService],
  exports: [VehicleAppsService],
})
export class VehicleAppsModule {}
