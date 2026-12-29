
import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';
import { SyncPushService } from './sync-push.service';

@Module({
  imports: [PrismaModule],
  controllers: [SyncController],
  providers: [SyncService, SyncPushService],
  exports: [SyncService, SyncPushService],
})
export class SyncModule {}
