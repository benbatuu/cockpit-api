import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { VehicleAppsController } from './vehicle-apps.controller';
import { VehicleAppsService } from './vehicle-apps.service';

@Module({
  imports: [PrismaModule],
  controllers: [VehicleAppsController],
  providers: [VehicleAppsService],
  exports: [VehicleAppsService],
})
export class VehicleAppsModule {}